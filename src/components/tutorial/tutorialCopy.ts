/**
 * 튜토리얼 "윤슬과 첫 하루"의 글 — 첫 하루 화면(src/app/first-day.tsx)과 그 자리 윤슬의 말풍선.
 * 일상어로 짧게, 윤슬은 반말. 글보다 그림과 움직임이 먼저다 (docs/GAME_SYSTEM.md 16절).
 */

export const TUTORIAL_TITLE = '윤슬과 첫 하루';

/** 윤슬이 그 단계 자리에서 하는 말 */
export const TUTORIAL_SAY = {
  /** 첫 하루·오늘: 이 세계로 들어오기 전, 방금까지 한 일 */
  record: '조금 전까지 뭐 하다 왔어?',
  /** 기록 결과: 떨어진 것이 바닥에 닿은 뒤 */
  result: '발밑에 뭐가 떨어졌어!',
  /** 기록 결과: 하나 주운 뒤 */
  picked: '주웠다! 다음은 계획이야',
  /** 첫 하루: 계획 */
  plan: '이따가 뭐 할 거야?',
  /** 첫 하루: 계획을 넣은 뒤 */
  planned: '계획에 넣었어!',
  /** 첫 하루: 레벨이 오른 뒤 */
  levelUp: '레벨이 올랐어!',
};

/** 첫 하루 입력 줄의 빈 칸 글 */
export const TUTORIAL_PLACEHOLDER = {
  record: '방금까지 한 일, 한 줄이면 돼',
  plan: '이따가 할 일 한 줄',
};

/** 계획을 넣는 두 길 — 계획을 넣은 뒤 그림과 함께 한 줄씩 */
export const PLAN_WAYS = {
  say: '오늘 입력 줄에 써도 계획으로',
  tab: '계획 탭에선 더 자세히',
};
