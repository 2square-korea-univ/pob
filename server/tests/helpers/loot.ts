import { lootSlotOf, toLootId } from '../../../packages/shared/src/index.js';

/** 떨어진 전리품의 칸들 — 변형은 굴림이 정하므로(lootRoll.test.ts), 어느 칸이 나왔는지만 볼 때 쓴다 */
export function lootSlotsOf(items: readonly { id: string }[]): (string | null)[] {
  return items.map(({ id }) => {
    const loot = toLootId(id);
    return loot && lootSlotOf(loot);
  });
}
