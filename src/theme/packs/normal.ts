import type { SceneInfo } from '../../../packages/shared/src';
import { LOOT_FOOT_CELLS } from './lootFeet';
import { surfaceFrom, type SurfaceFile, type ThemeLook } from './types';

/**
 * 노말 테마 그림 (시안 F). 글은 packages/shared/src/themes/normal.ts.
 * 윤슬은 @2x(640, 320pt 상자에서 1:1)·@3x(최근접 확대 960)를 Metro가 화면 배율로 고른다.
 */
export const NORMAL_LOOK: ThemeLook = {
  id: 'normal',
  hero: {
    lively: require('../../../assets/themes/normal/hero/lively.png'),
    rest: require('../../../assets/themes/normal/hero/rest.png'),
    stiff: require('../../../assets/themes/normal/hero/stiff.png'),
    full: require('../../../assets/themes/normal/hero/full.png'),
    tired: require('../../../assets/themes/normal/hero/tired.png'),
    recover: require('../../../assets/themes/normal/hero/recover.png'),
  },
  heroCoat: {
    lively: require('../../../assets/themes/normal/hero-coat/lively.png'),
    rest: require('../../../assets/themes/normal/hero-coat/rest.png'),
    stiff: require('../../../assets/themes/normal/hero-coat/stiff.png'),
    full: require('../../../assets/themes/normal/hero-coat/full.png'),
    tired: require('../../../assets/themes/normal/hero-coat/tired.png'),
    recover: require('../../../assets/themes/normal/hero-coat/recover.png'),
  },
  heroFootX: { lively: -2.4, rest: -2.7, stiff: 0, full: -7.8, tired: 0, recover: 9.4 },
  loot: {
    rain: require('../../../assets/themes/normal/loot/rain.png'),
    meeting: require('../../../assets/themes/normal/loot/meeting.png'),
    meal: require('../../../assets/themes/normal/loot/meal.png'),
    workout: require('../../../assets/themes/normal/loot/workout.png'),
    cafe: require('../../../assets/themes/normal/loot/cafe.png'),
    rest: require('../../../assets/themes/normal/loot/rest.png'),
    friend: require('../../../assets/themes/normal/loot/friend.png'),
    done: require('../../../assets/themes/normal/loot/done.png'),
    study: require('../../../assets/themes/normal/loot/study.png'),
    tidy: require('../../../assets/themes/normal/loot/tidy.png'),
  },
  currency: {
    stardust: require('../../../assets/themes/normal/currency/stardust.png'),
    memoryStones: require('../../../assets/themes/normal/currency/memoryStones.png'),
  },
  keepsakes: {
    pouch: require('../../../assets/themes/normal/keepsakes/pouch.png'),
    coat: require('../../../assets/themes/normal/keepsakes/coat.png'),
    boost: require('../../../assets/themes/normal/keepsakes/boost.png'),
  },
  quest: {
    token: require('../../../assets/themes/normal/quest/token.png'),
    tokenSmall: require('../../../assets/themes/normal/quest/token-small.png'),
    stardustSmall: require('../../../assets/themes/normal/quest/stardust-small.png'),
  },
  lootFootCells: LOOT_FOOT_CELLS.normal!,
  scenes: {
    art: {
      outdoor: {
        day: require('../../../assets/themes/normal/scenes/outdoor-day.webp'),
        night: require('../../../assets/themes/normal/scenes/outdoor-night.webp'),
      },
      indoor: {
        day: require('../../../assets/themes/normal/scenes/indoor-day.webp'),
        night: require('../../../assets/themes/normal/scenes/indoor-night.webp'),
      },
    },
    info: require('../../../assets/themes/normal/scenes/scene.json') as SceneInfo,
  },
  surface: surfaceFrom(require('../../../assets/themes/normal/surface/surface.json') as SurfaceFile, {
    tile: {
      day: require('../../../assets/themes/normal/surface/tile-day.png'),
      night: require('../../../assets/themes/normal/surface/tile-night.png'),
    },
    ornament: require('../../../assets/themes/normal/surface/ornament.png'),
  }),
};
