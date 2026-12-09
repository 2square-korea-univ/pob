/**
 * 계획 — 계획 탭의 한 칸 (docs/GAME_SYSTEM.md 20절, 계약은 docs/API_SPEC.md "계획").
 *
 * 서버(저장·"그대로 했어" 기록·같은 활동 찾기)와 앱(시간표·모습 미리보기)이 같은 활동 표와 규칙을 쓴다.
 * 시각은 그날 0시부터 분(기기 시각)이다 — 서버는 사용자 시간대를 모르므로 끝났는지는 앱이 정한다.
 * 계획은 보상이 아니다. 보상은 "그대로 했어·바꿔서 했어"로 남긴 기록에서만 나온다(보통 기록 흐름 그대로).
 */
import { extractActivities, generateAdventureFromEntry } from './adventureEngine';
import type { HeroRecord } from './heroMood';
import { questRecordTag } from './quests';
import type { StatKey } from './types';

/** 계획됨 · 그대로 했어 · 바꿔서 했어 · 못 했어(쉰 시간으로 남는다) */
export const PLAN_STATUSES = ['planned', 'kept', 'changed', 'skipped'] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

/** 묻기 카드에 답할 수 있는 것 */
export const PLAN_CHECK_RESULTS = ['kept', 'changed', 'skipped'] as const;
export type PlanCheckResult = (typeof PLAN_CHECK_RESULTS)[number];

/** 시각 대신 고르는 칸 — 이번 주 저녁 칸은 evening */
export const PLAN_PARTS = ['morning', 'day', 'evening'] as const;
export type PlanPart = (typeof PLAN_PARTS)[number];

/** 칸만 고른 계획의 시각 (끝 시각이 지나면 묻는다) */
export const PLAN_PART_TIMES: Record<PlanPart, { startMin: number; endMin: number }> = {
  morning: { startMin: 7 * 60, endMin: 9 * 60 },
  day: { startMin: 12 * 60, endMin: 14 * 60 },
  evening: { startMin: 19 * 60, endMin: 21 * 60 },
};

export const PLAN_ACT_KEYS = [
  'run',
  'walk',
  'stretch',
  'guitar',
  'cook',
  'meal',
  'study',
  'work',
  'meet',
  'rest',
  'sleep',
  'other',
] as const;
export type PlanActKey = (typeof PLAN_ACT_KEYS)[number];

export function isPlanActKey(value: unknown): value is PlanActKey {
  return typeof value === 'string' && (PLAN_ACT_KEYS as readonly string[]).includes(value);
}

export const PLAN_TITLE_MAX = 40;
export const DAY_MINUTES = 24 * 60;
/** 가장 짧은 계획 */
export const PLAN_MIN_MINUTES = 10;

/** 저장된 계획 한 칸 (GET /me/plans) */
export interface Plan {
  id: string;
  /** 기기 날짜 yyyy-mm-dd */
  date: string;
  /** 그날 0시부터 분 */
  startMin: number;
  endMin: number;
  /** 칸으로 고른 계획이면 그 칸 (이번 주 저녁 칸은 evening) */
  part: PlanPart | null;
  act: PlanActKey;
  /** 짧은 제목 — 보통은 활동 이름, 사용자가 고칠 수 있다 */
  title: string;
  status: PlanStatus;
  /** 그대로 했어·바꿔서 했어로 남긴(또는 이어 붙인) 기록 */
  entryId: string | null;
  /** 퀘스트 시트에서 "계획에 넣기"로 만든 계획이면 그 퀘스트. 퀘스트가 바뀌거나 지나도 계획은 남는다 (표시만 빠진다) */
  questId: string | null;
  checkedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface PlanActRule {
  /**
   * 키워드 엔진 칩 (activityTags) — 계획 제목이 엔진 키워드에 안 걸려도 활동이 잡히게 ("잠"·"일"·"쉬기").
   * 엔진 활동의 chipIds·피로도(fatigueEffect)가 같은 칩을 본다. 'tired'는 쓰지 않는다 — 힘든 하루까지 잡힌다
   */
  chip?: string;
  /** 원문이 이 활동인지 (같은 날 같은 활동 기록 찾기, 시간표 그림) */
  match: RegExp | null;
}

const ACT_RULES: Record<PlanActKey, PlanActRule> = {
  run: { chip: 'workout', match: /러닝|달리기|달렸|뛰었|뛰고|조깅|마라톤|\d+(?:\.\d+)?\s*(?:km|킬로)/i },
  walk: { chip: 'workout', match: /걷기|걸었|산책|걸어서/ },
  stretch: { chip: 'workout', match: /스트레칭|요가|필라테스|폼롤러/ },
  guitar: { match: /통기타|기타 ?(?:연습|치|쳤)|기타를|우쿨렐레|피아노|악기/ },
  cook: { match: /요리|해 ?먹었|만들어 ?먹|베이킹/ },
  meal: { match: /(?:아침|점심|저녁) ?(?:먹|밥|식사)|식사|밥|먹었|먹고|한 끼|야식|브런치/ },
  study: { match: /공부|영어|강의|독서|책 ?읽|과제|시험|스터디/ },
  work: { chip: 'work', match: /야근|업무|일했|근무|마감|회의|잔업/ },
  meet: { chip: 'friend', match: /친구|모임|만났|만나서|동료랑|약속|수다/ },
  rest: { chip: 'rest', match: /쉬었|쉬는|쉬고|휴식|낮잠|소파|뒹굴|집콕/ },
  sleep: { chip: 'sleep', match: /잤|일찍 자|잠들|수면|푹 자|꿀잠/ },
  other: { match: null },
};

/** 원문에서 잡힌 계획 활동 (활동 표 순서). 키워드 엔진 칩도 본다 */
export function planActsOfText(rawText: string, tags: readonly string[] = []): PlanActKey[] {
  const acts = PLAN_ACT_KEYS.filter((key) => ACT_RULES[key].match?.test(rawText));
  const fromTags = tags.flatMap((t) => (t.startsWith(PLAN_ACT_TAG_PREFIX) ? [t.slice(PLAN_ACT_TAG_PREFIX.length)] : []));
  for (const key of fromTags) if (isPlanActKey(key) && !acts.includes(key)) acts.push(key);
  // 엔진이 운동으로 본 기록은 러닝 칸이 없더라도 몸 쓰기로 본다 (헬스·수영·등산)
  if (!acts.some((a) => a === 'run' || a === 'walk' || a === 'stretch')) {
    if (extractActivities(rawText, [...tags]).some((h) => h.id === 'workout')) acts.push('run');
  }
  return acts;
}

/** 계획으로 남긴 기록의 activityTags: 'plan'과 그 활동 ('plan:run'), 엔진 칩 */
export const PLAN_RECORD_TAG = 'plan';
export const PLAN_ACT_TAG_PREFIX = 'plan:';

export function planRecordTags(
  act: PlanActKey,
  result: Exclude<PlanCheckResult, 'skipped'>,
  questId: string | null = null,
): string[] {
  // 바꿔서 한 일은 계획 활동이 아니다 — 원문이 정한다 (퀘스트도 원문이 맞을 때만)
  if (result === 'changed') return [PLAN_RECORD_TAG];
  const chip = ACT_RULES[act].chip;
  // 퀘스트를 넣은 계획을 그대로 했으면 그 퀘스트를 맞는 기록으로 센다
  return [PLAN_RECORD_TAG, `${PLAN_ACT_TAG_PREFIX}${act}`, ...(chip ? [chip] : []), ...(questId ? [questRecordTag(questId)] : [])];
}

/**
 * 이 계획을 "그대로 했어"로 남긴 기록 — 서버(routes/plans.ts)가 남기는 한 줄(planRecordLine)·태그(planRecordTags) 그대로.
 * 계획 미리보기(능력치·모습·피로도)는 모두 이 기록으로 센다 — 미리보기와 실제 기록이 어긋나지 않게 (2026-12-10 결정).
 * 모습 계산(HeroRecord)에는 tags로 넣는다 (앱 기록처럼 moodTags + activityTags, 계획 기록은 moodTags가 없다)
 */
export function planKeptRecord(
  plan: Pick<Plan, 'act' | 'title' | 'startMin' | 'endMin' | 'part'> & { questId?: string | null },
): { rawText: string; activityTags: string[] } {
  return { rawText: planRecordLine(plan), activityTags: planRecordTags(plan.act, 'kept', plan.questId ?? null) };
}

/**
 * 그 기록을 모습·피로도 계산 꼴(HeroRecord)로 — 계획 탭 모습 미리보기(오늘 남은 계획·이번 주 저녁)가 쓴다.
 * 저장하지 않고 경험치·능력치에도 들어가지 않는다. createdAt은 그 계획을 할 시각
 */
export function planHeroRecord(
  plan: Pick<Plan, 'date' | 'act' | 'title' | 'startMin' | 'endMin' | 'part'> & { questId?: string | null },
  id: string,
  createdAt: string,
): HeroRecord {
  const { rawText, activityTags } = planKeptRecord(plan);
  return { id, date: plan.date, createdAt, rawText, tags: activityTags };
}

/**
 * 이 계획을 "그대로 했어"로 남기면 키워드 엔진이 주는 능력치 — 그 기록(planKeptRecord)으로 같은 엔진 함수
 * (generateAdventureFromEntry)를 돌린다. 계획 미리보기(활동 고르기 칸·이번 주 칩)가 쓴다.
 * 크레딧이 끝난 뒤(docs/GAME_SYSTEM.md 13절) 실제 기록은 이 값 그대로다. OpenAI 결정기가 켜져 있으면 다를 수 있다(12절).
 */
export function planStatDeltas(
  plan: Pick<Plan, 'act' | 'title' | 'startMin' | 'endMin' | 'part'>,
): { key: StatKey; delta: number }[] {
  const { statDeltas } = generateAdventureFromEntry(
    {
      id: 'plan-preview',
      date: '2000-01-01',
      ...planKeptRecord(plan),
      moodTags: [],
      attachments: [],
      visibility: 'private',
      createdAt: '',
    },
    { streakDays: 0 },
  );
  return statDeltas.map(({ key, delta }) => ({ key, delta }));
}

/** 가장 크게 오른 능력치 하나 (피로도 빼고, 같으면 능력치 표준 순서) — 계획 고르기 칸과 답한 계획 칸이 같은 것을 보이게 */
export function topStatGain<T extends { key: StatKey; delta: number }>(deltas: readonly T[]): T | undefined {
  return deltas
    .filter((d) => d.key !== 'fatigue' && d.delta > 0)
    .reduce<T | undefined>((best, d) => (!best || d.delta > best.delta ? d : best), undefined);
}

/** 30 → "30분", 90 → "1시간 30분" */
export function planDurationLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m}분`;
  return m ? `${h}시간 ${m}분` : `${h}시간`;
}

/**
 * "그대로 했어"로 남기는 기록 한 줄 — 계획 제목 그대로, 시각을 정한 계획이면 길이를 붙인다 ("기타 연습 30분").
 * 제목에 이미 숫자가 있으면(러닝 5km) 붙이지 않는다.
 */
export function planRecordLine(plan: Pick<Plan, 'title' | 'startMin' | 'endMin' | 'part'>): string {
  const title = plan.title.trim();
  if (plan.part || /\d/.test(title)) return title;
  return `${title} ${planDurationLabel(plan.endMin - plan.startMin)}`;
}

/** 끝 시각이 지났는지 (기기 날짜·시각 기준) */
export function isPlanEnded(plan: Pick<Plan, 'date' | 'endMin'>, today: string, nowMin: number): boolean {
  return plan.date < today || (plan.date === today && plan.endMin <= nowMin);
}

/**
 * 계획 탭 위쪽에서 물을 계획: 끝났는데 아직 답하지 않은 것, 어제·오늘 것만 (오래된 것은 조르지 않는다).
 * 먼저 끝난 것부터.
 */
export function plansToAsk(plans: readonly Plan[], today: string, yesterday: string, nowMin: number): Plan[] {
  return plans
    .filter((p) => p.status === 'planned' && p.date >= yesterday && isPlanEnded(p, today, nowMin))
    .sort((a, b) => (a.date === b.date ? a.endMin - b.endMin : a.date < b.date ? -1 : 1));
}

/** 계획 칸 시각 검사 — 서버·앱이 같은 규칙으로 */
export function isValidPlanTime(startMin: number, endMin: number): boolean {
  return (
    Number.isInteger(startMin) &&
    Number.isInteger(endMin) &&
    startMin >= 0 &&
    endMin <= DAY_MINUTES &&
    endMin - startMin >= PLAN_MIN_MINUTES
  );
}

// ── 다시 보내기 대기열 (오프라인) ─────────────────────────────────
//
// 서버에 닿지 못한 계획 저장·바꾸기·지우기·묻기 답을 기기에 쌓아 두었다가 다시 보낸다 — 튜토리얼 대기열(tutorial.ts)과 같다:
// 표시마다 그때의 계정을 적고, 그 계정으로 로그인해 있을 때만 보낸다. 계정이 생기기 전에 한 것은 처음 닿는 계정이 받는다.
// 새 계획 id는 앱이 정하므로 다시 보내도 한 칸이고, 묻기 답은 서버가 planned에서 한 번만 바꾸므로 기록·보상도 한 번이다.

/** 계획에서 고칠 수 있는 것 (PATCH /me/plans/:id) */
export type PlanPatch = Partial<Pick<Plan, 'date' | 'startMin' | 'endMin' | 'part' | 'act' | 'title' | 'questId'>> & {
  /** "못 했어" 되돌리기 */
  status?: 'planned';
};

/** 새 계획 (POST /me/plans) — id는 앱이 정한다. questId는 퀘스트 시트에서 넣을 때만 */
export type NewPlan = Pick<Plan, 'id' | 'date' | 'startMin' | 'endMin' | 'part' | 'act' | 'title'> & { questId?: string | null };

export type PlanOp =
  | { kind: 'create'; plan: NewPlan }
  | { kind: 'update'; id: string; patch: PlanPatch }
  | { kind: 'delete'; id: string }
  | { kind: 'check'; id: string; result: PlanCheckResult; text?: string };

export interface PendingPlanOp {
  account: string | null;
  op: PlanOp;
}

function opPlanId(op: PlanOp): string {
  return op.kind === 'create' ? op.plan.id : op.id;
}

/**
 * 대기열 끝에 하나 더한다. 아직 보내지 않은 새 계획은 고친 것을 합치고, 지우면 둘 다 뺀다 (서버는 몰라도 된다).
 * 고치기끼리도 합친다. 묻기 답은 합치지 않는다.
 */
export function queuePlanOp(queue: readonly PendingPlanOp[], account: string | null, op: PlanOp): PendingPlanOp[] {
  const id = opPlanId(op);
  const mine = (p: PendingPlanOp) => p.account === account && opPlanId(p.op) === id;
  const created = queue.find((p) => mine(p) && p.op.kind === 'create');
  const touched = queue.some((p) => mine(p) && p.op.kind === 'check');
  if (created && !touched && op.kind === 'delete') return queue.filter((p) => !mine(p));
  if (created && !touched && op.kind === 'update' && created.op.kind === 'create') {
    const { status: _status, ...patch } = op.patch;
    const merged: PendingPlanOp = { account, op: { kind: 'create', plan: { ...created.op.plan, ...patch } } };
    return queue.map((p) => (p === created ? merged : p));
  }
  const last = queue[queue.length - 1];
  if (op.kind === 'update' && last && mine(last) && last.op.kind === 'update') {
    return [...queue.slice(0, -1), { account, op: { kind: 'update', id, patch: { ...last.op.patch, ...op.patch } } }];
  }
  return [...queue, { account, op }];
}

/** 이 계정으로 보낼(이 계정 화면에 얹을) 것 — 그 계정이 한 것과 계정이 생기기 전에 한 것. 차례는 그대로 */
export function pendingPlanOpsFor(queue: readonly PendingPlanOp[], account: string | null): PendingPlanOp[] {
  return queue.filter((p) => p.account === null || p.account === account);
}

/** 서버 목록에 아직 못 보낸 것을 얹는다 (화면이 바로 바뀌게). at은 새 계획·답의 시각 */
export function applyPlanOps(plans: readonly Plan[], ops: readonly PlanOp[], at: string): Plan[] {
  let list = [...plans];
  for (const op of ops) {
    if (op.kind === 'create') {
      if (list.some((p) => p.id === op.plan.id)) continue;
      list.push({ ...op.plan, status: 'planned', entryId: null, questId: op.plan.questId ?? null, checkedAt: null, createdAt: at, updatedAt: at });
    } else if (op.kind === 'delete') {
      list = list.filter((p) => p.id !== op.id);
    } else if (op.kind === 'update') {
      list = list.map((p) =>
        p.id === op.id
          ? {
              ...p,
              ...op.patch,
              status: op.patch.status === 'planned' && p.status === 'skipped' ? 'planned' : p.status,
              checkedAt: op.patch.status === 'planned' && p.status === 'skipped' ? null : p.checkedAt,
              updatedAt: at,
            }
          : p,
      );
    } else {
      list = list.map((p) => (p.id === op.id && p.status === 'planned' ? { ...p, status: op.result, checkedAt: at, updatedAt: at } : p));
    }
  }
  return list.sort((a, b) => (a.date === b.date ? a.startMin - b.startMin : a.date < b.date ? -1 : 1));
}

function parseOp(value: unknown): PlanOp | null {
  const op = value as Partial<Record<string, unknown>> | null;
  if (!op || typeof op !== 'object') return null;
  if (op.kind === 'create') {
    const plan = op.plan as Partial<NewPlan> | undefined;
    if (
      plan &&
      typeof plan.id === 'string' &&
      typeof plan.date === 'string' &&
      typeof plan.title === 'string' &&
      isPlanActKey(plan.act) &&
      typeof plan.startMin === 'number' &&
      typeof plan.endMin === 'number'
    ) {
      const part = (PLAN_PARTS as readonly unknown[]).includes(plan.part) ? (plan.part as PlanPart) : null;
      const questId = typeof plan.questId === 'string' ? plan.questId : null;
      return {
        kind: 'create',
        plan: { id: plan.id, date: plan.date, title: plan.title, act: plan.act, startMin: plan.startMin, endMin: plan.endMin, part, ...(questId ? { questId } : {}) },
      };
    }
    return null;
  }
  if (typeof op.id !== 'string') return null;
  if (op.kind === 'delete') return { kind: 'delete', id: op.id };
  if (op.kind === 'update' && op.patch && typeof op.patch === 'object') return { kind: 'update', id: op.id, patch: op.patch as PlanPatch };
  if (op.kind === 'check' && (PLAN_CHECK_RESULTS as readonly unknown[]).includes(op.result)) {
    return { kind: 'check', id: op.id, result: op.result as PlanCheckResult, ...(typeof op.text === 'string' ? { text: op.text } : {}) };
  }
  return null;
}

/** 기기에 적어 둔 대기열을 읽는다. 모르는 것은 버린다 */
export function parsePendingPlanOps(value: unknown): PendingPlanOp[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): PendingPlanOp[] => {
    const owned = item as { account?: unknown; op?: unknown } | null;
    const op = owned && typeof owned === 'object' ? parseOp(owned.op) : null;
    if (!op) return [];
    const account = typeof owned!.account === 'string' && owned!.account ? owned!.account : null;
    return [{ account, op }];
  });
}
