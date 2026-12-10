import {
  DEFAULT_THEME_ID,
  getThemeText,
  isThemeId,
  type ThemeId,
  type ThemeText,
} from '../../../packages/shared/src';
import { HUNTER_LOOK } from './hunter';
import { MURIM_LOOK } from './murim';
import { NORMAL_LOOK } from './normal';
import type { ThemeLook } from './types';

export type { ThemeLook, ThemeSurface } from './types';

/**
 * 등록된 테마 그림. 새 테마는 여기 한 줄 + 글(packages/shared/src/themes/index.ts) + 서버 프롬프트
 * (server/src/llm/prompts/themes/index.ts). 그림 파일은 assets/themes/<id>/ — 묶음 검사가 규격을 본다.
 */
export const THEME_LOOKS: Readonly<Partial<Record<ThemeId, ThemeLook>>> = {
  normal: NORMAL_LOOK,
  hunter: HUNTER_LOOK,
  murim: MURIM_LOOK,
};

/**
 * 윤슬이 입은 옷. null은 테마 기본 옷, 'coat'는 첫 레벨업 선물 겨울 코트 (GAME_SYSTEM 24절).
 * 옷은 그림만 바꾼다 — 글·숫자·장면·바탕은 그대로다.
 */
export type Outfit = 'coat';

/** 테마 하나를 그리는 데 필요한 것: 글 + 그림 */
export interface ThemePack {
  id: ThemeId;
  text: ThemeText;
  look: ThemeLook;
  /** 윤슬이 입은 옷 (look.hero가 그 옷 그림이다) */
  outfit: Outfit | null;
}

const packs = new Map<string, ThemePack>();

/** 테마 id(+옷) → 묶음. 모르는 id·아직 묶음이 없는 id는 노말 (같은 id·옷이면 같은 객체) */
export function getThemePack(id: string | null | undefined, outfit: Outfit | null = null): ThemePack {
  const themeId: ThemeId = isThemeId(id) && THEME_LOOKS[id] ? id : DEFAULT_THEME_ID;
  const key = outfit ? `${themeId}:${outfit}` : themeId;
  let pack = packs.get(key);
  if (!pack) {
    const look = THEME_LOOKS[themeId]!;
    pack = {
      id: themeId,
      text: getThemeText(themeId),
      look: outfit === 'coat' ? { ...look, hero: look.heroCoat } : look,
      outfit,
    };
    packs.set(key, pack);
  }
  return pack;
}
