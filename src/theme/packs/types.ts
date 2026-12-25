import type { ImageSourcePropType } from 'react-native';

import type { SurfaceColors } from '../palette';

import type {
  CurrencyKey,
  HeroMood,
  LootId,
  PouchItem,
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
 * - 윤슬 겨울 코트(heroCoat): hero-coat/ 아래 같은 규격·같은 이름 (발 자리는 hero와 같다, scripts/keepsakes/prepare_keepsakes.py)
 * - 전리품·재화: 256×256 투명 PNG (64칸 격자 ×4). 전리품 파일 이름은 변형 id(meal.png, meal.soup.png …)
 * - 희귀도 표시(lootMarks): loot-marks/<변형>.png — ★2 발밑 고리, ★3부터 물건 둘레. 밝은 금빛과 어두운 테두리 두 색으로 구워 낮·밤 바탕에서 같이 보인다.
 *   전리품 그림에서 만든다 (server/scripts/loot-marks.ts)
 * - 주머니 물건(keepsakes): keepsakes/{pouch,coat,boost}.png 256×256 (64칸 ×4) — 첫 레벨업 선물 (GAME_SYSTEM 24절)
 * - 퀘스트: quest/token.png 256×256 (64칸 ×4) + token-small·stardust-small 64×64 (16칸 ×4, 16pt에 그린다)
 * - 장면: scenes/{outdoor,indoor}-{day,night}@2x·@3x.webp (780×1040·1170×1560, 1pt 격자) + scene.json.
 *   원본은 그림 워커가 넘기고 scripts/scenes/prepare_scenes.py가 격자를 맞춰 옮긴다
 * - 바탕: surface/surface.json(낮·밤 여덟 색, 무늬·장식·장면 띠) + tile-{day,night}·ornament PNG.
 *   원본은 그림 워커가 넘기고 scripts/surfaces/prepare_surfaces.py가 검사해 옮긴다
 * 능력치 색은 모든 테마가 같다. 바탕 꾸러미가 없는 테마는 시안 F 흰 바탕으로 그린다.
 */
export interface ThemeLook {
  id: ThemeId;
  /** 윤슬 여섯 모습 */
  hero: Record<HeroMood, ImageSourcePropType>;
  /** 겨울 코트를 입은 윤슬 여섯 모습 (첫 레벨업 선물). 발 자리·크기는 hero와 같아 heroFootX를 같이 쓴다 */
  heroCoat: Record<HeroMood, ImageSourcePropType>;
  /** 발 위치 보정 — 그림마다 발이 상자 가운데가 아니라서 바닥 그림자를 옮긴다 (상자 대비 %) */
  heroFootX: Record<HeroMood, number>;
  /** 전리품 변형 그림 */
  loot: Record<LootId, ImageSourcePropType>;
  /** 전리품 뒤에 까는 희귀도 표시 (★2 이상만) */
  lootMarks: Readonly<Partial<Record<LootId, ImageSourcePropType>>>;
  /** 재화 그림 */
  currency: Record<CurrencyKey, ImageSourcePropType>;
  /** 아공간 주머니에 든 물건 그림 (주머니·코트·경험치 버프권) */
  keepsakes: Record<PouchItem, ImageSourcePropType>;
  /**
   * 퀘스트 표식 (GAME_SYSTEM 19절 "의뢰서 종이") — 종이 위 핀(token, 32·64pt)과 칸·칩 안 작은 표식(tokenSmall, 16pt),
   * 보상 줄 작은 재화(stardustSmall, 16pt). 경험치 그림은 모든 테마가 같다 (src/components/quest/questArt.ts)
   */
  quest: { token: ImageSourcePropType; tokenSmall: ImageSourcePropType; stardustSmall: ImageSourcePropType };
  /** 모습별 무대 빛 (안쪽 haloA, 바깥 haloB). 빠진 모습은 노말 값 */
  halo?: Partial<Record<HeroMood, { haloA: string; haloB: string }>>;
  /** 윤슬 뒤 무대 그림 (선택) */
  backdrop?: ImageSourcePropType;
  /**
   * 전리품 그림 아래 빈 줄 수 (64칸 기준). 장면 소품처럼 바닥·선반에 놓을 때 보이는 바닥을 자리에 맞춘다.
   * 값은 lootFeet.ts (묶음 검사가 그림에서 다시 재어 맞는지 본다).
   */
  lootFootCells: Record<LootId, number>;
  /** 살아 있는 장면 (오늘·캐릭터 위쪽). 없으면 둥근 무대(빛·backdrop)로 그린다 */
  scenes?: ThemeScenes;
  /** 화면 바탕 (낮·밤 색, 무늬, 장식, 장면 띠). 없으면 시안 F 흰 바탕 */
  surface?: ThemeSurface;
}

/** 테마 바탕 — src/theme/surface.tsx가 그린다 */
export interface ThemeSurface {
  day: SurfaceColors;
  night: SurfaceColors;
  /** 바탕에 아주 옅게 반복하는 무늬. size는 한 칸 크기(pt) */
  tile: { day: ImageSourcePropType; night: ImageSourcePropType; opacity: number; size: number } | null;
  /** 카드 머리·구분선의 작은 픽셀 장식 (pt) */
  ornament: { source: ImageSourcePropType; width: number; height: number } | null;
  /** 장면 띠(다른 화면 위쪽)를 장소 그림의 어느 높이에서 자를지 — 띠 가운데 줄 (그림 높이 비율 0–1) */
  band: Record<ScenePlace, number>;
}

/** 옮긴 surface.json 모양 (prepare_surfaces.py가 쓴다) */
export interface SurfaceFile {
  day: SurfaceColors;
  night: SurfaceColors;
  tile: { day: string; night: string; opacity: number; size: number } | null;
  ornament: { file: string; width: number; height: number } | null;
  band: Record<ScenePlace, number>;
}

/** surface.json + 그림 require → 테마 바탕. 그림은 Metro가 묶을 수 있게 묶음 파일이 require로 넘긴다 */
export function surfaceFrom(
  file: SurfaceFile,
  art: { tile?: { day: ImageSourcePropType; night: ImageSourcePropType }; ornament?: ImageSourcePropType },
): ThemeSurface {
  return {
    day: file.day,
    night: file.night,
    tile: file.tile && art.tile ? { ...art.tile, opacity: file.tile.opacity, size: file.tile.size } : null,
    ornament:
      file.ornament && art.ornament
        ? { source: art.ornament, width: file.ornament.width, height: file.ornament.height }
        : null,
    band: file.band,
  };
}

/** 테마의 장면: 장소 둘 × 낮·밤 그림과 장면 정보 */
export interface ThemeScenes {
  art: Record<ScenePlace, Record<SceneLight, ImageSourcePropType>>;
  info: SceneInfo;
}
