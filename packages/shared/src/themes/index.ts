import type { AdventureResult, LootItem, StatKey } from '../types';
import { HUNTER_THEME } from './hunter';
import { MURIM_THEME } from './murim';
import { NORMAL_THEME } from './normal';
import {
  isLootId,
  isTitleSlot,
  LOOT_SLOT_DEFS,
  LOOT_SLOTS,
  LootId,
  lootRarity,
  lootSource,
  LootSlot,
  lootSlotOf,
  TITLE_SLOTS,
  TitleKey,
  TitleSlot,
} from './slots';
import { DEFAULT_THEME_ID, ThemeId, ThemeText } from './types';

/**
 * 등록된 테마 글. 새 테마는 여기 한 줄 (묶음 검사 server/tests/themePacks.test.ts가 모두 훑는다).
 * 아직 묶음이 없는 테마 id는 노말로 그린다.
 */
export const THEME_TEXTS: Readonly<Partial<Record<ThemeId, ThemeText>>> = {
  normal: NORMAL_THEME,
  hunter: HUNTER_THEME,
  murim: MURIM_THEME,
};

/** 테마 id → 글. 모르는 id·아직 묶음이 없는 id는 노말 */
export function getThemeText(id: string | null | undefined): ThemeText {
  return (id && Object.hasOwn(THEME_TEXTS, id) ? THEME_TEXTS[id as ThemeId] : undefined) ?? THEME_TEXTS[DEFAULT_THEME_ID]!;
}

/** 레벨에 맞는 직업 이름 ("탐험가") */
export function classNameFor(theme: ThemeText, level: number): string {
  let name = theme.words.className[0]?.name ?? '';
  for (const step of theme.words.className) {
    if (level >= step.fromLevel) name = step.name;
  }
  return name;
}

/** 모은 칭호 하나를 그린다: 칸이면 테마 문구, 옛 칭호면 문장 그대로 */
export function titleText(key: TitleKey, theme: ThemeText): string {
  return isTitleSlot(key) ? theme.titles[key] : key;
}

/** 변형 → 화면에 그릴 전리품 (이름·설명·이야기는 테마, 나머지는 칸 정의). 칸 id를 넘기면 그 칸의 첫 ★1이다 */
export function themedLoot(id: LootId, quantity: number, theme: ThemeText): LootItem {
  const def = LOOT_SLOT_DEFS[lootSlotOf(id)];
  const text = theme.loot[id];
  return {
    id,
    name: text.name,
    description: text.description,
    rarity: lootRarity(id),
    icon: def.emoji,
    quantity,
    source: lootSource(id),
    flavorText: text.flavorText,
    category: def.category,
    colorRole: def.colorRole,
  };
}

/** 화면에 그릴 전리품: 아는 변형이면 그 테마 이름으로, 아닌 옛 항목(칸이 생기기 전 지어낸 것)은 저장된 그대로 */
export function lootInTheme(item: LootItem, theme: ThemeText): LootItem {
  return isLootId(item.id) ? themedLoot(item.id, item.quantity, theme) : item;
}

/** 기록의 칭호 문구: 칸이면 그 테마 문구, 칸이 없는 옛 기록이면 저장된 문장 */
export function adventureBadge(adventure: Pick<AdventureResult, 'titleSlot' | 'titleBadge'>, theme: ThemeText): string {
  return adventure.titleSlot ? theme.titles[adventure.titleSlot] : adventure.titleBadge;
}

/** 저장할 때 모은 칭호에 더할 키: 칸, 칸이 없으면(옛 기록) 문장 */
export function titleKeyOf(adventure: Pick<AdventureResult, 'titleSlot' | 'titleBadge'>): TitleKey | null {
  return adventure.titleSlot ?? (adventure.titleBadge || null);
}

// ── 옛 데이터 읽기 (칸이 생기기 전에 문장으로 저장된 것) ─────────────

const NORMAL_TITLE_SLOT: ReadonlyMap<string, TitleSlot> = new Map(
  TITLE_SLOTS.map((slot) => [NORMAL_THEME.titles[slot], slot] as const),
);

/**
 * 옛 칭호 문장 → 칸. 칸이 생기기 전 칭호는 모두 노말 엔진 문장이라 노말 문구로만 찾는다.
 * 엔진 밖 칭호(AI가 지어낸 것, 스타터 팩의 '철벽의 수련자' 등)는 null — 옛 칭호로 문장 그대로 둔다.
 */
export function legacyTitleSlot(text: string): TitleSlot | null {
  return NORMAL_TITLE_SLOT.get(text) ?? null;
}

const NORMAL_STAT_KEY: ReadonlyMap<string, StatKey> = new Map(
  (Object.keys(NORMAL_THEME.stats) as StatKey[]).map((key) => [NORMAL_THEME.stats[key], key] as const),
);

/** 옛 능력치 이름("체력") → 키. 모르는 이름은 null */
export function legacyStatKey(label: string): StatKey | null {
  return NORMAL_STAT_KEY.get(label) ?? null;
}

const NORMAL_LOOT_SLOT: ReadonlyMap<string, LootSlot> = new Map(
  LOOT_SLOTS.map((slot) => [NORMAL_THEME.loot[slot].name, slot] as const),
);

/** 옛 전리품 이름("젖은 망토") → 칸. 모르는 이름은 null */
export function legacyLootSlot(name: string): LootSlot | null {
  return NORMAL_LOOT_SLOT.get(name) ?? null;
}

export { HUNTER_THEME, MURIM_THEME, NORMAL_THEME };
