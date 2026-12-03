/**
 * 계획 탭 목업과 화면 상태 — 시안 F planner.html / planner-week.html.
 *
 * 계획 API가 아직 없어서 하루 시간표와 이번 주 저녁 칸은 여기 목업이다. 상태는 화면 안에만 있고
 * 앱을 다시 켜면 처음으로 돌아간다. 계획 API가 생기면 이 파일의 목업을 API 응답으로 바꾼다.
 *
 * 윤슬 모습 미리보기는 목업 칸마다 붙은 rawText를 가짜 기록으로 만들어 computeHeroMood로 계산한다
 * (src/components/plan/model.ts). 이 가짜 기록은 화면 계산에만 쓰고 앱 기록·서버에는 넣지 않는다.
 * rawText는 classifyRecord 키워드에 맞춰 적었다 — 보이지 않는 문장이라 카피 톤과는 상관없다.
 */
import { useReducer } from 'react';

import type { StatKey } from '@/types';

export type PlanIconName =
  | 'music'
  | 'pot'
  | 'route'
  | 'leaf'
  | 'moon'
  | 'clock'
  | 'cup'
  | 'chat'
  | 'sun'
  | 'pen'
  | 'check'
  | 'people'
  | 'book'
  | 'cloud';

/** 칸 색: 능력치 색, 식사는 시안 .blk--meal처럼 흐린 회색 */
export type PlanTone = StatKey | 'muted';

/** 시안의 지금 시각 (21:40). 시간표·묻기 카드가 이 시각에 맞춰 짜여 있어 실제 시계를 쓰지 않는다. */
export const PLAN_NOW_MIN = 21 * 60 + 40;
/** 시간표 첫 줄 (18시) */
export const PLAN_DAY_START_MIN = 18 * 60;
/** 시간표 줄 수 (18~23시) */
export const PLAN_HOURS = 6;

// ── 오늘: 계획과 실제 ─────────────────────────────────────────

export interface TimeBlock {
  id: string;
  label: string;
  icon: PlanIconName;
  tone: PlanTone;
  /** 18시부터 몇 분 뒤에 시작하는지 (시안 --s) */
  start: number;
  /** 몇 분 동안 (시안 --d) */
  dur: number;
  /** 모습 계산용 가짜 기록 문장 */
  rawText: string;
}

/** 실제 줄의 칸 (이미 한 일) */
export interface ActualBlock extends TimeBlock {
  /** 이 칸이 끝난 뒤 모습 한 줄의 앞부분 — "야근 끝나고" + "조금 지쳐 있었어요" */
  lead: string;
}

/** 계획 줄의 칸 (누르면 그 뒤 모습을 미리 본다) */
export interface PlanSlot extends TimeBlock {
  /** 이미 지난 칸이면, 실제로 한 칸 id */
  actualId?: string;
  /** 끝났는데 아직 답하지 않은 칸 (묻기 카드) */
  ask?: boolean;
  /** 앞으로 할 칸: 모습 한 줄의 앞부분 — "스트레칭까지 하면" + "더 개운해요" */
  lead?: string;
  /** 내일 아침 모습으로 미리 볼 칸 (잠) */
  nextMorning?: boolean;
  /** 누르면 윤슬이 하는 말 */
  say: string;
  /** 화면 읽기용 덧붙임 */
  note?: string;
}

export const TODAY_ACTUALS: ActualBlock[] = [
  { id: 'overtime', label: '야근', icon: 'clock', tone: 'will', start: 0, dur: 80, rawText: '야근', lead: '야근하고' },
  { id: 'dinner', label: '저녁', icon: 'pot', tone: 'muted', start: 80, dur: 30, rawText: '저녁 먹었다', lead: '야근 끝나고' },
  { id: 'run', label: '한강 5km', icon: 'route', tone: 'health', start: 120, dur: 50, rawText: '한강에서 5km 뛰었다', lead: '한강 5km 뛰고' },
];

/** 이번 주 칸에서 "오늘"로 보여 줄 실제 칸 */
export const TODAY_HIGHLIGHT_ID = 'run';

export const TODAY_PLANS: PlanSlot[] = [
  {
    id: 'dinner',
    label: '저녁',
    icon: 'pot',
    tone: 'muted',
    start: 60,
    dur: 40,
    rawText: '저녁 먹기',
    actualId: 'dinner',
    say: '배고팠어…',
    note: '실제로는 20분 뒤에 먹었어요',
  },
  {
    id: 'run',
    label: '한강 러닝',
    icon: 'route',
    tone: 'health',
    start: 100,
    dur: 50,
    rawText: '한강 러닝',
    actualId: 'run',
    say: '바람 시원했어!',
    note: '실제로는 20시부터 5km 뛰었어요',
  },
  {
    id: 'guitar',
    label: '기타 연습',
    icon: 'music',
    tone: 'emotion',
    start: 180,
    dur: 30,
    rawText: '통기타 연습',
    ask: true,
    say: '기타 쳤어?',
  },
  {
    id: 'stretch',
    label: '스트레칭',
    icon: 'leaf',
    tone: 'recovery',
    start: 270,
    dur: 30,
    rawText: '스트레칭 30분',
    lead: '스트레칭까지 하면',
    say: '쭉쭉!',
  },
  {
    id: 'sleep',
    label: '잠',
    icon: 'moon',
    tone: 'intellect',
    start: 300,
    dur: 60,
    rawText: '23시에 일찍 자기',
    lead: '23시에 자면',
    nextMorning: true,
    say: '내일은 쌩쌩!',
  },
];

/** 묻기 카드: 끝난 칸 (기타 연습) */
export const ASK = {
  slotId: 'guitar',
  title: '기타 연습 시간이 끝났어요',
  sub: '21시부터 30분 계획, 어떻게 보냈어요?',
  /** 묻기 칸을 눌렀을 때 위 한 줄 */
  line: '기타 연습은 어떻게 됐어요?',
  hint: '누른 그대로 오늘 기록이 돼요. 못 했어도 쉰 시간으로 남아요.',
  retro: '늦게 퇴근했는데 한강까지 달렸네! 기타는 어떻게 됐어?',
  carry: '기타 연습을 내일 21시로 옮기기',
  carried: '내일 21시에 넣어 뒀어요',
  carrySay: '내일 같이 치자!',
  altSay: '뭐 했어?',
} as const;

export type AnswerKey = 'kept' | 'skipped' | 'sofa' | 'call' | 'walk';

export interface Answer {
  block: ActualBlock;
  /** 기록했어요 줄 */
  done: string;
  say: string;
  gain: { stat: StatKey; value: number };
  /** 오늘 돌아보기 윤슬 한마디 */
  retro: string;
  /** 내일로 옮기기 버튼을 보일지 */
  carry: boolean;
}

/** 시안 ANSWER 그대로. 못 했어도 쉰 시간으로 남고 보상이 있다. */
export const ANSWERS: Record<AnswerKey, Answer> = {
  kept: {
    block: { id: 'answer', label: '기타 연습', icon: 'music', tone: 'emotion', start: 180, dur: 30, rawText: '통기타 연습 30분', lead: '기타 치고' },
    done: '기타 연습 30분을 남겼어요',
    say: '기타 소리 좋았어!',
    gain: { stat: 'emotion', value: 2 },
    retro: '야근하고도 한강 달리고 기타까지 쳤네. 오늘 꽉 찼다!',
    carry: false,
  },
  skipped: {
    block: { id: 'answer', label: '그냥 쉼', icon: 'cloud', tone: 'fatigue', start: 170, dur: 50, rawText: '그냥 쉬었다', lead: '한숨 돌리고' },
    done: '쉰 시간 50분으로 남겼어요',
    say: '괜찮아, 기타는 내일 하자',
    gain: { stat: 'recovery', value: 1 },
    retro: '한강 5km면 오늘은 충분해. 기타는 내일 같이 하자.',
    carry: true,
  },
  sofa: {
    block: { id: 'answer', label: '소파에서 쉼', icon: 'cup', tone: 'recovery', start: 170, dur: 50, rawText: '소파에서 쉬었다', lead: '소파에서 쉬고' },
    done: '소파에서 쉰 50분을 남겼어요',
    say: '푹 쉬었구나!',
    gain: { stat: 'recovery', value: 1 },
    retro: '한강 달리고 소파에서 푹 쉬었네. 기타는 내일 같이 하자.',
    carry: true,
  },
  call: {
    block: { id: 'answer', label: '친구와 통화', icon: 'chat', tone: 'social', start: 170, dur: 50, rawText: '친구와 통화', lead: '친구와 통화하고' },
    done: '친구와 통화한 50분을 남겼어요',
    say: '통화 즐거웠어?',
    gain: { stat: 'social', value: 1 },
    retro: '한강 달리고 친구랑 수다까지. 기타는 내일 같이 하자.',
    carry: true,
  },
  walk: {
    block: { id: 'answer', label: '동네 산책', icon: 'sun', tone: 'health', start: 170, dur: 50, rawText: '동네 산책 50분', lead: '동네 산책하고' },
    done: '동네 산책 50분을 남겼어요',
    say: '밤 산책 좋다!',
    gain: { stat: 'health', value: 1 },
    retro: '한강 뛰고 산책까지 했네! 기타는 내일 같이 하자.',
    carry: true,
  },
};

/** 바꿔서 했어 → 대신 무엇을 했는지 (직접 쓰기는 오늘 탭으로) */
export const ALT_CHOICES: { key: Exclude<AnswerKey, 'kept' | 'skipped'>; label: string; icon: PlanIconName; tone: PlanTone }[] = [
  { key: 'sofa', label: '소파에서 쉼', icon: 'cup', tone: 'recovery' },
  { key: 'call', label: '친구와 통화', icon: 'chat', tone: 'social' },
  { key: 'walk', label: '동네 산책', icon: 'sun', tone: 'health' },
];

/** 답한 기록에 붙는 경험치 (시안 +10 XP) */
export const ANSWER_XP = 10;

// ── 이번 주: 저녁 칸 ─────────────────────────────────────────

export type ActKey = 'run' | 'walk' | 'guitar' | 'cook' | 'study' | 'meet' | 'stretch' | 'rest';

export interface PlanAct {
  key: ActKey;
  name: string;
  icon: PlanIconName;
  tone: StatKey;
  /** 고르기 칸 아래 작은 글자 */
  hint: { stat: StatKey; value: number };
  /** 능력치 변화 (순서대로 더한다, 시안 ACTS.fx) */
  fx: readonly (readonly [StatKey, number])[];
  say: string;
  rawText: string;
}

/** 활동 고르기 8개 — 쉬는 날도 보상(회복 +3)이 있다. */
export const ACTS: Record<ActKey, PlanAct> = {
  run: { key: 'run', name: '러닝', icon: 'route', tone: 'health', hint: { stat: 'health', value: 3 }, fx: [['health', 3], ['will', 1], ['fatigue', 4]], say: '달리자!', rawText: '러닝 50분' },
  walk: { key: 'walk', name: '걷기', icon: 'sun', tone: 'health', hint: { stat: 'health', value: 1 }, fx: [['health', 1], ['recovery', 1], ['fatigue', -1]], say: '바람 쐬러 가자', rawText: '동네 걷기 30분' },
  guitar: { key: 'guitar', name: '통기타', icon: 'music', tone: 'emotion', hint: { stat: 'emotion', value: 2 }, fx: [['emotion', 2], ['fatigue', -1]], say: '이번엔 F코드!', rawText: '통기타 연습' },
  cook: { key: 'cook', name: '요리', icon: 'pot', tone: 'recovery', hint: { stat: 'recovery', value: 1 }, fx: [['recovery', 1], ['emotion', 1]], say: '맛있겠다!', rawText: '직접 요리해서 든든하게 먹기' },
  study: { key: 'study', name: '영어', icon: 'book', tone: 'intellect', hint: { stat: 'intellect', value: 2 }, fx: [['intellect', 2], ['fatigue', 1]], say: '하나씩 해 보자', rawText: '영어 공부 30분' },
  meet: { key: 'meet', name: '모임', icon: 'people', tone: 'social', hint: { stat: 'social', value: 2 }, fx: [['social', 2], ['emotion', 1], ['fatigue', 1]], say: '누구 만나?', rawText: '친구들 모임' },
  stretch: { key: 'stretch', name: '스트레칭', icon: 'leaf', tone: 'recovery', hint: { stat: 'fatigue', value: -2 }, fx: [['recovery', 1], ['health', 1], ['fatigue', -2]], say: '쭉쭉!', rawText: '스트레칭 30분' },
  rest: { key: 'rest', name: '쉬는 날', icon: 'moon', tone: 'intellect', hint: { stat: 'recovery', value: 3 }, fx: [['recovery', 3], ['fatigue', -6]], say: '푹 쉬자', rawText: '쉬는 날, 집에서 푹 쉬기' },
};

export const ACT_ORDER: ActKey[] = ['run', 'walk', 'guitar', 'cook', 'study', 'meet', 'stretch', 'rest'];

/** 지난 저녁에 실제로 한 일 */
export interface DayActual {
  /** 계획한 활동과 같으면 "그대로" */
  act?: ActKey;
  name: string;
  icon: PlanIconName;
  tone: StatKey;
  rawText: string;
  /** "화요일 기타도 계획대로 쳤고" 처럼 그대로 한 날을 말할 때 */
  keptLine?: string;
}

/** 남은 요일의 기본 계획 (월~일, 시안: 금 모임, 토 러닝, 일 쉬는 날) */
export const WEEK_PLAN: ActKey[] = ['run', 'guitar', 'rest', 'run', 'meet', 'run', 'rest'];

/**
 * 지난 저녁 목업 — 요일이 아니라 "며칠 전"으로 둔다 (0번이 어제).
 * 시안(목요일)의 월 러닝→야근 바뀜, 화 통기타 그대로, 수 일찍 자기 그대로가 어느 요일에 열어도
 * 오늘 바로 앞 사흘에 오게 해서, 오늘 실제 줄(야근 → 저녁 → 한강 5km)의 모습 흐름
 * (운동 없이 이어진 며칠 → 찌뿌둥 → 달리고 개운한 회복)이 요일과 상관없이 같게 나온다.
 * 나흘 전은 운동이 아닌 날이어야 한다 (찌뿌둥 규칙: 최근 5일 운동 없음).
 */
export const PAST_DAYS: { plan: ActKey; actual: DayActual }[] = [
  { plan: 'rest', actual: { act: 'rest', name: '일찍 자기', icon: 'moon', tone: 'intellect', rawText: '일찍 잤다', keptLine: '일찍 자기도 계획대로 했고' } },
  { plan: 'guitar', actual: { act: 'guitar', name: '통기타', icon: 'music', tone: 'emotion', rawText: '통기타 연습 30분', keptLine: '기타도 계획대로 쳤고' } },
  { plan: 'run', actual: { name: '야근', icon: 'clock', tone: 'will', rawText: '야근' } },
  { plan: 'study', actual: { act: 'study', name: '영어', icon: 'book', tone: 'intellect', rawText: '영어 공부 30분', keptLine: '영어도 계획대로 했고' } },
  { plan: 'meet', actual: { act: 'meet', name: '모임', icon: 'people', tone: 'social', rawText: '친구들 모임', keptLine: '모임도 계획대로 갔고' } },
  { plan: 'run', actual: { act: 'run', name: '러닝', icon: 'route', tone: 'health', rawText: '러닝 50분', keptLine: '러닝도 계획대로 뛰었고' } },
];

export const WEEK_COPY = {
  title: '이번 주 저녁',
  sub: '남은 칸을 눌러 바꿔요',
  nudge: '윤슬의 제안',
  retroTitle: '이번 주 지금까지',
  go: '이 계획으로 정하기',
  goToast: '이번 주 저녁 계획을 정했어요',
} as const;

// ── 화면 상태 ───────────────────────────────────────────────

export type PlanScope = 'today' | 'week';

export interface PlanState {
  scope: PlanScope;
  /** 오늘: 눌러서 미리 보는 계획 칸 */
  pressed: string | null;
  /** 오늘: 묻기 카드 답 */
  answer: AnswerKey | null;
  /** 오늘: "바꿔서 했어"를 펼쳤는지 */
  altOpen: boolean;
  /** 오늘: 기타 연습을 내일로 옮겼는지 */
  carried: boolean;
  /** 이번 주: 요일(월 0 ~ 일 6) → 고른 활동. 없으면 WEEK_PLAN */
  picks: Partial<Record<number, ActKey>>;
  /** 이번 주: 고르고 있는 요일. null이면 남은 첫 요일 */
  day: number | null;
  /** 이번 주: 방금 채운 칸 (톡 튀는 연출) */
  pop: { day: number; n: number } | null;
}

export type PlanAction =
  | { type: 'scope'; scope: PlanScope }
  | { type: 'press'; id: string }
  | { type: 'answer'; key: AnswerKey }
  | { type: 'toggleAlt' }
  | { type: 'undo' }
  | { type: 'carry' }
  | { type: 'chooseDay'; day: number }
  | { type: 'pick'; day: number; act: ActKey };

function reduce(state: PlanState, action: PlanAction): PlanState {
  switch (action.type) {
    case 'scope':
      return { ...state, scope: action.scope };
    case 'press':
      // 다시 누르면 지금 모습으로 돌아온다
      return { ...state, pressed: state.pressed === action.id ? null : action.id };
    case 'answer':
      return { ...state, answer: action.key, altOpen: false, pressed: null };
    case 'toggleAlt':
      return { ...state, altOpen: !state.altOpen };
    case 'undo':
      return { ...state, answer: null, altOpen: false, carried: false };
    case 'carry':
      return { ...state, carried: true };
    case 'chooseDay':
      return { ...state, day: action.day };
    case 'pick':
      return {
        ...state,
        day: action.day,
        picks: { ...state.picks, [action.day]: action.act },
        pop: { day: action.day, n: (state.pop?.n ?? 0) + 1 },
      };
  }
}

export function usePlanState(scope: PlanScope = 'today') {
  return useReducer(reduce, {
    scope,
    pressed: null,
    answer: null,
    altOpen: false,
    carried: false,
    picks: {},
    day: null,
    pop: null,
  });
}
