/**
 * 윤슬의 움직임 — 시안 F style.css의 픽셀 모드 키프레임(px-*)을 그대로 옮긴 것.
 *
 * 픽셀 그림이 번지지 않게: 늘이거나 돌리지 않고, 2px 단위로 한 칸씩 옮긴다(steps(1, end)).
 * 키프레임 값은 --u(움직임 크기)를 곱한 뒤 2px 단위로 반올림한다 — CSS round(calc(v * var(--u)), 2px).
 */
import { useEffect } from 'react';
import {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import type { HeroMood } from '../../../packages/shared/src';

/** [진행(0~1), 값] — 첫 칸은 0, 끝 칸은 1 */
export type Frames = readonly (readonly [number, number])[];

export interface Track {
  duration: number;
  delay?: number;
  /** 키프레임 사이를 몇 계단으로 나눌지 (CSS steps(n, end)). 기본 1 = 다음 키프레임까지 그대로 */
  steps?: number;
  /** false면 한 번만 (끝 값 유지) */
  loop?: boolean;
  x?: Frames;
  y?: Frames;
  scaleX?: Frames;
  opacity?: Frames;
}

/** CSS round(v * u, 2px) */
export function px(value: number, u: number): number {
  return Math.round((value * u) / 2) * 2;
}

function scale(frames: Frames, u: number, round = true): Frames {
  return frames.map(([at, v]) => [at, round ? px(v, u) : v * u] as const);
}

/** 키프레임 값 읽기 (UI 스레드). p < 0은 시작 전 = 첫 칸 값 */
export function sample(frames: Frames, p: number, steps: number): number {
  'worklet';
  if (p <= 0) return frames[0][1];
  for (let i = frames.length - 2; i >= 0; i--) {
    const a = frames[i];
    if (p >= a[0]) {
      const b = frames[i + 1];
      const span = b[0] - a[0];
      const local = span > 0 ? Math.min(1, (p - a[0]) / span) : 1;
      return a[1] + (b[1] - a[1]) * (Math.floor(local * steps) / steps);
    }
  }
  return frames[0][1];
}

/**
 * 트랙 하나를 돌리는 애니메이션 스타일.
 * run이 false면 멈춘 첫 칸. restartKey가 바뀌면 처음부터 다시 (누르면 인사처럼 한 번 도는 것).
 */
export function useTrackStyle(track: Track | null, run: boolean, restartKey: unknown = 0) {
  const p = useSharedValue(-1);

  useEffect(() => {
    cancelAnimation(p);
    p.set(-1);
    if (!track || !run) return;
    const cycle = withTiming(1, { duration: track.duration, easing: Easing.linear });
    const body = track.loop === false ? cycle : withRepeat(cycle, -1, false);
    p.set(withDelay(track.delay ?? 0, withSequence(withTiming(0, { duration: 0 }), body)));
    return () => cancelAnimation(p);
  }, [track, run, restartKey, p]);

  return useAnimatedStyle(() => {
    // 빈 스타일을 주면 Reanimated가 앞 트랙의 마지막 자리를 남겨 둔다. 그림이 옆으로 치우치거나 뜬 채로 선다
    if (!track) return { transform: [{ translateX: 0 }] };
    const v = p.get();
    const steps = track.steps ?? 1;
    const transform: ({ translateX: number } | { translateY: number } | { scaleX: number })[] = [];
    if (track.x) transform.push({ translateX: sample(track.x, v, steps) });
    if (track.y) transform.push({ translateY: sample(track.y, v, steps) });
    if (track.scaleX) transform.push({ scaleX: sample(track.scaleX, v, steps) });
    if (track.opacity) {
      return transform.length > 0
        ? { transform, opacity: sample(track.opacity, v, steps) }
        : { opacity: sample(track.opacity, v, steps) };
    }
    return transform.length > 0 ? { transform } : {};
  }, [track]);
}

// ── 모습별 움직임 (px-*) ───────────────────────────────────────

const ZED_X: Frames = [[0, 0], [0.125, 4], [0.25, 8], [0.375, 12], [0.5, 16], [0.625, 20], [0.75, 24], [1, 0]];
const ZED_Y: Frames = [[0, 0], [0.125, -8], [0.25, -16], [0.375, -24], [0.5, -32], [0.625, -40], [0.75, -48], [1, 0]];
const ZED_OPACITY: Frames = [[0, 0], [0.125, 1], [0.875, 0], [1, 0]];

/** 효과(.fx i) 한 개: 무엇을, 어디에, 어떻게 움직이는지 */
export type FxKind = 'zed' | 'drop' | 'puff' | 'spark';
export interface FxSpec {
  kind: FxKind;
  /** 상자 대비 위치 (%) — CSS left/right/top 그대로 */
  left?: number;
  right?: number;
  top: number;
  /** zed: 글자 크기, 스프라이트: 한 칸 크기(px) */
  size: number;
  track: Track;
}

export interface MoodMotion {
  body?: Track;
  floor?: Track;
  walker?: Track;
  turn?: Track;
  fx: FxSpec[];
}

/** 모습 → 움직임. u는 움직임 크기 (오늘 1, 타일 0.5, 작은 윤슬 0.3) */
export function moodMotion(mood: HeroMood, u: number): MoodMotion {
  const zed = (duration: number, delay: number): Track => ({
    duration,
    delay,
    x: scale(ZED_X, u),
    y: scale(ZED_Y, u),
    opacity: ZED_OPACITY,
  });
  switch (mood) {
    case 'lively':
      return {
        body: {
          duration: 900,
          y: scale(
            [[0, 0], [0.1, 2], [0.2, -10], [0.3, -22], [0.4, -30], [0.5, -34], [0.6, -30], [0.7, -22], [0.8, -10], [0.9, 0], [1, 0]],
            u,
          ),
        },
        floor: {
          duration: 900,
          scaleX: [[0, 1], [0.2, 0.84], [0.3, 0.72], [0.4, 0.64], [0.6, 0.64], [0.7, 0.72], [0.8, 0.84], [0.9, 1], [1, 1]],
        },
        fx: [],
      };
    case 'rest':
      return {
        body: { duration: 3600, y: scale([[0, 0], [0.5, -2], [1, 0]], u) },
        fx: [
          { kind: 'zed', right: 24, top: 30, size: 24, track: zed(3000, 0) },
          { kind: 'zed', right: 24, top: 30, size: 12, track: zed(3000, 1000) },
          { kind: 'zed', right: 24, top: 30, size: 12, track: zed(3000, 2000) },
        ],
      };
    case 'stiff':
      return {
        // 지팡이 느린 걸음: 좌우로 오가며(22계단) 반쯤에서 돌아선다
        walker: {
          duration: 10000,
          steps: 22,
          x: scale([[0, -44], [0.04, -44], [0.46, 44], [0.54, 44], [0.96, -44], [1, -44]], u, false),
        },
        turn: { duration: 10000, scaleX: [[0, 1], [0.5, -1], [1, 1]] },
        body: { duration: 760, y: scale([[0, 0], [0.25, -2], [0.5, 0], [0.75, -2], [1, 0]], u) },
        fx: [],
      };
    case 'full':
      return {
        body: { duration: 3400, y: scale([[0, 0], [0.4, 2], [0.6, 4], [0.8, 2], [1, 0]], u) },
        fx: [{ kind: 'zed', right: 26, top: 10, size: 24, track: zed(4200, 0) }],
      };
    case 'tired':
      return {
        body: { duration: 4600, y: scale([[0, 0], [0.3, 2], [0.45, 4], [0.65, 4], [0.8, 2], [1, 0]], u) },
        fx: [
          {
            kind: 'drop',
            left: 60,
            top: 22,
            size: 2,
            track: {
              duration: 3200,
              opacity: [[0, 0], [0.3, 0], [0.4, 1], [0.95, 0], [1, 0]],
              y: scale([[0, 0], [0.4, 0], [0.55, 6], [0.7, 14], [0.85, 24], [1, 0]], u),
            },
          },
          {
            kind: 'puff',
            left: 58,
            top: 8,
            size: 4,
            track: { duration: 4600, delay: 1000, x: scale([[0, 0], [0.25, 4], [0.5, 8], [0.75, 4], [1, 0]], u) },
          },
        ],
      };
    case 'recover': {
      const twinkle = (delay: number): Track => ({
        duration: 1800,
        delay,
        opacity: [[0, 0], [0.2, 0.6], [0.4, 1], [0.6, 0.6], [0.8, 0], [1, 0]],
      });
      return {
        body: { duration: 2800, y: scale([[0, 0], [0.25, -4], [0.4, -8], [0.7, -8], [0.85, -4], [1, 0]], u) },
        fx: [
          { kind: 'spark', left: 14, top: 22, size: 2, track: twinkle(0) },
          { kind: 'spark', right: 12, top: 14, size: 3, track: twinkle(1000) },
          { kind: 'spark', right: 18, top: 56, size: 2, track: twinkle(2000) },
          { kind: 'spark', left: 20, top: 64, size: 1, track: twinkle(600) },
        ],
      };
    }
  }
}

/** 누르면 인사: 한 번 폴짝 (px-hop) */
export function hopTrack(u: number): Track {
  return {
    duration: 720,
    loop: false,
    y: scale([[0, 0], [0.12, 4], [0.25, -24], [0.37, -44], [0.5, -52], [0.62, -44], [0.75, -24], [0.87, 2], [1, 0]], u),
  };
}

/** 말풍선 톡 (px-pop) */
export const POP_TRACK: Track = {
  duration: 300,
  loop: false,
  opacity: [[0, 0], [0.33, 1], [1, 1]],
  y: [[0, 6], [0.33, -2], [0.66, 0], [1, 0]],
};

/** 모습 바뀜: 옛 모습과 새 모습이 통째로 깜박이며 바뀐다 (px-flick-out / px-flick-in) */
export const FLICK_MS = 480;
/** 바뀌는 순간보다 깜박임이 이만큼 먼저 시작한다 (시안: --swap-at - 330ms) */
export const FLICK_LEAD_MS = 330;

export function flickTracks(delay: number): { from: Track; to: Track } {
  const on: Frames = [[0, 0], [0.25, 1], [0.42, 0], [0.6, 1], [0.72, 0], [0.84, 1], [1, 1]];
  return {
    from: { duration: FLICK_MS, delay, loop: false, opacity: on.map(([at, v]) => [at, 1 - v] as const) },
    to: { duration: FLICK_MS, delay, loop: false, opacity: on },
  };
}

/** 바뀌는 순간 사방으로 튀는 반짝이 여덟 개 (px-spray) */
export const SPRAY: readonly { x: number; y: number; color: 'spark' | 'recovery' | 'accent' }[] = [
  { x: -20, y: -150, color: 'spark' },
  { x: 90, y: -130, color: 'recovery' },
  { x: 140, y: -50, color: 'accent' },
  { x: 130, y: 50, color: 'spark' },
  { x: 30, y: 110, color: 'recovery' },
  { x: -130, y: 40, color: 'accent' },
  { x: -140, y: -60, color: 'spark' },
  { x: -90, y: -130, color: 'recovery' },
];

export function sprayTrack(x: number, y: number): Track {
  return {
    duration: 600,
    steps: 5,
    loop: false,
    x: [[0, 0], [1, x]],
    y: [[0, 0], [1, y]],
    opacity: [[0, 1], [0.8, 1], [1, 0]],
  };
}
