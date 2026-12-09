/**
 * 아래에서 올라오는 시트를 손잡이·제목 줄을 잡고 아래로 밀어 닫기 (2026-12-10 오너 결정) — 언제 밀기로 보고, 언제 닫는지.
 * 퀘스트·광장·가방·옷장·모습 규칙 시트가 같은 값을 쓴다 (SheetGrab.tsx). RN에 기대지 않아 서버 검사가 바로 부른다.
 */

/** 아래로 이만큼(pt) 움직여야 밀기로 본다 — 손잡이를 누르기만 하거나 옆으로 쓸면 넘긴다 */
export const DRAG_START = 6;
/** 이만큼(pt) 내린 채 놓으면 닫는다 */
export const DRAG_CLOSE_DISTANCE = 96;
/** 짧게 휙 내려도 닫는다 (PanResponder vy, pt/ms) */
export const DRAG_CLOSE_SPEED = 0.8;

/** 이 움직임을 시트 밀기로 가져갈까: 아래로, 옆보다 더 */
export function dragStarts(dx: number, dy: number): boolean {
  return dy > DRAG_START && dy > Math.abs(dx);
}

/** 손가락을 따라 시트를 내리는 거리 — 위로는 올리지 않는다 */
export function dragOffset(dy: number): number {
  return Math.max(0, dy);
}

/** 놓았을 때 닫을까: 충분히 내렸거나, 조금이라도 내리며 휙 놓았을 때 */
export function dragCloses(dy: number, vy: number): boolean {
  return dy >= DRAG_CLOSE_DISTANCE || (dy > DRAG_START * 2 && vy >= DRAG_CLOSE_SPEED);
}

/**
 * 닫지 않고 놓았을 때 제자리로 돌아가는 법: 움직임 줄이기면 바로(jump), 아니면 튕기지 않는 스프링.
 * 닫을 때는 시트의 Modal이 정한다 — 움직임 줄이기면 animationType 'none'이라 그 자리에서 사라진다.
 */
export function settleMotion(reduced: boolean): 'jump' | 'spring' {
  return reduced ? 'jump' : 'spring';
}

/**
 * 닫은 시트의 내림을 0으로 되돌리는 때(ms) — Modal이 미끄러져 사라진 뒤. 사라지는 중에 되돌리면 시트가 위로 튀고,
 * 다시 열 때 되돌리면 앱(iOS)의 접근성 자리가 몇 초 동안 내려간 자리에 남는다 (그림만 바로 옮겨지고 자리 계산은 다음 그리기 때라서).
 */
export const DRAG_RESET_AFTER_CLOSE_MS = 400;
