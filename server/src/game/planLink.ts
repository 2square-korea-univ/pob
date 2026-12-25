import crypto from 'node:crypto';

import { and, desc, eq, gt, gte, inArray, lt, lte, ne, or, sql } from 'drizzle-orm';

import {
  deedTextOf,
  type EntryKind,
  isUndoneKind,
  PLAN_BONUS_RULES,
  planFromRecordText,
  planTitleOfText,
  type RecordPlanLink,
  shiftIsoDate,
} from '../../../packages/shared/src/index.js';
import type { DB } from '../db/index.js';
import { adventures, entries, plans } from '../db/schema.js';
import { planNameMatcher } from './planName.js';
import type { PlanRow } from './plans.js';
import { applyQuestBonusInTx, type Tx } from './rewards.js';

/**
 * 기록과 계획 (docs/GAME_SYSTEM.md 20절, 2026-12-10 오너 답).
 *
 * - 할 일 기록("스쿼시 치러 갑니다")은 그 내용을 계획 하나로 넣는다 (makePlanFromRecord).
 * - 한 일 기록("스쿼시 치고 왔다")이 열린 계획을 끝내면 그 계획을 "그대로 했어"로 닫고 계획 완수 보너스를 더한다.
 *   어떤 계획을 끝냈는지는 여기서 이름으로 견준다 (planDoneBy). 열린 계획의 이름과 때는 서버 밖으로 보내지 않는다 —
 *   처리방침이 외부 AI에 보낸다고 밝힌 것은 기록 원문과 태그뿐이다 (2026-12-25, 전에는 능력치 결정기에 물었다).
 * - 보너스(PLAN_BONUS_RULES): 계획을 넣고 30분 안에 끝냈다고 쓴 기록은 잇기만 하고 보너스는 없다. 하루 두 번까지.
 *   "바꿔서 했어"는 계획대로 한 것이 아니라 보너스가 없다.
 */

type EntryRow = typeof entries.$inferSelect;

const OPEN_PLANS_MAX = 300;
/** 할 일 기록을 지워 원문에서 나온 이름을 비운 계획 (forgetRecordPlansInTx) */
const NAMELESS = '계획';
/** 계획이 시작하기 이보다 먼저 쓴 기록은 다른 일로 본다 (아침 11시의 "회의했다"와 오후 3시 "회의") */
const EARLY_MIN = 120;
/** 이보다 이른 때에 쓴 기록은 어제 한 일일 수 있다 (새벽 5시) */
const DAWN_MIN = 5 * 60;

/**
 * 이 기록이 끝낼 수 있는 열린 계획 — 기록 날짜의 아직 답하지 않은 계획 중 이 기록보다 먼저 넣은 것. 이 기록이 넣은 계획과 이름을 비운 계획은 뺀다.
 * 날을 적지 않은 "러닝했다"는 오늘 한 일이므로 지난 계획은 새벽에 쓴 기록만 끝낸다. localMin은 앱이 보낸 쓴 때(그날 0시부터 분).
 * 계획은 수를 막지 않으므로 견주는 데 서버가 오래 붙잡히지 않게 OPEN_PLANS_MAX개까지만 본다.
 */
export function openPlansFor(
  db: DB,
  userId: string,
  entry: Pick<EntryRow, 'id' | 'date' | 'createdAt'>,
  localMin?: number,
): PlanRow[] {
  const pastMidnight = localMin !== undefined && localMin < DAWN_MIN;
  return db
    .select()
    .from(plans)
    .where(
      and(
        eq(plans.userId, userId),
        eq(plans.status, 'planned'),
        gte(plans.date, pastMidnight ? shiftIsoDate(entry.date, -1) : entry.date),
        lte(plans.date, entry.date),
        lt(plans.createdAt, entry.createdAt),
      ),
    )
    .orderBy(desc(plans.createdAt))
    .limit(OPEN_PLANS_MAX)
    .all()
    .filter((p) => p.sourceEntryId !== entry.id && p.title !== NAMELESS);
}

/** 기록에 적은 때 → 그때 시작하는 계획 (그날 0시부터 분) */
const DAY_PARTS = [
  { words: /아침|새벽|오전/, from: 0, to: 12 * 60 },
  { words: /점심|낮|오후/, from: 11 * 60, to: 18 * 60 },
  { words: /저녁|밤|퇴근/, from: 17 * 60, to: 24 * 60 },
] as const;

/**
 * 이 기록이 끝낸 계획 — 이름이 기록에 한 일로 적혔고(planName.ts) 때가 어긋나지 않는 열린 계획이 하나뿐일 때 그 계획,
 * 아니면 null. 잇지 못한 계획은 계획 탭이 묻고 사용자가 답한다. localMin은 앱이 보낸 쓴 때(그날 0시부터 분).
 */
export function planDoneBy(
  open: readonly PlanRow[],
  { rawText, date }: Pick<EntryRow, 'rawText' | 'date'>,
  kind: EntryKind,
  localMin?: number,
): PlanRow | null {
  if (isUndoneKind(kind) || open.length === 0) return null;
  const nameDone = planNameMatcher(rawText, deedTextOf(rawText, kind));
  // 때는 안 한 일까지 적힌 원문에서 찾는다. 둘을 적었으면("아침에 러닝했다. 저녁에는 쉬었다") 어느 문장의 때인지 몰라 둘 다 맞아야 한다
  const said = DAY_PARTS.filter((part) => part.words.test(rawText));
  const matches = open.filter(
    (plan) =>
      nameDone(plan.title) &&
      said.every((part) => plan.startMin >= part.from && plan.startMin < part.to) &&
      !(localMin !== undefined && plan.date === date && plan.startMin > localMin + EARLY_MIN),
  );
  return matches.length === 1 ? matches[0] : null;
}

export interface PlanBonus {
  xp: number;
  /** 보너스가 없는 까닭 — changed(바꿔서 했어) · too_soon(넣고 30분 안) · daily_cap(하루 두 번) */
  noBonus?: 'changed' | 'too_soon' | 'daily_cap';
}

/** 이 계획을 이 기록으로 끝내면 받는 보너스 (PLAN_BONUS_RULES) */
export function planBonusFor(
  db: DB,
  userId: string,
  plan: Pick<PlanRow, 'id' | 'createdAt'>,
  entry: Pick<EntryRow, 'id' | 'date' | 'createdAt'>,
  result: 'kept' | 'changed' = 'kept',
): PlanBonus {
  if (result === 'changed') return { xp: 0, noBonus: 'changed' };
  const leadMs = Date.parse(entry.createdAt) - Date.parse(plan.createdAt);
  if (!(leadMs >= PLAN_BONUS_RULES.minLeadMinutes * 60_000)) return { xp: 0, noBonus: 'too_soon' };
  const today = db
    .select({ id: plans.id })
    .from(plans)
    .innerJoin(entries, eq(entries.id, plans.entryId))
    .where(and(eq(plans.userId, userId), gt(plans.bonusXp, 0), eq(entries.date, entry.date), ne(plans.id, plan.id), ne(entries.id, entry.id)))
    .all();
  if (today.length >= PLAN_BONUS_RULES.perDay) return { xp: 0, noBonus: 'daily_cap' };
  return { xp: PLAN_BONUS_RULES.xp };
}

/** 계획을 이 기록으로 닫는다 — 아직 답하지 않은 계획만, 한 번만 (두 기록이 같은 계획을 동시에 잇지 않게). 닫았으면 true */
export function claimPlanForEntry(db: DB, planId: string, entryId: string, bonusXp: number, now = new Date().toISOString()): boolean {
  const res = db
    .update(plans)
    .set({ status: 'kept', entryId, checkedAt: now, bonusXp, updatedAt: now })
    .where(and(eq(plans.id, planId), eq(plans.status, 'planned')))
    .run();
  return res.changes > 0;
}

/**
 * 할 일 기록 → 계획 한 칸 (planFromRecordText). localMin은 앱이 보낸 쓴 때(그날 0시부터 분).
 * 같은 기록이 이미 넣었거나, 같은 날 같은 이름의 열린 계획이 있으면 새로 넣지 않고 그것을 돌려준다.
 */
export function makePlanFromRecord(db: DB, userId: string, entry: Pick<EntryRow, 'id' | 'date' | 'rawText'>, localMin?: number): PlanRow {
  const mine = db.select().from(plans).where(and(eq(plans.userId, userId), eq(plans.sourceEntryId, entry.id))).get();
  if (mine) return mine;
  const draft = planFromRecordText(entry.rawText, entry.date, localMin);
  const same = db
    .select()
    .from(plans)
    .where(and(eq(plans.userId, userId), eq(plans.date, draft.date), eq(plans.status, 'planned'), eq(plans.title, draft.title)))
    .get();
  if (same) return same;
  const now = new Date().toISOString();
  const row: PlanRow = {
    id: crypto.randomUUID(),
    userId,
    ...draft,
    status: 'planned',
    entryId: null,
    questId: null,
    sourceEntryId: entry.id,
    bonusXp: 0,
    checkedAt: null,
    createdAt: now,
    updatedAt: now,
  };
  db.insert(plans).values(row).run();
  return row;
}

/** 할 일 기록이 넣은 계획 → 모험의 plan.made */
export function madeLink(plan: PlanRow): NonNullable<RecordPlanLink['made']> {
  return {
    id: plan.id,
    title: plan.title,
    date: plan.date,
    startMin: plan.startMin,
    endMin: plan.endMin,
    part: (plan.part as NonNullable<RecordPlanLink['made']>['part']) ?? null,
    bonusXp: PLAN_BONUS_RULES.xp,
  };
}

function sourceTitle(db: Tx, plan: PlanRow) {
  if (!plan.sourceEntryId) return;
  const source = db.select({ text: entries.rawText }).from(entries)
    .where(and(eq(entries.id, plan.sourceEntryId), eq(entries.userId, plan.userId))).get();
  if (source) return planTitleOfText(source.text);
}

function retainedPlanTitle(plan: PlanRow, original: string | undefined) {
  return !plan.sourceEntryId || (original !== undefined && original !== plan.title) ? plan.title : NAMELESS;
}

export function doneLinkJson(userId: string, entryId: string, planId: string, bonusXp: number, missing?: 'draft' | { title: string }) {
  const title = sql`(SELECT ${plans.title} FROM ${plans}
    WHERE ${plans.id} = ${planId} AND ${plans.userId} = ${userId} AND ${plans.entryId} = ${entryId})`;
  const retained = missing === 'draft'
    ? sql`CASE WHEN ${adventures.userId} = ${userId} AND ${adventures.entryId} = ${entryId}
        AND json_extract(${adventures.planJson}, '$.done.id') = ${planId}
        THEN json_extract(${adventures.planJson}, '$.done.title') END`
    : missing?.title ?? null;
  return sql<string>`json_object('done', json_object('id', ${planId}, 'title', coalesce(${title}, ${retained}, ${NAMELESS}), 'bonusXp', ${bonusXp}))`;
}

/**
 * 이미 남긴 기록에 계획을 이었을 때(계획 탭 "그대로 했어"가 같은 날 같은 활동 기록을 찾았을 때) 그 기록에 보너스를 더한다.
 * 저장한 기록이면 프로필 경험치에도 바로 더한다 (지우면 xp_gained와 함께 빠진다). 이미 계획을 끝낸 기록이면 더하지 않는다.
 */
export function grantPlanBonusToEntry(db: DB, userId: string, plan: PlanRow, entryId: string, xp: number): boolean {
  if (xp <= 0) return false;
  return db.transaction((tx) => {
    const row = tx
      .select()
      .from(adventures)
      .where(and(eq(adventures.entryId, entryId), eq(adventures.userId, userId)))
      .orderBy(desc(adventures.createdAt))
      .get();
    if (!row) return false;
    const link: RecordPlanLink = row.planJson ? (JSON.parse(row.planJson) as RecordPlanLink) : {};
    if (link.done) return false;
    const now = new Date().toISOString();
    tx.update(adventures)
      .set({
        xpGained: row.xpGained + xp,
        planJson: JSON.stringify({ ...link, done: { id: plan.id, title: plan.title, bonusXp: xp } }),
        updatedAt: now,
      })
      .where(eq(adventures.id, row.id))
      .run();
    if (row.isSaved) applyQuestBonusInTx(tx, userId, { xp, stardust: 0 }, now);
    return true;
  });
}

function syncDoneTitleInTx(tx: Tx, plan: PlanRow, original: string | undefined, now: string) {
  if (!plan.entryId) return;
  const draftTitle = retainedPlanTitle(plan, original);
  const draft = and(eq(adventures.statsPending, true), eq(adventures.isSaved, false));
  const copied = original === undefined ? undefined : eq(sql`json_extract(${adventures.planJson}, '$.done.title')`, original);
  tx.update(adventures)
    .set({
      planJson: sql`json_set(${adventures.planJson}, '$.done.title', CASE WHEN ${draft} THEN ${draftTitle} ELSE ${NAMELESS} END)`,
      updatedAt: now,
    })
    .where(
      and(
        eq(adventures.userId, plan.userId),
        eq(adventures.entryId, plan.entryId),
        eq(sql`json_extract(${adventures.planJson}, '$.done.id')`, plan.id),
        or(draft, copied),
      ),
    )
    .run();
}

export function deletePlan(db: DB, userId: string, planId: string) {
  return db.transaction((tx) => {
    const owned = and(eq(plans.id, planId), eq(plans.userId, userId));
    const plan = tx.select().from(plans).where(owned).get();
    if (!plan) return;
    const original = sourceTitle(tx, plan);
    syncDoneTitleInTx(tx, plan, original, new Date().toISOString());
    tx.delete(plans).where(owned).run();
    return { entryId: plan.entryId, title: retainedPlanTitle(plan, original) };
  });
}

export function forgetRecordPlansInTx(tx: Tx, entry: EntryRow, now: string) {
  const made = tx.select().from(plans).where(and(eq(plans.userId, entry.userId), eq(plans.sourceEntryId, entry.id))).all();
  const isOpen = (p: PlanRow) => p.status === 'planned' || p.status === 'skipped';
  const open = made.filter(isOpen).map((p) => p.id);
  if (open.length > 0) tx.delete(plans).where(inArray(plans.id, open)).run();
  for (const plan of made) {
    if (isOpen(plan)) continue;
    const original = planTitleOfText(entry.rawText);
    const title = retainedPlanTitle(plan, original);
    tx.update(plans).set({ sourceEntryId: null, title, updatedAt: now }).where(eq(plans.id, plan.id)).run();
    syncDoneTitleInTx(tx, plan, original, now);
  }
}
