import type { HonoJsonWebKey } from 'hono/utils/jwt/jws';
import crypto from 'node:crypto';

import { type IdentityVerifier, OIDC_PROVIDERS } from './identity.js';

/**
 * 카카오 "계정 상태 변경 웹훅"의 User Unlinked — 사용자가 카카오에서 하루던전 연결을 끊었다는 알림 (docs/API_SPEC.md).
 * https://developers.kakao.com/docs/ko/kakaologin/callback#ssf (2026-12-25 확인)
 *
 * 본문 전체가 카카오가 서명한 토큰(SET)이다. hono의 JWT 확인은 typ이 JWT인 것만 받으므로(SET은 secevent+jwt) 여기서 직접 본다.
 * 그 덕에 로그인 id_token은 여기서 통하지 않고, SET은 로그인에 쓸 수 없다.
 */

const USER_UNLINKED = 'https://schemas.openid.net/secevent/oauth/event-type/user-unlinked';

/** 카카오가 정한 거절 글자 (RFC 8935) */
export type SetError = 'invalid_request' | 'invalid_key' | 'invalid_issuer' | 'invalid_audience';

export type KakaoEvent =
  /** occurredAt: 카카오에서 일어난 때 (초 단위라 그 초의 끝) */
  | { ok: true; unlinked: { subject: string; occurredAt: Date } | null }
  | { ok: false; reason: SetError }
  /** 공개 키를 받지 못했다 — 거절이 아니라 다시 보내 달라고 답한다 */
  | { ok: false; reason: 'keys_unavailable' };

type Fields = Record<string, unknown>;

function fields(value: unknown): Fields | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Fields) : null;
}

function decode(part: string): Fields | null {
  try {
    return fields(JSON.parse(Buffer.from(part, 'base64url').toString('utf8')));
  } catch {
    return null;
  }
}

function signedBy(jwk: HonoJsonWebKey, input: string, signature: string): boolean {
  try {
    const key = crypto.createPublicKey({ key: { ...jwk }, format: 'jwk' });
    if (key.asymmetricKeyType !== 'rsa') return false;
    return crypto.verify('RSA-SHA256', Buffer.from(input), key, Buffer.from(signature, 'base64url'));
  } catch {
    return false;
  }
}

/** 카카오는 3초 안에 답을 받아야 한다 — 공개 키는 그보다 짧게 기다린다 */
const KEY_WAIT_MS = 2000;

export async function readKakaoEvent(
  token: string,
  identity: Pick<IdentityVerifier, 'audiences' | 'publicKey'>,
  keyWaitMs = KEY_WAIT_MS,
): Promise<KakaoEvent> {
  const parts = token.trim().split('.');
  if (parts.length !== 3) return { ok: false, reason: 'invalid_request' };
  const header = decode(parts[0]);
  const payload = decode(parts[1]);
  const events = fields(payload?.events);
  if (!header || !payload || !events) return { ok: false, reason: 'invalid_request' };
  if (header.alg !== 'RS256' || header.typ !== 'secevent+jwt' || typeof header.kid !== 'string') return { ok: false, reason: 'invalid_request' };
  // 공개 키를 받으러 가기 전에 우리에게 온 것인지부터 본다
  if (payload.iss !== OIDC_PROVIDERS.kakao.issuer) return { ok: false, reason: 'invalid_issuer' };
  if (typeof payload.aud !== 'string' || !identity.audiences('kakao').includes(payload.aud)) return { ok: false, reason: 'invalid_audience' };

  let timer: ReturnType<typeof setTimeout> | undefined;
  let key: HonoJsonWebKey | null;
  try {
    key = await Promise.race([
      identity.publicKey('kakao', header.kid),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), keyWaitMs);
      }),
    ]);
  } catch {
    return { ok: false, reason: 'keys_unavailable' };
  } finally {
    clearTimeout(timer);
  }
  if (!key || !signedBy(key, `${parts[0]}.${parts[1]}`, parts[2])) return { ok: false, reason: 'invalid_key' };

  if (!(USER_UNLINKED in events)) return { ok: true, unlinked: null };
  const inner = fields(fields(events[USER_UNLINKED])?.subject)?.sub;
  const subject = inner ?? payload.sub;
  // 웹훅 테스트 도구의 SET에는 toe가 없다 — 그때는 만든 때(iat)를 쓴다
  const seconds = payload.toe ?? payload.iat;
  if (typeof subject !== 'string' || !subject || (payload.sub !== undefined && payload.sub !== subject)) return { ok: false, reason: 'invalid_request' };
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return { ok: false, reason: 'invalid_request' };
  return { ok: true, unlinked: { subject, occurredAt: new Date(Math.floor(seconds) * 1000 + 999) } };
}
