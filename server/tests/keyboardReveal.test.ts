import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { REVEAL_GAP, revealBlock, revealScroll } from '../../src/components/plaza/keyboardReveal.js';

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

/** 가방의 닉네임·친구 코드 칸 (src/components/common/FormScroll.tsx) — 칸만이 아니라 상태 줄과 버튼까지 보이게 */
describe('입력 묶음 보이기', () => {
  const VIEW = { top: 110, bottom: 300 };

  it('아래로 숨은 만큼, 위로 숨은 만큼만 움직이고 다 보이면 그대로다', () => {
    expect(revealBlock(200, { top: 200, bottom: 340 }, VIEW)).toBe(200 + 40 + REVEAL_GAP);
    expect(revealBlock(200, { top: 90, bottom: 230 }, VIEW)).toBe(200 - 20 - REVEAL_GAP);
    expect(revealBlock(200, { top: 130, bottom: 270 }, VIEW)).toBeNull();
    // 스크롤 맨 위보다 더 올리지 않는다
    expect(revealBlock(5, { top: 100, bottom: 240 }, VIEW)).toBe(0);
  });

  it('묶음이 자리보다 길면 위쪽의 입력 칸을 맞추고, 다시 불러도 움직이지 않는다', () => {
    const tall = { top: 250, bottom: 250 + 220 };
    const y = revealBlock(0, tall, VIEW)!;
    expect(tall.top - y).toBe(VIEW.top + REVEAL_GAP);
    expect(revealBlock(y, { top: tall.top - y, bottom: tall.bottom - y }, VIEW)).toBeNull();
  });
});

/**
 * 안드로이드 앱은 화면이 시스템 바 밑까지 그려져 키보드가 떠도 창이 줄지 않는다. 두 플랫폼 모두 여백으로 띄우고,
 * absolute인 아래 줄은 여백을 따라가지 않으니 KeyboardAvoidingView 바로 아래에 두지 않는다.
 */
describe('입력 화면은 키보드 위로 올라온다', () => {
  const app = path.resolve(__dirname, '../../src/app');
  const screens = (fs.readdirSync(app, { recursive: true }) as string[])
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => ({ f, src: fs.readFileSync(path.join(app, f), 'utf8') }))
    .filter(({ src }) => src.includes('<KeyboardAvoidingView'));

  it('KeyboardAvoidingView를 쓰는 화면은 모두 두 플랫폼에서 padding이다', () => {
    expect(screens.map(({ f }) => f).sort()).toEqual(['(tabs)/index.tsx', '(tabs)/plan.tsx', 'first-day.tsx', 'plaza/write.tsx']);
    for (const { f, src } of screens) expect(src, f).toMatch(/<KeyboardAvoidingView[^>]*behavior="padding"/);
  });

  it('아래에 붙는 입력 줄이 있는 화면은 한 겹 안에 둔다', () => {
    for (const { f, src } of screens.filter((s) => s.src.includes('<SayLine'))) {
      expect(src, f).toMatch(/<KeyboardAvoidingView[^>]*>\s*(?:\{\/\*[^]*?\*\/\}\s*)?<View style=\{styles\.root\}>/);
    }
  });
});
