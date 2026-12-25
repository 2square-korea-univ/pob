import { describe, expect, it } from 'vitest';

import { BAG_LOOT_ORDER, type LootId } from '../../packages/shared/src/index.js';
import { BAG_COLUMNS, bagGroups, bagRows } from '../../src/components/bag/bagGroups.js';

const bag = (...ids: string[]) => bagGroups(ids.map((id) => ({ id })));
const shape = (...ids: string[]) => bagRows(bag(...ids)).map((row) => row.map((g) => `${g.key}:${g.items.length}`));

describe('가방 칸별 묶음', () => {
  it('같은 칸의 변형은 한 카드, 카드 폭은 세 열까지', () => {
    expect(bag('cafe', 'cafe.mug', 'meal', 'meal.soup', 'meal.rice', 'meal.box').map((g) => [g.key, g.items.map((i) => i.id), g.span])).toEqual([
      ['cafe', ['cafe', 'cafe.mug'], 2],
      ['meal', ['meal', 'meal.soup', 'meal.rice', 'meal.box'], 3],
    ]);
  });

  it('변형이 생기기 전 가방은 전과 같은 차례로 세 개씩', () => {
    expect(shape('cafe', 'friend', 'meal', 'rest', 'done')).toEqual([['cafe:1', 'friend:1', 'meal:1'], ['rest:1', 'done:1']]);
  });

  it('줄 끝이 비면 뒤에서 맞는 묶음을 당겨 온다', () => {
    expect(shape('cafe', 'cafe.ice', 'meal', 'meal.soup', 'rest')).toEqual([['cafe:2', 'rest:1'], ['meal:2']]);
  });

  it('칸이 생기기 전 id도 그 칸에 묶고, 지어낸 전리품은 혼자 둔다', () => {
    expect(bag('coffee-grail', 'cafe.ice', 'made-up').map((g) => g.key)).toEqual(['cafe', 'made-up']);
  });

  it('51종을 다 모아도 빠지거나 겹치지 않고, 어느 줄도 세 열을 넘지 않는다', () => {
    const rows = bagRows(bagGroups(BAG_LOOT_ORDER.map((id: LootId) => ({ id }))));
    expect(rows.flat().flatMap((g) => g.items.map((i) => i.id)).sort()).toEqual([...BAG_LOOT_ORDER].sort());
    for (const row of rows) expect(row.reduce((sum, g) => sum + g.span, 0)).toBeLessThanOrEqual(BAG_COLUMNS);
  });
});
