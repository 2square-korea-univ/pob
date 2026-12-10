import { oklch } from '../fColor';
import type { SceneInfo } from '../../../packages/shared/src';
import { LOOT_FOOT_CELLS } from './lootFeet';
import { surfaceFrom, type SurfaceFile, type ThemeLook } from './types';

/**
 * 하루강호 그림. 윤슬은 노말과 같은 아이가 수련복으로 갈아입은 모습이다
 * (머리끈·수련복·허리띠 색은 노말의 비니·점퍼·목도리 색을 옮겼다). 손에 드는 소품은 접부채다 —
 * 목검은 무기로 읽혀서 뺐다.
 *
 * 그림마다 발끝 선과 발 가운데를 노말 그림에 맞춰 두어서, 발 위치 보정은 노말 값과 같다.
 * 무대 빛은 운무(옅은 옥빛)를 바깥에 두고, 안쪽은 모습마다 노말과 같은 결(따뜻함·서늘함)을 남긴다.
 */
export const MURIM_LOOK: ThemeLook = {
  id: 'murim',
  hero: {
    lively: require('../../../assets/themes/murim/hero/lively.png'),
    rest: require('../../../assets/themes/murim/hero/rest.png'),
    stiff: require('../../../assets/themes/murim/hero/stiff.png'),
    full: require('../../../assets/themes/murim/hero/full.png'),
    tired: require('../../../assets/themes/murim/hero/tired.png'),
    recover: require('../../../assets/themes/murim/hero/recover.png'),
  },
  heroCoat: {
    lively: require('../../../assets/themes/murim/hero-coat/lively.png'),
    rest: require('../../../assets/themes/murim/hero-coat/rest.png'),
    stiff: require('../../../assets/themes/murim/hero-coat/stiff.png'),
    full: require('../../../assets/themes/murim/hero-coat/full.png'),
    tired: require('../../../assets/themes/murim/hero-coat/tired.png'),
    recover: require('../../../assets/themes/murim/hero-coat/recover.png'),
  },
  heroFootX: { lively: -2.4, rest: -2.7, stiff: 0, full: -7.8, tired: 0, recover: 9.4 },
  loot: {
    rain: require('../../../assets/themes/murim/loot/rain.png'),
    meeting: require('../../../assets/themes/murim/loot/meeting.png'),
    meal: require('../../../assets/themes/murim/loot/meal.png'),
    workout: require('../../../assets/themes/murim/loot/workout.png'),
    cafe: require('../../../assets/themes/murim/loot/cafe.png'),
    rest: require('../../../assets/themes/murim/loot/rest.png'),
    friend: require('../../../assets/themes/murim/loot/friend.png'),
    done: require('../../../assets/themes/murim/loot/done.png'),
    study: require('../../../assets/themes/murim/loot/study.png'),
    tidy: require('../../../assets/themes/murim/loot/tidy.png'),
  },
  currency: {
    stardust: require('../../../assets/themes/murim/currency/stardust.png'),
    memoryStones: require('../../../assets/themes/murim/currency/memoryStones.png'),
  },
  keepsakes: {
    pouch: require('../../../assets/themes/murim/keepsakes/pouch.png'),
    coat: require('../../../assets/themes/murim/keepsakes/coat.png'),
    boost: require('../../../assets/themes/murim/keepsakes/boost.png'),
  },
  quest: {
    token: require('../../../assets/themes/murim/quest/token.png'),
    tokenSmall: require('../../../assets/themes/murim/quest/token-small.png'),
    stardustSmall: require('../../../assets/themes/murim/quest/stardust-small.png'),
  },
  halo: {
    lively: { haloA: oklch(95.5, 0.045, 110), haloB: oklch(94, 0.025, 165) },
    rest: { haloA: oklch(94, 0.025, 250), haloB: oklch(94.5, 0.02, 190) },
    stiff: { haloA: oklch(95.5, 0.03, 80), haloB: oklch(94.5, 0.02, 165) },
    full: { haloA: oklch(96, 0.04, 75), haloB: oklch(95, 0.025, 150) },
    tired: { haloA: oklch(95, 0.012, 220), haloB: oklch(95, 0.01, 200) },
    recover: { haloA: oklch(95.5, 0.05, 165), haloB: oklch(95, 0.035, 145) },
  },
  // 먹 산수 원판 (운무 낀 산과 해). 반투명이라 어느 무대 빛 위에도 얹힌다
  backdrop: require('../../../assets/themes/murim/backdrop.png'),
  lootFootCells: LOOT_FOOT_CELLS.murim!,
  scenes: {
    art: {
      outdoor: {
        day: require('../../../assets/themes/murim/scenes/outdoor-day.webp'),
        night: require('../../../assets/themes/murim/scenes/outdoor-night.webp'),
      },
      indoor: {
        day: require('../../../assets/themes/murim/scenes/indoor-day.webp'),
        night: require('../../../assets/themes/murim/scenes/indoor-night.webp'),
      },
    },
    info: require('../../../assets/themes/murim/scenes/scene.json') as SceneInfo,
  },
  surface: surfaceFrom(require('../../../assets/themes/murim/surface/surface.json') as SurfaceFile, {
    tile: {
      day: require('../../../assets/themes/murim/surface/tile-day.png'),
      night: require('../../../assets/themes/murim/surface/tile-night.png'),
    },
    ornament: require('../../../assets/themes/murim/surface/ornament.png'),
  }),
};
