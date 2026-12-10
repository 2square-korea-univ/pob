import { THEME_TEXTS } from './index';
import { THEME_IDS, type ThemeId } from './types';

/**
 * 옷장 — 테마 고르기·바꾸기 (docs/GAME_SYSTEM.md 15절).
 * 테마는 꾸미기만 바꾼다. 경험치·레벨·능력치·전리품 개수는 어느 테마로 갈아입어도 그대로다.
 */

/**
 * 테마를 여는 길. 열린 것은 서버 권리 표(theme_entitlements)가 정본이고, 이 표는 잠긴 테마에 무슨 말을 붙일지만 정한다.
 * - default: 처음부터 (노말). 권리 표에 적지 않는다
 * - tutorial: 튜토리얼 "윤슬과 첫 하루"를 마치면 무료로 (마칠 때 서버가 권리 표에 넣는다)
 * - paid: 사서 연다 (5단계, 아직 없음 — 옷장에는 "준비 중" 자리만 있다)
 */
export type ThemeAccess = 'default' | 'tutorial' | 'paid';

/** 새 테마는 여기에도 한 줄. Record라 빠지면 타입 검사에서 걸린다 */
export const THEME_ACCESS: Record<ThemeId, ThemeAccess> = {
  normal: 'default',
  hunter: 'tutorial',
  murim: 'tutorial',
};

/** 갈아입을 수 있는 테마: 처음부터 있는 것 + 권리 표에 있는 것 (THEME_IDS 차례) */
export function ownedThemes(entitled: readonly string[]): ThemeId[] {
  return THEME_IDS.filter((id) => THEME_ACCESS[id] === 'default' || entitled.includes(id));
}

/** 글 묶음까지 등록된 테마인지 (아직 묶음이 없는 id는 고를 수 없다) */
export function isThemeReady(id: string): id is ThemeId {
  return Object.hasOwn(THEME_TEXTS, id);
}
