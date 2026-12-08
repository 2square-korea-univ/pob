import { describe, expect, it } from 'vitest';

import { hourHiddenByNow } from '../../src/components/plan/nowLine.js';

/**
 * 계획과 실제 표 (src/components/plan/nowLine.ts) — 지금 시각 알약이 정시 근처에서 시 글자를 덮으면 그 시 글자를 감춘다.
 * 표는 3시(180분)부터 21칸.
 */
const START = 180;
const HOURS = 21;
const hidden = (hh: number, mm: number) => hourHiddenByNow(hh * 60 + mm, START, HOURS);

describe('지금 시각 알약과 시 글자', () => {
  it('정시와 그 직후에는 그 시 글자를 감춘다 (14:00 알약이 "14시"를 덮던 자리)', () => {
    expect(hidden(14, 0)).toBe(11);
    expect(hidden(14, 10)).toBe(11);
    expect(hidden(14, 25)).toBe(11);
  });

  it('정시 바로 전에도 다음 시 글자에 걸치면 감춘다', () => {
    expect(hidden(13, 55)).toBe(11);
  });

  it('시와 시 사이에는 아무 글자도 감추지 않는다', () => {
    expect(hidden(14, 35)).toBeNull();
    expect(hidden(14, 45)).toBeNull();
  });

  it('한 번에 많아야 한 시 글자만 — 알약은 한 시간 높이보다 작다', () => {
    for (let min = START; min <= START + HOURS * 60; min += 5) {
      const h = hourHiddenByNow(min, START, HOURS);
      if (h !== null) expect(Math.abs(min - (START + h * 60))).toBeLessThan(60);
    }
  });
});
