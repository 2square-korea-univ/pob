import crypto from 'node:crypto';
import type { HonoJsonWebKey } from 'hono/utils/jwt/jws';
import { verifyWithJwks } from 'hono/jwt';

/**
 * 로그인(계정 지키기)의 신원 확인 — 앱이 Apple·Google·카카오에서 받아 온 ID 토큰(OIDC id_token)이
 * 그 제공자가 우리 앱(aud)에 준 것인지 본다 (docs/API_SPEC.md "계정 지키기", 파티 기획 6.3).
 *
 * - 세 제공자 모두 OIDC id_token을 RS256으로 서명한다. 공개 키(JWKS)는 제공자 주소에서 받아 한 시간 둔다.
 * - aud(우리 앱 id)는 서버 환경변수로만 정한다: APPLE_CLIENT_IDS(번들 id·서비스 id), GOOGLE_CLIENT_IDS(OAuth 클라이언트 id),
 *   KAKAO_CLIENT_IDS(앱 키). 비어 있는 제공자는 꺼진다 — GET /auth/providers에 나오지 않고 토큰도 받지 않는다.
 * - 꺼내는 것은 제공자 안의 사용자 id(sub)와 되풀이 막기용 nonce(accounts/nonce.ts)다. 이메일·이름은 토큰에 있어도 읽지 않는다.
 * - 목록의 첫 id는 웹 로그인에도 쓴다(GET /auth/providers의 webClientIds) — 웹 id_token의 aud가 그 id다.
 * - dev는 개발용(로컬 화면 확인)이다. AUTH_DEV_LOGIN=true이고 운영(NODE_ENV=production)이 아닐 때만 켜지고,
 *   토큰 글자의 해시를 sub로 쓴다 — 아무 확인도 하지 않으므로 운영에서는 켜지 않는다.
 */

export const AUTH_PROVIDERS = ['apple', 'google', 'kakao', 'dev'] as const;
export type AuthProviderId = (typeof AUTH_PROVIDERS)[number];

export function isAuthProvider(value: unknown): value is AuthProviderId {
  return typeof value === 'string' && (AUTH_PROVIDERS as readonly string[]).includes(value);
}

/** 확인한 토큰 — 제공자 안의 사용자 id(sub)와 토큰에 실린 nonce(없으면 null, 개발용은 늘 null) */
export type VerifyResult =
  | { ok: true; subject: string; nonce: string | null }
  | { ok: false; reason: 'provider_off' | 'invalid_token' };

export interface IdentityVerifier {
  /** 켜진 제공자 (화면에 띄울 로그인 단추) */
  providers(): AuthProviderId[];
  /** 웹 로그인이 쓰는 클라이언트 id — 제공자마다 목록의 첫 id (Google 웹 클라이언트, Apple Services ID, 카카오 REST API 키) */
  webClientIds(): Partial<Record<Exclude<AuthProviderId, 'dev'>, string>>;
  verify(provider: AuthProviderId, idToken: string): Promise<VerifyResult>;
  /** 받는 aud 목록 — 꺼진 제공자는 빈 목록 */
  audiences(provider: Exclude<AuthProviderId, 'dev'>): readonly string[];
  /** kid에 맞는 제공자 공개 키 (id_token과 같은 키·같은 보관). 없는 kid면 null, 키를 받지 못하면 거부된다 */
  publicKey(provider: Exclude<AuthProviderId, 'dev'>, kid: string): Promise<HonoJsonWebKey | null>;
}

interface OidcProvider {
  jwksUri: string;
  issuer: string | RegExp;
}

/** 제공자별 공개 키 주소와 발급자. aud는 환경변수에서 */
export const OIDC_PROVIDERS: Readonly<Record<Exclude<AuthProviderId, 'dev'>, OidcProvider>> = {
  apple: { jwksUri: 'https://appleid.apple.com/auth/keys', issuer: 'https://appleid.apple.com' },
  google: { jwksUri: 'https://www.googleapis.com/oauth2/v3/certs', issuer: /^(https:\/\/)?accounts\.google\.com$/ },
  kakao: { jwksUri: 'https://kauth.kakao.com/.well-known/jwks.json', issuer: 'https://kauth.kakao.com' },
};

export interface IdentityConfig {
  /** 제공자 → 받는 aud (비면 꺼짐) */
  audiences: Partial<Record<Exclude<AuthProviderId, 'dev'>, readonly string[]>>;
  /** 개발용 dev 제공자 */
  devLogin?: boolean;
  /** JWKS 받기 — 시험은 가짜 키를 돌려준다 */
  fetchJwks?: (uri: string) => Promise<HonoJsonWebKey[]>;
  /** 지금 시각 (ms) — JWKS를 두는 시간에만 쓴다 */
  clock?: () => number;
}

/** 쉼표로 나눈 환경변수 → 목록 */
export function splitIds(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

const JWKS_TTL_MS = 60 * 60 * 1000;
/** 모르는 kid가 오면 키를 다시 받는다 — 제공자가 키를 바꾼 직후. 너무 자주 받으면 막힐 수 있어 이 간격은 둔다 */
const JWKS_REFRESH_GAP_MS = 60 * 1000;
/** 받지 못했을 때 다시 해 보기까지 */
const JWKS_RETRY_GAP_MS = 5 * 1000;
const JWKS_TIMEOUT_MS = 5000;

async function fetchJwksOverHttp(uri: string): Promise<HonoJsonWebKey[]> {
  const res = await fetch(uri, { signal: AbortSignal.timeout(JWKS_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`JWKS ${res.status}`);
  const body = (await res.json()) as { keys?: unknown };
  if (!Array.isArray(body.keys)) throw new Error('JWKS keys 없음');
  return body.keys as HonoJsonWebKey[];
}

function kidOf(token: string): string | null {
  try {
    const header = JSON.parse(Buffer.from(token.split('.')[0] ?? '', 'base64url').toString('utf8')) as { kid?: unknown };
    return typeof header.kid === 'string' ? header.kid : null;
  } catch {
    return null;
  }
}

export function createIdentityVerifier(config: IdentityConfig): IdentityVerifier {
  const fetchJwks = config.fetchJwks ?? fetchJwksOverHttp;
  const clock = config.clock ?? Date.now;
  const cache = new Map<string, { keys: HonoJsonWebKey[]; at: number }>();
  /** 받으러 간 요청 — 겹쳐 와도 한 번만 간다 */
  const fetching = new Map<string, Promise<HonoJsonWebKey[]>>();
  const nextFetchAt = new Map<string, number>();

  function fetchKeys(uri: string): Promise<HonoJsonWebKey[]> {
    const going = fetching.get(uri);
    if (going) return going;
    if (clock() < (nextFetchAt.get(uri) ?? 0)) return Promise.reject(new Error('공개 키를 아직 다시 받지 않는다'));
    const started = fetchJwks(uri)
      .then(
        (keys) => {
          cache.set(uri, { keys, at: clock() });
          nextFetchAt.set(uri, clock() + JWKS_REFRESH_GAP_MS);
          return keys;
        },
        (error: unknown) => {
          nextFetchAt.set(uri, clock() + JWKS_RETRY_GAP_MS);
          throw error;
        },
      )
      .finally(() => fetching.delete(uri));
    fetching.set(uri, started);
    return started;
  }

  /** 이 kid를 볼 수 있는 키 목록. 모르는 kid인데 지금 다시 받을 수 없으면 던진다 — 새 키일 수도 있다 */
  async function keysFor(uri: string, kid: string | null): Promise<HonoJsonWebKey[]> {
    const cached = cache.get(uri);
    const known = cached && (!kid || cached.keys.some((k) => k.kid === kid)) ? cached : null;
    if (known && clock() - known.at < JWKS_TTL_MS) return known.keys;
    try {
      return await fetchKeys(uri);
    } catch (error) {
      if (known) return known.keys;
      throw error;
    }
  }

  const enabled = (): AuthProviderId[] => [
    ...(['apple', 'google', 'kakao'] as const).filter((p) => (config.audiences[p]?.length ?? 0) > 0),
    ...(config.devLogin ? (['dev'] as const) : []),
  ];

  return {
    providers: enabled,
    audiences: (provider) => config.audiences[provider] ?? [],
    async publicKey(provider, kid) {
      const keys = await keysFor(OIDC_PROVIDERS[provider].jwksUri, kid);
      return keys.find((k) => k.kid === kid) ?? null;
    },
    webClientIds() {
      const ids: Partial<Record<Exclude<AuthProviderId, 'dev'>, string>> = {};
      for (const p of ['apple', 'google', 'kakao'] as const) {
        const first = config.audiences[p]?.[0];
        if (first) ids[p] = first;
      }
      return ids;
    },
    async verify(provider, idToken) {
      if (!enabled().includes(provider)) return { ok: false, reason: 'provider_off' };
      if (provider === 'dev') {
        // 개발용: 기기가 정한 글자(8자 이상)의 해시를 sub로. 운영에서는 켜지지 않는다 (env.ts)
        if (idToken.length < 8) return { ok: false, reason: 'invalid_token' };
        return { ok: true, subject: crypto.createHash('sha256').update(idToken).digest('hex').slice(0, 32), nonce: null };
      }
      const oidc = OIDC_PROVIDERS[provider];
      try {
        const keys = await keysFor(oidc.jwksUri, kidOf(idToken));
        const payload = await verifyWithJwks(idToken, {
          keys,
          allowedAlgorithms: ['RS256'],
          // 받은 때(iat)는 보지 않는다 — 서버 시계가 조금 뒤처져도 방금 받은 토큰을 거절하지 않게. 끝난 때(exp)는 본다
          verification: { iss: oidc.issuer, aud: [...(config.audiences[provider] ?? [])], iat: false },
        });
        if (typeof payload.sub !== 'string' || !payload.sub) return { ok: false, reason: 'invalid_token' };
        return { ok: true, subject: payload.sub, nonce: typeof payload.nonce === 'string' && payload.nonce ? payload.nonce : null };
      } catch {
        return { ok: false, reason: 'invalid_token' };
      }
    },
  };
}

/** 아무 제공자도 켜지 않은 확인기 (시험·키가 없는 환경의 기본) */
export const NO_IDENTITY: IdentityVerifier = createIdentityVerifier({ audiences: {} });
