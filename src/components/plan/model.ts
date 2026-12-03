/**
 * 계획 탭 계산 — 목업 칸을 가짜 기록으로 바꿔 윤슬 모습을 미리 본다.
 *
 * 기준 기록 = 이번 주 월요일 전의 실제 기록(heroRecords) + 이번 주 목업(지난 요일 + 오늘 실제 줄).
 * 목업 한 주가 이번 주 기록 자리를 대신하므로, 화면에 보이는 칸과 모습 계산에 들어가는 기록이 같다.
 * 계획 API가 생기면 목업 대신 실제 기록을 넣으면 되고, 그때는 "지금 모습"이 앱의 heroMood와 같아진다.
 *
 * 모습은 그림과 한 줄만 바꾼다 — 여기서 만든 가짜 기록은 경험치·능력치에 들어가지 않는다.
 */
import { computeHeroMood, HeroMood, HeroMoodResult, HeroRecord } from '@/services/heroMood';
import type { StatKey } from '@/types';
import { shiftIsoDate } from '@/utils/date';
import {
  ACTS,
  ActKey,
  ActualBlock,
  ANSWERS,
  AnswerKey,
  ASK,
  DayActual,
  PLAN_DAY_START_MIN,
  PLAN_NOW_MIN,
  PlanIconName,
  PlanSlot,
  TODAY_ACTUALS,
  TODAY_HIGHLIGHT_ID,
  TODAY_PLANS,
  TimeBlock,
  PAST_DAYS,
  WEEK_PLAN,
} from '@/data/planMock';

// ── 말 ────────────────────────────────────────────────────

export const STAT_LABEL: Record<StatKey, string> = {
  health: '체력',
  intellect: '지성',
  emotion: '감성',
  social: '사교',
  will: '의지',
  recovery: '회복',
  luck: '행운',
  fatigue: '피로도',
};

export const WEEKDAY = ['월', '화', '수', '목', '금', '토', '일'] as const;
export const WEEKDAY_FULL = ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일'] as const;

/** 지난 칸: "야근 끝나고" + … (진단·낙인 없이, 지친 모습도 부드럽게) */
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

/** 이번 주 돌아보기: "오늘 한강 5km로" + … */
const TODAY_SAY: Record<HeroMood, string> = {
  lively: '신나게 보냈어',
  rest: '푹 쉬었어',
  stiff: '몸을 조금 풀었어',
  full: '든든하게 보냈어',
  tired: '애썼어',
  recover: '개운해졌어',
};

/** 받침이 있으면 a, 없으면 b (한글이 아니면 받침 없음으로 본다) */
function josa(word: string, withJong: string, withoutJong: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  const jong = code >= 0 && code <= 11171 ? code % 28 : 0;
  return word + (jong !== 0 ? withJong : withoutJong);
}

/** "으로/로" — ㄹ 받침도 "로" */
function euro(word: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  const jong = code >= 0 && code <= 11171 ? code % 28 : 0;
  return word + (jong !== 0 && jong !== 8 ? '으로' : '로');
}

// ── 시각 ──────────────────────────────────────────────────

/** 18시부터 분 → "19시 50분" / "23시" */
export function clockLabel(offset: number): string {
  const total = PLAN_DAY_START_MIN + offset;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h}시 ${m}분` : `${h}시`;
}

/** 하루 분 → "21:40" */
export function clockDigits(minOfDay: number): string {
  return `${Math.floor(minOfDay / 60)}:${String(minOfDay % 60).padStart(2, '0')}`;
}

export function durationLabel(min: number): string {
  return min % 60 === 0 ? `${min / 60}시간` : `${min}분`;
}

/** "2026-12-03" → "12월 3일" */
export function monthDay(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${m}월 ${d}일`;
}

const NOW_OFFSET = PLAN_NOW_MIN - PLAN_DAY_START_MIN;
const end = (b: TimeBlock) => b.start + b.dur;

// ── 기록 만들기 ──────────────────────────────────────────

function hhmm(offset: number): string {
  const total = PLAN_DAY_START_MIN + offset;
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function blockRecord(block: TimeBlock, date: string, kind: string): HeroRecord {
  return {
    id: `plan-${kind}-${date}-${block.id}`,
    date,
    createdAt: `${date}T${hhmm(block.start)}:00`,
    rawText: block.rawText,
  };
}

function eveningRecord(rawText: string, date: string, kind: string): HeroRecord {
  return { id: `plan-${kind}-${date}`, date, createdAt: `${date}T20:00:00`, rawText };
}

/** 월요일 0 ~ 일요일 6 */
export function weekdayIndex(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return (new Date(y, m - 1, d).getDay() + 6) % 7;
}

/** 이번 주 지난 요일 (월요일부터): 요일 i의 목업은 PAST_DAYS[오늘 - i - 1] */
function pastDays(todayIndex: number) {
  return Array.from({ length: todayIndex }, (_, i) => ({ i, ...PAST_DAYS[todayIndex - i - 1] }));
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

export interface TodayModel {
  today: string;
  /** 실제 줄 (답한 칸 포함, 시작 순) */
  actuals: ActualBlock[];
  /** 실제 줄의 빈 칸 (마지막 칸 끝 ~ 지금) — 답하면 사라진다 */
  wait: TimeBlock | null;
  plans: PlanSlot[];
  /** 지금 시각 (18시부터 분) */
  nowOffset: number;
  /** 지금 모습 (실제 줄까지) */
  now: Preview;
  preview: (slotId: string) => Preview;
  /** 칸이 이미 지났는지 */
  ended: (slot: PlanSlot) => boolean;
}

interface Base {
  today: string;
  fatigue: number;
  /** 월요일 전 실제 기록 + 이번 주 지난 요일 목업 */
  before: HeroRecord[];
  weekStart: string;
  todayIndex: number;
}

export function makeBase(heroRecords: readonly HeroRecord[], today: string, fatigue: number): Base {
  const todayIndex = weekdayIndex(today);
  const weekStart = shiftIsoDate(today, -todayIndex);
  const pastWeek = pastDays(todayIndex).map((d) => eveningRecord(d.actual.rawText, shiftIsoDate(weekStart, d.i), 'week'));
  return {
    today,
    fatigue,
    before: [...heroRecords.filter((r) => r.date < weekStart), ...pastWeek],
    weekStart,
    todayIndex,
  };
}

function mood(base: Base, records: HeroRecord[], day: string): HeroMoodResult {
  return computeHeroMood({ records, today: day, fatigue: base.fatigue });
}

/** 오늘 실제 줄 (답한 칸 포함) */
function todayActuals(answer: AnswerKey | null): ActualBlock[] {
  const list = answer ? [...TODAY_ACTUALS, ANSWERS[answer].block] : TODAY_ACTUALS;
  return [...list].sort((a, b) => a.start - b.start);
}

/** 앞으로 할 계획 칸 (지금 뒤에 시작) */
function aheadPlans(): PlanSlot[] {
  return TODAY_PLANS.filter((p) => p.start >= NOW_OFFSET);
}

/** "남은 계획대로면 내일 아침엔 활기예요" */
function tomorrowForecast(base: Base, actualRecords: HeroRecord[]): HeroMoodResult {
  const ahead = aheadPlans().map((p) => blockRecord(p, base.today, 'plan'));
  return mood(base, [...base.before, ...actualRecords, ...ahead], shiftIsoDate(base.today, 1));
}

export function makeToday(base: Base, answer: AnswerKey | null): TodayModel {
  const { today } = base;
  const actuals = todayActuals(answer);
  const actualRecords = actuals.map((a) => blockRecord(a, today, 'real'));
  const nowResult = mood(base, [...base.before, ...actualRecords], today);
  const morning = tomorrowForecast(base, actualRecords);

  const now: Preview = {
    mood: nowResult.mood,
    when: '지금 모습',
    line: `남은 계획대로면 내일 아침엔 ${FORECAST[morning.mood]}`,
    result: nowResult,
  };

  const lastEnd = Math.max(...actuals.map(end));
  const wait: TimeBlock | null =
    !answer && lastEnd < NOW_OFFSET
      ? { id: 'wait', label: '비어 있어요', icon: 'clock', tone: 'muted', start: lastEnd, dur: NOW_OFFSET - lastEnd, rawText: '' }
      : null;

  const ended = (slot: PlanSlot) => end(slot) <= NOW_OFFSET;

  const preview = (slotId: string): Preview => {
    const slot = TODAY_PLANS.find((p) => p.id === slotId);
    if (!slot) return now;

    // 끝났는데 아직 답하지 않은 칸 → 지금 모습과 묻는 한 줄
    if (slot.ask && !answer) return { ...now, line: ASK.line };

    // 지난 칸 → 실제로 한 칸이 끝난 시각의 모습
    if (ended(slot)) {
      const real = slot.ask ? ANSWERS[answer as AnswerKey].block : actuals.find((a) => a.id === slot.actualId);
      if (!real) return now;
      const upTo = actuals.filter((a) => end(a) <= end(real)).map((a) => blockRecord(a, today, 'real'));
      const result = mood(base, [...base.before, ...upTo], today);
      return {
        mood: result.mood,
        when: end(real) >= NOW_OFFSET ? '지금 모습' : `${clockLabel(end(real))} 모습`,
        line: `${real.lead} ${PAST[result.mood]}`,
        result,
      };
    }

    // 앞으로 할 칸 → 그 칸까지 계획대로 했을 때
    const upTo = aheadPlans()
      .filter((p) => p.start <= slot.start)
      .map((p) => blockRecord(p, today, 'plan'));
    const day = slot.nextMorning ? shiftIsoDate(today, 1) : today;
    const result = mood(base, [...base.before, ...actualRecords, ...upTo], day);
    return {
      mood: result.mood,
      when: slot.nextMorning ? '내일 아침 예상' : `${clockLabel(end(slot))} 예상`,
      line: `${slot.lead ?? slot.label} ${slot.nextMorning ? WAKE[result.mood] : AHEAD[result.mood]}`,
      result,
    };
  };

  return { today, actuals, wait, plans: TODAY_PLANS, nowOffset: NOW_OFFSET, now, preview, ended };
}

// ── 이번 주 ───────────────────────────────────────────────

export type DayState = 'past' | 'today' | 'ahead';

export interface WeekDay {
  index: number;
  date: string;
  state: DayState;
  /** 칸 그림 */
  icon: PlanIconName;
  tone: StatKey;
  /** 칸 아래 글자: 바뀜 / 그대로 / 오늘 / 활동 이름 */
  mark: string;
  /** 화면 읽기 */
  label: string;
  /** 남은 요일: 고른 활동 */
  act?: ActKey;
}

export interface WeekGain {
  stat: StatKey;
  value: number;
}

export interface WeekTip {
  label: string;
  day: number;
  act: ActKey;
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

function pickFor(picks: Partial<Record<number, ActKey>>, i: number): ActKey {
  return picks[i] ?? WEEK_PLAN[i];
}

function todayHighlight(): DayActual {
  const run = TODAY_ACTUALS.find((a) => a.id === TODAY_HIGHLIGHT_ID) ?? TODAY_ACTUALS[0];
  return { act: 'run', name: run.label, icon: run.icon, tone: run.tone === 'muted' ? 'fatigue' : run.tone, rawText: run.rawText };
}

function weekForecast(
  base: Base,
  answer: AnswerKey | null,
  picks: Partial<Record<number, ActKey>>,
): HeroMoodResult {
  const lastDay = shiftIsoDate(base.weekStart, 6);
  const todayRecords = [
    ...todayActuals(answer).map((a) => blockRecord(a, base.today, 'real')),
    ...aheadPlans().map((p) => blockRecord(p, base.today, 'plan')),
  ];
  const aheadRecords = [];
  for (let i = base.todayIndex + 1; i < 7; i++) {
    aheadRecords.push(eveningRecord(ACTS[pickFor(picks, i)].rawText, shiftIsoDate(base.weekStart, i), 'pick'));
  }
  return mood(base, [...base.before, ...todayRecords, ...aheadRecords], lastDay);
}

/** 남은 저녁의 능력치 변화 합: 오른 것 큰 순서로 셋 + 피로도 (시안 gains()) */
function weekGains(ahead: number[], picks: Partial<Record<number, ActKey>>): WeekGain[] {
  const sum = new Map<StatKey, number>();
  for (const i of ahead) {
    for (const [stat, v] of ACTS[pickFor(picks, i)].fx) sum.set(stat, (sum.get(stat) ?? 0) + v);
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
function weekTip(
  base: Base,
  answer: AnswerKey | null,
  picks: Partial<Record<number, ActKey>>,
  ahead: number[],
  forecast: HeroMood,
): WeekTip | null {
  if (ahead.length === 0) return null;
  let tip: WeekTip | null = null;
  if (forecast === 'tired') {
    const day = ahead[ahead.length - 1];
    if (pickFor(picks, day) !== 'rest') tip = { label: `${josa(WEEKDAY_FULL[day], '은', '는')} 쉬는 날로 두기`, day, act: 'rest' };
  } else if (forecast === 'stiff' || forecast === 'full') {
    const moving: ActKey[] = ['run', 'walk', 'stretch'];
    const free = [...ahead].reverse().find((d) => !moving.includes(pickFor(picks, d)));
    if (free !== undefined) tip = { label: `${WEEKDAY_FULL[free]}에 걷기 넣기`, day: free, act: 'walk' };
  }
  if (!tip) return null;
  const after = weekForecast(base, answer, { ...picks, [tip.day]: tip.act }).mood;
  return after === forecast ? null : tip;
}

function weekRetro(base: Base, nowMood: HeroMood): string {
  const past = pastDays(base.todayIndex);
  const changed = past.find((d) => d.actual.act !== d.plan);
  const keptDays = past.filter((d) => d.actual.act === d.plan && d.actual.keptLine);
  // 바뀐 날 다음에 그대로 한 날을 먼저 (시안: 월 바뀜 → 화 그대로)
  const kept = keptDays.find((d) => !changed || d.i > changed.i) ?? keptDays[0];
  const today = todayHighlight();
  const head = changed
    ? `${WEEKDAY_FULL[changed.i]} ${josa(ACTS[changed.plan].name, '은', '는')} ${euro(changed.actual.name)} 바뀌었지만, `
    : '';
  const tail = kept ? ` ${WEEKDAY_FULL[kept.i]} ${kept.actual.keptLine}.` : '';
  return `${head}오늘 ${euro(today.name)} ${TODAY_SAY[nowMood]}!${tail}`;
}

export function makeWeek(
  base: Base,
  answer: AnswerKey | null,
  picks: Partial<Record<number, ActKey>>,
  nowMood: HeroMood,
): WeekModel {
  const past = pastDays(base.todayIndex);
  const days: WeekDay[] = WEEK_PLAN.map((_, i) => {
    const date = shiftIsoDate(base.weekStart, i);
    const name = WEEKDAY_FULL[i];
    if (i < base.todayIndex) {
      const tpl = past[i];
      const same = tpl.actual.act === tpl.plan;
      const plan = ACTS[tpl.plan].name;
      return {
        index: i,
        date,
        state: 'past',
        icon: tpl.actual.icon,
        tone: tpl.actual.tone,
        mark: same ? '그대로' : '바뀜',
        label: same
          ? `${name}, ${plan} 계획대로 했어요`
          : `${name}, ${josa(plan, '이', '가')} ${euro(tpl.actual.name)} 바뀌었어요`,
      };
    }
    if (i === base.todayIndex) {
      const t = todayHighlight();
      return { index: i, date, state: 'today', icon: t.icon, tone: t.tone, mark: '오늘', label: `오늘 ${name}, ${t.name}` };
    }
    const act = ACTS[pickFor(picks, i)];
    return { index: i, date, state: 'ahead', icon: act.icon, tone: act.tone, mark: act.name, label: `${name} 저녁, ${act.name}`, act: act.key };
  });

  const ahead = days.filter((d) => d.state === 'ahead').map((d) => d.index);
  const forecast = weekForecast(base, answer, picks);
  const lastName = WEEKDAY_FULL[6];
  return {
    weekStart: base.weekStart,
    days,
    ahead,
    forecast,
    line: `이대로면 ${lastName} 밤엔 ${FORECAST[forecast.mood]}`,
    gains: weekGains(ahead, picks),
    tip: weekTip(base, answer, picks, ahead, forecast.mood),
    retro: weekRetro(base, nowMood),
  };
}
