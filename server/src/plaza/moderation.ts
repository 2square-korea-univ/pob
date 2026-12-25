import { and, desc, eq, getTableColumns, inArray, isNull, ne } from 'drizzle-orm';
import crypto from 'node:crypto';

import type { DB } from '../db/index.js';
import {
  plazaAdReports,
  plazaAds,
  plazaModerationLog,
  plazaPersonReports,
  plazaPhotos,
  plazaPosts,
  plazaReports,
} from '../db/schema.js';

/**
 * 운영자가 처리할 것과 처리한 기록 (docs/OPERATIONS.md "운영자 (광장 검수)").
 * 처리할 것은 신고가 한 건이라도 열린 글·사람·광고, 신고로 숨은 글, 복원으로 되살아난 글, 확인 전 사진이 붙은 글이다.
 */

export type ModerationTarget = 'post' | 'person' | 'ad' | 'photo';

/** hide 내림 · restore 되돌림 · clear 문제없음 · delete 지움 · suspend 정지 · unsuspend 정지 풀기 · approve·reject 사진 확인 */
export type ModerationAction = 'hide' | 'restore' | 'clear' | 'delete' | 'suspend' | 'unsuspend' | 'approve' | 'reject';

type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];

/** 누구의 것인지 — 계정을 지우면 기록도 지우려고 적는다. 광고는 주인이 없다 */
function ownerOf(tx: Tx, target: ModerationTarget, id: string): string | null {
  if (target === 'person') return id;
  if (target === 'post') return tx.select({ userId: plazaPosts.userId }).from(plazaPosts).where(eq(plazaPosts.id, id)).get()?.userId ?? null;
  if (target === 'photo') return tx.select({ userId: plazaPhotos.userId }).from(plazaPhotos).where(eq(plazaPhotos.id, id)).get()?.userId ?? null;
  return null;
}

/** 열린 신고를 이 일로 닫고 한 줄 남긴다. 닫은 신고 수를 돌려준다 */
export function settle(tx: Tx, target: ModerationTarget, targetId: string, action: ModerationAction, at: string): number {
  const done = { resolvedAt: at, resolution: action };
  let reports = 0;
  if (target === 'post') {
    reports = tx.update(plazaReports).set(done).where(and(eq(plazaReports.postId, targetId), isNull(plazaReports.resolvedAt))).run().changes;
  } else if (target === 'person') {
    reports = tx.update(plazaPersonReports).set(done).where(and(eq(plazaPersonReports.userId, targetId), isNull(plazaPersonReports.resolvedAt))).run().changes;
  } else if (target === 'ad') {
    reports = tx.update(plazaAdReports).set(done).where(and(eq(plazaAdReports.adId, targetId), isNull(plazaAdReports.resolvedAt))).run().changes;
  }
  tx.insert(plazaModerationLog)
    .values({ id: crypto.randomUUID(), target, targetId, userId: ownerOf(tx, target, targetId), action, reports, createdAt: at })
    .run();
  return reports;
}

/** 처리한 기록, 최근 것부터 */
export function moderationLog(db: DB, limit: number) {
  const { userId: _owner, ...shown } = getTableColumns(plazaModerationLog);
  return db.select(shown).from(plazaModerationLog).orderBy(desc(plazaModerationLog.createdAt)).limit(limit).all();
}

/** 기다리는 것의 id → 기다리기 시작한 시각 (가장 이른 것). 오래 기다린 것이 앞 */
type Waiting = Map<string, string>;

function oldestFirst(rows: { id: string; at: string }[]): Waiting {
  const since: Waiting = new Map();
  for (const { id, at } of rows) if (at < (since.get(id) ?? '\uffff')) since.set(id, at);
  return new Map([...since].sort(([, a], [, b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

export function waitingPosts(db: DB): Waiting {
  const reported = db
    .select({ id: plazaReports.postId, at: plazaReports.createdAt })
    .from(plazaReports)
    .innerJoin(plazaPosts, eq(plazaReports.postId, plazaPosts.id))
    .where(and(isNull(plazaReports.resolvedAt), ne(plazaPosts.moderation, 'removed')))
    .all();
  // 신고한 사람이 계정을 지우면 신고 줄이 사라진다 — 그 신고로 숨은 글이 목록에서 빠지지 않게 글 쪽에서도 찾는다
  const hidden = db
    .select({ id: plazaPosts.id, hiddenAt: plazaPosts.hiddenAt, updatedAt: plazaPosts.updatedAt })
    .from(plazaPosts)
    .where(and(eq(plazaPosts.moderation, 'hidden'), inArray(plazaPosts.hiddenReason, ['reports', 'restore'])))
    .all()
    .map((r) => ({ id: r.id, at: r.hiddenAt ?? r.updatedAt }));
  const photos = db
    .select({ id: plazaPosts.id, at: plazaPhotos.createdAt })
    .from(plazaPhotos)
    .innerJoin(plazaPosts, eq(plazaPhotos.postId, plazaPosts.id))
    .where(and(eq(plazaPhotos.review, 'pending'), eq(plazaPosts.moderation, 'visible'), isNull(plazaPosts.closedAt)))
    .all();
  return oldestFirst([...reported, ...hidden, ...photos]);
}

export function waitingPeople(db: DB): Waiting {
  return oldestFirst(
    db
      .select({ id: plazaPersonReports.userId, at: plazaPersonReports.createdAt })
      .from(plazaPersonReports)
      .where(isNull(plazaPersonReports.resolvedAt))
      .all(),
  );
}

export function waitingAds(db: DB): Waiting {
  return oldestFirst(
    db
      .select({ id: plazaAdReports.adId, at: plazaAdReports.createdAt })
      .from(plazaAdReports)
      .innerJoin(plazaAds, eq(plazaAdReports.adId, plazaAds.id))
      .where(isNull(plazaAdReports.resolvedAt))
      .all(),
  );
}

/** 상태 점검용 개수 — 글 내용이나 사람 id는 넣지 않는다 (ops/operations.ts) */
export function plazaWaiting(db: DB) {
  const all = { posts: waitingPosts(db), people: waitingPeople(db), ads: waitingAds(db) };
  const firsts = Object.values(all).flatMap((m) => [...m.values()].slice(0, 1));
  return {
    posts: all.posts.size,
    people: all.people.size,
    ads: all.ads.size,
    oldestAt: firsts.length > 0 ? firsts.reduce((a, b) => (a < b ? a : b)) : null,
  };
}
