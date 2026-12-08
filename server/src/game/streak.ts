import { and, eq } from 'drizzle-orm';

import { STARTER_RECORD_TAG, streakDays, todayIso } from '../../../packages/shared/src/index.js';
import type { DB } from '../db/index.js';
import { adventures, entries } from '../db/schema.js';

/**
 * 이 사용자의 연속 기록 (packages/shared/src/streak.ts) — 저장한 기록의 날짜로 센다. 예시 기록은 세지 않는다.
 * profiles.streak_days 칸은 쓰지 않는다: 그 칸은 한 번도 채워진 적이 없고, 모험 생성의 연속 기록 경험치 보너스가
 * 그 칸을 읽으므로 보너스를 켤지는 따로 정한다 (docs/GAME_SYSTEM.md 3절).
 */
export function loadStreakDays(db: DB, userId: string, today = todayIso()): number {
  const rows = db
    .select({ date: adventures.date, tags: entries.activityTagsJson })
    .from(adventures)
    .innerJoin(entries, eq(adventures.entryId, entries.id))
    .where(and(eq(adventures.userId, userId), eq(adventures.isSaved, true)))
    .all();
  const dates = rows
    .filter((r) => !(JSON.parse(r.tags) as string[]).includes(STARTER_RECORD_TAG))
    .map((r) => r.date)
    .filter((date) => date <= today);
  return streakDays(dates, today);
}
