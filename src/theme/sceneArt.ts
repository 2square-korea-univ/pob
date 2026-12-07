import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image, type ImageRef } from 'expo-image';

import { isScenePlace, SCENE_PLACES, type SceneLight, type ScenePlace } from '../../packages/shared/src';
import type { ThemeLook } from './packs';

/**
 * 장면 그림을 미리 풀어 둔다 — 첫 그림부터 장면이 있게.
 *
 * 스플래시 동안(테마를 읽는 자리) 지금 테마의 두 장소 그림을 지금 때(낮·밤)로 풀어 둔다.
 * 풀어 둔 그림(ImageRef)을 그대로 그리면 기다림 없이 바로 나온다. 모습이 바뀌어 장소가 바뀌어도
 * 두 장소가 이미 풀려 있어서 윤슬과 같은 순간에 바뀐다. 옷장에서 테마를 고르면 그 테마 것도 푼다.
 *
 * 한 장이 풀리면 1170×1560 비트맵(약 7MB)이라 최근 것 넷만 쥐고 있는다 (지금 테마 둘 + 고른 테마 둘).
 */

const KEEP = 4;
const refs = new Map<string, ImageRef>();
const loading = new Map<string, Promise<void>>();

function keyOf(look: ThemeLook, place: ScenePlace, light: SceneLight): string {
  return `${look.id}/${place}-${light}`;
}

function remember(key: string, ref: ImageRef) {
  refs.delete(key);
  refs.set(key, ref);
  while (refs.size > KEEP) refs.delete(refs.keys().next().value!);
}

/** 그릴 그림: 풀어 둔 것이 있으면 그것(바로 나온다), 없으면 묶음 그림 */
export function sceneArtSource(look: ThemeLook, place: ScenePlace, light: SceneLight): ImageRef | number | null {
  const scenes = look.scenes;
  if (!scenes) return null;
  const key = keyOf(look, place, light);
  const ref = refs.get(key);
  if (ref) {
    remember(key, ref);
    return ref;
  }
  return scenes.art[place][light] as number;
}

/** 테마의 두 장소를 그 때 그림으로 풀어 둔다. limitMs가 지나면 기다리지 않는다 (풀기는 이어서 한다) */
export function preloadScenes(look: ThemeLook, light: SceneLight, limitMs?: number): Promise<void> {
  const scenes = look.scenes;
  if (!scenes) return Promise.resolve();
  const jobs = SCENE_PLACES.map((place) => {
    const key = keyOf(look, place, light);
    if (refs.has(key)) return Promise.resolve();
    let job = loading.get(key);
    if (!job) {
      job = Image.loadAsync(scenes.art[place][light] as number)
        .then((ref) => remember(key, ref))
        .catch(() => {}) // 못 풀면 그릴 때 묶음 그림을 읽는다
        .finally(() => loading.delete(key));
      loading.set(key, job);
    }
    return job;
  });
  const all = Promise.all(jobs).then(() => undefined);
  if (limitMs === undefined) return all;
  return Promise.race([all, new Promise<void>((resolve) => setTimeout(resolve, limitMs))]);
}

// ── 마지막 장소 ──
// 기록을 받기 전(윤슬을 숨긴 동안)에도 장면은 있어야 해서, 마지막으로 그린 장소를 기기에 적어 둔다.

const LAST_PLACE_KEY = 'haru.scene.place';
let lastPlace: ScenePlace = 'indoor';

/** 스플래시 동안 한 번 읽는다 */
export async function readLastScenePlace(): Promise<ScenePlace> {
  try {
    const value = await AsyncStorage.getItem(LAST_PLACE_KEY);
    if (isScenePlace(value)) lastPlace = value;
  } catch {
    // 못 읽으면 안(기록이 없는 새 계정의 장소)
  }
  return lastPlace;
}

/** 마지막으로 그린 장소 (스플래시에서 읽은 값, 그 뒤로는 그린 값) */
export function lastScenePlace(): ScenePlace {
  return lastPlace;
}

export function rememberScenePlace(place: ScenePlace) {
  if (place === lastPlace) return;
  lastPlace = place;
  AsyncStorage.setItem(LAST_PLACE_KEY, place).catch(() => {});
}
