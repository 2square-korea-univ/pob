import { and, asc, eq, gte, lte } from 'drizzle-orm';

import {
  isPlanActKey,
  planActsOfText,
  STARTER_RECORD_TAG,
  type Plan,
  type PlanActKey,
  type PlanPart,
  type PlanStatus,
} from '../../../packages/shared/src/index.js';
import type { DB } from '../db/index.js';
import { entries, plans } from '../db/schema.js';

export type PlanRow = typeof plans.$inferSelect;

export function planRowToPlan(row: PlanRow): Plan {
  return {
    id: row.id,
    date: row.date,
    startMin: row.startMin,
    endMin: row.endMin,
    part: (row.part as PlanPart | null) ?? null,
    act: isPlanActKey(row.act) ? row.act : 'other',
    title: row.title,
    status: row.status as PlanStatus,
    entryId: row.entryId ?? null,
    questId: row.questId ?? null,
    sourceEntryId: row.sourceEntryId ?? null,
    ...(row.stayHome ? { stayHome: true } : {}),
    bonusXp: row.bonusXp ?? 0,
    checkedAt: row.checkedAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function listPlans(db: DB, userId: string, from: string, to: string): Plan[] {
  return db
    .select()
    .from(plans)
    .where(and(eq(plans.userId, userId), gte(plans.date, from), lte(plans.date, to)))
    .orderBy(asc(plans.date), asc(plans.startMin), asc(plans.createdAt))
    .all()
    .map(planRowToPlan);
}

/** 내 계획 한 칸. 남의 것이면 없는 것처럼 */
export function ownedPlan(db: DB, userId: string, id: string): PlanRow | undefined {
  const row = db.select().from(plans).where(eq(plans.id, id)).get();
  return row && row.userId === userId ? row : undefined;
}

/**
 * "그대로 했어"를 이어 붙일 기록 — 같은 날, 같은 활동으로 이미 남긴 기록 (예시 기록 빼고, 먼저 남긴 것).
 * 있으면 새 기록을 만들지 않는다: 같은 일로 보상이 두 번 나가지 않게.
 */
export function sameActivityEntry(db: DB, userId: string, date: string, act: PlanActKey) {
  if (act === 'other') return undefined;
  const rows = db
    .select()
    .from(entries)
    .where(and(eq(entries.userId, userId), eq(entries.date, date)))
    .orderBy(asc(entries.createdAt))
    .all();
  return rows.find((row) => {
    const tags = JSON.parse(row.activityTagsJson) as string[];
    if (tags.includes(STARTER_RECORD_TAG)) return false;
    return planActsOfText(row.rawText, tags).includes(act);
  });
}
