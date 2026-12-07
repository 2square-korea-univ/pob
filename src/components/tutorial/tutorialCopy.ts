import type { ThemeText, TutorialStep } from '../../../packages/shared/src';

/**
 * 튜토리얼 "윤슬과 첫 하루"의 글 — 오늘 탭 목록 이름과 윤슬의 말풍선.
 * 가방 같은 말은 지금 테마에서 찾는다 (테마마다 이름이 다르다).
 */

export const TUTORIAL_TITLE = '윤슬과 첫 하루';

/** 오늘 탭 "첫 하루" 카드의 한 줄 이름 */
export function stepLabel(step: TutorialStep, theme: ThemeText): string {
  const w = theme.words;
  switch (step) {
    case 'record':
      return '한 줄 남기기';
    case 'result':
      return '떨어진 것 줍기';
    case 'plan':
      return '계획 한 칸 채우기';
    case 'plaza':
      return '광장 둘러보기';
    case 'journal':
      return '일지 보기';
    case 'shelf':
      return `${w.bag} 열어 보기`;
  }
}

/** 목록 줄을 누르면 가는 탭 (오늘 탭에서 하는 단계는 없다) */
export const STEP_TAB: Partial<Record<TutorialStep, '/(tabs)/plan' | '/(tabs)/plaza' | '/(tabs)/journal' | '/(tabs)/character'>> = {
  plan: '/(tabs)/plan',
  plaza: '/(tabs)/plaza',
  journal: '/(tabs)/journal',
  shelf: '/(tabs)/character',
};

/** 윤슬이 그 단계 자리에서 하는 말 */
export const TUTORIAL_SAY = {
  /** 오늘: 첫 한 줄 */
  record: '오늘 뭐 했어? 한 줄이면 돼',
  /** 오늘: 한 줄은 보냈는데 결과에서 줍지 않고 나왔을 때 */
  again: '한 줄 더 보내면 또 뭔가 떨어질 거야',
  /** 기록 결과: 떨어진 것이 바닥에 닿은 뒤 */
  result: '발밑에 뭐가 떨어졌어!',
  /** 계획: 오늘 보기(한 칸 넣거나 눌러 보면 윤슬이 미리 바뀐다) / 이번 주 보기 */
  planToday: '계획 한 칸 넣어 볼래?',
  planWeek: '저녁에 뭐 할지 골라 볼래?',
  plaza: '모임 하나 눌러 볼래?',
  journal: '남긴 한 줄이 여기 있어',
  /** 캐릭터: 선반 (기록에 따라 별가루만 떨어지기도 해서 "전리품"이라 하지 않는다) */
  shelf: '주운 건 여기 다 있어',
};
