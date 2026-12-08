/**
 * 오늘 탭 첫 화면에 모습 글(큰 한 줄 + 모습 이름표·이유 한 줄)이 입력 줄에 가리지 않게 — 장면 무대 아래 끝의 종이 띠
 * (SceneLayer의 점 띠, 그림이 이미 종이색으로 흐려진 자리)로 글을 끌어올리는 양을 정한다.
 *
 * 튜토리얼 카드가 있으면 무대가 그만큼 내려가서, iPhone 17에서도 이유 한 줄이 입력 줄 뒤로 들어갔다 (2026-12-09 점검).
 * 무대를 줄이면 윤슬 상자(320pt)와 말풍선이 카드 밑으로 들어가서, 무대는 그대로 두고 글만 띠 안으로 올린다.
 * 띠보다 더 넘치면(아주 작은 화면) 나머지는 원래처럼 밀어 올려 본다.
 *
 * React Native에 기대지 않는다 — 서버 시험이 잰 값으로 돌려 본다.
 */
export function moodLift({
  stageBottom,
  moodHeight,
  viewportHeight,
  dockHeight,
  gap,
  max,
}: {
  /** 무대 아래 끝 (스크롤 내용 기준, 스크롤하지 않은 첫 화면) */
  stageBottom: number;
  /** 모습 글 묶음 높이 */
  moodHeight: number;
  /** 스크롤 칸 높이 */
  viewportHeight: number;
  /** 아래 입력 줄 높이 (스크롤 칸 맨 아래에 떠 있다) */
  dockHeight: number;
  /** 글 아래 끝과 입력 줄 사이에 남길 틈 */
  gap: number;
  /** 끌어올릴 수 있는 만큼 (무대 아래 종이 띠) */
  max: number;
}): number {
  const overflow = stageBottom + moodHeight + gap - (viewportHeight - dockHeight);
  return Math.round(Math.min(max, Math.max(0, overflow)));
}
