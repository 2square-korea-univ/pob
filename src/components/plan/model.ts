/**
 * 계획 탭 계산 — 저장된 계획(usePlans)과 실제 기록(heroRecords)으로 시간표·묻기·모습 미리보기를 만든다.
 *
 * "지금 모습"은 오늘 탭과 같은 앱 heroMood다. 계획 칸을 누를 때와 "남은 계획대로면 내일 아침엔", 이번 주 예상은
 * 실제 기록에 아직 하지 않은 계획을 "그대로 했어"로 남길 기록(planHeroRecord — 서버가 남기는 한 줄·태그 그대로)으로
 * 더해 같은 모습 규칙으로 계산한다. 능력치 미리보기(planStatDeltas)와 같은 기록이라 미리보기와 실제 기록이 같다.
 * 모습은 그림과 한 줄만 바꾼다 — 가짜 기록은 경험치·능력치에 들어가지 않고 어디에도 저장되지 않는다.
 *
 * 실제 줄: 그대로 했어·바꿔서 했어는 계획 시각에 그 기록으로, 못 했어는 쉰 시간으로, 계획과 상관없는 기록은
 * 원문에 시각이 있으면 그 시각, 없으면 기록한 시각(그 시각에 끝난 30분)에 놓는다.
 */
import { computeHeroMood, HeroMood, HeroMoodResult, HeroRecord } from '@/services/heroMood';
import { shiftIsoDate } from '@/utils/date';
import {
  isPlanEnded,
  josa,
  planActsOfText,
  planHeroRecord,
  plansToAsk,
  planStatDeltas,
  PLAN_PART_TIMES,
  STARTER_RECORD_TAG,
  type NewPlan,
  type Plan,
  type PlanActKey,
} from '../../../packages/shared/src';
import { ACTS, PlanIconName, PlanTone, SKIPPED_BLOCK } from '@/data/planActs';
import type { StatKey } from '@/types';

// ── 말 ────────────────────────────────────────────────────

export const WEEKDAY = ['월', '화', '수', '목', '금', '토', '일'] as const;
export const WEEKDAY_FULL = ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일'] as const;

/** 지난 칸: "기타 치고" + … (진단·낙인 없이, 지친 모습도 부드럽게) */
const PAST: Record<HeroMood, string> = {
  lively: '활기가 넘쳤어요',
  rest: '푹 쉬고 있었어요',
  stiff: '몸이 조금 뻐근했어요',
  full: '든든하고 느긋했어요',
  tired: '조금 지쳐 있었어요',
  recover: '개운해졌어요',
};

/** 앞으로 할 칸: "스트레칭까지 하면" + … */
const AHEAD: Record<HeroMood, string> = {
  lively: '활기가 돌아요',
  rest: '푹 쉬는 모습이에요',
  stiff: '몸이 조금 뻐근할 수 있어요',
  full: '든든하고 느긋해요',
  tired: '조금 지칠 수 있어요',
  recover: '더 개운해요',
};

/** 잠 칸: "23시에 자면" + … */
const WAKE: Record<HeroMood, string> = {
  lively: '활기로 일어나요',
  rest: '푹 쉰 채로 일어나요',
  stiff: '조금 뻐근하게 일어날 수 있어요',
  full: '든든하고 느긋하게 일어나요',
  tired: '조금 지친 채 일어날 수 있어요',
  recover: '개운하게 일어나요',
};

/** "남은 계획대로면 내일 아침엔" / "이대로면 일요일 밤엔" + … */
const FORECAST: Record<HeroMood, string> = {
  lively: '활기예요',
  rest: '푹 쉬는 중이에요',
  stiff: '몸이 조금 뻐근할 수 있어요',
  full: '든든하고 느긋해요',
  tired: '조금 지칠 수 있어요',
  recover: '개운해요',
};

/** 이번 주 칸을 채워 모습이 바뀌면 윤슬이 하는 말 */
export const TURN_SAY: Record<HeroMood, string> = {
  lively: '좋아, 활기 충전!',
  rest: '푹 쉬자',
  stiff: '몸이 좀 굳겠는걸',
  full: '배부르겠다~',
  tired: '조금 힘들 것 같아',
  recover: '개운하겠다!',
};

/** 돌아보기: "오늘 러닝으로" + … */
const TODAY_SAY: Record<HeroMood, string> = {
  lively: '신나게 보냈어',
  rest: '푹 쉬었어',
  stiff: '몸을 조금 풀었어',
  full: '든든하게 보냈어',
  tired: '애썼어',
  recover: '개운해졌어',
};

/** "으로/로" — ㄹ 받침도 "로" */
export function euro(word: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  const jong = code >= 0 && code <= 11171 ? code % 28 : 0;
  return word + (jong !== 0 && jong !== 8 ? '으로' : '로');
}

// ── 시각 ──────────────────────────────────────────────────

/** 하루 분 → "19시 50분" / "23시" */
export function clockLabel(minOfDay: number): string {
  const h = Math.floor(minOfDay / 60);
  const m = minOfDay % 60;
  return m ? `${h}시 ${m}분` : `${h}시`;
}

/** 하루 분 → "21:40" */
export function clockDigits(minOfDay: number): string {
  return `${Math.floor(minOfDay / 60)}:${String(minOfDay % 60).padStart(2, '0')}`;
}

export function durationLabel(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (!h) return `${m}분`;
  return m ? `${h}시간 ${m}분` : `${h}시간`;
}

/** "2026-12-03" → "12월 3일" */
export function monthDay(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${m}월 ${d}일`;
}

/** 월요일 0 ~ 일요일 6 */
export function weekdayIndex(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return (new Date(y, m - 1, d).getDay() + 6) % 7;
}

/** 기기 시각 → 그날 0시부터 분 */
export function minuteNow(date = new Date()): number {
  return date.getHours() * 60 + date.getMinutes();
}

/** 기록한 시각 (그날 0시부터 분). 읽을 수 없으면 null */
function minuteOfDay(createdAt?: string): number | null {
  if (!createdAt) return null;
  const t = new Date(createdAt);
  return Number.isNaN(t.getTime()) ? null : t.getHours() * 60 + t.getMinutes();
}

/** 원문의 시각 ("저녁 8시", "21시 30분", "오후 7시 반") — 기록한 시각보다 앞일 때만 쓴다 */
function minuteInText(text: string): number | null {
  const m = /(오전|오후|아침|낮|저녁|밤|새벽)?\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분|\s*(반))?/.exec(text);
  if (!m) return null;
  let h = Number(m[2]);
  if (h > 24) return null;
  if ((m[1] === '오후' || m[1] === '저녁' || m[1] === '밤') && h < 12) h += 12;
  if (m[1] === '낮' && h < 6) h += 12;
  const min = m[3] ? Number(m[3]) : m[4] ? 30 : 0;
  return min < 60 ? (h % 24) * 60 + min : null;
}

/** 그날 그 시각을 기록 시각 모양으로 (같은 날 안 순서용) */
function isoAt(date: string, minOfDay: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(y, m - 1, d, Math.floor(minOfDay / 60), minOfDay % 60).toISOString();
}

const end = (b: { start: number; dur: number }) => b.start + b.dur;

// ── 기록 ─────────────────────────────────────────────────

const isStarter = (r: HeroRecord) => r.tags?.includes(STARTER_RECORD_TAG) ?? false;

/**
 * 계획을 "그대로 했어"로 남겼을 때의 기록 (모습 계산에만, 저장하지 않는다). 답했지만 아직 서버에 없는 "바꿔서 했어"도
 * 쓴 한 줄을 모르니 계획대로 센다
 */
function planRecord(plan: Pick<Plan, 'id' | 'date' | 'act' | 'title' | 'startMin' | 'endMin' | 'part' | 'questId'>, kind: string): HeroRecord {
  return planHeroRecord(plan, `plan-${kind}-${plan.id}`, isoAt(plan.date, plan.startMin));
}

/** 원문의 첫 마디 — 시간표 칸 이름 (소유자 화면에서만) */
function firstClause(text: string): string {
  return text.split(/[,.!?\n…]/)[0].trim() || text.trim();
}

/** 기록의 활동 (시간표 그림) */
function recordAct(r: HeroRecord): PlanActKey | null {
  return planActsOfText(r.rawText ?? '', r.tags ?? [])[0] ?? null;
}

function mood(records: readonly HeroRecord[], day: string): HeroMoodResult {
  return computeHeroMood({ records, today: day });
}

// ── 바탕 ─────────────────────────────────────────────────

export interface Base {
  today: string;
  yesterday: string;
  tomorrow: string;
  nowMin: number;
  plans: readonly Plan[];
  /** 실제 기록 (앱 heroRecords) */
  real: readonly HeroRecord[];
  /** 지금 모습 (앱 heroMood) */
  now: HeroMoodResult;
  weekStart: string;
  todayIndex: number;
  /** 아직 서버에 못 보낸 계획 */
  unsent: ReadonlySet<string>;
  /** 판에 있는 퀘스트의 이름 (questId → 받은 때의 테마 이름) — 퀘스트로 넣은 계획은 이 이름으로 그린다 */
  questNames: ReadonlyMap<string, string>;
}

export function makeBase(input: {
  plans: readonly Plan[];
  records: readonly HeroRecord[];
  today: string;
  nowMin: number;
  now: HeroMoodResult;
  unsent: ReadonlySet<string>;
  questNames?: ReadonlyMap<string, string>;
}): Base {
  const todayIndex = weekdayIndex(input.today);
  return {
    today: input.today,
    yesterday: shiftIsoDate(input.today, -1),
    tomorrow: shiftIsoDate(input.today, 1),
    nowMin: input.nowMin,
    plans: input.plans,
    real: input.records,
    now: input.now,
    weekStart: shiftIsoDate(input.today, -todayIndex),
    todayIndex,
    unsent: input.unsent,
    questNames: input.questNames ?? new Map(),
  };
}

/**
 * 화면에 쓰는 계획 이름 — 퀘스트로 넣은 계획은 그 퀘스트 이름("숲길 한 바퀴"), 아니면 계획 제목.
 * 저장된 제목("동네 한 바퀴 걷기")은 현실 행동이라 그리지 않고(GAME_SYSTEM 19절 "행동 설명은 접어 둔다"), 그대로 했어의 기록 한 줄과
 * 모습 계산에만 쓴다. 퀘스트가 판에서 빠지면(바뀜·숨김·기간 지남) 보통 계획처럼 제목으로 돌아간다.
 */
export function planName(base: Pick<Base, 'questNames'>, plan: Pick<Plan, 'title' | 'questId'>): string {
  return (plan.questId ? base.questNames.get(plan.questId) : undefined) ?? plan.title;
}

/** 불러올 날짜: 어제(묻기)부터 이번 주 일요일·내일(옮기기)까지 */
export function planRange(today: string): { from: string; to: string } {
  const weekEnd = shiftIsoDate(today, 6 - weekdayIndex(today));
  const tomorrow = shiftIsoDate(today, 1);
  const weekStart = shiftIsoDate(today, -weekdayIndex(today));
  const yesterday = shiftIsoDate(today, -1);
  return { from: yesterday < weekStart ? yesterday : weekStart, to: tomorrow > weekEnd ? tomorrow : weekEnd };
}

/** 오늘 이 시각까지 남긴 실제 기록 */
function realUpTo(base: Base, minOfDay: number): HeroRecord[] {
  return base.real.filter((r) => {
    if (r.date !== base.today) return r.date < base.today;
    const m = minuteOfDay(r.createdAt);
    return m === null || m <= minOfDay;
  });
}

/** 오늘 아직 하지 않은 계획 (끝나지 않았고 답하지 않은 것) + 답했지만 기록이 아직 서버에 없는 것 */
function aheadToday(base: Base, upToStart = Infinity): Plan[] {
  return base.plans.filter(
    (p) =>
      p.date === base.today &&
      p.startMin <= upToStart &&
      ((p.status === 'planned' && !isPlanEnded(p, base.today, base.nowMin)) ||
        ((p.status === 'kept' || p.status === 'changed') && !p.entryId)),
  );
}

// ── 오늘 ──────────────────────────────────────────────────

export interface Preview {
  mood: HeroMood;
  /** 모습 태그 옆: "지금 모습", "20시 50분 모습", "23시 예상", "내일 아침 예상" */
  when: string;
  /** 위 큰 한 줄 */
  line: string;
  result: HeroMoodResult;
}

export interface TimeBlock {
  id: string;
  label: string;
  icon: PlanIconName;
  tone: PlanTone;
  /** 그날 0시부터 분 */
  start: number;
  /** 몇 분 동안 */
  dur: number;
}

/** 겹친 칸을 나란히 놓을 자리: cols칸 중 col번째 */
export interface Lane {
  col: number;
  cols: number;
}

export interface PlanSlot extends TimeBlock, Lane {
  plan: Plan;
  ended: boolean;
  /** 끝났는데 아직 답하지 않은 칸 (묻기 카드) */
  ask: boolean;
  /** 아직 서버에 못 보낸 칸 */
  unsent: boolean;
}

export type ActualKind = 'record' | 'plan' | 'skipped' | 'wait';

export interface ActualBlock extends TimeBlock, Lane {
  kind: ActualKind;
}

export interface CarryOffer {
  plan: Plan;
  target: Omit<NewPlan, 'id'>;
  label: string;
  doneLabel: string;
  done: boolean;
}

export interface TodayModel {
  today: string;
  /** 시간표 첫 줄 (그날 0시부터 분, 정시) */
  dayStart: number;
  hours: number;
  nowMin: number;
  slots: PlanSlot[];
  actuals: ActualBlock[];
  /** 위쪽에서 물을 계획 (어제·오늘, 먼저 끝난 것부터) */
  asks: Plan[];
  now: Preview;
  preview: (slotId: string) => Preview;
  retro: string;
  carry: CarryOffer | null;
  /** 오늘 계획도 기록도 없다 */
  empty: boolean;
}

/** 겹치는 칸은 시각을 바꾸지 않고 나란히 놓는다 (겹친 무리마다 칸 수, 앞에서부터 빈 칸에) */
export function layoutColumns<T extends { start: number; dur: number }>(blocks: readonly T[]): (T & Lane)[] {
  const sorted = [...blocks].sort((a, b) => a.start - b.start || b.dur - a.dur);
  const placed: (T & Lane)[] = [];
  let group: (T & Lane)[] = [];
  let groupEnd = -Infinity;
  let columnEnds: number[] = [];
  const close = () => {
    for (const b of group) b.cols = columnEnds.length;
    placed.push(...group);
    group = [];
    columnEnds = [];
  };
  for (const b of sorted) {
    if (b.start >= groupEnd) close();
    let col = columnEnds.findIndex((e) => e <= b.start);
    if (col === -1) col = columnEnds.push(0) - 1;
    columnEnds[col] = b.start + b.dur;
    groupEnd = Math.max(groupEnd, b.start + b.dur);
    group.push({ ...b, col, cols: 1 });
  }
  close();
  return placed;
}

/** 기록 한 건의 칸 — 원문 시각(기록한 시각보다 앞일 때) 또는 기록한 시각에 끝난 30분 */
const RECORD_MINUTES = 30;
function recordBlock(r: HeroRecord): Omit<ActualBlock, keyof Lane> {
  const at = minuteOfDay(r.createdAt) ?? 12 * 60;
  const said = minuteInText(r.rawText ?? '');
  const start = said !== null && said <= at ? said : Math.max(0, at - RECORD_MINUTES);
  const act = recordAct(r);
  return {
    id: `rec-${r.id}`,
    kind: 'record',
    label: firstClause(r.rawText ?? '') || '남긴 기록',
    icon: act ? ACTS[act].icon : 'pen',
    tone: act ? ACTS[act].tone : 'muted',
    start: Math.min(start, 24 * 60 - RECORD_MINUTES),
    dur: RECORD_MINUTES,
  };
}

function slotOf(base: Base, plan: Plan): Omit<PlanSlot, keyof Lane> {
  const act = ACTS[plan.act];
  const ended = isPlanEnded(plan, base.today, base.nowMin);
  return {
    id: plan.id,
    plan,
    label: planName(base, plan),
    icon: act.icon,
    tone: act.tone,
    start: plan.startMin,
    dur: plan.endMin - plan.startMin,
    ended,
    ask: ended && plan.status === 'planned',
    unsent: base.unsent.has(plan.id),
  };
}

/** 시간표 범위: 계획·기록·지금을 다 담는 정시 칸, 적어도 6시간 */
function hourRange(points: number[]): { dayStart: number; hours: number } {
  let lo = Math.floor(Math.min(...points) / 60) * 60;
  let hi = Math.ceil(Math.max(...points) / 60) * 60;
  if (hi <= lo) hi = lo + 60;
  while (hi - lo < 6 * 60) {
    if (hi < 24 * 60) hi += 60;
    else if (lo > 0) lo -= 60;
    else break;
  }
  return { dayStart: lo, hours: (hi - lo) / 60 };
}

/** 지난 칸 한 줄 앞부분 */
function pastLead(base: Base, plan: Plan): string {
  if (plan.status === 'skipped') return '한숨 돌리고';
  if (plan.status === 'changed') return '다른 걸 하고';
  return ACTS[plan.act].lead ?? `${planName(base, plan)} 하고`;
}

export function makeToday(base: Base): TodayModel {
  const { today, nowMin } = base;
  const todays = base.plans.filter((p) => p.date === today);
  const slots: PlanSlot[] = layoutColumns(todays.map((p) => slotOf(base, p)));
  const linked = new Set(todays.flatMap((p) => (p.entryId ? [p.entryId] : [])));
  const records = base.real.filter((r) => r.date === today && !isStarter(r));
  const recordById = new Map(records.map((r) => [r.id, r]));

  // 실제 줄: 답한 계획은 계획 시각에, 나머지 기록은 그 시각에
  type Block = Omit<ActualBlock, keyof Lane>;
  const fromPlans: Block[] = todays.flatMap((p): Block[] => {
    const at = { start: p.startMin, dur: p.endMin - p.startMin };
    if (p.status === 'skipped') return [{ id: `skip-${p.id}`, kind: 'skipped', ...SKIPPED_BLOCK, ...at }];
    if (p.status === 'kept') return [{ id: `plan-${p.id}`, kind: 'plan', label: planName(base, p), icon: ACTS[p.act].icon, tone: ACTS[p.act].tone, ...at }];
    if (p.status === 'changed') {
      const r = p.entryId ? recordById.get(p.entryId) : undefined;
      const act = r ? recordAct(r) : null;
      return [
        {
          id: `plan-${p.id}`,
          kind: 'plan',
          label: r ? firstClause(r.rawText ?? '') : '바꿔서 한 일',
          icon: act ? ACTS[act].icon : 'pen',
          tone: act ? ACTS[act].tone : 'muted',
          ...at,
        },
      ];
    }
    return [];
  });
  const filled = [...fromPlans, ...records.filter((r) => !linked.has(r.id)).map(recordBlock)];
  // 답을 기다리는 칸은 실제 줄에 점선 "비어 있어요" — 다른 칸과 겹치지 않을 때만
  const waits: Block[] = slots
    .filter((s) => s.ask && !filled.some((b) => b.start < end(s) && end(b) > s.start))
    .map((s) => ({ id: `wait-${s.id}`, kind: 'wait', label: '비어 있어요', icon: 'clock', tone: 'muted', start: s.start, dur: s.dur }));
  const actuals: ActualBlock[] = layoutColumns([...filled, ...waits]);

  const range = hourRange([nowMin, ...slots.flatMap((s) => [s.start, end(s)]), ...actuals.flatMap((a) => [a.start, end(a)])]);

  // 지금 모습과 내일 아침
  const remaining = aheadToday(base);
  const morning = mood([...base.real, ...remaining.map((p) => planRecord(p, 'ahead'))], base.tomorrow);
  const now: Preview = {
    mood: base.now.mood,
    when: '지금 모습',
    line: `${remaining.some((p) => p.status === 'planned') ? '남은 계획대로면' : '이대로면'} 내일 아침엔 ${FORECAST[morning.mood]}`,
    result: base.now,
  };

  const preview = (slotId: string): Preview => {
    const slot = slots.find((s) => s.id === slotId);
    if (!slot) return now;
    const plan = slot.plan;
    if (slot.ask) return { ...now, line: `${josa(slot.label, '은', '는')} 어떻게 됐어요?` };

    // 답한 칸 → 그 칸이 끝난 시각까지 남긴 실제 기록으로 본 모습
    if (plan.status !== 'planned') {
      if (plan.endMin >= nowMin) return now;
      const result = mood(realUpTo(base, plan.endMin), today);
      return { mood: result.mood, when: `${clockLabel(plan.endMin)} 모습`, line: `${pastLead(base, plan)} ${PAST[result.mood]}`, result };
    }

    // 앞으로 할 칸 → 지금까지의 실제 기록 + 그 칸까지 계획대로 했을 때 (잠은 내일 아침)
    const sleep = plan.act === 'sleep';
    const day = sleep ? base.tomorrow : today;
    const result = mood([...base.real, ...aheadToday(base, plan.startMin).map((p) => planRecord(p, 'ahead'))], day);
    return {
      mood: result.mood,
      when: sleep ? '내일 아침 예상' : `${clockLabel(plan.endMin)} 예상`,
      line: sleep ? `${clockLabel(plan.startMin)}에 자면 ${WAKE[result.mood]}` : `${slot.label}까지 하면 ${AHEAD[result.mood]}`,
      result,
    };
  };

  const asks = plansToAsk(base.plans, today, base.yesterday, nowMin);

  // 못 한 계획은 내일 같은 시각으로
  const skipped = [...todays].reverse().find((p) => p.status === 'skipped');
  const carry: CarryOffer | null = skipped
    ? (() => {
        const when = skipped.part === 'evening' ? '저녁' : clockLabel(skipped.startMin);
        const target = {
          date: base.tomorrow,
          startMin: skipped.startMin,
          endMin: skipped.endMin,
          part: skipped.part,
          act: skipped.act,
          title: skipped.title,
          questId: skipped.questId, // 퀘스트로 넣은 계획이면 내일 것도 그 퀘스트 계획 (판에 없으면 표시만 빠진다)
        };
        return {
          plan: skipped,
          target,
          label: `${josa(planName(base, skipped), '을', '를')} 내일 ${euro(when)} 옮기기`,
          doneLabel: `내일 ${when}에 넣어 뒀어요`,
          done: base.plans.some((p) => p.date === base.tomorrow && p.title === skipped.title && p.startMin === skipped.startMin),
        };
      })()
    : null;

  return {
    today,
    ...range,
    nowMin,
    slots,
    actuals,
    asks,
    now,
    preview,
    retro: todayRetro(base, todays, records, asks),
    carry,
    empty: todays.length === 0 && records.length === 0,
  };
}

/** 오늘 돌아보기 — 윤슬의 한마디 (부족함·비교 없이) */
function todayRetro(base: Base, todays: Plan[], records: HeroRecord[], asks: Plan[]): string {
  const ask = asks.find((p) => p.date === base.today) ?? asks[0];
  if (ask) return `${josa(planName(base, ask), '은', '는')} 어떻게 됐어? 위에서 알려 줘.`;
  if (todays.length === 0 && records.length === 0) return '오늘은 아직 조용한 하루야. 계획 한 칸이나 한 줄이면 충분해.';
  const kept = todays.filter((p) => p.status === 'kept');
  const changed = todays.filter((p) => p.status === 'changed');
  const skipped = todays.filter((p) => p.status === 'skipped');
  const lines: string[] = [];
  if (kept.length) lines.push(`${planName(base, kept[kept.length - 1])}까지 계획대로 했네!`);
  else if (changed.length) lines.push('계획을 바꿔서 한 것도 오늘 이야기야.');
  else if (records.length) lines.push(`오늘 이야기를 남겼네. ${TODAY_SAY[base.now.mood]}!`);
  if (skipped.length) lines.push(`${josa(planName(base, skipped[skipped.length - 1]), '은', '는')} 내일 같이 하자. 쉰 것도 하루야.`);
  else if (todays.some((p) => p.status === 'planned')) lines.push('남은 계획은 천천히 해도 돼.');
  return lines.slice(0, 2).join(' ');
}

// ── 이번 주 ───────────────────────────────────────────────

export type DayState = 'past' | 'today' | 'ahead';

export interface WeekDay {
  index: number;
  date: string;
  state: DayState;
  /** 칸 그림 */
  icon: PlanIconName;
  tone: PlanTone;
  /** 칸 아래 글자: 그대로 / 바뀜 / 쉼 / 오늘 / 활동 이름 / 고르기 */
  mark: string;
  /** 화면 읽기 */
  label: string;
  /** 그날 저녁 계획 */
  plan: Plan | null;
  /** 남은 요일인데 아직 고르지 않았다 */
  open: boolean;
  unsent: boolean;
}

export interface WeekGain {
  stat: StatKey;
  value: number;
}

export interface WeekTip {
  label: string;
  day: number;
  act: PlanActKey;
}

export interface WeekModel {
  weekStart: string;
  days: WeekDay[];
  /** 남은 요일 (고를 수 있는 칸) */
  ahead: number[];
  forecast: HeroMoodResult;
  line: string;
  gains: WeekGain[];
  tip: WeekTip | null;
  retro: string;
}

/** 요일 i 저녁 칸에 고른 활동 (picks로 바꿔 본 것이 먼저) */
type Picks = Partial<Record<number, PlanActKey | null>>;

/** 그날 저녁 계획 */
export function eveningPlan(plans: readonly Plan[], date: string): Plan | null {
  return plans.find((p) => p.date === date && p.part === 'evening') ?? null;
}

function eveningAct(base: Base, i: number, picks: Picks): PlanActKey | null {
  if (i in picks) return picks[i] ?? null;
  const plan = eveningPlan(base.plans, shiftIsoDate(base.weekStart, i));
  return plan && plan.status === 'planned' ? plan.act : null;
}

/** 이번 주 예상 = 실제 기록 + 오늘 남은 계획 + 남은 요일 저녁 계획 (지금 모습 규칙 그대로) */
function weekForecast(base: Base, picks: Picks): HeroMoodResult {
  const lastDay = shiftIsoDate(base.weekStart, 6);
  const evenings: HeroRecord[] = [];
  for (let i = base.todayIndex + 1; i < 7; i++) {
    const plan = eveningPlanAhead(base, i, picks);
    const date = shiftIsoDate(base.weekStart, i);
    if (plan) evenings.push(planRecord({ questId: null, ...plan, id: date, date }, 'week'));
  }
  const today = aheadToday(base).map((p) => planRecord(p, 'ahead'));
  return mood([...base.real, ...today, ...evenings], lastDay);
}

/** 그 저녁에 할 계획 — 고르는 중이면 그 활동의 새 저녁 계획 모양, 아니면 저장된 계획 (제목이 "그대로 했어" 한 줄이 된다) */
function eveningPlanAhead(base: Base, i: number, picks: Picks): Pick<Plan, 'act' | 'title' | 'startMin' | 'endMin' | 'part'> | null {
  const act = eveningAct(base, i, picks);
  if (!act) return null;
  const saved = eveningPlan(base.plans, shiftIsoDate(base.weekStart, i));
  if (saved && saved.act === act && !(i in picks)) return saved;
  return { act, title: ACTS[act].name, part: 'evening', ...PLAN_PART_TIMES.evening };
}

/**
 * 남은 저녁의 능력치 합: 오른 것 큰 순서로 셋 + 피로도 (시안 gains()). 저녁마다 "그대로 했어"로 남길 기록을 기록과 같은
 * 엔진 함수로 센다(planStatDeltas) — 미리보기와 실제 기록이 어긋나지 않게
 */
function weekGains(base: Base, ahead: number[], picks: Picks): WeekGain[] {
  const sum = new Map<StatKey, number>();
  for (const i of ahead) {
    const plan = eveningPlanAhead(base, i, picks);
    if (!plan) continue;
    for (const { key, delta } of planStatDeltas(plan)) sum.set(key, (sum.get(key) ?? 0) + delta);
  }
  const up = [...sum.entries()]
    .filter(([s, v]) => s !== 'fatigue' && v > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([stat, value]) => ({ stat, value }));
  const fatigue = sum.get('fatigue');
  if (fatigue) up.push({ stat: 'fatigue', value: fatigue });
  return up;
}

/** 예상 모습이 지쳐 있음·찌뿌둥·든든이면 한 칸만 바꾸는 제안 — 바꿔서 모습이 나아질 때만 */
function weekTip(base: Base, ahead: number[], forecast: HeroMood): WeekTip | null {
  if (ahead.length === 0) return null;
  let tip: WeekTip | null = null;
  if (forecast === 'tired') {
    const day = ahead[ahead.length - 1];
    if (eveningAct(base, day, {}) !== 'rest') tip = { label: `${josa(WEEKDAY_FULL[day], '은', '는')} 쉬는 날로 두기`, day, act: 'rest' };
  } else if (forecast === 'stiff' || forecast === 'full') {
    const moving: (PlanActKey | null)[] = ['run', 'walk', 'stretch'];
    const free = [...ahead].reverse().find((d) => !moving.includes(eveningAct(base, d, {})));
    if (free !== undefined) tip = { label: `${WEEKDAY_FULL[free]}에 걷기 넣기`, day: free, act: 'walk' };
  }
  if (!tip) return null;
  const after = weekForecast(base, { [tip.day]: tip.act }).mood;
  return after === forecast ? null : tip;
}

/** 오늘 남긴 기록 중 마지막 것의 활동 이름 */
function todayHighlight(base: Base): { name: string; icon: PlanIconName; tone: PlanTone } | null {
  const records = base.real.filter((r) => r.date === base.today && !isStarter(r));
  const last = [...records].sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? '')).pop();
  if (!last) return null;
  const act = recordAct(last);
  return act ? { name: ACTS[act].name, icon: ACTS[act].icon, tone: ACTS[act].tone } : { name: '오늘 이야기', icon: 'pen', tone: 'muted' };
}

function weekRetro(base: Base, days: WeekDay[]): string {
  const past = days.filter((d) => d.state === 'past' && d.plan);
  const changed = past.find((d) => d.plan!.status === 'changed');
  const kept = [...past].reverse().find((d) => d.plan!.status === 'kept');
  const today = todayHighlight(base);
  if (!changed && !kept && !today) return '이번 주 이야기는 이제 시작이야. 저녁 칸을 하나 골라 볼까?';
  const head = changed ? `${WEEKDAY_FULL[changed.index]} ${josa(ACTS[changed.plan!.act].name, '은', '는')} 다른 걸로 바뀌었지만, ` : '';
  const middle = today ? `오늘 ${euro(today.name)} ${TODAY_SAY[base.now.mood]}!` : '오늘도 잘 보내고 있어!';
  const tail = kept ? ` ${WEEKDAY_FULL[kept.index]} ${ACTS[kept.plan!.act].name}도 계획대로 했고.` : '';
  return `${head}${middle}${tail}`;
}

export function makeWeek(base: Base, picks: Picks = {}): WeekModel {
  const days: WeekDay[] = Array.from({ length: 7 }, (_, i): WeekDay => {
    const date = shiftIsoDate(base.weekStart, i);
    const name = WEEKDAY_FULL[i];
    const plan = eveningPlan(base.plans, date);
    const unsent = !!plan && base.unsent.has(plan.id);
    const base0 = { index: i, date, plan, open: false, unsent };
    if (i < base.todayIndex) {
      if (plan) {
        const act = ACTS[plan.act];
        if (plan.status === 'kept') return { ...base0, state: 'past', icon: act.icon, tone: act.tone, mark: '그대로', label: `${name}, ${act.name} 계획대로 했어요` };
        if (plan.status === 'changed') {
          const r = base.real.find((x) => x.id === plan.entryId);
          const done = r ? recordAct(r) : null;
          return {
            ...base0,
            state: 'past',
            icon: done ? ACTS[done].icon : 'pen',
            tone: done ? ACTS[done].tone : 'muted',
            mark: '바뀜',
            label: `${name}, ${act.name} 대신 다른 걸 했어요`,
          };
        }
        if (plan.status === 'skipped') return { ...base0, state: 'past', icon: SKIPPED_BLOCK.icon, tone: 'muted', mark: '쉼', label: `${name}, 쉰 저녁` };
        return { ...base0, state: 'past', icon: act.icon, tone: act.tone, mark: act.name, label: `${name} 저녁, ${act.name} 계획` };
      }
      const r = base.real.find((x) => x.date === date && !isStarter(x));
      if (r) {
        const act = recordAct(r);
        return { ...base0, state: 'past', icon: act ? ACTS[act].icon : 'pen', tone: act ? ACTS[act].tone : 'muted', mark: '기록', label: `${name}, 남긴 기록이 있어요` };
      }
      return { ...base0, state: 'past', icon: SKIPPED_BLOCK.icon, tone: 'muted', mark: '쉼', label: `${name}, 쉰 날` };
    }
    if (i === base.todayIndex) {
      const t = plan ? { name: ACTS[plan.act].name, icon: ACTS[plan.act].icon, tone: ACTS[plan.act].tone } : todayHighlight(base);
      return { ...base0, state: 'today', icon: t?.icon ?? 'spark', tone: t?.tone ?? 'muted', mark: '오늘', label: t ? `오늘 ${name}, ${t.name}` : `오늘 ${name}` };
    }
    const act = eveningAct(base, i, picks);
    if (!act) return { ...base0, state: 'ahead', icon: 'plus', tone: 'muted', mark: '고르기', label: `${name} 저녁, 아직 고르지 않았어요`, open: true };
    const a = ACTS[act];
    return { ...base0, state: 'ahead', icon: a.icon, tone: a.tone, mark: a.name, label: `${name} 저녁, ${a.name}` };
  });

  const ahead = days.filter((d) => d.state === 'ahead').map((d) => d.index);
  const forecast = weekForecast(base, picks);
  return {
    weekStart: base.weekStart,
    days,
    ahead,
    forecast,
    line: `이대로면 ${WEEKDAY_FULL[6]} 밤엔 ${FORECAST[forecast.mood]}`,
    gains: weekGains(base, ahead, picks),
    tip: weekTip(base, ahead, forecast.mood),
    retro: weekRetro(base, days),
  };
}
