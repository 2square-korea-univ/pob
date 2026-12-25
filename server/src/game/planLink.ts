import crypto from 'node:crypto';

import { and, asc, desc, eq, gt, gte, inArray, lt, lte, ne, sql } from 'drizzle-orm';

import {
  deedTextOf,
  type EntryKind,
  hobbiesInText,
  isUndoneKind,
  PLAN_BONUS_RULES,
  planActsOfText,
  planFromRecordText,
  type RecordPlanLink,
  shiftIsoDate,
} from '../../../packages/shared/src/index.js';
import type { DB } from '../db/index.js';
import { adventures, entries, plans } from '../db/schema.js';
import type { PlanAnswer } from '../llm/jev/decider.js';
import { PLAN_NONE } from '../llm/jev/questions.js';
import type { OpenPlanOption } from '../llm/provider.js';
import type { PlanRow } from './plans.js';
import { applyQuestBonusInTx } from './rewards.js';

/**
 * 기록과 계획 (docs/GAME_SYSTEM.md 20절, 2026-12-10 오너 답).
 *
 * - 할 일 기록("스쿼시 치러 갑니다")은 그 내용을 계획 하나로 넣는다 (makePlanFromRecord).
 * - 한 일 기록("스쿼시 치고 왔다")이 열린 계획을 끝내면 그 계획을 "그대로 했어"로 닫고 계획 완수 보너스를 더한다.
 *   어떤 계획을 끝냈는지는 능력치 결정기가 같은 요청의 선택 질문으로 답한다 (보기: 열린 계획들 + none).
 *   확신이 낮으면 잇지 않는다. 결정기가 답하지 못했을 때(꺼짐·실패)만 원문 규칙으로 — 취미·활동이 맞는 열린 계획이 하나뿐일 때.
 * - 보너스(PLAN_BONUS_RULES): 계획을 넣고 30분 안에 끝냈다고 쓴 기록은 잇기만 하고 보너스는 없다. 하루 두 번까지.
 *   "바꿔서 했어"는 계획대로 한 것이 아니라 보너스가 없다.
 */

/** 결정기 답을 믿는 확신 — 틀리게 이으면 계획이 사라지고 보너스가 엉뚱하게 붙으니 종류(0.6)보다 높게 */
export const PLAN_LINK_RULE = { minConfidence: 0.7 } as const;

type EntryRow = typeof entries.$inferSelect;

/** 이 기록이 끝낼 수 있는 열린 계획 하나와 결정기 보기 키 */
export interface PlanCandidate {
  key: string;
  plan: PlanRow;
}

function clock(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
}

/**
 * 이 기록이 끝낼 수 있는 열린 계획 — 기록 날짜와 그 앞 이틀의 아직 답하지 않은 계획 중 이 기록보다 먼저 넣은 것.
 * 이 기록이 넣은 계획은 빼고, 가까운 날·이른 시각부터 최대 다섯.
 */
export function openPlanCandidates(db: DB, userId: string, entry: Pick<EntryRow, 'id' | 'date' | 'createdAt'>): PlanCandidate[] {
  const rows = db
    .select()
    .from(plans)
    .where(
      and(
        eq(plans.userId, userId),
        eq(plans.status, 'planned'),
        gte(plans.date, shiftIsoDate(entry.date, -PLAN_BONUS_RULES.lookbackDays)),
        lte(plans.date, entry.date),
        lt(plans.createdAt, entry.createdAt),
      ),
    )
    .orderBy(desc(plans.date), asc(plans.startMin), asc(plans.createdAt))
    .all()
    .filter((p) => p.sourceEntryId !== entry.id)
    .slice(0, PLAN_BONUS_RULES.maxCandidates);
  return rows.map((plan, i) => ({ key: String(i + 1), plan }));
}

/** 결정기 보기 — 계획 이름과 때 ("2026-12-10 16:50") */
export function openPlanOptions(candidates: readonly PlanCandidate[]): OpenPlanOption[] {
  return candidates.map(({ key, plan }) => ({ key, title: plan.title, when: `${plan.date} ${clock(plan.startMin)}` }));
}

export type SettledPlanLink = { plan: PlanRow; by: 'decider' | 'rules' } | { plan: null; by: 'none' };

const NO_LINK: SettledPlanLink = { plan: null, by: 'none' };

/**
 * 원문 규칙으로 고른 계획 — 한 일 마디의 취미가 계획 이름의 취미와 같거나, 이름에 취미가 없는 계획이면 활동 칸이 같을 때.
 * 맞는 계획이 하나뿐일 때만 잇는다 (둘 이상이면 어느 것인지 모르니 잇지 않는다)
 */
export function planByRules(
  candidates: readonly PlanCandidate[],
  rawText: string,
  tags: readonly string[],
  kind: EntryKind,
): PlanRow | null {
  const done = deedTextOf(rawText, kind);
  if (!done.trim()) return null;
  const hobbies = hobbiesInText(rawText, kind);
  const acts = planActsOfText(done, tags.filter((t) => t !== 'plan' && !t.startsWith('plan:')));
  const matches = candidates.filter(({ plan }) => {
    const named = hobbiesInText(plan.title);
    if (named.length > 0) return named.some((h) => hobbies.includes(h));
    return plan.act !== 'other' && acts.includes(plan.act as (typeof acts)[number]);
  });
  return matches.length === 1 ? matches[0].plan : null;
}

/**
 * 이 기록이 끝낸 계획. 한 일이 있는 기록(done·mixed)만 계획을 끝낸다.
 * 결정기 답이 있으면 그것만 본다 — 확신 0.7 이상이고 none이 아닐 때 그 계획, 아니면 잇지 않는다.
 * 결정기가 답하지 못했으면(꺼짐·실패·묻지 않음) 원문 규칙.
 */
export function settlePlanLink(
  answer: PlanAnswer | null | undefined,
  candidates: readonly PlanCandidate[],
  rawText: string,
  tags: readonly string[],
  kind: EntryKind,
): SettledPlanLink {
  if (isUndoneKind(kind) || candidates.length === 0) return NO_LINK;
  if (answer) {
    if (answer.confidence < PLAN_LINK_RULE.minConfidence || answer.value === PLAN_NONE) return NO_LINK;
    const found = candidates.find((c) => c.key === answer.value);
    return found ? { plan: found.plan, by: 'decider' } : NO_LINK;
  }
  const plan = planByRules(candidates, rawText, tags, kind);
  return plan ? { plan, by: 'rules' } : NO_LINK;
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

/**
 * 기록을 지울 때 (game/recordDelete.ts): 이 기록이 넣은 계획 중 아직 끝내지 않은 것(계획됨·못 했어)은 지우고, 끝낸 것은
 * 출처와 원문에서 나온 이름을 비워 남긴다("계획") — 그 계획을 끝낸 다른 기록이 베껴 둔 이름도. 이 기록으로 끝낸 계획은 recordDelete가 답하기 전으로 돌리며 보너스도 0으로 한다.
 */
export function forgetRecordPlansInTx(tx: Parameters<Parameters<DB['transaction']>[0]>[0], userId: string, entryId: string, now: string) {
  const made = tx.select().from(plans).where(and(eq(plans.userId, userId), eq(plans.sourceEntryId, entryId))).all();
  const isOpen = (p: PlanRow) => p.status === 'planned' || p.status === 'skipped';
  const open = made.filter(isOpen).map((p) => p.id);
  const ended = made.filter((p) => !isOpen(p)).map((p) => p.id);
  if (open.length > 0) tx.delete(plans).where(inArray(plans.id, open)).run();
  if (ended.length > 0) {
    tx.update(plans).set({ sourceEntryId: null, title: '계획', updatedAt: now }).where(inArray(plans.id, ended)).run();
    tx.update(adventures)
      .set({ planJson: sql`json_set(${adventures.planJson}, '$.done.title', '계획')`, updatedAt: now })
      .where(and(eq(adventures.userId, userId), inArray(sql`json_extract(${adventures.planJson}, '$.done.id')`, ended)))
      .run();
  }
}
