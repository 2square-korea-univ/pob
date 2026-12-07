import { eq, isNull } from 'drizzle-orm';

import { legacyTitleSlot } from '../../../packages/shared/src/index.js';
import { titleKeysFromLegacy, upgradeLootTag, upgradeStatTag } from '../game/store.js';
import type { DB } from './index.js';
import { adventures, feedPosts, profiles } from './schema.js';

/**
 * 칸이 생기기 전 데이터(이름이 박힌 옛 모양)를 키·칸으로 옮긴다 — 서버 시작 때 마이그레이션 0004 뒤에 한 번.
 * 여러 번 돌아도 안전하다: 이미 옮긴 행은 건드리지 않는다.
 *
 * - profiles.titles_json(문장) → title_keys_json(칸 또는 옛 문장 그대로). title_keys_json이 null인 행만
 * - adventures.title_badge(문장) → title_slot. 노말 엔진 칭호만 칸이 되고, 나머지는 문장 그대로 둔다
 * - feed_posts 태그 {label} → {key, delta} / {slot}. 맞출 수 없는 태그(데모 NPC의 '인내 +2' 등)는 뺀다
 * - adventures.loot_json은 고치지 않는다 — 읽을 때 LEGACY_LOOT_ID로 칸을 찾는다 (game/store.ts lootFromJson)
 * 가방(user_inventory)의 옛 id → 칸 id는 SQL 마이그레이션(0004)이 옮긴다.
 */
export interface ThemeBackfillResult {
  profiles: number;
  adventures: number;
  feedPosts: number;
}

export function backfillThemeKeys(db: DB): ThemeBackfillResult {
  return db.transaction((tx) => {
    const result: ThemeBackfillResult = { profiles: 0, adventures: 0, feedPosts: 0 };

    for (const row of tx.select().from(profiles).where(isNull(profiles.titleKeysJson)).all()) {
      const keys = titleKeysFromLegacy(JSON.parse(row.titlesJson) as string[]);
      tx.update(profiles).set({ titleKeysJson: JSON.stringify(keys) }).where(eq(profiles.userId, row.userId)).run();
      result.profiles += 1;
    }

    for (const row of tx.select().from(adventures).where(isNull(adventures.titleSlot)).all()) {
      const slot = legacyTitleSlot(row.titleBadge);
      if (!slot) continue; // 엔진 밖 칭호 — 문장 그대로 둔다
      tx.update(adventures).set({ titleSlot: slot, titleBadge: '' }).where(eq(adventures.id, row.id)).run();
      result.adventures += 1;
    }

    for (const row of tx.select().from(feedPosts).all()) {
      const statTags = JSON.parse(row.statTagsJson) as unknown[];
      const lootTags = JSON.parse(row.lootTagsJson) as unknown[];
      const isOld = (tag: unknown) => typeof tag === 'object' && tag !== null && 'label' in tag;
      if (!statTags.some(isOld) && !lootTags.some(isOld)) continue;
      tx.update(feedPosts)
        .set({
          statTagsJson: JSON.stringify(statTags.flatMap((t) => upgradeStatTag(t) ?? [])),
          lootTagsJson: JSON.stringify(lootTags.flatMap((t) => upgradeLootTag(t) ?? [])),
        })
        .where(eq(feedPosts.id, row.id))
        .run();
      result.feedPosts += 1;
    }

    return result;
  });
}
