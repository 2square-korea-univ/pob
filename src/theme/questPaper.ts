/**
 * 퀘스트 의뢰서 종이 (docs/GAME_SYSTEM.md 19절 "의뢰서 종이", 2026-12-08 오너가 고른 A안).
 *
 * 퀘스트는 게시판에 붙은 종이 한 장으로 그린다 — 노말은 길드 게시판의 양피지, 헌터는 상태창 창(띠에 [주간 퀘스트]),
 * 하루강호는 위아래 축이 달린 두루마리. 종이 모양·색은 지금 바탕 테마를 따르고, 핀(표식)·이름은 그 퀘스트의 테마를 따른다.
 *
 * 순수 TS다 (그림 require 없음) — palette.ts가 이 색을 FPalette(note…)에 싣고, 서버 대비 검사가 낮·밤 모두 잰다.
 */
import type { ThemeId } from '../../packages/shared/src';

/** 종이 모양: 양피지(가운데 핀·이름 가운데) · 창(띠·오른쪽 작은 핀·왼쪽 정렬) · 두루마리(위아래 축·오른쪽 핀) */
export type QuestPaperKind = 'parchment' | 'window' | 'scroll';

/** 종이 한 벌의 색. 모두 '#rrggbb' */
export interface QuestPaperColors {
  /** 종이 바탕 */
  note: string;
  /** 종이 테두리·점선 */
  edge: string;
  /** 종이 위 글 (이름·보상 숫자) — 종이와 카드 위 4.5:1 이상 */
  ink: string;
  /** 창 띠 바탕 (헌터) */
  band: string;
  /** 띠 위 글 */
  bandInk: string;
  /** 두루마리 축 (하루강호) */
  rod: string;
}

export interface QuestPaper {
  kind: QuestPaperKind;
  day: QuestPaperColors;
  night: QuestPaperColors;
}

/** 값은 1단계 시안판 A(design/mockups/_hub/quests/look)와 같다 */
export const QUEST_PAPER: Readonly<Record<ThemeId, QuestPaper>> = {
  normal: {
    kind: 'parchment',
    day: { note: '#f8ecd0', edge: '#e2cd9f', ink: '#5b4630', band: '#5b4630', bandInk: '#f8ecd0', rod: '#8a6a4a' },
    night: { note: '#2b2836', edge: '#4a4359', ink: '#e2d6c2', band: '#e2d6c2', bandInk: '#2b2836', rod: '#8a6a4a' },
  },
  hunter: {
    kind: 'window',
    day: { note: '#fdfcff', edge: '#9fbfe9', ink: '#333649', band: '#1f2a52', bandInk: '#eaf2ff', rod: '#1f2a52' },
    night: { note: '#242a43', edge: '#3f6aa6', ink: '#cdd1df', band: '#0e1428', bandInk: '#cfe4ff', rod: '#0e1428' },
  },
  murim: {
    kind: 'scroll',
    day: { note: '#fcf4e4', edge: '#e4d2b0', ink: '#463d32', band: '#7a5233', bandInk: '#fcf4e4', rod: '#7a5233' },
    night: { note: '#2f2c3f', edge: '#4b4660', ink: '#e6dccb', band: '#e6dccb', bandInk: '#2f2c3f', rod: '#8a6a4a' },
  },
};

/** 바탕 테마 → 종이 모양 (모르는 테마는 양피지) */
export function questPaperKind(themeId: ThemeId): QuestPaperKind {
  return QUEST_PAPER[themeId]?.kind ?? 'parchment';
}
