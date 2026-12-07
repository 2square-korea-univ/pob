/**
 * 계획 — 계획 탭의 한 칸 (docs/GAME_SYSTEM.md 19절, 계약은 docs/API_SPEC.md "계획").
 *
 * 서버(저장·"그대로 했어" 기록·같은 활동 찾기)와 앱(시간표·모습 미리보기)이 같은 활동 표와 규칙을 쓴다.
 * 시각은 그날 0시부터 분(기기 시각)이다 — 서버는 사용자 시간대를 모르므로 끝났는지는 앱이 정한다.
 * 계획은 보상이 아니다. 보상은 "그대로 했어·바꿔서 했어"로 남긴 기록에서만 나온다(보통 기록 흐름 그대로).
 */
import { extractActivities } from './adventureEngine';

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
  /** 나중에 퀘스트를 붙일 자리 — 지금은 늘 비어 있다 */
  questId: string | null;
  checkedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface PlanActRule {
  /** 모습 미리보기용 가짜 기록 문장 — classifyRecord 키워드에 맞췄다. 화면에 보이지 않는다 */
  moodText: string;
  /** 키워드 엔진 칩 (activityTags) — 계획 제목이 엔진 키워드에 안 걸려도 활동이 잡히게 */
  chip?: string;
  /** 원문이 이 활동인지 (같은 날 같은 활동 기록 찾기, 시간표 그림) */
  match: RegExp | null;
}

const ACT_RULES: Record<PlanActKey, PlanActRule> = {
  run: { moodText: '러닝 50분', chip: 'workout', match: /러닝|달리기|달렸|뛰었|뛰고|조깅|마라톤|\d+(?:\.\d+)?\s*(?:km|킬로)/i },
  walk: { moodText: '동네 걷기 30분', chip: 'workout', match: /걷기|걸었|산책|걸어서/ },
  stretch: { moodText: '스트레칭 30분', chip: 'workout', match: /스트레칭|요가|필라테스|폼롤러/ },
  guitar: { moodText: '통기타 연습', match: /통기타|기타 ?(?:연습|치|쳤)|기타를|우쿨렐레|피아노|악기/ },
  cook: { moodText: '직접 요리해서 든든하게 먹기', match: /요리|해 ?먹었|만들어 ?먹|베이킹/ },
  meal: { moodText: '저녁 먹었다', match: /(?:아침|점심|저녁) ?(?:먹|밥|식사)|식사|밥|먹었|먹고|한 끼|야식|브런치/ },
  study: { moodText: '공부 30분', match: /공부|영어|강의|독서|책 ?읽|과제|시험|스터디/ },
  work: { moodText: '야근', match: /야근|업무|일했|근무|마감|회의|잔업/ },
  meet: { moodText: '친구들 모임', chip: 'friend', match: /친구|모임|만났|만나서|동료랑|약속|수다/ },
  rest: { moodText: '집에서 푹 쉬었다', match: /쉬었|쉬는|쉬고|휴식|낮잠|소파|뒹굴|집콕/ },
  sleep: { moodText: '일찍 잤다', match: /잤|일찍 자|잠들|수면|푹 자|꿀잠/ },
  other: { moodText: '', match: null },
};

/** 모습 미리보기용 가짜 기록 문장. 그 밖(other)은 제목 그대로 */
export function planMoodText(plan: Pick<Plan, 'act' | 'title'>): string {
  return ACT_RULES[plan.act].moodText || plan.title;
}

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

export function planRecordTags(act: PlanActKey, result: Exclude<PlanCheckResult, 'skipped'>): string[] {
  // 바꿔서 한 일은 계획 활동이 아니다 — 원문이 정한다
  if (result === 'changed') return [PLAN_RECORD_TAG];
  const chip = ACT_RULES[act].chip;
  return [PLAN_RECORD_TAG, `${PLAN_ACT_TAG_PREFIX}${act}`, ...(chip ? [chip] : [])];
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
