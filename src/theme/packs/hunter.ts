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
    'rain.rainbow': require('../../../assets/themes/hunter/loot/rain.rainbow.png'),
    meeting: require('../../../assets/themes/hunter/loot/meeting.png'),
    'meeting.scroll': require('../../../assets/themes/hunter/loot/meeting.scroll.png'),
    'meeting.orb': require('../../../assets/themes/hunter/loot/meeting.orb.png'),
    meal: require('../../../assets/themes/hunter/loot/meal.png'),
    'meal.soup': require('../../../assets/themes/hunter/loot/meal.soup.png'),
    'meal.rice': require('../../../assets/themes/hunter/loot/meal.rice.png'),
    'meal.box': require('../../../assets/themes/hunter/loot/meal.box.png'),
    'meal.feast': require('../../../assets/themes/hunter/loot/meal.feast.png'),
    workout: require('../../../assets/themes/hunter/loot/workout.png'),
    'workout.shoe': require('../../../assets/themes/hunter/loot/workout.shoe.png'),
    'workout.feather': require('../../../assets/themes/hunter/loot/workout.feather.png'),
    cafe: require('../../../assets/themes/hunter/loot/cafe.png'),
    'cafe.ice': require('../../../assets/themes/hunter/loot/cafe.ice.png'),
    'cafe.mug': require('../../../assets/themes/hunter/loot/cafe.mug.png'),
    rest: require('../../../assets/themes/hunter/loot/rest.png'),
    'rest.pillow': require('../../../assets/themes/hunter/loot/rest.pillow.png'),
    'rest.mask': require('../../../assets/themes/hunter/loot/rest.mask.png'),
    'rest.dream': require('../../../assets/themes/hunter/loot/rest.dream.png'),
    'rest.potion': require('../../../assets/themes/hunter/loot/rest.potion.png'),
    friend: require('../../../assets/themes/hunter/loot/friend.png'),
    'friend.cookie': require('../../../assets/themes/hunter/loot/friend.cookie.png'),
    'friend.stone': require('../../../assets/themes/hunter/loot/friend.stone.png'),
    done: require('../../../assets/themes/hunter/loot/done.png'),
    'done.scroll': require('../../../assets/themes/hunter/loot/done.scroll.png'),
    'done.list': require('../../../assets/themes/hunter/loot/done.list.png'),
    'done.silver': require('../../../assets/themes/hunter/loot/done.silver.png'),
    'done.seal': require('../../../assets/themes/hunter/loot/done.seal.png'),
    study: require('../../../assets/themes/hunter/loot/study.png'),
    'study.mark': require('../../../assets/themes/hunter/loot/study.mark.png'),
    'study.sky': require('../../../assets/themes/hunter/loot/study.sky.png'),
    tidy: require('../../../assets/themes/hunter/loot/tidy.png'),
    'tidy.laundry': require('../../../assets/themes/hunter/loot/tidy.laundry.png'),
    'tidy.jar': require('../../../assets/themes/hunter/loot/tidy.jar.png'),
    day: require('../../../assets/themes/hunter/loot/day.png'),
    'day.noon': require('../../../assets/themes/hunter/loot/day.noon.png'),
    'day.night': require('../../../assets/themes/hunter/loot/day.night.png'),
    'day.feather': require('../../../assets/themes/hunter/loot/day.feather.png'),
    'day.return': require('../../../assets/themes/hunter/loot/day.return.png'),
    commute: require('../../../assets/themes/hunter/loot/commute.png'),
    'commute.sign': require('../../../assets/themes/hunter/loot/commute.sign.png'),
    'commute.map': require('../../../assets/themes/hunter/loot/commute.map.png'),
    'commute.compass': require('../../../assets/themes/hunter/loot/commute.compass.png'),
    'commute.route': require('../../../assets/themes/hunter/loot/commute.route.png'),
    hard: require('../../../assets/themes/hunter/loot/hard.png'),
    'hard.dawn': require('../../../assets/themes/hunter/loot/hard.dawn.png'),
    make: require('../../../assets/themes/hunter/loot/make.png'),
    'make.frame': require('../../../assets/themes/hunter/loot/make.frame.png'),
    care: require('../../../assets/themes/hunter/loot/care.png'),
    'care.lamp': require('../../../assets/themes/hunter/loot/care.lamp.png'),
  },
  lootMarks: {
    'rain.rainbow': require('../../../assets/themes/hunter/loot-marks/rain.rainbow.png'),
    'meeting.orb': require('../../../assets/themes/hunter/loot-marks/meeting.orb.png'),
    'meal.box': require('../../../assets/themes/hunter/loot-marks/meal.box.png'),
    'meal.feast': require('../../../assets/themes/hunter/loot-marks/meal.feast.png'),
    'workout.feather': require('../../../assets/themes/hunter/loot-marks/workout.feather.png'),
    'cafe.mug': require('../../../assets/themes/hunter/loot-marks/cafe.mug.png'),
    'rest.dream': require('../../../assets/themes/hunter/loot-marks/rest.dream.png'),
    'rest.potion': require('../../../assets/themes/hunter/loot-marks/rest.potion.png'),
    'friend.stone': require('../../../assets/themes/hunter/loot-marks/friend.stone.png'),
    'done.silver': require('../../../assets/themes/hunter/loot-marks/done.silver.png'),
    'done.seal': require('../../../assets/themes/hunter/loot-marks/done.seal.png'),
    'study.sky': require('../../../assets/themes/hunter/loot-marks/study.sky.png'),
    'tidy.jar': require('../../../assets/themes/hunter/loot-marks/tidy.jar.png'),
    'day.feather': require('../../../assets/themes/hunter/loot-marks/day.feather.png'),
    'day.return': require('../../../assets/themes/hunter/loot-marks/day.return.png'),
    'commute.compass': require('../../../assets/themes/hunter/loot-marks/commute.compass.png'),
    'commute.route': require('../../../assets/themes/hunter/loot-marks/commute.route.png'),
    'hard.dawn': require('../../../assets/themes/hunter/loot-marks/hard.dawn.png'),
    'make.frame': require('../../../assets/themes/hunter/loot-marks/make.frame.png'),
    'care.lamp': require('../../../assets/themes/hunter/loot-marks/care.lamp.png'),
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
