import { and, desc, eq, gte, notLike } from 'drizzle-orm';
import crypto from 'node:crypto';

import type {
  HobbyId,
  Quest,
  QuestBoard,
  QuestKind,
  QuestSignal,
  QuestSlot,
  QuestTouch,
  StatKey,
  ThemeId,
} from '../../../packages/shared/src/index.js';
import {
  hobbyOf,
  isHobbyId,
  isQuestSlot,
  isTutorialComplete,
  parseTutorial,
  QUEST_BONUS,
  questBonusOf,
  QUEST_KINDS,
  QUEST_RULES,
  QUEST_SLOT_DEFS,
  QUEST_SLOTS,
  questMatches,
  questSignalsOf,
  shiftIsoDate,
  skillBook,
  STARTER_RECORD_TAG,
} from '../../../packages/shared/src/index.js';
import type { DB } from '../db/index.js';
import { adventures, entries, profiles, quests } from '../db/schema.js';
import { applyQuestBonusInTx } from './rewards.js';
import { storedThemeId } from './serialize.js';
import { loadSkillRecords } from './skills.js';
import { questTouchesFromJson } from './store.js';

/**
 * 퀘스트의 서버 쪽 (docs/GAME_SYSTEM.md 19절, 공용 칸·신호는 packages/shared/src/quests.ts).
 * - 판 채우기(ensureBoard): 기간 지남 정리 → 빈 자리에 기록을 보고 고른 퀘스트. 여러 번 불러도 같다.
 * - 달성(progressQuests): 기록을 받을 때 그 기록의 신호로 진행 중 퀘스트를 센다. 같은 기록을 다시 세지 않는다.
 * 퀘스트 행에는 원문이 없다 — 기록의 신호만 읽고 버린다.
 */

type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];
type QuestRow = typeof quests.$inferSelect;
type QuestStatus = 'active' | 'completed' | 'expired' | 'swapped' | 'hidden';

interface CountedRecord {
  adventureId: string;
  date: string;
}

/** 기록 한 건 (판 고르기 재료) — 원문은 신호로 바꾼 뒤 버린다 */
export interface QuestHistoryRecord {
  date: string;
  signals: readonly QuestSignal[];
}

// ── 고르기 (순수) ─────────────────────────────────────────────

export interface PickInput {
  today: string;
  /** 내 기록 (예시 기록 제외), 최근 widenWindowDays 일 */
  history: readonly QuestHistoryRecord[];
  /** 판 자리를 차지한 퀘스트 (진행 중 + 오늘 달성 + 오늘 숨김) */
  occupied: readonly { slot: QuestSlot; kind: QuestKind }[];
  /** 몇 자리 채울지 */
  open: number;
  /** 사용자가 물린 칸 (최근에 숨김·바꿈) — 다른 후보가 하나도 없을 때만 다시 준다 */
  cooling: ReadonlySet<QuestSlot>;
  /** 쉬는 칸 (최근에 달성·기간 지남) — 결을 섞을 다른 길이 없으면 다시 줄 수 있다 */
  rested?: ReadonlySet<QuestSlot>;
  /** 같은 날 같은 사람에게 같은 판이 나오게 (사용자 id + 날짜) */
  seed: string;
  /** 다른 걸로: 이 결을 먼저 */
  kind?: QuestKind;
  /** 내 숙련도 — 넓히기는 레벨이 높은 취미에서 먼저 잇는다 (GAME_SYSTEM 21절) */
  skills?: readonly QuestSkillBasis[];
}

export interface QuestPick {
  slot: QuestSlot;
  basis: QuestSignal | null;
  /** 넓히기를 그 사람의 숙련도에서 골랐으면 그 취미 */
  skill?: HobbyId;
}

/** 넓히기 바탕이 되는 숙련도 — 넓히기 퀘스트와 이어지는 취미(신호가 있는 것)만 */
export interface QuestSkillBasis {
  hobbyId: HobbyId;
  signal: QuestSignal;
  level: number;
  /** 넓히기 창(widenWindowDays) 안에서 자란 날 수 */
  days: number;
}

/** 결마다 판에 하나씩 — 기록이 많은 사람과 적은 사람 */
const PLAN_STEADY: readonly QuestKind[] = ['continue', 'care', 'widen'];
const PLAN_FEW: readonly QuestKind[] = ['easy', 'care', 'easy'];

/** 계획 밖의 결을 볼 차례 (점수가 같을 때) */
const FILL_ORDER: readonly QuestKind[] = ['continue', 'widen', 'care', 'easy'];

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** seed로 정해지는 섞기 (같은 seed면 같은 차례) */
function seeded<T extends string>(items: readonly T[], seed: string): T[] {
  return [...items].sort((a, b) => hash(`${seed}:${a}`) - hash(`${seed}:${b}`));
}

/** 창(오늘 포함 window일) 안에서 이 신호가 있는 기록을 한 날 수 */
function daysWith(history: readonly QuestHistoryRecord[], today: string, window: number, signal?: QuestSignal) {
  const from = shiftIsoDate(today, -(window - 1));
  const days = new Set(
    history.filter((r) => r.date >= from && r.date <= today && (!signal || r.signals.includes(signal))).map((r) => r.date),
  );
  return days.size;
}

/** 바탕 신호를 여러 날 한 차례로 (min날 이상만). 같으면 seed 차례 */
function basesByDays(
  history: readonly QuestHistoryRecord[],
  today: string,
  window: number,
  min: number,
  bases: readonly QuestSignal[],
  seed: string,
): QuestSignal[] {
  const counts = new Map(bases.map((b) => [b, daysWith(history, today, window, b)] as const));
  return seeded(bases, seed)
    .filter((b) => (counts.get(b) ?? 0) >= min)
    .sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0));
}

const slotsOfKind = (kind: QuestKind) => QUEST_SLOTS.filter((s) => QUEST_SLOT_DEFS[s].kind === kind);
const CONTINUE_BASES: readonly QuestSignal[] = ['move', 'study', 'friend', 'cafe', 'tidy'];
const WIDEN_BASES: readonly QuestSignal[] = ['move', 'study', 'cafe', 'meal', 'friend', 'tidy'];

/** 같은 기록 하나로 둘 다 끝나는 퀘스트를 한 판에 두지 않는다 (필요 신호와 목표 수가 같으면) */
const sameNeeds = (a: QuestSlot, b: QuestSlot) => {
  const x = QUEST_SLOT_DEFS[a];
  const y = QUEST_SLOT_DEFS[b];
  return x.target === y.target && x.needs.length === y.needs.length && x.needs.every((s) => y.needs.includes(s));
};

/** 결 하나의 후보 (좋은 차례). 바탕이 있는 결은 그 사람 기록에서 나온 것만 */
function candidates(kind: QuestKind, input: PickInput): QuestPick[] {
  const { history, today, seed } = input;
  switch (kind) {
    case 'easy':
      return slotsOfKind('easy').map((slot) => ({ slot, basis: null }));
    case 'continue':
      return basesByDays(history, today, QUEST_RULES.continueWindowDays, 1, CONTINUE_BASES, seed).flatMap((basis) =>
        slotsOfKind('continue')
          .filter((slot) => QUEST_SLOT_DEFS[slot].bases?.includes(basis))
          .map((slot) => ({ slot, basis })),
      );
    case 'widen': {
      // 숙련도에서 먼저 (레벨 높은 취미부터, 창 안에서 widenMinDays일 넘게 자란 것), 그다음 기록 신호에서.
      // 같은 신호는 숙련도 쪽 하나만 — 까닭 한 줄이 그 취미를 말한다
      const fromSkills = [...(input.skills ?? [])]
        .filter((s) => s.days >= QUEST_RULES.widenMinDays && WIDEN_BASES.includes(s.signal))
        .sort((a, b) => b.level - a.level || b.days - a.days)
        .map((s) => ({ basis: s.signal, skill: s.hobbyId as HobbyId | undefined }));
      const fromRecords = basesByDays(
        history,
        today,
        QUEST_RULES.widenWindowDays,
        QUEST_RULES.widenMinDays,
        WIDEN_BASES,
        seed,
      ).map((basis) => ({ basis, skill: undefined }));
      const bases = [...fromSkills, ...fromRecords].filter((b, i, all) => all.findIndex((x) => x.basis === b.basis) === i);
      return bases.flatMap(({ basis, skill }) =>
        slotsOfKind('widen')
          .filter((slot) => QUEST_SLOT_DEFS[slot].bases?.includes(basis))
          .map((slot) => ({ slot, basis, ...(skill ? { skill } : {}) })),
      );
    }
    case 'care': {
      const recordDays = daysWith(history, today, QUEST_RULES.workWindowDays);
      const workDays = daysWith(history, today, QUEST_RULES.workWindowDays, 'work');
      const busy = workDays >= QUEST_RULES.workMinDays && workDays * 2 > recordDays;
      const order = seeded(slotsOfKind('care'), `${seed}:care`);
      // 업무가 몰렸으면 푹 쉬기를 먼저 (몰렸다는 말은 화면에 쓰지 않는다)
      const first: QuestSlot[] = busy ? ['rest-well'] : [];
      return [...first, ...order.filter((s) => !first.includes(s))].map((slot) => ({ slot, basis: null }));
    }
  }
}

interface Candidate extends QuestPick {
  kind: QuestKind;
  /** 그 결 후보 안의 차례 (작을수록 좋다 — 바탕이 짙은 것, seed 차례, 업무가 몰렸으면 푹 쉬기 먼저) */
  rank: number;
  /** 사용자가 물린 칸 */
  cooled: boolean;
  /** 쉬는 칸 */
  resting: boolean;
}

/** 판 고르기의 점수 — 앞의 것부터 견준다 (클수록 좋다) */
function scoreOf(picks: readonly Candidate[], boardKinds: readonly QuestKind[], wanted: readonly QuestKind[]): number[] {
  const kinds = [...boardKinds, ...picks.map((p) => p.kind)];
  const left = [...wanted];
  let planned = 0;
  for (const p of picks) {
    const at = left.indexOf(p.kind);
    if (at >= 0) {
      left.splice(at, 1);
      planned += 1;
    }
  }
  return [
    -picks.filter((p) => p.cooled).length,
    new Set(kinds).size,
    -picks.filter((p) => p.resting).length,
    planned,
    -picks.reduce((sum, p) => sum + p.rank, 0),
  ];
}

function better(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i];
  return false;
}

/** items에서 n개 고르는 모든 묶음 (판은 세 칸이라 작다) */
function* combinations<T>(items: readonly T[], n: number, from = 0): Generator<T[]> {
  if (n === 0) {
    yield [];
    return;
  }
  for (let i = from; i <= items.length - n; i++) {
    for (const rest of combinations(items, n - 1, i + 1)) yield [items[i], ...rest];
  }
}

/**
 * 빈 자리를 채울 퀘스트를 고른다. 판의 결(이어 가기·돌보기·넓히기·첫걸음)은 되도록 겹치지 않게 —
 * 빈 자리 수만큼 후보를 고르는 모든 묶음을 견주어 가장 좋은 것을 준다 (후보는 스무 개 안팎이라 다 본다). 견주는 차례:
 *  1. 빈 자리를 다 채운다
 *  2. 물린 칸(최근 숨김·바꿈)은 쓰지 않는다 — 다른 후보로 못 채울 때만
 *  3. 판의 결이 많이 다르다
 *  4. 쉬는 칸(최근 달성·기간 지남)은 적게 — 결을 섞으려면 다시 줄 수 있다
 *  5. 계획한 결(기록이 많으면 이어 가기·돌보기·넓히기, 적으면 첫걸음·돌보기·첫걸음, 다른 걸로면 그 결 먼저)에 가깝다
 *  6. 결마다 좋은 후보 (바탕이 짙은 것, 업무가 몰렸으면 푹 쉬기)
 * 그래서 결이 겹치는 것은 판에 없는 결의 후보가 없거나 물린 칸뿐일 때다 — 기록이 적어 이어 가기·넓히기의 바탕이
 * 없거나, 사용자가 그 결을 물렸을 때. 같은 기록 하나로 둘이 함께 끝나는 짝(sameNeeds)은 한 판에 두지 않는다.
 */
export function pickQuests(input: PickInput): QuestPick[] {
  const few = daysWith(input.history, input.today, QUEST_RULES.fewWindowDays) < QUEST_RULES.fewBelowDays;
  const plan = [...(few ? PLAN_FEW : PLAN_STEADY)];
  for (const { kind } of input.occupied) {
    const at = plan.indexOf(kind);
    if (at >= 0) plan.splice(at, 1);
  }
  const wanted = input.kind ? [input.kind, ...plan.filter((k) => k !== input.kind)] : plan;
  const rested = input.rested ?? new Set<QuestSlot>();
  const board = input.occupied.map((q) => q.slot);

  const pool: Candidate[] = [];
  for (const kind of [...new Set<QuestKind>([...wanted, ...FILL_ORDER])]) {
    candidates(kind, input).forEach((c, rank) => {
      if (pool.some((p) => p.slot === c.slot)) return; // 바탕이 둘인 칸은 짙은 쪽 하나만
      if (board.includes(c.slot) || board.some((b) => sameNeeds(b, c.slot))) return;
      pool.push({ ...c, kind, rank, cooled: input.cooling.has(c.slot), resting: rested.has(c.slot) });
    });
  }
  const boardKinds = input.occupied.map((q) => q.kind);
  for (let n = Math.min(input.open, pool.length); n > 0; n--) {
    let best: { picks: Candidate[]; score: number[] } | null = null;
    for (const picks of combinations(pool, n)) {
      if (picks.some((a, i) => picks.some((b, j) => i < j && sameNeeds(a.slot, b.slot)))) continue;
      const score = scoreOf(picks, boardKinds, wanted);
      if (!best || better(score, best.score)) best = { picks, score };
    }
    if (best) {
      // 계획한 결 차례로 늘어놓는다 (판의 차례는 판이 다시 정한다)
      const order = [...wanted, ...FILL_ORDER];
      return [...best.picks]
        .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.rank - b.rank)
        .map(({ slot, basis, skill }) => ({ slot, basis, ...(skill ? { skill } : {}) }));
    }
  }
  return [];
}

/** 시험용: 결 하나의 후보 (판 고르기 점수의 1~6 차례를 시험에서 다시 셀 때) */
export const kindCandidates = (kind: QuestKind, input: PickInput): QuestPick[] => candidates(kind, input);

// ── 판 (DB) ──────────────────────────────────────────────────

const KIND_ORDER: readonly QuestKind[] = ['easy', 'continue', 'care', 'widen'];

function parseCounted(json: string): CountedRecord[] {
  try {
    const list = JSON.parse(json) as unknown;
    return Array.isArray(list)
      ? list.filter((c): c is CountedRecord => typeof c?.adventureId === 'string' && typeof c?.date === 'string')
      : [];
  } catch {
    return [];
  }
}

function isQuestKind(value: string): value is QuestKind {
  return (QUEST_KINDS as readonly string[]).includes(value);
}

function rowToQuest(row: QuestRow): Quest | null {
  if (!isQuestSlot(row.slot) || !isQuestKind(row.kind)) return null;
  if (row.status !== 'active' && row.status !== 'completed') return null;
  const basis = row.basis as QuestSignal | null;
  return {
    id: row.id,
    slot: row.slot,
    kind: row.kind,
    themeId: storedThemeId(row.themeId),
    status: row.status,
    progress: Math.min(row.target, parseCounted(row.progressJson).length),
    target: row.target,
    basis,
    basisSkill: isHobbyId(row.basisSkill) ? row.basisSkill : null,
    bonus: { xp: row.bonusXp, stardust: row.bonusStardust },
    issuedOn: row.issuedOn,
    endsOn: row.endsOn,
    completedAt: row.completedAt,
  };
}

/** 판 자리를 차지하는가: 진행 중, 오늘 달성, 오늘 숨김 (오늘 숨긴 자리는 내일 채운다) */
function occupies(row: QuestRow, today: string) {
  if (row.status === 'active') return true;
  return (row.status === 'completed' || row.status === 'hidden') && row.closedOn === today;
}

/** 판에 보이는가: 진행 중, 오늘 달성 */
function visible(row: QuestRow, today: string) {
  return row.status === 'active' || (row.status === 'completed' && row.closedOn === today);
}

/** 내 기록 (예시 기록 제외)의 신호 — 최근 widenWindowDays 일 */
function loadHistory(tx: Tx, userId: string, today: string): QuestHistoryRecord[] {
  const from = shiftIsoDate(today, -(QUEST_RULES.widenWindowDays - 1));
  const rows = tx
    .select({
      date: entries.date,
      rawText: entries.rawText,
      moodTagsJson: entries.moodTagsJson,
      activityTagsJson: entries.activityTagsJson,
      statDeltasJson: adventures.statDeltasJson,
    })
    .from(adventures)
    .innerJoin(entries, eq(entries.id, adventures.entryId))
    .where(
      and(
        eq(adventures.userId, userId),
        gte(entries.date, from),
        notLike(entries.activityTagsJson, `%${JSON.stringify(STARTER_RECORD_TAG)}%`),
      ),
    )
    .orderBy(desc(entries.date))
    .all();
  return rows.map((r) => ({
    date: r.date,
    signals: questSignalsOf({
      rawText: r.rawText,
      tags: [...(JSON.parse(r.moodTagsJson) as string[]), ...(JSON.parse(r.activityTagsJson) as string[])],
      statDeltas: JSON.parse(r.statDeltasJson) as { key: StatKey; delta: number }[],
    }),
  }));
}

/** 넓히기 바탕이 되는 내 숙련도 — 넓히기 창 안에서 자란 날 수와 지금 레벨 */
function loadSkillBases(tx: Tx, userId: string, today: string): QuestSkillBasis[] {
  const records = loadSkillRecords(tx, userId);
  const from = shiftIsoDate(today, -(QUEST_RULES.widenWindowDays - 1));
  return skillBook(records, today).flatMap((skill) => {
    const signal = hobbyOf(skill.hobbyId).signal;
    if (!signal) return [];
    const days = new Set(
      records
        .filter((r) => r.date >= from && r.date <= today && r.skillGains?.some((g) => g.hobbyId === skill.hobbyId))
        .map((r) => r.date),
    ).size;
    return [{ hobbyId: skill.hobbyId, signal, level: skill.level, days }];
  });
}

function insertQuest(tx: Tx, userId: string, pick: QuestPick, themeId: ThemeId, today: string, now: string) {
  const def = QUEST_SLOT_DEFS[pick.slot];
  tx.insert(quests)
    .values({
      id: crypto.randomUUID(),
      userId,
      slot: pick.slot,
      kind: def.kind,
      themeId,
      status: 'active',
      target: def.target,
      progressJson: '[]',
      basis: pick.basis,
      basisSkill: pick.skill ?? null,
      bonusXp: QUEST_BONUS.xp,
      bonusStardust: QUEST_BONUS.stardust,
      issuedOn: today,
      endsOn: shiftIsoDate(today, QUEST_RULES.days - 1),
      createdAt: now,
      updatedAt: now,
    })
    .run();
}

function closeQuest(tx: Tx, id: string, status: QuestStatus, today: string, now: string) {
  tx.update(quests).set({ status, closedOn: today, updatedAt: now }).where(eq(quests.id, id)).run();
}

/**
 * 판을 채워 돌려준다 (GET /me/quests). 기간이 지난 것은 조용히 정리하고, 빈 자리는 기록을 보고 고른다.
 * 튜토리얼 전이면 빈 판. 여러 번 불러도 같은 판이다.
 */
export function ensureBoard(
  db: DB,
  userId: string,
  today: string,
  now = new Date().toISOString(),
  pickFor?: Pick<PickInput, 'kind'>,
): QuestBoard | null {
  return db.transaction((tx) => fillBoard(tx, userId, today, now, pickFor));
}

function fillBoard(tx: Tx, userId: string, today: string, now: string, pickFor?: Pick<PickInput, 'kind'>) {
  const profile = tx
    .select({ themeId: profiles.themeId, tutorialJson: profiles.tutorialJson })
    .from(profiles)
    .where(eq(profiles.userId, userId))
    .get();
  if (!profile) return null;
  if (!isTutorialComplete(parseTutorial(JSON.parse(profile.tutorialJson)))) {
    return { quests: [], swapAvailable: false, locked: 'tutorial' as const, today };
  }

  let rows = tx.select().from(quests).where(eq(quests.userId, userId)).all();
  for (const row of rows) {
    if (row.status === 'active' && row.endsOn < today) closeQuest(tx, row.id, 'expired', today, now);
  }
  rows = tx.select().from(quests).where(eq(quests.userId, userId)).all();

  const occupied = rows.filter((r) => occupies(r, today) && isQuestSlot(r.slot) && isQuestKind(r.kind));
  const open = QUEST_RULES.boardSize - occupied.length;
  if (open > 0) {
    const coolFrom = (days: number) => shiftIsoDate(today, -(days - 1));
    const slotsWhere = (keep: (r: QuestRow) => boolean) =>
      new Set(rows.filter(keep).flatMap((r) => (isQuestSlot(r.slot) ? [r.slot] : [])));
    // 사용자가 물린 칸 (숨김·바꿈)
    const cooling = slotsWhere(
      (r) => (r.status === 'hidden' || r.status === 'swapped') && (r.closedOn ?? '') >= coolFrom(QUEST_RULES.cooldownDays),
    );
    // 쉬는 칸 (달성은 이틀, 기간 지남은 14일)
    const rested = slotsWhere((r) =>
      r.status === 'completed'
        ? (r.closedOn ?? '') >= coolFrom(QUEST_RULES.completedCooldownDays)
        : r.status === 'expired' && (r.closedOn ?? '') >= coolFrom(QUEST_RULES.cooldownDays),
    );
    const picks = pickQuests({
      today,
      history: loadHistory(tx, userId, today),
      occupied: occupied.map((r) => ({ slot: r.slot as QuestSlot, kind: r.kind as QuestKind })),
      open,
      cooling,
      rested,
      seed: `${userId}:${today}`,
      kind: pickFor?.kind,
      skills: loadSkillBases(tx, userId, today),
    });
    const themeId = storedThemeId(profile.themeId);
    for (const pick of picks) insertQuest(tx, userId, pick, themeId, today, now);
    rows = tx.select().from(quests).where(eq(quests.userId, userId)).all();
  }

  const board = rows
    .filter((r) => visible(r, today))
    .sort((a, b) => {
      const k = KIND_ORDER.indexOf(a.kind as QuestKind) - KIND_ORDER.indexOf(b.kind as QuestKind);
      return k !== 0 ? k : a.createdAt.localeCompare(b.createdAt);
    })
    .flatMap((r) => {
      const quest = rowToQuest(r);
      return quest ? [quest] : [];
    });
  const swapped = rows.some((r) => r.status === 'swapped' && r.closedOn === today);
  return { quests: board, swapAvailable: !swapped, locked: null, today };
}

export type QuestActionError = 'not_found' | 'not_active' | 'swap_used' | 'locked' | 'not_hidden';

/** 그 사람의 진행 중 퀘스트 하나 (없으면 오류) */
function activeQuest(tx: Tx, userId: string, questId: string): QuestRow | QuestActionError {
  const row = tx.select().from(quests).where(eq(quests.id, questId)).get();
  if (!row || row.userId !== userId) return 'not_found';
  if (row.status !== 'active') return 'not_active';
  return row;
}

/**
 * 다른 걸로 (POST /me/quests/:id/swap) — 하루에 한 번, 퀘스트 셋을 통틀어. 같은 결의 다른 퀘스트가 바로 온다.
 * 바꾼 칸은 14일 동안 다시 주지 않는다.
 */
export function swapQuest(
  db: DB,
  userId: string,
  questId: string,
  today: string,
  now = new Date().toISOString(),
): QuestBoard | QuestActionError {
  return db.transaction((tx) => {
    const board = fillBoard(tx, userId, today, now);
    if (!board) return 'not_found';
    if (board.locked) return 'locked';
    const row = activeQuest(tx, userId, questId);
    if (typeof row === 'string') return row;
    if (!board.swapAvailable) return 'swap_used';
    closeQuest(tx, row.id, 'swapped', today, now);
    return fillBoard(tx, userId, today, now, { kind: row.kind as QuestKind }) ?? 'not_found';
  });
}

/** 숨기기 (POST /me/quests/:id/hide) — 언제든. 그 자리는 오늘은 비워 두고 내일 새 것이 온다 */
export function hideQuest(
  db: DB,
  userId: string,
  questId: string,
  today: string,
  now = new Date().toISOString(),
): QuestBoard | QuestActionError {
  return db.transaction((tx) => {
    const board = fillBoard(tx, userId, today, now);
    if (!board) return 'not_found';
    if (board.locked) return 'locked';
    const row = activeQuest(tx, userId, questId);
    if (typeof row === 'string') return row;
    closeQuest(tx, row.id, 'hidden', today, now);
    return fillBoard(tx, userId, today, now) ?? 'not_found';
  });
}

/**
 * 숨기기 되돌리기 (POST /me/quests/:id/unhide) — 내려 둔 뒤 몇 초 뜨는 "되돌리기" 알림이 부른다 (2026-12-10 오너 결정).
 * 오늘 숨긴 것만, 기간 안이고 그 칸을 다른 퀘스트가 차지하지 않았을 때 진행 중으로 되돌린다. 숨긴 흔적(closedOn)을 지우므로
 * 그 칸은 물린 칸(14일)으로 세지 않고, 숨긴 동안 비워 둔 자리도 그대로 돌아온다 — 숨긴 적 없는 판과 같다.
 * 숨긴 동안 저장한 기록은 세지 않는다(달성은 기록을 받을 때 정한다). 보상은 바뀌지 않는다.
 */
export function unhideQuest(
  db: DB,
  userId: string,
  questId: string,
  today: string,
  now = new Date().toISOString(),
): QuestBoard | QuestActionError {
  return db.transaction((tx) => {
    const board = fillBoard(tx, userId, today, now);
    if (!board) return 'not_found';
    if (board.locked) return 'locked';
    const row = tx.select().from(quests).where(eq(quests.id, questId)).get();
    if (!row || row.userId !== userId) return 'not_found';
    if (row.status !== 'hidden' || row.closedOn !== today || row.endsOn < today) return 'not_hidden';
    if (board.quests.some((q) => q.slot === row.slot)) return 'not_hidden';
    tx.update(quests).set({ status: 'active', closedOn: null, updatedAt: now }).where(eq(quests.id, row.id)).run();
    return fillBoard(tx, userId, today, now) ?? 'not_found';
  });
}

// ── 달성 ─────────────────────────────────────────────────────

export interface QuestRecord {
  adventureId: string;
  /** 기록한 날 (yyyy-mm-dd) — 하루에 한 번까지 센다 */
  date: string;
  signals: readonly QuestSignal[];
  /** 계획대로 했다고 답한 퀘스트 (기록 꼬리표 quest:<id>) — 신호와 상관없이 맞는 기록으로 센다 */
  planned?: readonly string[];
  /** 이 퀘스트만 센다 (계획 답을 이미 있는 기록에 이을 때) */
  only?: string;
}


/**
 * 기록 하나로 진행 중 퀘스트를 센다 (기록 생성, 능력치가 뒤이어 온 때). 이 기록이 움직인 퀘스트를 adventures.quests_json에
 * 적고 돌려준다. 같은 기록을 다시 세지 않고, 같은 날 이미 센 퀘스트는 더 세지 않는다. 달성은 더해지기만 한다.
 * 기간이 지난 퀘스트는 세지 않는다 (다음 판 채우기가 정리한다).
 */
export function progressQuests(db: DB, userId: string, record: QuestRecord, today: string, now = new Date().toISOString()) {
  return db.transaction((tx) => progressInTx(tx, userId, record, today, now));
}

function progressInTx(tx: Tx, userId: string, record: QuestRecord, today: string, now: string): QuestTouch[] {
  const adventure = tx
    .select({ questsJson: adventures.questsJson })
    .from(adventures)
    .where(eq(adventures.id, record.adventureId))
    .get();
  if (!adventure) return [];
  const touches = questTouchesFromJson(adventure.questsJson);
  const active = tx
    .select()
    .from(quests)
    .where(and(eq(quests.userId, userId), eq(quests.status, 'active')))
    .all();
  let changed = false;
  for (const row of active) {
    if (!isQuestSlot(row.slot) || row.endsOn < today || row.issuedOn > record.date) continue;
    if (record.only && row.id !== record.only) continue;
    if (!record.planned?.includes(row.id) && !questMatches(row.slot, record.signals)) continue;
    const counted = parseCounted(row.progressJson);
    if (counted.some((c) => c.adventureId === record.adventureId || c.date === record.date)) continue;
    const next = [...counted, { adventureId: record.adventureId, date: record.date }];
    const completed = next.length >= row.target;
    tx.update(quests)
      .set({
        progressJson: JSON.stringify(next),
        ...(completed ? { status: 'completed', completedAt: now, closedOn: today } : {}),
        updatedAt: now,
      })
      .where(eq(quests.id, row.id))
      .run();
    touches.push({
      questId: row.id,
      slot: row.slot,
      themeId: storedThemeId(row.themeId),
      progress: next.length,
      target: row.target,
      completed,
      bonus: completed ? { xp: row.bonusXp, stardust: row.bonusStardust } : { xp: 0, stardust: 0 },
    });
    changed = true;
  }
  if (changed) {
    tx.update(adventures).set({ questsJson: JSON.stringify(touches) }).where(eq(adventures.id, record.adventureId)).run();
  }
  return touches;
}

/**
 * 퀘스트를 넣은 계획을 "그대로 했어"로 답했는데 같은 날 같은 활동 기록이 이미 있어 그 기록에 이었을 때 (새 기록 없음).
 * 그 퀘스트 하나만 이어 붙인 기록으로 센다. 그 기록을 이미 저장했으면(보상이 나간 뒤) 달성 보너스를 지금 넣는다 —
 * 아직이면 저장 때 기록 보상과 함께 들어간다. 어느 쪽이든 한 번이다 (퀘스트는 active에서 한 번만 달성된다).
 */
export function progressPlannedQuest(
  db: DB,
  userId: string,
  link: { questId: string; entryId: string; date: string },
  today: string,
  now = new Date().toISOString(),
): QuestTouch[] {
  return db.transaction((tx) => {
    const adventure = tx
      .select({ id: adventures.id, isSaved: adventures.isSaved })
      .from(adventures)
      .where(and(eq(adventures.entryId, link.entryId), eq(adventures.userId, userId)))
      .get();
    if (!adventure) return [];
    const touches = progressInTx(
      tx,
      userId,
      { adventureId: adventure.id, date: link.date, signals: [], planned: [link.questId], only: link.questId },
      today,
      now,
    ).filter((t) => t.questId === link.questId);
    if (adventure.isSaved) {
      const bonus = questBonusOf(touches);
      if (bonus.xp > 0 || bonus.stardust > 0) applyQuestBonusInTx(tx, userId, bonus, now);
    }
    return touches;
  });
}

// ── 기록 지우기 ───────────────────────────────────────────────

/**
 * 지운 기록을 퀘스트 진행에서 뺀다 (docs/GAME_SYSTEM.md 22절). 그 기록이 센 칸을 지우고, 그 기록이 끝낸 의뢰는 끝나지
 * 않은 것으로 돌린다 — 보수는 그 기록의 보상과 함께 revokeRewardsInTx가 뺀다. 판에 자리가 있고 기간이 남았으면 다시
 * 진행 중, 아니면(그새 새 의뢰가 자리를 채웠거나 기간이 지남) 기간 지남으로 닫는다 — 판이 넷이 되지 않게.
 * 다른 기록이 끝낸 의뢰는 끝난 채로 둔다: 그 보수는 그 기록의 것이다 (기록마다 받은 것은 그 기록에 묶여 있다).
 */
export function revokeQuestsInTx(tx: Tx, userId: string, adventureId: string, today: string, now: string) {
  const adventure = tx
    .select({ questsJson: adventures.questsJson })
    .from(adventures)
    .where(eq(adventures.id, adventureId))
    .get();
  const finished = new Set(
    questTouchesFromJson(adventure?.questsJson ?? '[]')
      .filter((t) => t.completed)
      .map((t) => t.questId),
  );
  const rows = tx.select().from(quests).where(eq(quests.userId, userId)).all();
  for (const row of rows) {
    const counted = parseCounted(row.progressJson);
    if (!counted.some((c) => c.adventureId === adventureId)) continue;
    const progressJson = JSON.stringify(counted.filter((c) => c.adventureId !== adventureId));
    if (row.status !== 'completed' || !finished.has(row.id)) {
      tx.update(quests).set({ progressJson, updatedAt: now }).where(eq(quests.id, row.id)).run();
      continue;
    }
    const seated = rows.filter((r) => r.id !== row.id && occupies(r, today)).length;
    const reopen = row.endsOn >= today && seated < QUEST_RULES.boardSize;
    tx.update(quests)
      .set({
        progressJson,
        status: reopen ? 'active' : 'expired',
        completedAt: null,
        closedOn: reopen ? null : today,
        updatedAt: now,
      })
      .where(eq(quests.id, row.id))
      .run();
  }
}
