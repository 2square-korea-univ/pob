import { DEFAULT_THEME_ID, type ThemeId } from '../../../../../packages/shared/src/index.js';
import { HUNTER_PROMPT } from './hunter.js';
import { MURIM_PROMPT } from './murim.js';
import { NORMAL_PROMPT } from './normal.js';
import type { ThemePrompt } from './types.js';

export type { ThemePrompt } from './types.js';

/** 등록된 테마 프롬프트. 새 테마는 여기 한 줄 (글은 packages/shared/src/themes/index.ts에도 한 줄) */
export const THEME_PROMPTS: Readonly<Partial<Record<ThemeId, ThemePrompt>>> = {
  normal: NORMAL_PROMPT,
  hunter: HUNTER_PROMPT,
  murim: MURIM_PROMPT,
};

/** 테마 id → 프롬프트. 아직 묶음이 없는 테마는 노말 */
export function getThemePrompt(id: ThemeId | null | undefined): ThemePrompt {
  return (id ? THEME_PROMPTS[id] : undefined) ?? THEME_PROMPTS[DEFAULT_THEME_ID]!;
}
