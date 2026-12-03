import { extractActivities } from './adventureEngine';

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

export interface HeroMoodCopy {
  /** 모습 이름 (모습 태그) */
  name: string;
  /** 오늘 화면 큰 한 줄 */
  line: string;
  /** 돌아오는 길 — 이 모습에서 해 볼 만한 행동 하나 */
  wayBack: string;
  /** 그림 대체 텍스트 */
  alt: string;
  /** 누르면 하는 인사 */
  hi: string;
  /** 움직임 설명 (접근성·문서용) */
  motion: string;
}

/** 시안 F hero.js MOODS + states.html "돌아오는 길". 카피 톤: 진단·비교·낙인 금지. */
export const HERO_MOOD_COPY: Record<HeroMood, HeroMoodCopy> = {
  lively: {
    name: '활기',
    line: '몸이 가벼워요. 오늘도 신나게!',
    wayBack: '지금처럼 지내면 그대로예요',
    alt: '손을 흔들며 통통 뛰는 윤슬',
    hi: '안녕! 오늘은 뭐 했어?',
    motion: '통통 뛰며 손을 흔들어요',
  },
  rest: {
    name: '푹 쉬는 중',
    line: '담요 덮고 푹 자는 중이에요',
    wayBack: '한 줄만 남기면 바로 일어나요',
    alt: '담요를 덮고 쿠션에서 곤히 자는 윤슬',
    hi: '음냐… 한 줄 남겨 줄래?',
    motion: '담요 속에서 숨 쉬고, z가 떠올라요',
  },
  stiff: {
    name: '찌뿌둥',
    line: '몸이 조금 뻐근해요',
    wayBack: '10분 걷기면 풀려요',
    alt: '나뭇가지 지팡이를 짚고 허리를 두드리며 천천히 걷는 윤슬',
    hi: '끙차, 그래도 안녕!',
    motion: '지팡이를 짚고 천천히 걸어요',
  },
  full: {
    name: '든든하고 느긋',
    line: '배부르고 느긋한 저녁이에요',
    wayBack: '산책 20분이면 가뿐해져요',
    alt: '빈 그릇 옆에 앉아 배를 토닥이며 꾸벅 조는 윤슬',
    hi: '잘 먹었다~ 안녕!',
    motion: '배를 토닥이다 꾸벅 졸아요',
  },
  tired: {
    name: '지쳐 있음',
    line: '오늘은 조금 지쳤어요',
    wayBack: '일찍 자는 것도 회복이에요',
    alt: '어깨가 축 처진 채 천천히 숨 쉬는 윤슬',
    hi: '와 줘서 고마워',
    motion: '어깨가 처지고 숨이 느려요',
  },
  recover: {
    name: '개운한 회복',
    line: '땀 흘리고 나니 개운해요!',
    wayBack: '오늘 밤 자고 나면 활기로 돌아와요',
    alt: '수건을 두르고 기지개를 쭉 켜는 윤슬',
    hi: '개운해! 안녕!',
    motion: '기지개를 켜면 반짝여요',
  },
};

// ── 기록 분류 (지금은 키워드, 나중에 Jev) ─────────────────────────

export type RecordKind = 'exercise' | 'meal' | 'work' | 'rest';

export interface RecordSignals {
  kinds: RecordKind[];
  /** "배부르게", "야식"처럼 든든하게 먹었다고 직접 쓴 기록 (든든하고 느긋 판정용) */
  hearty: boolean;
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

/** 키워드로 기록을 운동·식사·업무·휴식으로 나눈다 (여러 개일 수 있음). */
export function classifyRecord(record: HeroRecord): RecordSignals {
  const text = record.rawText ?? '';
  const kinds = new Set<RecordKind>();
  for (const hint of extractActivities(text, record.tags ?? [])) {
    const kind = ENGINE_KIND[hint.id];
    if (kind) kinds.add(kind);
  }
  for (const [kind, pattern] of Object.entries(EXTRA) as [RecordKind, RegExp][]) {
    if (pattern.test(text)) kinds.add(kind);
  }
  const hearty = HEARTY.test(text);
  if (hearty) kinds.add('meal');
  return { kinds: [...kinds], hearty };
}

// ── 규칙 ──────────────────────────────────────────────────────

/**
 * 서버 스타터 팩이 새 계정에 심는 예시 기록의 태그 (entries.activityTags).
 * 일지에 보여 줄 수는 있지만 모습 계산에는 넣지 않는다 — 기록이 없는 첫 화면은 푹 쉬는 중.
 */
export const STARTER_RECORD_TAG = 'starter';

export function isStarterRecord(record: HeroRecord): boolean {
  return record.tags?.includes(STARTER_RECORD_TAG) ?? false;
}

/** 숫자는 여기서만 고친다. 문서: docs/design/F-port-plan.md "캐릭터 모습 규칙" */
export const HERO_MOOD_RULES = {
  /** 마지막 기록 뒤 이 날수를 넘기면 푹 쉬는 중 */
  awayAfterDays: 3,
  /** 업무 비율을 보는 창 (오늘 포함) */
  workWindowDays: 3,
  /** 그 창 안 업무 기록이 이만큼은 있어야 지쳐 있음 (야근 한 번으로 바로 지치지 않게) */
  tiredWorkMin: 2,
  /** 이 피로도 이상이면 지쳐 있음 */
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
  | 'recover' // 지쳐 있음·찌뿌둥·든든 다음에 오늘 운동 → 개운한 회복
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
   * 피로도 0~100 (profile.stats의 fatigue). 없으면 피로도 조건(지쳐 있음 70↑, 활기 60 미만)을 보지 않는다.
   * 지금 서버 프로필에 피로도가 없어서 앱은 넘기지 않는다.
   */
  fatigue?: number;
}

export interface HeroMoodResult {
  mood: HeroMood;
  rule: HeroMoodRule;
  /** 이 모습의 근거가 된 기록 (최근순) */
  evidence: HeroRecord[];
  /** rule이 'recover'일 때, 오늘 운동하기 바로 전 모습 */
  previous?: HeroMoodResult;
  facts: {
    /** 마지막 기록 뒤 지난 날 (기록 없으면 null) */
    daysSinceLast: number | null;
    /** 최근 7일 중 기록한 날 */
    daysRecorded7: number;
    /** 최근 7일 운동 기록 수 */
    exercise7: number;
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

function evaluate(
  items: Classified[],
  fatigue: number,
  useMeal: boolean,
  useWork: boolean,
  today: string,
  classify: RecordClassifier,
): HeroMoodResult {
  const R = HERO_MOOD_RULES;
  const within = (days: number) => items.filter((i) => i.ago < days);
  const has = (i: Classified, kind: RecordKind) => i.signals.kinds.includes(kind);
  const pick = (list: Classified[]) => list.map((i) => i.record);

  const daysSinceLast = items.length > 0 ? items[0].ago : null;
  const week = within(R.steadyWindowDays);
  const daysRecorded7 = new Set(week.map((i) => i.ago)).size;
  const exerciseWeek = week.filter((i) => has(i, 'exercise'));
  const facts = { daysSinceLast, daysRecorded7, exercise7: exerciseWeek.length };
  const result = (mood: HeroMood, rule: HeroMoodRule, evidence: HeroRecord[] = []) => ({
    mood,
    rule,
    evidence,
    facts,
  });

  if (daysSinceLast === null) return result('rest', 'no-records');
  if (daysSinceLast > R.awayAfterDays) return result('rest', 'away', [items[0].record]);

  // 개운한 회복: 오늘 운동했고, 그 운동 전 모습이 지쳐 있음·찌뿌둥·든든하고 느긋
  const todayExercise = items.filter((i) => i.ago === 0 && has(i, 'exercise'));
  if (todayExercise.length > 0) {
    const before = computeHeroMood({
      records: items.filter((i) => !todayExercise.includes(i)).map((i) => i.record),
      today,
      fatigue,
      useMeal,
      useWork,
      classify,
    });
    if (before.mood === 'tired' || before.mood === 'stiff' || before.mood === 'full') {
      return { ...result('recover', 'recover', pick(todayExercise)), previous: before };
    }
  }

  const recent = within(R.workWindowDays);
  const work = recent.filter((i) => has(i, 'work'));
  if (useWork && work.length >= R.tiredWorkMin && work.length * 2 > recent.length) {
    return result('tired', 'overwork', pick(work));
  }
  if (fatigue >= R.tiredFatigue) return result('tired', 'high-fatigue');

  if (useMeal) {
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
 * 스타터 예시 기록(isStarterRecord)과 앞날짜 기록은 세지 않는다.
 * 여러 조건이 겹치면 위에서부터: 푹 쉬는 중 → 개운한 회복 → 지쳐 있음 → 든든하고 느긋 → 찌뿌둥 → 활기.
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
    .sort(newestFirst);
  return evaluate(
    items,
    input.fatigue ?? 0,
    input.useMeal ?? true,
    input.useWork ?? true,
    input.today,
    classify,
  );
}

/** 기록 하나를 더했을 때 모습이 어떻게 바뀌는지 (기록 결과 화면의 모습 바뀜 연출용) */
export function computeHeroMoodChange(
  input: HeroMoodInput,
  added: HeroRecord,
): { from: HeroMoodResult; to: HeroMoodResult; changed: boolean } {
  const from = computeHeroMood(input);
  const to = computeHeroMood({ ...input, records: [...input.records, added] });
  return { from, to, changed: from.mood !== to.mood };
}
