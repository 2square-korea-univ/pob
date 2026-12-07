import {
  DEFAULT_THEME_ID,
  getThemeText,
  LOOT_SLOT_DEFS,
  LOOT_SLOTS,
  type ThemeId,
  TITLE_SLOT_WHEN,
  TITLE_SLOTS,
} from '../../../../../packages/shared/src/index.js';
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

/**
 * 테마 블록 — 세계와 그 테마의 전리품 칸 이름·칭호 칸 문구, 번역 연습.
 * 판타지 번역(openai/translationPrompt.ts)과 모험 생성(claude·local, adventureGenerationPrompt.ts)이
 * 둘 다 공통 규칙 뒤에 이 블록을 붙인다.
 */
export function buildThemeBlock(themeId: ThemeId = DEFAULT_THEME_ID): string {
  const prompt = getThemePrompt(themeId);
  const text = getThemeText(themeId);
  const lootLines = LOOT_SLOTS.map((slot) => `- ${slot}: ${text.loot[slot].name} — ${LOOT_SLOT_DEFS[slot].source}`).join('\n');
  const titleLines = TITLE_SLOTS.map((slot) => `- ${slot}: ${text.titles[slot]} — ${TITLE_SLOT_WHEN[slot]}`).join('\n');
  return `## 세계 (${prompt.label})
${prompt.world}

## 전리품 목록 (key: 이름 — 떨어지는 때)
${lootLines}

## 칭호 목록 (key: 칭호 — 붙는 날)
${titleLines}

## 번역 연습 — 문장을 따라 하지 말고 뼈대를 옮기는 방식만 보세요
${prompt.example}`;
}
