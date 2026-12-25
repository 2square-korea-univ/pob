/**
 * 가방 칸별 묶음 — 같은 칸의 변형(국밥·주먹밥·도시락)은 한 카드에 나란히 놓는다. 순수 함수 (시험 server/tests/bagGroups.test.ts).
 */
import { type LootSlot, lootSlotOf, toLootId } from '../../../packages/shared/src';

/** 한 줄에 놓는 전리품 수 */
export const BAG_COLUMNS = 3;

export interface BagGroup<T> {
  /** 칸 id. 칸이 생기기 전 지어낸 전리품은 그 id 그대로 혼자 */
  key: LootSlot | (string & {});
  items: T[];
  /** 카드가 차지하는 열 수 (1–3). 넷부터는 카드 안에서 줄이 늘어난다 */
  span: number;
}

/** 가방 차례(BAG_LOOT_ORDER)로 온 전리품 → 칸별 묶음. 칸 차례는 처음 나온 차례 */
export function bagGroups<T extends { id: string }>(items: readonly T[]): BagGroup<T>[] {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const id = toLootId(item.id);
    const key = id ? lootSlotOf(id) : item.id;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups].map(([key, of]) => ({ key, items: of, span: Math.min(of.length, BAG_COLUMNS) }));
}

/** 묶음 카드를 세 열 줄에 담는다. 줄 끝이 비면 뒤에서 그 자리에 맞는 첫 묶음을 당겨 온다 */
export function bagRows<T>(groups: readonly BagGroup<T>[]): BagGroup<T>[][] {
  const left = [...groups];
  const rows: BagGroup<T>[][] = [];
  while (left.length > 0) {
    const row = [left.shift()!];
    let room = BAG_COLUMNS - row[0].span;
    for (let i = 0; i < left.length && room > 0; ) {
      if (left[i].span > room) {
        i++;
        continue;
      }
      room -= left[i].span;
      row.push(...left.splice(i, 1));
    }
    rows.push(row);
  }
  return rows;
}
