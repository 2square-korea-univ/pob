import { and, eq, gte } from 'drizzle-orm';

import type { HeroRecord } from '../../../packages/shared/src/index.js';
import { computeFatigue, FATIGUE_RULES, shiftIsoDate, todayIso } from '../../../packages/shared/src/index.js';
import type { DB } from '../db/index.js';
import { entries } from '../db/schema.js';
import { storedEntryKind } from './entryKind.js';

/**
 * 피로도는 저장하지 않는다 — 기록과 지금 시각으로 그때그때 계산한다 (packages/shared fatigue.ts).
 * 앱이 같은 함수로 계산하므로, 서버 값(profile.fatigue)과 앱의 윤슬 모습이 같은 숫자를 본다.
 */

export function entryToHeroRecord(row: typeof entries.$inferSelect): HeroRecord {
  const kind = storedEntryKind(row.kind);
  return {
    id: row.id,
    date: row.date,
    createdAt: row.createdAt,
    rawText: row.rawText,
    tags: [...(JSON.parse(row.moodTagsJson) as string[]), ...(JSON.parse(row.activityTagsJson) as string[])],
    ...(kind ? { kind } : {}),
  };
}

/**
 * 그 사용자의 지금 피로도. today는 사용자의 로컬 날짜(기록 생성 요청의 date)이고, 모르면 서버 날짜와
 * 가장 최근 기록 날짜 중 늦은 것 — 서버보다 앞선 시간대에서 쓴 오늘 기록을 앞날짜로 버리지 않게.
 */
export function loadFatigue(db: DB, userId: string, options: { today?: string; now?: Date } = {}): number {
  const serverToday = todayIso();
  const since = shiftIsoDate(options.today ?? serverToday, -(FATIGUE_RULES.windowDays + 1));
  const rows = db
    .select()
    .from(entries)
    .where(and(eq(entries.userId, userId), gte(entries.date, since)))
    .all();
  const records = rows.map(entryToHeroRecord);
  const ahead = shiftIsoDate(serverToday, 1);
  const latest = records.reduce((max, r) => (r.date > max && r.date <= ahead ? r.date : max), serverToday);
  return computeFatigue({ records, today: options.today ?? latest, now: options.now ?? new Date() });
}
