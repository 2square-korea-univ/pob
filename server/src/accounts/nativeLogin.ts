import crypto from 'node:crypto';

import { NATIVE_STATE_PREFIX, type WebLoginProvider } from '../../../packages/shared/src/index.js';
import { NONCE_TTL_MS } from './nonce.js';

/**
 * 네이티브 앱의 로그인 (Google·카카오) — 앱은 시스템 브라우저로 우리 웹 서버의 로그인을 열고, 제공자 토큰 대신
 * 표(ticket) 한 장을 들고 돌아온다 (docs/API_SPEC.md "계정 지키기").
 *
 *   앱 start(state·secret) → 브라우저 go → 제공자 → 웹 /auth/callback finish(표) → pob:// → 앱이 표 + secret을 낸다
 *
 * - 표는 로그인을 마친 브라우저만 받고, secret은 시작한 앱만 가진다. 남에게 로그인 주소를 보낸 쪽은 표를 못 받고,
 *   하던 로그인의 pob://를 가로챈 다른 앱은 secret이 없다. 둘 다 있어야 통한다.
 * - 막지 못하는 것: 다른 앱이 로그인을 직접 시작하면 state·secret·표를 모두 가진다. pob://만으로는 우리 앱인지 알 수
 *   없다(RFC 8252 8.6). go가 붙이는 prompt(다시 로그인·계정 고르기)도 막아 주지 않는다 — 그 앱은 state의 nonce를 읽어
 *   제공자 주소를 스스로 만들 수 있다. 그래서 기본은 꺼짐이고(AUTH_NATIVE_LOGIN), 돌아오는 주소를 https 앱 링크로
 *   바꾸면 이 길이 닫힌다.
 * - 제공자에게 가는 요청은 우리 웹 서버가 보낸다 — Google은 네이티브 앱이 "web" 클라이언트 id를 직접 쓰지 못하게 하고,
 *   카카오는 돌아오는 주소로 http(s)만 받는다.
 * - 기다리는 로그인은 저장하지 않는다: state가 내용과 서명(HMAC)을 싣는다. 한 번만 마칠 수 있는 것은 그 안의 nonce가
 *   막는다(nonce.ts). 표만 메모리에 두고, 제공자 로그인을 마친 요청만 만든다.
 */

/** state에 묶인 nonce와 함께 끝난다 */
export const NATIVE_STATE_TTL_MS = NONCE_TTL_MS;
export const NATIVE_TICKET_TTL_MS = 2 * 60 * 1000;

/** 확인을 마친 제공자 계정 */
export interface ProviderIdentity {
  provider: WebLoginProvider;
  subject: string;
}

export interface PendingNativeLogin {
  provider: WebLoginProvider;
  nonce: string;
  /** secret의 SHA-256 (base64url) */
  secretHash: string;
  expiresAt: number;
}

type Ticket = ProviderIdentity & Pick<PendingNativeLogin, 'secretHash' | 'expiresAt'>;

export interface NativeLogins {
  start(provider: WebLoginProvider, nonce: string): { state: string; secret: string; expiresAt: string };
  /** state가 가리키는 로그인. 서버가 준 것이 아니거나 끝났으면 null */
  read(state: string): PendingNativeLogin | null;
  /** 확인을 마친 로그인의 표. 시작한 앱의 secret에 묶인다 */
  issueTicket(login: PendingNativeLogin, subject: string): string;
  /** 표를 쓴다 (한 번). secret이 틀려도 그 표는 없어진다 — 가로챈 표로 맞혀 보지 못하게 */
  redeem(ticket: string, secret: string): ProviderIdentity | null;
}

const random = () => crypto.randomBytes(32).toString('base64url');
const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('base64url');

/** 길이가 다른 두 글자도 시간 차 없이 견준다 */
function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export function createNativeLogins(secret: string, clock: () => number = Date.now): NativeLogins {
  // JWT 서명 키를 그대로 쓰지 않는다 — 용도를 붙여 따로 뽑는다
  const key = crypto.createHmac('sha256', secret).update('haru-native-login').digest();
  const sign = (body: string) => crypto.createHmac('sha256', key).update(body).digest('base64url');
  const tickets = new Map<string, Ticket>();

  return {
    start(provider, nonce) {
      const appSecret = random();
      const expiresAt = clock() + NATIVE_STATE_TTL_MS;
      const login: PendingNativeLogin = { provider, nonce, secretHash: sha256(appSecret), expiresAt };
      const body = Buffer.from(JSON.stringify(login)).toString('base64url');
      return { state: `${NATIVE_STATE_PREFIX}${body}.${sign(body)}`, secret: appSecret, expiresAt: new Date(expiresAt).toISOString() };
    },
    read(state) {
      if (!state.startsWith(NATIVE_STATE_PREFIX)) return null;
      const [body, mac] = state.slice(NATIVE_STATE_PREFIX.length).split('.');
      if (!body || !mac || !same(mac, sign(body))) return null;
      const login = JSON.parse(Buffer.from(body, 'base64url').toString()) as PendingNativeLogin;
      return login.expiresAt > clock() ? login : null;
    },
    issueTicket({ provider, secretHash }, subject) {
      const now = clock();
      for (const [key, { expiresAt }] of tickets) if (expiresAt <= now) tickets.delete(key);
      const ticket = random();
      tickets.set(ticket, { provider, subject, secretHash, expiresAt: now + NATIVE_TICKET_TTL_MS });
      return ticket;
    },
    redeem(ticket, appSecret) {
      const found = tickets.get(ticket);
      tickets.delete(ticket);
      if (!found || found.expiresAt <= clock() || !same(found.secretHash, sha256(appSecret))) return null;
      return { provider: found.provider, subject: found.subject };
    },
  };
}
