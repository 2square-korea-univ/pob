/**
 * 키보드가 뜬 뒤 포커스한 입력칸이 가려져 있으면 그만큼 스크롤을 내린다 — 광장 글쓰기(plaza/write).
 * 글쓰기는 KeyboardAvoidingView로 화면을 줄이고 아래에 "광장에 올리기" 줄을 붙여 두는데, 줄어든 스크롤은
 * 포커스한 칸을 따라가지 않아 맨 아래 "연락 방법"을 누르면 그 줄 뒤에 숨었다.
 * RN에 기대지 않는 순수 모듈이라 서버 테스트(server/tests/keyboardReveal.test.ts)가 본다.
 */

/** 입력칸 아래 끝과 가리는 것 사이에 남길 틈 (pt) */
export const REVEAL_GAP = 12;

/**
 * 새 스크롤 위치. 칸의 아래 끝(창 좌표)이 가리는 것(아래 단추 줄이나 키보드)의 위 끝보다 내려가 있으면
 * 그만큼 더 내리고, 이미 보이면 null.
 */
export function revealScroll(offset: number, fieldBottom: number, coverTop: number, gap = REVEAL_GAP): number | null {
  const hidden = fieldBottom + gap - coverTop;
  return hidden > 0 ? offset + hidden : null;
}

/**
 * 입력 묶음(칸·상태 줄·버튼)이 스크롤의 보이는 자리에 다 들게 할 새 스크롤 위치. 숨은 쪽으로 숨은 만큼만 움직이고,
 * 자리보다 길면 위쪽의 입력 칸을 맞춘다. 이미 다 보이면 null. 네 값은 창 좌표다 (components/common/FormScroll).
 */
export function revealBlock(
  offset: number,
  block: { top: number; bottom: number },
  view: { top: number; bottom: number },
  gap = REVEAL_GAP,
): number | null {
  const above = block.top - gap - view.top;
  const below = block.bottom + gap - view.bottom;
  if (above < 0) return Math.max(0, offset + above);
  return below > 0 && above > 0 ? offset + Math.min(above, below) : null;
}
