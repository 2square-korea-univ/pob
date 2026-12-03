import type { AdventureResult, LootItem } from '@/types';

/**
 * 선반에 놓을 최근 전리품: 최근 기록에서 얻은 순서로, 같은 것은 한 번만.
 * 개수는 가방(inventory)의 것을 쓴다. 모자라면 가방에서 채운다.
 */
export function recentLoot(
  adventures: readonly AdventureResult[],
  inventory: readonly LootItem[],
  limit: number,
): LootItem[] {
  const owned = new Map(inventory.map((i) => [i.id, i]));
  const picked: LootItem[] = [];
  const seen = new Set<string>();
  const add = (item: LootItem) => {
    if (seen.has(item.id) || picked.length >= limit) return;
    seen.add(item.id);
    picked.push(owned.get(item.id) ?? item);
  };
  const newestFirst = [...adventures].sort((a, b) => b.date.localeCompare(a.date));
  for (const adventure of newestFirst) adventure.loot.forEach(add);
  inventory.forEach(add);
  return picked;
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
