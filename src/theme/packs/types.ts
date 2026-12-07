import type { ImageSourcePropType } from 'react-native';

import type {
  CurrencyKey,
  HeroMood,
  LootSlot,
  SceneInfo,
  SceneLight,
  ScenePlace,
  ThemeId,
} from '../../../packages/shared/src';

/**
 * 테마 묶음의 그림 조각 (앱만). 글은 packages/shared의 ThemeText다.
 * 모든 테마 그림을 앱에 같이 싣는다 — 광장에서 남의 테마 카드를, 결과 화면에서 지난 기록의 테마를 그린다.
 *
 * 그림 규격 (묶음 검사가 본다):
 * - 윤슬: 640×640 투명 PNG. 파일 이름은 모습 id(lively.png …), @3x는 최근접 확대본
 * - 전리품·재화: 256×256 투명 PNG (64칸 격자 ×4). 전리품 파일 이름은 칸 id
 * - 장면: scenes/{outdoor,indoor}-{day,night}@2x·@3x.webp (780×1040·1170×1560, 1pt 격자) + scene.json.
 *   원본은 그림 워커가 넘기고 scripts/scenes/prepare_scenes.py가 격자를 맞춰 옮긴다
 * 바탕·잉크·연두·능력치 색은 모든 테마가 같다. 테마가 바꾸는 색은 윤슬 무대 빛뿐이다.
 */
export interface ThemeLook {
  id: ThemeId;
  /** 윤슬 여섯 모습 */
  hero: Record<HeroMood, ImageSourcePropType>;
  /** 발 위치 보정 — 그림마다 발이 상자 가운데가 아니라서 바닥 그림자를 옮긴다 (상자 대비 %) */
  heroFootX: Record<HeroMood, number>;
  /** 전리품 칸 그림 */
  loot: Record<LootSlot, ImageSourcePropType>;
  /** 재화 그림 */
  currency: Record<CurrencyKey, ImageSourcePropType>;
  /** 모습별 무대 빛 (안쪽 haloA, 바깥 haloB). 빠진 모습은 노말 값 */
  halo?: Partial<Record<HeroMood, { haloA: string; haloB: string }>>;
  /** 윤슬 뒤 무대 그림 (선택) */
  backdrop?: ImageSourcePropType;
  /**
   * 전리품 그림 아래 빈 줄 수 (64칸 기준). 장면 소품처럼 바닥·선반에 놓을 때 보이는 바닥을 자리에 맞춘다.
   * 값은 lootFeet.ts (묶음 검사가 그림에서 다시 재어 맞는지 본다).
   */
  lootFootCells: Record<LootSlot, number>;
  /** 살아 있는 장면 (오늘·캐릭터 위쪽). 없으면 둥근 무대(빛·backdrop)로 그린다 */
  scenes?: ThemeScenes;
}

/** 테마의 장면: 장소 둘 × 낮·밤 그림과 장면 정보 */
export interface ThemeScenes {
  art: Record<ScenePlace, Record<SceneLight, ImageSourcePropType>>;
  info: SceneInfo;
}
