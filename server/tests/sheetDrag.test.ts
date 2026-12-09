import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  DRAG_CLOSE_DISTANCE,
  DRAG_CLOSE_SPEED,
  DRAG_RESET_AFTER_CLOSE_MS,
  DRAG_START,
  dragCloses,
  dragOffset,
  dragStarts,
  settleMotion,
} from '../../src/components/sheet/sheetDrag.js';

/**
 * 시트를 손잡이·제목 줄을 잡고 아래로 밀어 닫기 (src/components/sheet/sheetDrag.ts, SheetGrab.tsx — 2026-12-10 오너 결정).
 */

describe('시트 밀어 닫기: 언제 밀기로 보나', () => {
  it('아래로, 옆보다 더 움직여야 밀기다 — 누르기만 하거나 옆으로 쓸면 넘긴다', () => {
    expect(dragStarts(0, DRAG_START + 1)).toBe(true);
    expect(dragStarts(0, DRAG_START)).toBe(false);
    expect(dragStarts(0, -20)).toBe(false);
    expect(dragStarts(30, 10)).toBe(false);
    expect(dragStarts(-8, 12)).toBe(true);
  });

  it('손가락을 따라 내려가고, 위로는 올라가지 않는다', () => {
    expect(dragOffset(40)).toBe(40);
    expect(dragOffset(-30)).toBe(0);
  });
});

describe('시트 밀어 닫기: 놓았을 때', () => {
  it('충분히 내리면 닫는다', () => {
    expect(dragCloses(DRAG_CLOSE_DISTANCE, 0)).toBe(true);
    expect(dragCloses(DRAG_CLOSE_DISTANCE - 1, 0)).toBe(false);
  });

  it('조금이라도 내리며 휙 놓으면 닫고, 거의 안 내렸으면 빨라도 닫지 않는다', () => {
    expect(dragCloses(40, DRAG_CLOSE_SPEED)).toBe(true);
    expect(dragCloses(40, DRAG_CLOSE_SPEED - 0.1)).toBe(false);
    expect(dragCloses(DRAG_START, 3)).toBe(false);
  });

  it('닫지 않으면 제자리로 — 움직임 줄이기면 튕기지 않고 바로', () => {
    expect(settleMotion(true)).toBe('jump');
    expect(settleMotion(false)).toBe('spring');
  });

  it('밀어서 닫은 시트는 Modal이 미끄러져 사라진 뒤(약 300ms)에 제자리로 되돌려 둔다', () => {
    expect(DRAG_RESET_AFTER_CLOSE_MS).toBeGreaterThan(300);
    expect(DRAG_RESET_AFTER_CLOSE_MS).toBeLessThan(1000);
  });
});

describe('다섯 시트가 모두 같은 손잡이를 쓴다', () => {
  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const SHEETS = [
    'src/components/quest/QuestSheet.tsx',
    'src/components/plaza/PlazaSheet.tsx',
    'src/components/bag/BagSheet.tsx',
    'src/components/wardrobe/WardrobeSheet.tsx',
    'src/components/sheet/MoodRulesSheet.tsx',
  ];

  it.each(SHEETS)('%s: SheetGrab으로 잡고, 시트가 끌리는 만큼 내려가며, 움직임 줄이기를 넘긴다', (file) => {
    const source = readFileSync(path.join(HERE, '../..', file), 'utf8');
    expect(source).toMatch(/useSheetDrag\(\{ visible, onClose(: \w+)?, reduced \}\)/);
    expect(source).toContain('<SheetGrab drag={drag}');
    expect(source).toContain('drag.sheetStyle');
    expect(source).not.toMatch(/styles\.grip\b/);
    // 움직임 줄이기면 열고 닫을 때 미끄러지지 않는다 (Modal)
    expect(source).toContain("animationType={reduced ? 'none' : 'slide'}");
  });

  it('손잡이는 닿는 순간 잡는다 — 앱(iOS)에서 시작을 놓치면 이동이 오지 않아 밀어도 닫히지 않았다', () => {
    const source = readFileSync(path.join(HERE, '../../src/components/sheet/SheetGrab.tsx'), 'utf8');
    expect(source).toContain('onStartShouldSetPanResponder: () => true');
    expect(source).toContain('onMoveShouldSetPanResponder: (_e, g) => dragStarts(g.dx, g.dy)');
    // 닫힌 뒤 되돌려 두어야 다시 열 때 접근성 자리가 내려간 자리에 남지 않는다
    expect(source).toContain('setTimeout(() => y.setValue(0), DRAG_RESET_AFTER_CLOSE_MS)');
  });
});
