import { describe, expect, it } from 'vitest';

import { HERO_MOODS, type HeroMood, type HeroMoodResult } from '../../packages/shared/src/index.js';
import { PLAZA_EMPTY_LINE, plazaViewLine } from '../../src/components/plaza/plazaText.js';

/**
 * 광장 윤슬의 말은 윤슬 모습과 맞는다 (2026-12-09 점검: 활기찬 윤슬이 소식 없는 광장에서 "오늘은 조용하네. 쉬자").
 */

const moodOf = (mood: HeroMood): HeroMoodResult => ({ mood, evidence: [] }) as unknown as HeroMoodResult;

describe('소식이 없을 때 윤슬의 말', () => {
  it('모습마다 있다', () => {
    for (const mood of HERO_MOODS) expect(plazaViewLine('empty', moodOf(mood)), mood).toBe(PLAZA_EMPTY_LINE[mood]);
  });

  it('기운 있는 모습(활기·개운한 회복·찌뿌둥·든든)은 쉬자고 하지 않는다', () => {
    for (const mood of ['lively', 'recover', 'stiff', 'full'] as const) {
      expect(PLAZA_EMPTY_LINE[mood], mood).not.toMatch(/쉬자|쉬어/);
    }
  });

  it('푹 쉬는 중은 예전 말 그대로', () => {
    expect(PLAZA_EMPTY_LINE.rest).toBe('오늘은 조용하네. 쉬자');
  });

  it('말풍선 한 줄 길이이고, 글을 올리라고 재촉하거나 아쉬워하지 않는다', () => {
    for (const mood of HERO_MOODS) {
      const line = PLAZA_EMPTY_LINE[mood];
      expect(line.length, mood).toBeLessThanOrEqual(PLAZA_EMPTY_LINE.rest.length); // 예전 말 길이 — 말풍선 한 줄
      expect(line, mood).not.toMatch(/올려|써 봐|아쉽|없어서|있어요/);
    }
  });

  it('불러오는 중·못 불러옴은 모습과 상관없이 같은 말', () => {
    expect(new Set(HERO_MOODS.map((m) => plazaViewLine('loading', moodOf(m)))).size).toBe(1);
    expect(new Set(HERO_MOODS.map((m) => plazaViewLine('error', moodOf(m)))).size).toBe(1);
  });
});
