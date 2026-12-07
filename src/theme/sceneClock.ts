import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { msUntilNextSceneTime, sceneTimeAt, type SceneTime } from '../../packages/shared/src';

/**
 * 장면의 때 — 기기 시각으로 정한다 (아침 5시, 낮 10시, 저녁 17시, 밤 20시에 바뀐다).
 * 화면이 떠 있는 동안 다음 때가 오면, 앱으로 돌아오면 다시 고른다.
 *
 * 개발용: 시각을 바꿔 볼 수 있다 (__DEV__에서만). 웹은 주소에 ?hour=7, iOS는
 * exp://…/--/?hour=20 처럼 어느 화면 주소에나 붙이면 그 시각으로 고정되고, hour=off로 푼다.
 */

let devHour: number | null = null;
let current: SceneTime = sceneTimeAt(new Date().getHours());
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let appStateSub: { remove: () => void } | null = null;

function hourNow(): number {
  return devHour ?? new Date().getHours();
}

/** 지금 때 (스플래시에서 미리 읽을 그림을 고를 때) */
export function sceneTimeNow(): SceneTime {
  return sceneTimeAt(hourNow());
}

function refresh() {
  const next = sceneTimeNow();
  if (next !== current) {
    current = next;
    listeners.forEach((fn) => fn());
  }
  if (timer) clearTimeout(timer);
  timer = listeners.size > 0 && devHour === null ? setTimeout(refresh, msUntilNextSceneTime(new Date())) : null;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  if (listeners.size === 1) {
    appStateSub = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
  }
  refresh();
  return () => {
    listeners.delete(fn);
    if (listeners.size === 0) {
      appStateSub?.remove();
      appStateSub = null;
      if (timer) clearTimeout(timer);
      timer = null;
    }
  };
}

/** 지금 때. 때가 바뀌면 다시 그린다 */
export function useSceneTime(): SceneTime {
  return useSyncExternalStore(subscribe, () => current, () => current);
}

/** 개발용 시각 고정 (0–23). null이면 기기 시각 */
export function setSceneHourForDev(hour: number | null) {
  if (!__DEV__) return;
  devHour = hour === null ? null : ((Math.floor(hour) % 24) + 24) % 24;
  refresh();
}

/** 'hour' 주소 값 → 고정 시각 (숫자 0–23), 풀기('off'), 또는 무시(undefined) */
export function parseDevHour(value: unknown): number | null | undefined {
  if (typeof value !== 'string') return undefined;
  if (value === 'off') return null;
  const hour = Number(value);
  return Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : undefined;
}

// 웹은 첫 주소의 ?hour=를 스플래시 전에 읽는다 (미리 읽을 그림도 그 시각으로)
if (__DEV__) {
  const search = (globalThis as { location?: { search?: string } }).location?.search ?? '';
  const hour = parseDevHour(new URLSearchParams(search).get('hour') ?? undefined);
  if (hour !== undefined) setSceneHourForDev(hour);
}
