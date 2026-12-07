import { describe, expect, it } from 'vitest';

import {
  HERO_MOODS,
  isScenePlace,
  msUntilNextSceneTime,
  SCENE_PLACE_OF_MOOD,
  sceneLightOf,
  scenePlaceFor,
  sceneTimeAt,
  type SceneTime,
} from '../../packages/shared/src/index.js';

describe('때 고르기 (기기 시각)', () => {
  it.each<[number, SceneTime]>([
    [0, 'night'],
    [4, 'night'],
    [5, 'morning'],
    [9, 'morning'],
    [10, 'day'],
    [16, 'day'],
    [17, 'evening'],
    [19, 'evening'],
    [20, 'night'],
    [23, 'night'],
  ])('%i시 → %s', (hour, time) => {
    expect(sceneTimeAt(hour)).toBe(time);
  });

  it('시각이 범위를 벗어나도 하루 안으로 감는다', () => {
    expect(sceneTimeAt(24)).toBe('night');
    expect(sceneTimeAt(-1)).toBe('night');
    expect(sceneTimeAt(29)).toBe('morning');
    expect(sceneTimeAt(9.99)).toBe('morning');
  });

  it('밤만 밤 그림, 아침·낮·저녁은 낮 그림 (아침·저녁은 빛만 덧입힌다)', () => {
    expect(sceneLightOf('morning')).toBe('day');
    expect(sceneLightOf('day')).toBe('day');
    expect(sceneLightOf('evening')).toBe('day');
    expect(sceneLightOf('night')).toBe('night');
  });

  it('다음 때까지 남은 시간', () => {
    const at = (h: number, m: number, s = 0) => new Date(2026, 11, 7, h, m, s);
    expect(msUntilNextSceneTime(at(9, 30))).toBe(30 * 60_000);
    expect(msUntilNextSceneTime(at(16, 0))).toBe(60 * 60_000);
    expect(msUntilNextSceneTime(at(19, 59, 30))).toBe(30_000);
    expect(msUntilNextSceneTime(at(22, 15))).toBe((6 * 60 + 45) * 60_000);
    expect(msUntilNextSceneTime(at(2, 0))).toBe(3 * 60 * 60_000);
  });
});

describe('모습 → 장소', () => {
  it('활기·개운한 회복·든든하고 느긋은 바깥, 푹 쉬는 중·지쳐 있음·찌뿌둥은 안', () => {
    expect(SCENE_PLACE_OF_MOOD).toEqual({
      lively: 'outdoor',
      recover: 'outdoor',
      full: 'outdoor',
      rest: 'indoor',
      tired: 'indoor',
      stiff: 'indoor',
    });
  });

  it('모든 모습이 장소를 가진다', () => {
    for (const mood of HERO_MOODS) expect(isScenePlace(scenePlaceFor(mood)), mood).toBe(true);
  });

  it('장소 값 판별', () => {
    expect(isScenePlace('outdoor')).toBe(true);
    expect(isScenePlace('indoor')).toBe(true);
    expect(isScenePlace('roof')).toBe(false);
    expect(isScenePlace(null)).toBe(false);
  });
});
