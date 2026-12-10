import { entryKindByRules, extractActivities } from './adventureEngine';
import { computeFatigue, fatigueClock, fatigueEffect, isRestRecovery, type FatigueClock } from './fatigue';
import { isStarterRecord } from './starterRecord';
import { type EntryKind, isUndoneKind, recordIntent } from './undone';

export { isStarterRecord, STARTER_RECORD_TAG } from './starterRecord';

/**
 * 윤슬(캐릭터)의 여섯 모습과, 최근 기록으로 지금 모습을 정하는 규칙.
 *
 * 원칙 (docs/GAME_SYSTEM.md 보상 철학):
 * - 모습은 그림과 제안 한 줄만 바꾼다. 경험치·능력치·재화·연속 기록은 여기서 읽지도 바꾸지도 않는다.
 * - 지치거나 쉰 모습도 벌이 아니다. 모든 모습에 "돌아오는 길"이 한 줄씩 있다.
 *
 * 규칙 원본: design/mockups/e-pixel/states.html "상태 규칙 초안", f-hero/states.html.
 * 기록을 운동·식사·업무·휴식으로 나누는 일은 지금은 키워드(classifyRecord)가 하고,
 * 나중에 Jev 판정으로 바꾼다 — HeroRecord.signals를 채워 넘기거나 options.classify를 바꾸면 된다.
 */

export type HeroMood = 'lively' | 'rest' | 'stiff' | 'full' | 'tired' | 'recover';

export const HERO_MOODS: readonly HeroMood[] = ['lively', 'rest', 'stiff', 'full', 'tired', 'recover'];

/**
 * 모습마다 모든 테마가 같은 말. 큰 한 줄(line)·인사(hi)·그림 대체 텍스트(alt)는 테마 글(ThemeText.mood)에 있다 —
 * 모습 이름은 일지·계획·결과가 같이 쓰는 공통 말이고, 돌아오는 길은 현실 행동 제안이라 세계관이 바뀌어도 같다.
 */
export interface HeroMoodCopy {
  /** 모습 이름 (모습 태그) */
  name: string;
  /** 돌아오는 길 — 이 모습에서 해 볼 만한 행동 하나 */
  wayBack: string;
  /** 움직임 설명 (접근성·문서용) */
  motion: string;
}

/** 시안 F hero.js MOODS + states.html "돌아오는 길". 카피 톤: 진단·비교·낙인 금지. */
export const HERO_MOOD_COPY: Record<HeroMood, HeroMoodCopy> = {
  lively: {
    name: '활기',
    wayBack: '지금처럼 지내면 그대로예요',
    motion: '통통 뛰며 손을 흔들어요',
  },
  rest: {
    name: '푹 쉬는 중',
    wayBack: '한 줄만 남기면 바로 일어나요',
    motion: '담요 속에서 숨 쉬고, z가 떠올라요',
  },
  stiff: {
    name: '찌뿌둥',
    wayBack: '10분 걷기면 풀려요',
    motion: '지팡이를 짚고 천천히 걸어요',
  },
  full: {
    name: '든든하고 느긋',
    wayBack: '산책 20분이면 가뿐해져요',
    motion: '배를 토닥이다 꾸벅 졸아요',
  },
  tired: {
    name: '지쳐 있음',
    wayBack: '일찍 자는 것도 회복이에요',
    motion: '어깨가 처지고 숨이 느려요',
  },
  recover: {
    name: '개운한 회복',
    wayBack: '오늘 밤 자고 나면 활기로 돌아와요',
    motion: '기지개를 켜면 반짝여요',
  },
};

// ── 기록 분류 (지금은 키워드, 나중에 Jev) ─────────────────────────

export type RecordKind = 'exercise' | 'meal' | 'work' | 'rest';

export interface RecordSignals {
  kinds: RecordKind[];
  /** "배부르게", "야식"처럼 든든하게 먹었다고 직접 쓴 기록 (든든하고 느긋 판정용) */
  hearty: boolean;
  /**
   * 하기 싫은 마음·해야 할 일·안 한 일을 적었고 해낸 일은 쓰지 않았다 ("일 해야 되는데 너무 귀찮다", undone.ts).
   * "운동 가기 싫었는데 갔다"는 아니다. 오늘 기록이 이렇고 운동·업무가 없으면 지쳐 있음 (docs/GAME_SYSTEM.md 23절)
   */
  reluctant?: boolean;
  /**
   * 가는 중·할 거야·생각만 쓴 기록 (기록 종류 plan·thought, docs/GAME_SYSTEM.md 23절) — 모습 계산에서 빼고 본다.
   * "스쿼시 치러 갑니다"가 오늘 마지막 기록이 되어 지쳐 있음을 활기로 바꾸지 않게
   */
  inert?: boolean;
}

export interface HeroRecord {
  id: string;
  /** 기록한 날 (로컬 yyyy-mm-dd) */
  date: string;
  /** 같은 날 안에서 순서를 정할 때만 쓴다 */
  createdAt?: string;
  /** 원문 — 소유자 기기/서버 안에서만. 공유 카드나 로그로 내보내지 않는다. */
  rawText?: string;
  /** moodTags + activityTags (예: 'workout', 'tired') */
  tags?: string[];
  /** 이미 나뉜 결과(Jev/서버). 있으면 키워드 분류를 건너뛴다. */
  signals?: RecordSignals;
  /**
   * 결정기가 정한 기록 종류 (docs/GAME_SYSTEM.md 23절). 한 일이 없는 종류("스쿼시 치러 갑니다")면 운동·업무·식사·쉼으로 세지 않는다.
   * 없으면 원문 규칙으로 본다
   */
  kind?: EntryKind;
}

export type RecordClassifier = (record: HeroRecord) => RecordSignals;

/** 보상 엔진(ACTIVITIES)의 활동 id → 모습 판정용 분류 */
const ENGINE_KIND: Record<string, RecordKind> = {
  workout: 'exercise',
  meal: 'meal',
  work: 'work',
  meeting: 'work',
  rest: 'rest',
};

// 보상 엔진 키워드에 없는 말들. 보상 계산은 건드리지 않으려고 여기 따로 둔다.
// 휴식은 따로 두지 않는다 — 잠·쉼은 보상도 받아야 해서 엔진 rest 키워드가 유일한 기준이다.
const EXTRA: Partial<Record<RecordKind, RegExp>> = {
  exercise:
    /걷기|산책|\d+\s*분\s*(?:동안\s*)?걸었|걸어서 (?:출근|퇴근|왔|갔)|뛰었|뛰고|조깅|스트레칭|자전거|\d+(?:\.\d+)?\s*(?:km|킬로)|홈트|스쿼트|클라이밍|줄넘기|배드민턴|테니스|축구|농구|계단 오르/,
  meal: /먹었|먹고|밥|라면|곱창|치킨|피자|고기|회식|브런치|간식|디저트|배부르|배불러|야식/,
  work: /근무|잔업|당직|보고서|일하고|일하느라/,
};

const HEARTY = /배부르|배불러|배불렀|과식|야식|잔뜩 먹|많이 먹|배 ?터지|든든하게 먹/;

/** 키워드로 기록을 운동·식사·업무·휴식으로 나눈다 (여러 개일 수 있음). 안 한 일 마디("운동 가야 하는데")는 세지 않는다 */
export function classifyRecord(record: HeroRecord): RecordSignals {
  // 결정기가 한 일이 없는 기록으로 봤다 — 하기 싫은 마음이면 그 신호, 계획·생각만이면 모습 계산에서 뺀다
  if (record.kind && isUndoneKind(record.kind)) {
    return { kinds: [], hearty: false, ...(record.kind === 'reluctant' ? { reluctant: true } : { inert: true }) };
  }
  const raw = record.rawText ?? '';
  // 원문 규칙으로도 가는 중·할 거야만 쓴 기록이면 뺀다
  if (!record.kind && raw && entryKindByRules(raw, record.tags ?? []) === 'plan') return { kinds: [], hearty: false, inert: true };
  const intent = recordIntent(raw);
  const text = intent.doneText;
  const kinds = new Set<RecordKind>();
  for (const hint of extractActivities(raw, record.tags ?? [])) {
    const kind = ENGINE_KIND[hint.id];
    if (kind) kinds.add(kind);
  }
  for (const [kind, pattern] of Object.entries(EXTRA) as [RecordKind, RegExp][]) {
    if (pattern.test(text)) kinds.add(kind);
  }
  const hearty = HEARTY.test(text);
  if (hearty) kinds.add('meal');
  // 결정기가 한 일(섞임 포함)로 봤으면 하기 싫은 마음 신호는 없다
  const reluctant = !record.kind && intent.reluctant && !intent.saidDone;
  return { kinds: [...kinds], hearty, ...(reluctant ? { reluctant } : {}) };
}

// ── 규칙 ──────────────────────────────────────────────────────

/** 숫자는 여기서만 고친다. 문서: docs/GAME_SYSTEM.md 9절, docs/design/F-port-plan.md "캐릭터 모습 규칙" */
export const HERO_MOOD_RULES = {
  /** 마지막 기록 뒤 이 날수를 넘기면 푹 쉬는 중 */
  awayAfterDays: 3,
  /** 업무 비율을 보는 창 (오늘 포함) */
  workWindowDays: 3,
  /** 그 창 안 업무 기록이 이만큼은 있어야 지쳐 있음 (야근 한 번으로 바로 지치지 않게) */
  tiredWorkMin: 2,
  /** 이 피로도 이상이면 지쳐 있음. 기록 하나가 올리는 몫은 45까지라 야근 한 번으로는 닿지 않는다 (fatigue.ts) */
  tiredFatigue: 70,
  /** 든든 판정 창과, 그 안에서 든든하게 먹었다고 쓴 날 수 */
  heartyWindowDays: 2,
  heartyDays: 2,
  /** 꾸준함: 최근 7일 중 기록한 날 */
  steadyWindowDays: 7,
  steadyDays: 4,
  /** 찌뿌둥: 이 기간 운동 기록이 없으면 */
  noExerciseDays: 5,
  /** 활기: 7일 안 운동 기록 수, 피로도 상한(미만) */
  livelyExercise: 2,
  livelyFatigueBelow: 60,
} as const;

/** 어떤 규칙으로 정해졌는지 — 화면이 "이렇게 된 이유"를 쓸 때 쓴다 */
export type HeroMoodRule =
  | 'no-records' // 기록이 아직 없음 → 푹 쉬는 중
  | 'away' // 마지막 기록 뒤 3일 넘게 → 푹 쉬는 중
  | 'recover' // 지쳐 있음·찌뿌둥·든든 다음에 오늘 운동, 또는 지쳐 있음 다음에 오늘 잠·쉼 → 개운한 회복
  | 'reluctant' // 오늘 마지막 기록이 하기 싫은 마음·안 한 일이고 운동·업무는 하지 않음 → 지쳐 있음
  | 'overwork' // 최근 3일 기록 중 업무가 2건 이상이고 절반 넘음 → 지쳐 있음
  | 'high-fatigue' // 피로도 70 이상 → 지쳐 있음
  | 'hearty' // 최근 2일 모두 든든하게 먹었다고 씀 → 든든하고 느긋
  | 'no-exercise' // 꾸준히 기록하는데 5일째 운동 없음 → 찌뿌둥
  | 'steady-active' // 꾸준히 기록 + 운동 2번 이상 + 피로도 60 미만 → 활기
  | 'default'; // 위에 안 걸림 → 활기

export interface HeroMoodOptions {
  /** 식사 기록을 모습에 반영 (설정에서 끌 수 있게) — 기본 true */
  useMeal?: boolean;
  /** 업무 기록을 모습에 반영 (설정에서 끌 수 있게) — 기본 true */
  useWork?: boolean;
  /** 기록 분류기. 기본은 키워드(classifyRecord). Jev로 바꿀 자리. */
  classify?: RecordClassifier;
}

export interface HeroMoodInput extends HeroMoodOptions {
  records: readonly HeroRecord[];
  /** 기준일 (로컬 yyyy-mm-dd) */
  today: string;
  /**
   * 지금 시각 — 피로도가 시간에 따라 내려가서 필요하다. 앱 화면은 기기 시각을 넘긴다.
   * 없으면 기준일 아침 8시와 마지막 기록 중 늦은 때 (일지 줄은 "그 기록 직후", 계획의 내일은 "내일 아침").
   */
  now?: FatigueClock;
  /** 피로도 0~100을 정해 넘길 때만 (테스트). 없으면 같은 기록과 시각으로 computeFatigue가 정한다 */
  fatigue?: number;
}

export interface HeroMoodResult {
  mood: HeroMood;
  rule: HeroMoodRule;
  /** 이 모습의 근거가 된 기록 (최근순) */
  evidence: HeroRecord[];
  /** rule이 'recover'일 때, 오늘 운동하거나 쉬기 바로 전 모습 */
  previous?: HeroMoodResult;
  facts: {
    /** 마지막 기록 뒤 지난 날 (기록 없으면 null) */
    daysSinceLast: number | null;
    /** 최근 7일 중 기록한 날 */
    daysRecorded7: number;
    /** 최근 7일 운동 기록 수 */
    exercise7: number;
    /** 이 모습을 정할 때 본 피로도 (0~100) — 캐릭터 화면의 피로도 줄도 이 값이다 */
    fatigue: number;
  };
}

function dayNumber(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
}

interface Classified {
  record: HeroRecord;
  ago: number; // 오늘이 0
  signals: RecordSignals;
}

function newestFirst(a: Classified, b: Classified): number {
  if (a.ago !== b.ago) return a.ago - b.ago;
  return (b.record.createdAt ?? '').localeCompare(a.record.createdAt ?? '');
}

interface Context {
  /** 정해 넘긴 피로도 (없으면 기록으로 계산) */
  fixedFatigue: number | undefined;
  /** 피로도를 잴 시각 — 회복 판정의 "그 전 모습"도 같은 시각으로 잰다 */
  now: number;
  useMeal: boolean;
  useWork: boolean;
  today: string;
  classify: RecordClassifier;
}

function evaluate(items: Classified[], ctx: Context): HeroMoodResult {
  const R = HERO_MOOD_RULES;
  const within = (days: number) => items.filter((i) => i.ago < days);
  const has = (i: Classified, kind: RecordKind) => i.signals.kinds.includes(kind);
  const pick = (list: Classified[]) => list.map((i) => i.record);

  const fatigue =
    ctx.fixedFatigue ?? computeFatigue({ records: pick(items), today: ctx.today, now: ctx.now });
  const daysSinceLast = items.length > 0 ? items[0].ago : null;
  const week = within(R.steadyWindowDays);
  const daysRecorded7 = new Set(week.map((i) => i.ago)).size;
  const exerciseWeek = week.filter((i) => has(i, 'exercise'));
  const facts = { daysSinceLast, daysRecorded7, exercise7: exerciseWeek.length, fatigue };
  const result = (mood: HeroMood, rule: HeroMoodRule, evidence: HeroRecord[] = []) => ({
    mood,
    rule,
    evidence,
    facts,
  });

  if (daysSinceLast === null) return result('rest', 'no-records');
  if (daysSinceLast > R.awayAfterDays) return result('rest', 'away', [items[0].record]);

  // 개운한 회복: 오늘 돌아오는 길을 걸었고, 그 전 모습이
  // - 지쳐 있음·찌뿌둥·든든하고 느긋인데 오늘 운동했거나
  // - 지쳐 있음인데 오늘 자거나 쉬었다 (일·야근·밤샘·잠 설침이 섞인 기록 — "야근하고 바로 잤다",
  //   "한숨도 못 자고 누워 있었다" — 은 세지 않는다. 모습은 돌아왔는데 피로도는 오르는 일이 없게)
  const moved = items.filter((i) => i.ago === 0 && has(i, 'exercise'));
  const rested = items.filter(
    (i) => i.ago === 0 && has(i, 'rest') && !has(i, 'work') && isRestRecovery(i.record) && !moved.includes(i),
  );
  if (moved.length + rested.length > 0) {
    const before = computeHeroMood({
      records: items.filter((i) => !moved.includes(i) && !rested.includes(i)).map((i) => i.record),
      today: ctx.today,
      now: ctx.now,
      fatigue: ctx.fixedFatigue,
      useMeal: ctx.useMeal,
      useWork: ctx.useWork,
      classify: ctx.classify,
    });
    const wayBack =
      before.mood === 'tired'
        ? items.filter((i) => moved.includes(i) || rested.includes(i))
        : before.mood === 'stiff' || before.mood === 'full'
          ? moved
          : [];
    if (wayBack.length > 0) {
      return { ...result('recover', 'recover', pick(wayBack)), previous: before };
    }
  }

  // 하기 싫은 마음: 오늘 마지막 기록이 "일 해야 되는데 너무 귀찮다"처럼 하기 싫은 마음·안 한 일이고,
  // 그 기록에 운동·업무가 없다 ("귀찮았지만 운동했다"는 운동한 기록). 이야기·칩과 같은 말을 하도록 지쳐 있음
  const last = items[0];
  if (last.ago === 0 && last.signals.reluctant && !has(last, 'exercise') && !has(last, 'work')) {
    return result('tired', 'reluctant', [last.record]);
  }

  const recent = within(R.workWindowDays);
  const work = recent.filter((i) => has(i, 'work'));
  if (ctx.useWork && work.length >= R.tiredWorkMin && work.length * 2 > recent.length) {
    return result('tired', 'overwork', pick(work));
  }
  if (fatigue >= R.tiredFatigue) {
    // 근거는 최근 3일의 애쓴 기록 — "이렇게 된 이유"가 날짜를 쓴다 (모습 옆 한 줄은 까닭을 짚지 않는다)
    return result('tired', 'high-fatigue', pick(recent.filter((i) => fatigueEffect(i.record).load > 0)));
  }

  if (ctx.useMeal) {
    const hearty = within(R.heartyWindowDays).filter((i) => i.signals.hearty);
    if (new Set(hearty.map((i) => i.ago)).size >= R.heartyDays) {
      return result('full', 'hearty', pick(hearty));
    }
  }

  if (daysRecorded7 >= R.steadyDays) {
    if (!within(R.noExerciseDays).some((i) => has(i, 'exercise'))) {
      return result('stiff', 'no-exercise', pick(within(R.noExerciseDays)));
    }
    if (exerciseWeek.length >= R.livelyExercise && fatigue < R.livelyFatigueBelow) {
      return result('lively', 'steady-active', pick(exerciseWeek));
    }
  }

  return result('lively', 'default');
}

/**
 * 최근 기록으로 지금 모습을 정한다. 순수 함수 — 입력을 바꾸지 않고, 보상 값은 다루지 않는다.
 * 스타터 예시 기록(isStarterRecord)과 앞날짜 기록은 세지 않는다. 피로도는 같은 기록과 시각으로 정한다(fatigue.ts).
 * 여러 조건이 겹치면 위에서부터: 푹 쉬는 중 → 개운한 회복 → 지쳐 있음(하기 싫은 마음·업무·피로도) → 든든하고 느긋 → 찌뿌둥 → 활기.
 */
export function computeHeroMood(input: HeroMoodInput): HeroMoodResult {
  const classify = input.classify ?? classifyRecord;
  const todayNum = dayNumber(input.today);
  const items: Classified[] = input.records
    .filter((record) => !isStarterRecord(record))
    .map((record) => ({
      record,
      ago: todayNum - dayNumber(record.date),
      signals: record.signals ?? classify(record),
    }))
    .filter((i) => i.ago >= 0) // 앞날짜 기록은 무시
    .filter((i) => !i.signals.inert) // 계획·생각만 쓴 기록은 모습을 움직이지 않는다
    .sort(newestFirst);
  return evaluate(items, {
    fixedFatigue: input.fatigue,
    now: fatigueClock(input.records, input.today, input.now),
    useMeal: input.useMeal ?? true,
    useWork: input.useWork ?? true,
    today: input.today,
    classify,
  });
}

/** 기록 하나를 더했을 때 모습이 어떻게 바뀌는지 (기록 결과 화면의 모습 바뀜 연출용). 앞뒤를 같은 시각으로 잰다 */
export function computeHeroMoodChange(
  input: HeroMoodInput,
  added: HeroRecord,
): { from: HeroMoodResult; to: HeroMoodResult; changed: boolean } {
  const records = [...input.records, added];
  const now = fatigueClock(records, input.today, input.now);
  const from = computeHeroMood({ ...input, now });
  const to = computeHeroMood({ ...input, records, now });
  return { from, to, changed: from.mood !== to.mood };
}
