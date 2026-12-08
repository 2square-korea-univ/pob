import { describe, expect, it } from 'vitest';

import { REVEAL_GAP, revealScroll } from '../../src/components/plaza/keyboardReveal.js';

/** 광장 글쓰기 (src/components/plaza/keyboardReveal.ts) — 키보드가 뜬 뒤 포커스한 칸이 가려져 있으면 그만큼 내린다 */
describe('포커스한 칸 올리기', () => {
  it('칸이 아래 단추 줄 뒤에 숨어 있으면 숨은 만큼 + 틈만큼 내린다', () => {
    // 칸 아래 끝 640, 단추 줄 위 끝 560 → 80 + 틈
    expect(revealScroll(300, 640, 560)).toBe(300 + 80 + REVEAL_GAP);
  });

  it('이미 보이면 그대로 둔다', () => {
    expect(revealScroll(300, 400, 560)).toBeNull();
    expect(revealScroll(0, 560 - REVEAL_GAP, 560)).toBeNull();
  });

  it('틈보다 조금만 가까워도 틈을 맞춘다', () => {
    expect(revealScroll(0, 555, 560)).toBe(555 + REVEAL_GAP - 560);
  });
});
