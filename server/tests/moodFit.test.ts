import { describe, expect, it } from 'vitest';

import { moodLift } from '../../src/components/today/moodFit.js';

/**
 * 오늘 탭 첫 화면: 튜토리얼 카드가 무대를 밀어 내려도 모습 글(이름표·이유 한 줄)이 입력 줄에 가리지 않는다
 * (2026-12-09 점검: iPhone 17 첫 실행에서 이유 한 줄이 입력 줄 뒤로). 글은 무대 아래 종이 띠까지만 올라간다.
 */

const base = { dockHeight: 58, gap: 8, max: 36 };

describe('모습 글 끌어올리기', () => {
  it('넉넉하면 그대로 둔다', () => {
    expect(moodLift({ ...base, stageBottom: 500, moodHeight: 80, viewportHeight: 800 })).toBe(0);
  });

  it('넘치는 만큼만 올린다', () => {
    // 600 + 100 + 8 = 708, 칸 아래 끝 760 - 58 = 702 → 6 넘침
    expect(moodLift({ ...base, stageBottom: 600, moodHeight: 100, viewportHeight: 760 })).toBe(6);
  });

  it('종이 띠보다 더 올리지 않는다 (그림 위로 글이 올라가지 않게)', () => {
    expect(moodLift({ ...base, stageBottom: 700, moodHeight: 100, viewportHeight: 760 })).toBe(36);
  });

  it('올린 뒤에는 글 아래 끝이 입력 줄 위에 남는다 (띠 안에서 맞출 수 있을 때)', () => {
    const v = { ...base, stageBottom: 620, moodHeight: 96, viewportHeight: 760 };
    const lift = moodLift(v);
    expect(lift).toBeGreaterThan(0);
    expect(v.stageBottom - lift + v.moodHeight + v.gap).toBeLessThanOrEqual(v.viewportHeight - v.dockHeight);
  });

  it('잰 값이 소수여도 정수로 (레이아웃이 흔들리지 않게)', () => {
    expect(Number.isInteger(moodLift({ ...base, stageBottom: 600.4, moodHeight: 100.3, viewportHeight: 760 }))).toBe(true);
  });
});
