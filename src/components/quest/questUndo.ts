/**
 * 의뢰 내려 두기 되돌리기 (2026-12-10 오너 결정) — 내려 둔 뒤 몇 초 동안 시트 아래에 "되돌리기" 알림이 뜬다.
 * 누르면 서버가 그날 숨긴 퀘스트를 그대로 돌려놓는다(POST /me/quests/:id/unhide — 빈 자리도 물린 칸도 남지 않는다).
 * 글은 그 퀘스트를 받은 때의 테마(ThemeText.quests.hidden·undo). RN에 기대지 않아 서버 검사가 바로 부른다.
 */
import { getThemeText, questText, type Quest } from '../../../packages/shared/src';

/** 알림이 떠 있는 시간 */
export const UNDO_MS = 6000;

/**
 * 알림을 스스로 닫을 때까지의 시간. 화면 읽기가 켜져 있으면 닫지 않는다 — 단추까지 손가락으로 찾아갈 시간이 걸리고,
 * 시트를 닫거나 다른 의뢰를 내려 두면 그때 사라진다. 되돌리는 중에도 닫지 않는다 — 실패하면 알림이 남아 다시 누를 수
 * 있어야 하고, 그때부터 다시 UNDO_MS를 센다.
 */
export function undoDuration(screenReader: boolean, restoring = false): number | null {
  return screenReader || restoring ? null : UNDO_MS;
}

/** 알림의 글: 퀘스트 이름 + 테마 말 ("숲길 한 바퀴 내려 둠"), 단추 글 ("되돌리기") */
export function undoText(quest: Pick<Quest, 'slot' | 'themeId'>): { line: string; button: string } {
  const theme = getThemeText(quest.themeId);
  return { line: `${questText(quest.slot, theme).name} ${theme.quests.hidden}`, button: theme.quests.undo };
}
