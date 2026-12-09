import { describe, expect, it } from 'vitest';

import { THEME_TEXTS, questText, type ThemeId } from '../../packages/shared/src/index.js';
import { UNDO_MS, undoDuration, undoText } from '../../src/components/quest/questUndo.js';

/**
 * 의뢰 내려 두기 되돌리기 알림 (src/components/quest/questUndo.ts) — 서버 쪽 되돌리기는 quests.test.ts "숨기기 되돌리기".
 */

describe('되돌리기 알림', () => {
  it('몇 초 동안만 뜬다 — 화면 읽기가 켜져 있으면 스스로 닫지 않는다', () => {
    expect(UNDO_MS).toBeGreaterThanOrEqual(4000);
    expect(UNDO_MS).toBeLessThanOrEqual(10_000);
    expect(undoDuration(false)).toBe(UNDO_MS);
    expect(undoDuration(true)).toBeNull();
  });

  it('글은 그 퀘스트를 받은 때의 테마 — 이름 + 테마 말, 단추는 테마의 되돌리기', () => {
    for (const id of Object.keys(THEME_TEXTS) as ThemeId[]) {
      const theme = THEME_TEXTS[id]!;
      const { line, button } = undoText({ slot: 'short-walk', themeId: id });
      expect(line).toBe(`${questText('short-walk', theme).name} ${theme.quests.hidden}`);
      expect(button).toBe(theme.quests.undo);
    }
    expect(undoText({ slot: 'short-walk', themeId: 'normal' })).toEqual({ line: '숲길 한 바퀴 내려 둠', button: '되돌리기' });
  });
});
