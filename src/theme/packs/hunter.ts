import { oklch } from '../fColor';
import type { SceneInfo } from '../../../packages/shared/src';
import { LOOT_FOOT_CELLS } from './lootFeet';
import { surfaceFrom, type SurfaceFile, type ThemeLook } from './types';

/**
 * 상태창 테마 그림. 윤슬은 노말 그림과 같은 크기·같은 바닥 줄에 신발을 노말 신발 자리에 맞춰 놓았다 —
 * 그래서 발 위치 보정(heroFootX)이 노말과 같다. 그림을 다시 그리면 이 값도 다시 잰다.
 * 상태창 창은 그림에 넣지 않았다. 창은 화면이 그리는 글자라서다.
 */
export const HUNTER_LOOK: ThemeLook = {
  id: 'hunter',
  hero: {
    lively: require('../../../assets/themes/hunter/hero/lively.png'),
    rest: require('../../../assets/themes/hunter/hero/rest.png'),
    stiff: require('../../../assets/themes/hunter/hero/stiff.png'),
    full: require('../../../assets/themes/hunter/hero/full.png'),
    tired: require('../../../assets/themes/hunter/hero/tired.png'),
    recover: require('../../../assets/themes/hunter/hero/recover.png'),
  },
  heroCoat: {
    lively: require('../../../assets/themes/hunter/hero-coat/lively.png'),
    rest: require('../../../assets/themes/hunter/hero-coat/rest.png'),
    stiff: require('../../../assets/themes/hunter/hero-coat/stiff.png'),
    full: require('../../../assets/themes/hunter/hero-coat/full.png'),
    tired: require('../../../assets/themes/hunter/hero-coat/tired.png'),
    recover: require('../../../assets/themes/hunter/hero-coat/recover.png'),
  },
  heroFootX: { lively: -2.4, rest: -2.7, stiff: 0, full: -7.8, tired: 0, recover: 9.4 },
  loot: {
    rain: require('../../../assets/themes/hunter/loot/rain.png'),
    meeting: require('../../../assets/themes/hunter/loot/meeting.png'),
    meal: require('../../../assets/themes/hunter/loot/meal.png'),
    workout: require('../../../assets/themes/hunter/loot/workout.png'),
    cafe: require('../../../assets/themes/hunter/loot/cafe.png'),
    rest: require('../../../assets/themes/hunter/loot/rest.png'),
    friend: require('../../../assets/themes/hunter/loot/friend.png'),
    done: require('../../../assets/themes/hunter/loot/done.png'),
    study: require('../../../assets/themes/hunter/loot/study.png'),
    tidy: require('../../../assets/themes/hunter/loot/tidy.png'),
  },
  currency: {
    stardust: require('../../../assets/themes/hunter/currency/stardust.png'),
    memoryStones: require('../../../assets/themes/hunter/currency/memoryStones.png'),
  },
  keepsakes: {
    pouch: require('../../../assets/themes/hunter/keepsakes/pouch.png'),
    coat: require('../../../assets/themes/hunter/keepsakes/coat.png'),
    boost: require('../../../assets/themes/hunter/keepsakes/boost.png'),
  },
  quest: {
    token: require('../../../assets/themes/hunter/quest/token.png'),
    tokenSmall: require('../../../assets/themes/hunter/quest/token-small.png'),
    stardustSmall: require('../../../assets/themes/hunter/quest/stardust-small.png'),
  },
  /**
   * 게이트 빛처럼 차가운 하늘색. 노말과 같은 밝기·채도에서 색상만 옮겼다.
   * 푹 쉬는 중·지쳐 있음은 노말 빛이 이미 차가운 남색이라 노말 값을 그대로 쓴다.
   */
  halo: {
    lively: { haloA: oklch(95.5, 0.05, 215), haloB: oklch(95, 0.035, 240) },
    stiff: { haloA: oklch(95.5, 0.03, 200), haloB: oklch(95, 0.015, 255) },
    full: { haloA: oklch(96, 0.035, 195), haloB: oklch(95.5, 0.03, 230) },
    recover: { haloA: oklch(95.5, 0.05, 185), haloB: oklch(95.5, 0.04, 215) },
  },
  backdrop: require('../../../assets/themes/hunter/backdrop.png'),
  lootFootCells: LOOT_FOOT_CELLS.hunter!,
  scenes: {
    art: {
      outdoor: {
        day: require('../../../assets/themes/hunter/scenes/outdoor-day.webp'),
        night: require('../../../assets/themes/hunter/scenes/outdoor-night.webp'),
      },
      indoor: {
        day: require('../../../assets/themes/hunter/scenes/indoor-day.webp'),
        night: require('../../../assets/themes/hunter/scenes/indoor-night.webp'),
      },
    },
    info: require('../../../assets/themes/hunter/scenes/scene.json') as SceneInfo,
  },
  surface: surfaceFrom(require('../../../assets/themes/hunter/surface/surface.json') as SurfaceFile, {
    tile: {
      day: require('../../../assets/themes/hunter/surface/tile-day.png'),
      night: require('../../../assets/themes/hunter/surface/tile-night.png'),
    },
    ornament: require('../../../assets/themes/hunter/surface/ornament.png'),
  }),
};
