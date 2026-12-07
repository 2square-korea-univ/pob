import type { HeroMood } from './heroMood';

/**
 * 살아 있는 장면 (배경 C, 2026-12-07 결정) — 윤슬 뒤 장소를 고르는 규칙.
 *
 * - 장소는 윤슬 모습이 고른다: 기운이 도는 모습은 바깥, 쉬거나 무거운 모습은 안.
 * - 때는 기기 시각이 고른다. 그림은 낮·밤 두 장뿐이고, 아침·저녁은 앱이 낮 그림에 빛을 덧입힌다.
 * - 장면은 그림만 바꾼다. 경험치·능력치·전리품과는 상관이 없다.
 *
 * 그림 규격과 scene.json은 docs/GAME_SYSTEM.md 17절.
 */

export type ScenePlace = 'outdoor' | 'indoor';
export const SCENE_PLACES: readonly ScenePlace[] = ['outdoor', 'indoor'];

/** 그림 두 벌 */
export type SceneLight = 'day' | 'night';
export const SCENE_LIGHTS: readonly SceneLight[] = ['day', 'night'];

/** 하루의 때. 아침·저녁은 낮 그림에 빛을 덧입힌다 */
export type SceneTime = 'morning' | 'day' | 'evening' | 'night';
export const SCENE_TIMES: readonly SceneTime[] = ['morning', 'day', 'evening', 'night'];

/** 때가 시작하는 시각 (기기 시각, 0–23). 밤은 자정을 넘어 아침 전까지 */
export const SCENE_TIME_STARTS: Readonly<Record<SceneTime, number>> = {
  morning: 5,
  day: 10,
  evening: 17,
  night: 20,
};

/** 모습 → 장소. 활기·개운한 회복·든든하고 느긋은 바깥, 푹 쉬는 중·지쳐 있음·찌뿌둥은 안 */
export const SCENE_PLACE_OF_MOOD: Readonly<Record<HeroMood, ScenePlace>> = {
  lively: 'outdoor',
  recover: 'outdoor',
  full: 'outdoor',
  rest: 'indoor',
  tired: 'indoor',
  stiff: 'indoor',
};

export function scenePlaceFor(mood: HeroMood): ScenePlace {
  return SCENE_PLACE_OF_MOOD[mood];
}

export function isScenePlace(value: unknown): value is ScenePlace {
  return value === 'outdoor' || value === 'indoor';
}

/** 시각(0–23, 분은 버림) → 때 */
export function sceneTimeAt(hour: number): SceneTime {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h >= SCENE_TIME_STARTS.night || h < SCENE_TIME_STARTS.morning) return 'night';
  if (h >= SCENE_TIME_STARTS.evening) return 'evening';
  if (h >= SCENE_TIME_STARTS.day) return 'day';
  return 'morning';
}

/** 때 → 그림 (밤만 밤 그림) */
export function sceneLightOf(time: SceneTime): SceneLight {
  return time === 'night' ? 'night' : 'day';
}

/** 기기 시각 기준으로 다음 때가 시작할 때까지 남은 ms (그때 장면을 다시 고른다) */
export function msUntilNextSceneTime(now: Date): number {
  const starts = Object.values(SCENE_TIME_STARTS).sort((a, b) => a - b);
  const next = new Date(now);
  next.setMinutes(0, 0, 0);
  const hour = now.getHours();
  const nextHour = starts.find((h) => h > hour);
  if (nextHour === undefined) {
    next.setDate(next.getDate() + 1);
    next.setHours(starts[0]);
  } else {
    next.setHours(nextHour);
  }
  return Math.max(1000, next.getTime() - now.getTime());
}

/**
 * 장면 정보 (assets/themes/<테마>/scenes/scene.json). 그림 워커와 앱이 같이 따르는 약속.
 * 좌표는 모두 그림 안 비율(0–1), 그림 위 왼쪽이 0.
 */
export interface SceneProp {
  /** 전리품 아이콘의 아래 가운데 — 바닥이나 선반에 닿는 점 */
  x: number;
  y: number;
  /** 64pt 기준 배율 (1.0 = 64pt) */
  scale: number;
}

export interface ScenePlaceInfo {
  /** 한국어 장소 이름 (화면에는 아직 쓰지 않는다. 접근성·문서용) */
  name: string;
  /** 주운 전리품을 놓을 자리 셋. 최근 것부터 차례로 채운다 */
  props: readonly SceneProp[];
  /** 아래 흐림이 지나는 색 (낮 그림 맨 아래, 그림 워커가 정한다) */
  fade: string;
  /** 밤 그림 맨 아래 색 (준비 스크립트가 밤 그림에서 잰다) */
  fadeNight: string;
}

export type SceneInfo = Readonly<Record<ScenePlace, ScenePlaceInfo>>;

/** 장면 한 장의 가로:세로 (1170×1560) */
export const SCENE_ASPECT = 3 / 4;
/** 윤슬 발이 서는 세로 줄 (그림 높이 비율) */
export const SCENE_FOOT_LINE = 0.82;
/** 장소마다 전리품 자리 수 */
export const SCENE_PROP_COUNT = 3;
