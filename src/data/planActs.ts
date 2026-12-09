/**
 * 계획 활동 — 화면에 보이는 이름·그림·색과 윤슬의 말 (시안 F planner.html / planner-week.html).
 * 활동 키와 모습 계산·같은 활동 찾기 규칙은 공용(packages/shared/src/plan.ts)에 있다.
 *
 * 능력치 숫자는 여기 두지 않는다 — 고르기 칸과 이번 주 칩은 "그대로 했어"로 남길 기록을 기록과 같은 엔진 함수로
 * 센다(planStatDeltas).
 */
import type { LineIconName } from '@/components/f/LineIcon';
import type { StatKey } from '@/types';
import type { PlanActKey } from '../../packages/shared/src';

export type PlanIconName = LineIconName;

/** 칸 색: 능력치 색, 식사·그 밖은 시안 .blk--meal처럼 흐린 회색 */
export type PlanTone = StatKey | 'muted';

export type PlanScope = 'today' | 'week';

export interface PlanAct {
  key: PlanActKey;
  /** 고르기 칸·시간표 이름 (새 계획의 기본 제목) */
  name: string;
  icon: PlanIconName;
  tone: PlanTone;
  /** 고르면 윤슬이 하는 말 */
  say: string;
  /** 지난 칸 한 줄 앞부분 — "기타 치고" + "개운해졌어요". 그 밖은 제목으로 */
  lead: string | null;
}

export const ACTS: Record<PlanActKey, PlanAct> = {
  run: { key: 'run', name: '러닝', icon: 'route', tone: 'health', say: '달리자!', lead: '달리고' },
  walk: { key: 'walk', name: '걷기', icon: 'sun', tone: 'health', say: '바람 쐬러 가자', lead: '걷고' },
  stretch: { key: 'stretch', name: '스트레칭', icon: 'leaf', tone: 'recovery', say: '쭉쭉!', lead: '몸을 풀고' },
  guitar: { key: 'guitar', name: '통기타', icon: 'music', tone: 'emotion', say: '이번엔 F코드!', lead: '기타 치고' },
  cook: { key: 'cook', name: '요리', icon: 'pot', tone: 'recovery', say: '맛있겠다!', lead: '요리해 먹고' },
  meal: { key: 'meal', name: '식사', icon: 'pot', tone: 'muted', say: '배고팠어…', lead: '밥 먹고' },
  study: { key: 'study', name: '공부', icon: 'book', tone: 'intellect', say: '하나씩 해 보자', lead: '공부하고' },
  work: { key: 'work', name: '일', icon: 'clock', tone: 'will', say: '힘내자', lead: '일하고' },
  meet: { key: 'meet', name: '모임', icon: 'people', tone: 'social', say: '누구 만나?', lead: '사람들 만나고' },
  rest: { key: 'rest', name: '쉬는 날', icon: 'cloud', tone: 'recovery', say: '푹 쉬자', lead: '쉬고' },
  sleep: { key: 'sleep', name: '잠', icon: 'moon', tone: 'intellect', say: '내일은 쌩쌩!', lead: '자고' },
  other: { key: 'other', name: '그 밖', icon: 'pen', tone: 'muted', say: '좋아!', lead: null },
};

/** 이번 주 저녁 칸 고르기 8개 (시안 그대로) */
export const WEEK_ACT_ORDER: PlanActKey[] = ['run', 'walk', 'guitar', 'cook', 'study', 'meet', 'stretch', 'rest'];
/** 오늘 계획 더하기 — 저녁 여덟에 식사·일·잠·그 밖 */
export const TODAY_ACT_ORDER: PlanActKey[] = [...WEEK_ACT_ORDER, 'meal', 'work', 'sleep', 'other'];

/** 못 했어 → 시간표의 쉰 시간 칸 */
export const SKIPPED_BLOCK = { label: '쉰 시간', icon: 'cloud' as PlanIconName, tone: 'muted' as PlanTone };

/** 새 계획 길이 고르기 */
export const DURATIONS = [30, 60, 90, 120] as const;

export const WEEK_COPY = {
  title: '이번 주 저녁',
  sub: '칸을 누르면 바로 저장돼요',
  nudge: '윤슬의 제안',
  retroTitle: '이번 주 지금까지',
  clear: '비워 두기',
} as const;

export const ASK_COPY = {
  hint: '그대로 했어·바꿔서 했어는 기록이 돼요. 못 했어도 쉰 시간으로 남아요.',
  altQ: '대신 무엇을 했어요?',
  altPlaceholder: '한 줄이면 돼요',
  altSay: '뭐 했어?',
  /** 바꿔서 했어 빠른 고르기 (누르면 입력칸에 채운다) */
  altChoices: [
    { label: '소파에서 쉼', text: '소파에서 쉬었다', icon: 'cup', tone: 'recovery' },
    { label: '친구와 통화', text: '친구와 통화했다', icon: 'chat', tone: 'social' },
    { label: '동네 산책', text: '동네 산책했다', icon: 'sun', tone: 'health' },
  ] as { label: string; text: string; icon: PlanIconName; tone: PlanTone }[],
  keptSay: '잘했어!',
  linkedSay: '이미 적어 뒀구나!',
  changedSay: '그것도 좋은 하루야',
  skippedSay: '괜찮아, 쉰 것도 하루야',
  queuedSay: '연결되면 적어 둘게',
} as const;
