import type { AdventureResult, LootItem } from '@/types';
import { lootRarity, toLootId } from '../../../packages/shared/src';

/**
 * 선반에 놓을 최근 전리품: 가방(inventory)에 있는 것만, 최근 기록에서 얻은 순서로, 같은 것은 한 번만.
 * 모자라면 가방에서 채운다. 예시 기록의 전리품처럼 가방에 없는 것은 놓지 않는다.
 */
export function recentLoot(
  adventures: readonly AdventureResult[],
  inventory: readonly LootItem[],
  limit: number,
): LootItem[] {
  const owned = new Map(inventory.map((i) => [i.id, i]));
  const picked = new Map<string, LootItem>();
  const add = ({ id }: LootItem) => {
    const item = owned.get(id);
    if (item && picked.size < limit) picked.set(id, item);
  };
  const newestFirst = [...adventures].sort((a, b) => b.date.localeCompare(a.date));
  for (const adventure of newestFirst) adventure.loot.forEach(add);
  inventory.forEach(add);
  return [...picked.values()];
}

/** 화면 읽기에만 — 눈으로는 고리·둘레로 본다 (LootIcon) */
const RARITY_SPOKEN = { 1: '', 2: ', 조금 드묾', 3: ', 드묾', 4: ', 아주 드묾', 5: ', 아주 드묾' } as const;

export function rarityLabel(item: Pick<LootItem, 'id'>): string {
  const id = toLootId(item.id);
  return RARITY_SPOKEN[id ? lootRarity(id) : 1];
}

/** 받침이 있으면 '을', 없으면 '를' */
export function objectParticle(word: string): '을' | '를' {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (code < 0 || code > 11171) return '를';
  return code % 28 === 0 ? '를' : '을';
}

/** 1,240 처럼 세 자리마다 쉼표 */
export function formatCount(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
