import type { HeroMood } from './heroMood';
import type { ThemeId } from './themes/types';

/**
 * 내 캐릭터 — 셀카(또는 머리·옷 색 고르기)로 만든, 윤슬 대신 서는 나 (docs/GAME_SYSTEM.md 25절).
 * 서버(server/src/avatar/)와 앱(src/state/Avatar.tsx, src/components/avatar/)이 같은 모양·같은 규칙을 쓴다.
 *
 * - 셀카: 서버가 셀카 한 장으로 윤슬 화풍의 여섯 모습 시트를 한 번에 그려 받아(이미지 생성 한 번) 모습마다 자른다.
 *   셀카는 저장하지 않는다 — 서버 메모리에만 있다가 그림을 받으면(안 돼도) 버린다.
 * - 고르기: 카메라를 거절했거나 찍는 시늉만 했거나 셀카로 만들 수 없을 때. 노말 윤슬의 머리·겉옷 색만 바꾼다(과금 없음).
 * - 어느 쪽이든 결과는 같은 모양이다: 모습 여섯 × @2x·@3x 그림. 앱은 윤슬 그림 대신 이 그림을 그린다.
 * - 지금은 노말 테마 옷만 있다. 다른 테마를 입으면 그 테마 윤슬로 그린다(themeId가 다르면 쓰지 않는다).
 * - 첫 레벨업 선물 겨울 코트: 같은 캐릭터가 코트를 입은 여섯 모습을 따로 둔다(coatKey). 셀카 캐릭터는 코트를 입은
 *   시트를 한 번 더 그리고(셀카 하루 몫 안에서), 고르기 캐릭터는 코트 차림 윤슬의 색을 바꾼다. 없으면 코트를 입어도 지금 모습.
 */

/** 시트의 모습 차례 (3×2, 위 왼쪽부터). 화풍 시트와 생성 시트가 같은 차례다 */
export const AVATAR_SHEET_ORDER: readonly HeroMood[] = ['lively', 'full', 'recover', 'rest', 'stiff', 'tired'];

/** 셀카로 만들 수 있는 횟수 — 처음 한 번 + 다시 만들기 두 번. 만들어진 것만 센다(안 되면 세지 않는다) */
export const AVATAR_SELFIE_LIMIT = 3;

/** 고르기 머리색. 첫째가 윤슬 그대로다 */
export const AVATAR_HAIR = [
  { id: 'chestnut', hex: '#844437', label: '갈색 머리' },
  { id: 'black', hex: '#2f2b35', label: '검은 머리' },
  { id: 'blonde', hex: '#e2b464', label: '금발' },
  { id: 'gray', hex: '#aaa5ad', label: '회색 머리' },
  { id: 'pink', hex: '#e58aa8', label: '분홍 머리' },
] as const;

/** 고르기 겉옷색. 첫째가 윤슬 그대로다 */
export const AVATAR_OUTFIT = [
  { id: 'blue', hex: '#69a0e3', label: '파란 옷' },
  { id: 'red', hex: '#e06a5c', label: '빨간 옷' },
  { id: 'yellow', hex: '#e9bf4b', label: '노란 옷' },
  { id: 'purple', hex: '#9a80d6', label: '보라 옷' },
  { id: 'black', hex: '#4b4e59', label: '검은 옷' },
] as const;

export type AvatarHairId = (typeof AVATAR_HAIR)[number]['id'];
export type AvatarOutfitId = (typeof AVATAR_OUTFIT)[number]['id'];

export interface AvatarPicks {
  hair: AvatarHairId;
  outfit: AvatarOutfitId;
}

export const DEFAULT_AVATAR_PICKS: AvatarPicks = { hair: 'chestnut', outfit: 'blue' };

export function isAvatarPicks(value: unknown): value is AvatarPicks {
  if (!value || typeof value !== 'object') return false;
  const { hair, outfit } = value as Record<string, unknown>;
  return AVATAR_HAIR.some((h) => h.id === hair) && AVATAR_OUTFIT.some((o) => o.id === outfit);
}

/** 고른 것이 윤슬 그대로인지 (그대로면 따로 그림을 만들지 않는다) */
export function isDefaultPicks(picks: AvatarPicks): boolean {
  return picks.hair === DEFAULT_AVATAR_PICKS.hair && picks.outfit === DEFAULT_AVATAR_PICKS.outfit;
}

export type AvatarSource = 'selfie' | 'picked';

/**
 * 셀카로 만들지 못한 까닭.
 * - closed: 지금은 셀카로 만들 수 없다 (그림 생성이 꺼짐·하루 상한·크레딧) → 고르기로
 * - limit: 셀카로 만들 횟수를 다 썼다
 * - failed: 만들다가 안 됐다 (시간 초과·그림이 깨짐) → 지금 모습 그대로, 다시 해 볼 수 있다 (횟수는 줄지 않는다)
 */
export type AvatarFailure = 'closed' | 'limit' | 'failed';

/** GET /me/avatar */
export interface AvatarView {
  /** 지금 서 있는 내 캐릭터. 없으면 윤슬 */
  current: {
    /** 그림 폴더 열쇠 (새로 만들 때마다 바뀐다 — 그림 주소가 바뀌어 캐시가 섞이지 않는다) */
    key: string;
    source: AvatarSource;
    /** 이 그림이 입은 테마 옷 (지금은 노말) */
    themeId: ThemeId;
    /** 고르기로 만들었으면 고른 것 */
    picks: AvatarPicks | null;
    createdAt: string;
    /** 겨울 코트를 입은 같은 캐릭터의 그림 폴더 열쇠. null이면 아직 없다 (코트를 입어도 지금 모습) */
    coatKey: string | null;
  } | null;
  /** 셀카로 만드는 중이거나, 마지막 셀카가 안 됐을 때 */
  job: { state: 'making'; startedAt: string } | { state: 'failed'; reason: AvatarFailure; at: string } | null;
  /** 셀카로 더 만들 수 있는 횟수 */
  selfiesLeft: number;
  /** 지금 셀카로 만들 수 있는지 (그림 생성이 켜져 있고 하루 상한 안이고 외부 AI에 동의함) — 아니면 앱은 처음부터 고르기를 연다 */
  selfieOpen: boolean;
  /**
   * 외부 AI로 보내도 된다고 하면 셀카로 만들 수 있다 — 앱은 카메라를 열기 전에 묻는다 (aiConsent.ts).
   * 이 값을 모르는 옛 앱은 selfieOpen이 false라 고르기를 연다
   */
  selfieAsk: boolean;
  /** 코트 입은 모습을 그리는 중 (셀카 캐릭터는 약 30초) — 앱은 끝날 때까지 다시 묻는다 */
  coatMaking: boolean;
}

export const EMPTY_AVATAR_VIEW: AvatarView = {
  current: null,
  job: null,
  selfiesLeft: AVATAR_SELFIE_LIMIT,
  selfieOpen: false,
  selfieAsk: false,
  coatMaking: false,
};

/** 셀카 한 장의 가장 큰 크기 (바이트, base64를 풀기 전). 앱은 768pt 안으로 줄여 JPEG로 보낸다 */
export const AVATAR_SELFIE_BYTES = 2 * 1024 * 1024;

/** 내 캐릭터 그림 한 장의 주소 (API 기준 경로) */
export function avatarImagePath(key: string, mood: HeroMood, scale: 2 | 3): string {
  return `/avatars/${key}/${mood}@${scale}x.png`;
}

/** 고르기 미리보기 그림 주소 — 계정과 상관없는 같은 그림이라 로그인 없이 받는다 */
export function avatarPreviewPath(picks: AvatarPicks, mood: HeroMood, scale: 2 | 3): string {
  return `/avatars/preview/${picks.hair}-${picks.outfit}/${mood}@${scale}x.png`;
}
