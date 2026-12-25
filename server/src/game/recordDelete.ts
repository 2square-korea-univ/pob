import { and, eq, inArray } from 'drizzle-orm';

import { STARTER_RECORD_TAG, titleKeyOf } from '../../../packages/shared/src/index.js';
import type { DB } from '../db/index.js';
import {
  adventures,
  comments,
  deletedEntries,
  entries,
  feedPosts,
  plans,
  profiles,
  reactions,
} from '../db/schema.js';
import { forgetRecordPlansInTx } from './planLink.js';
import { revokeQuestsInTx } from './quests.js';
import { revokeRewardsInTx, type RevokedRewards, type Tx } from './rewards.js';
import { adventureRowToResult } from './serialize.js';
import { profileTitleKeys } from './store.js';

/**
 * 광장에서 내리기·기록 지우기 (docs/GAME_SYSTEM.md 22절).
 * - 내리기: 광장 카드(와 그 카드의 응원·댓글)만 내린다. 기록은 일지에 나만 보기로 남고 보상은 그대로다.
 * - 지우기: "그 기록은 처음부터 없던 것". 원문·결과·광장 카드를 지우고, 그 기록이 준 보상을 되돌리고,
 *   그 기록으로 답한 계획은 답하기 전으로 돌린다. id만 남겨(deleted_entries) 대기열이 다시 보내도 되살아나지 않게 한다.
 *   숙련도·연속 기록·모습·피로도는 저장한 기록으로 세므로 기록이 사라지면 저절로 빠진다.
 */

/** 앱이 정하는 기록 id 모양 (대기열) — 서버에 아직 없는 id는 이 모양일 때만 지운 표시를 남긴다 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 이 모험의 광장 카드를 내린다 (응원·댓글은 카드에 딸려 있어 함께 지운다). 카드가 없으면 아무것도 하지 않는다 */
function removePostInTx(tx: Tx, adventureId: string) {
  const post = tx.select({ id: feedPosts.id }).from(feedPosts).where(eq(feedPosts.adventureId, adventureId)).get();
  if (!post) return false;
  tx.delete(reactions).where(eq(reactions.postId, post.id)).run();
  tx.delete(comments).where(eq(comments.postId, post.id)).run();
  tx.delete(feedPosts).where(eq(feedPosts.id, post.id)).run();
  return true;
}

export type UnshareResult = { kind: 'not_found' } | { kind: 'ok'; removed: boolean };

/** 광장에서 내리기 (DELETE /adventures/:id/share). 두 번 불러도 같다 */
export function unshareAdventure(db: DB, userId: string, adventureId: string, now = new Date().toISOString()): UnshareResult {
  return db.transaction((tx) => {
    const row = tx.select().from(adventures).where(eq(adventures.id, adventureId)).get();
    if (!row || row.userId !== userId) return { kind: 'not_found' } as const;
    const removed = removePostInTx(tx, row.id);
    tx.update(adventures).set({ isShared: false, updatedAt: now }).where(eq(adventures.id, row.id)).run();
    return { kind: 'ok', removed } as const;
  });
}

export type DeleteResult =
  | { kind: 'not_found' }
  | {
      kind: 'ok';
      /** 이미 지운 기록을 다시 지우라고 했다 (대기열·재시도) */
      already: boolean;
      /** 되돌린 보상 (저장한 기록만, 예시 기록 빼고). 없으면 null */
      revoked: RevokedRewards | null;
    };

/** 기록 지우기 (DELETE /entries/:id). 같은 id를 다시 지우라고 하면 이미 지운 것으로 답한다 */
export function deleteEntry(
  db: DB,
  userId: string,
  entryId: string,
  today: string,
  now = new Date().toISOString(),
): DeleteResult {
  return db.transaction((tx) => {
    const entry = tx.select().from(entries).where(eq(entries.id, entryId)).get();
    if (entry && entry.userId !== userId) return { kind: 'not_found' } as const;
    if (!entry) {
      const gone = tx.select().from(deletedEntries).where(eq(deletedEntries.id, entryId)).get();
      if (gone) return gone.userId === userId ? ({ kind: 'ok', already: true, revoked: null } as const) : ({ kind: 'not_found' } as const);
      // 아직 서버에 없는 기록 — 이 기기 대기열에서 보내는 중일 수 있다. id를 먼저 남겨 두면 늦게 온 생성이 410을 받는다
      if (!UUID.test(entryId)) return { kind: 'not_found' } as const;
      tx.insert(deletedEntries).values({ id: entryId, userId, deletedAt: now }).run();
      return { kind: 'ok', already: false, revoked: null } as const;
    }
    // 예시 기록(스타터 팩)은 보상이 가방에 들어간 적이 없다 — 되돌릴 것도 없다
    const starter = (JSON.parse(entry.activityTagsJson) as string[]).includes(STARTER_RECORD_TAG);
    const rows = tx.select().from(adventures).where(eq(adventures.entryId, entry.id)).all();

    let revoked: RevokedRewards | null = null;
    const lostTitles = new Set<string>();
    const sourceTitles = new Map<string, string>();
    for (const row of rows) {
      const adventure = adventureRowToResult(row);
      const made = adventure.plan?.made;
      if (made) sourceTitles.set(made.id, made.title);
      removePostInTx(tx, row.id);
      if (row.isSaved && !starter) {
        const r = revokeRewardsInTx(tx, userId, adventure, now);
        revoked = revoked
          ? {
              xpLost: revoked.xpLost + r.xpLost,
              currencyLost: revoked.currencyLost + r.currencyLost,
              level: r.level,
              leveledDown: revoked.leveledDown || r.leveledDown,
            }
          : r;
        const key = titleKeyOf(adventure);
        if (key) lostTitles.add(key);
      }
      revokeQuestsInTx(tx, userId, row.id, today, now);
    }
    if (rows.length > 0) {
      tx.delete(adventures).where(inArray(adventures.id, rows.map((r) => r.id))).run();
    }

    // 칭호: 남은 저장 기록 중 같은 칭호를 준 것이 없으면 모은 칭호에서도 뺀다
    if (lostTitles.size > 0) {
      const kept = new Set(
        tx
          .select({ adventure: adventures, tags: entries.activityTagsJson })
          .from(adventures)
          .innerJoin(entries, eq(entries.id, adventures.entryId))
          .where(and(eq(adventures.userId, userId), eq(adventures.isSaved, true)))
          .all()
          .filter((r) => !(JSON.parse(r.tags) as string[]).includes(STARTER_RECORD_TAG))
          .flatMap((r) => titleKeyOf(adventureRowToResult(r.adventure)) ?? []),
      );
      const profile = tx.select().from(profiles).where(eq(profiles.userId, userId)).get();
      if (profile) {
        const titleKeys = profileTitleKeys(profile).filter((k) => !lostTitles.has(k) || kept.has(k));
        tx.update(profiles)
          .set({ titleKeysJson: JSON.stringify(titleKeys), updatedAt: now })
          .where(eq(profiles.userId, userId))
          .run();
      }
    }

    // 이 기록으로 끝낸 계획은 답하기 전으로 (기록을 못 만들었을 때와 같다 — routes/plans.ts). 완수 보너스는 모험의
    // 경험치에 들어 있어 위에서 함께 되돌렸다
    tx.update(plans)
      .set({ status: 'planned', entryId: null, checkedAt: null, bonusXp: 0, updatedAt: now })
      .where(and(eq(plans.userId, userId), eq(plans.entryId, entry.id)))
      .run();
    // 이 할 일 기록이 넣은 계획: 아직 끝내지 않았으면 지우고, 끝냈으면 남긴다
    forgetRecordPlansInTx(tx, userId, entry.id, sourceTitles, now);

    tx.delete(entries).where(eq(entries.id, entry.id)).run();
    tx.insert(deletedEntries).values({ id: entry.id, userId, deletedAt: now }).run();
    return { kind: 'ok', already: false, revoked } as const;
  });
}

/** 지운 기록의 id인가 (POST /adventures/generate가 같은 id로 다시 만들지 않게) */
export function deletedEntryOwner(db: DB, entryId: string): string | null {
  return db.select({ userId: deletedEntries.userId }).from(deletedEntries).where(eq(deletedEntries.id, entryId)).get()?.userId ?? null;
}
