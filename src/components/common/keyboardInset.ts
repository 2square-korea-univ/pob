/**
 * 웹에서 화면 키보드가 가린 높이. 폰 브라우저는 키보드가 올라와도 페이지 높이를 줄이지 않아, 아래에 붙은 시트가
 * 키보드 뒤에 남는다. 보이는 창(visualViewport)과 페이지 높이의 차로 잰다. DOM에 기대지 않는 순수 함수다.
 */

/** 이보다 작은 차이는 키보드가 아니라 브라우저 막대다 */
const KEYBOARD_MIN = 120;

export function keyboardInset({
  layoutHeight,
  height,
  offsetTop,
  scale,
}: {
  /** 페이지 높이 (documentElement.clientHeight) */
  layoutHeight: number;
  /** 보이는 창의 높이·위치·확대 (visualViewport) */
  height: number;
  offsetTop: number;
  scale: number;
}): number {
  // 손가락으로 확대해도 보이는 창이 작아진다
  if (scale > 1.01 || layoutHeight - height < KEYBOARD_MIN) return 0;
  return Math.max(0, Math.round(layoutHeight - height - offsetTop));
}
