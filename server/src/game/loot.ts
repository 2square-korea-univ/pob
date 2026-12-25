import { and, eq, gte, ne } from 'drizzle-orm';

import type { HeroRecord, LootRecord } from '../../../packages/shared/src/index.js';
import {
  FATIGUE_RULES,
  isStarterRecord,
  shiftIsoDate,
  STARTER_RECORD_TAG,
} from '../../../packages/shared/src/index.js';
import type { DB } from '../db/index.js';
import { adventures, entries } from '../db/schema.js';
import { entryToHeroRecord } from './fatigue.js';

/**
 * 전리품 굴림(packages/shared lootRoll.ts)에 넘길 지난 기록 (docs/GAME_SYSTEM.md 5절).
 * 지금 기록은 뺀다 — 같은 기록을 다시 만들어도 "그날 그 칸의 몇 번째"가 그대로여서 같은 그림이 나온다.
 */
export function loadLootHistory(db: DB, userId: string, entryId: string): LootRecord[] {
  return db
    .select({ date: adventures.date, lootJson: adventures.lootJson, tags: entries.activityTagsJson })
    .from(adventures)
    .innerJoin(entries, eq(adventures.entryId, entries.id))
    .where(and(eq(adventures.userId, userId), ne(adventures.entryId, entryId)))
    .all()
    .filter((r) => !(JSON.parse(r.tags) as string[]).includes(STARTER_RECORD_TAG))
    .map((r) => ({ date: r.date, lootIds: (JSON.parse(r.lootJson) as { id: string }[]).map((l) => l.id) }));
}

/** 이 기록 앞의 기록들 — 모습을 셀 때 보는 며칠 치 (예시 기록과 지금 기록은 뺀다) */
export function loadMoodRecords(db: DB, userId: string, entry: { id: string; date: string }): HeroRecord[] {
  const since = shiftIsoDate(entry.date, -(FATIGUE_RULES.windowDays + 1));
  return db
    .select()
    .from(entries)
    .where(and(eq(entries.userId, userId), gte(entries.date, since), ne(entries.id, entry.id)))
    .all()
    .map(entryToHeroRecord)
    .filter((r) => !isStarterRecord(r));
}

const KST_OFFSET_MIN = 9 * 60;

/** 쓴 때 (그날 0시부터 분). 앱이 보내지 않았으면 서버가 받은 때의 한국 시각 */
export function minuteOfEntry(createdAt: string, localMin?: number): number {
  if (localMin !== undefined) return localMin;
  return (Math.floor(Date.parse(createdAt) / 60_000) + KST_OFFSET_MIN) % (24 * 60);
}
