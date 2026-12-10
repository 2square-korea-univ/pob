/**
 * 내 캐릭터 API (서버 /me/avatar, docs/API_SPEC.md "내 캐릭터"). 그림은 로그인 없이 /avatars/…에서 받는다.
 */
import {
  avatarImagePath,
  avatarPreviewPath,
  type AvatarPicks,
  type AvatarView,
  type HeroMood,
} from '../../packages/shared/src';
import { BASE_URL, request } from './client';

/** 셀카 한 장(base64, 약 100KB) 보내기는 일반 요청보다 오래 걸릴 수 있다 */
const SELFIE_TIMEOUT_MS = 30_000;
/** 고르기는 서버가 그림 열두 장을 새로 쓴다 (1~2초) */
const PICKS_TIMEOUT_MS = 20_000;

export function avatarImageUrl(key: string, mood: HeroMood, scale: 2 | 3): string {
  return `${BASE_URL}${avatarImagePath(key, mood, scale)}`;
}

export function avatarPreviewUrl(picks: AvatarPicks, mood: HeroMood, scale: 2 | 3): string {
  return `${BASE_URL}${avatarPreviewPath(picks, mood, scale)}`;
}

export const avatarApi = {
  get() {
    return request<{ avatar: AvatarView }>('/me/avatar');
  },
  /** 기기에서 줄여 다시 저장한 JPEG(base64). 서버가 메타데이터를 한 번 더 지운다. 202 — 만드는 중 */
  selfie(base64: string) {
    return request<{ avatar: AvatarView }>('/me/avatar/selfie', { method: 'POST', body: { data: base64 }, timeoutMs: SELFIE_TIMEOUT_MS });
  },
  picks(picks: AvatarPicks) {
    return request<{ avatar: AvatarView }>('/me/avatar/picks', { method: 'PUT', body: picks, timeoutMs: PICKS_TIMEOUT_MS });
  },
  /** 윤슬로 돌아가기 */
  reset() {
    return request<{ avatar: AvatarView }>('/me/avatar', { method: 'DELETE' });
  },
};
