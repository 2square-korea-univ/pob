import { Hono } from 'hono';
import { sign } from 'hono/jwt';
import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createIdentityVerifier, NO_IDENTITY } from '../src/accounts/identity.js';
import type { KakaoExchange } from '../src/accounts/kakao.js';
import { NATIVE_STATE_TTL_MS, NATIVE_TICKET_TTL_MS } from '../src/accounts/nativeLogin.js';
import { type AppDeps, createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { envSchema } from '../src/env.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';

/**
 * 네이티브 앱의 로그인 (docs/API_SPEC.md "계정 지키기") — 앱이 시작하고, 브라우저가 마치고, 앱이 표로 들어간다.
 * 가짜 JWKS·가짜 카카오만 쓴다 (바깥 호출 없음).
 */

type Json = any;

const WEB = 'https://haru.example';
const REDIRECT = `${WEB}/auth/callback`;
const GOOGLE = 'web-client.apps.example';
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const PRIVATE = { ...(privateKey.export({ format: 'jwk' }) as object), kid: 'k1', alg: 'RS256' };
const PUBLIC = { ...(publicKey.export({ format: 'jwk' }) as object), kid: 'k1', alg: 'RS256', use: 'sig' };

const google = createIdentityVerifier({
  audiences: { google: [GOOGLE], kakao: ['rest-key'] },
  devLogin: true,
  fetchJwks: async () => [PUBLIC as never],
});

function idToken(sub: string, nonce: string, claims: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  return sign({ iss: 'https://accounts.google.com', aud: GOOGLE, sub, nonce, iat: now, exp: now + 3600, ...claims }, PRIVATE as never);
}
const kakaoClaims = { iss: 'https://kauth.kakao.com', aud: 'rest-key' };

function caller(app: { request: Hono['request'] }) {
  const post = async (path: string, body: unknown, token?: string) => {
    const res = await app.request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Json };
  };
  /** 브라우저가 여는 길 — 제공자 화면 주소에 실린 값을 읽는다 */
  const go = async (state: string) => {
    const res = await app.request(`/auth/native/go?state=${encodeURIComponent(state)}`);
    const location = res.headers.get('location');
    return { res, params: location ? Object.fromEntries(new URL(location).searchParams) : {} };
  };
  const start = async (provider = 'google') => (await post('/auth/native/start', { provider })).body as { state: string; secret: string };
  /** 앱이 시작하고 브라우저가 Google 로그인을 마친 자리까지 */
  const ticketFor = async (sub: string) => {
    const { state, secret } = await start();
    const { params } = await go(state);
    const done = await post('/auth/native/finish', { state, idToken: await idToken(sub, params.nonce!) });
    expect(done.status).toBe(200);
    return { state, secret, ticket: done.body.ticket as string };
  };
  return { post, go, start, ticketFor };
}

async function makeApp(over: Partial<AppDeps> = {}) {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
    identity: google,
    kakaoExchange: async () => null,
    publicWebUrl: `${WEB}/`,
    nativeLogin: true,
    ...over,
  });
  const call = caller(app);
  const me = (await call.post('/auth/anonymous', {})).body as { token: string; profile: { id: string } };
  return { app, ...call, me };
}

const invalid = { status: 401, body: { error: { code: 'invalid_identity' } } };

afterEach(() => vi.useRealTimers());

describe('네이티브 로그인 — 처음부터 끝까지', () => {
  it('Google: 시작 → 제공자 화면 → 표 → 잇기, 그리고 다른 기기에서 그 계정으로 들어가기', async () => {
    const { post, go, start, ticketFor, me } = await makeApp();
    const started = await start();
    expect(started.state.startsWith('native.')).toBe(true);
    const { params } = await go(started.state);
    const done = await post('/auth/native/finish', { state: started.state, idToken: await idToken('g-1', params.nonce!) });
    // 브라우저에는 표만 간다 — 누구인지도, secret도 싣지 않는다
    expect(done).toEqual({ status: 200, body: { ticket: expect.any(String) } });

    const linked = await post('/auth/link', { ticket: done.body.ticket, secret: started.secret }, me.token);
    expect(linked.status).toBe(200);
    expect(linked.body.linked).toEqual(['google']);

    const again = await ticketFor('g-1');
    const signin = await post('/auth/signin', { ticket: again.ticket, secret: again.secret, deviceName: 'ios' });
    expect(signin.status).toBe(200);
    expect(signin.body.userId).toBe(me.profile.id);

    // 이어 둔 적 없는 계정·이미 다른 기록에 이은 계정은 토큰으로 낼 때와 같은 답
    const stranger = await ticketFor('g-2');
    expect((await post('/auth/signin', { ticket: stranger.ticket, secret: stranger.secret })).body.error.code).toBe('not_linked');
    const other = (await post('/auth/anonymous', {})).body.token;
    const taken = await ticketFor('g-1');
    expect((await post('/auth/link', { ticket: taken.ticket, secret: taken.secret }, other)).body.error.code).toBe('identity_taken');
  });

  it('카카오: 코드를 서버가 같은 돌아오는 주소로 바꾼다', async () => {
    const calls: string[] = [];
    let nonce = '';
    const kakaoExchange: KakaoExchange = async (code, redirectUri) => {
      calls.push(`${code} ${redirectUri}`);
      return idToken('k-1', nonce, kakaoClaims);
    };
    const { post, go, start, me } = await makeApp({ kakaoExchange });
    const { state, secret } = await start('kakao');
    const { res, params } = await go(state);
    expect(res.headers.get('location')).toMatch(/^https:\/\/kauth\.kakao\.com\/oauth\/authorize\?/);
    expect(params).toMatchObject({ client_id: 'rest-key', redirect_uri: REDIRECT, response_type: 'code', scope: 'openid', state });
    // 이미 로그인한 사람도 화면을 거친다 — 다른 앱이 시작한 로그인이 저절로 끝나지 않게
    expect(params.prompt).toBe('login');
    nonce = params.nonce!;
    const done = await post('/auth/native/finish', { state, code: 'good' });
    expect(done.status).toBe(200);
    expect(calls).toEqual([`good ${REDIRECT}`]);
    const linked = await post('/auth/link', { ticket: done.body.ticket, secret }, me.token);
    expect(linked.body.linked).toEqual(['kakao']);
  });

  it('제공자 토큰을 바로 내는 길(웹·개발용)도 그대로다', async () => {
    const { post, me } = await makeApp();
    const { nonce } = (await post('/auth/nonce', {})).body;
    const linked = await post('/auth/link', { provider: 'google', idToken: await idToken('g-1', nonce), nonce }, me.token);
    expect(linked.body.linked).toEqual(['google']);
    const dev = await post('/auth/link', { provider: 'dev', idToken: 'device-key-0001' }, me.token);
    expect(dev.body.linked).toEqual(['google', 'dev']);
    // 두 모양 어디에도 맞지 않으면 400
    expect((await post('/auth/link', { ticket: 't' }, me.token)).status).toBe(400);
  });
});

describe('GET /auth/native/go', () => {
  it('제공자 화면으로 넘기고, 주소를 남기지 않는다', async () => {
    const { go, start } = await makeApp();
    const { state } = await start();
    const { res, params } = await go(state);
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toMatch(/^https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth\?/);
    expect(params).toEqual({
      client_id: GOOGLE,
      redirect_uri: REDIRECT,
      response_type: 'id_token',
      scope: 'openid',
      nonce: expect.any(String),
      state,
      prompt: 'select_account',
    });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    // 브라우저에서 다시 열어도 같은 로그인이다
    expect((await go(state)).params.nonce).toBe(params.nonce);
  });

  it('모르거나 끝난 state면 짧은 글로 400 — 글에 state를 되비추지 않는다', async () => {
    const { app, go } = await makeApp();
    for (const { res } of [await go('native.<script>'), await go(''), { res: await app.request('/auth/native/go') }]) {
      expect(res.status).toBe(400);
      expect(res.headers.get('content-type')).toMatch(/^text\/plain/);
      expect(await res.text()).toBe('로그인 시간이 지났어요. 앱으로 돌아가 다시 눌러 주세요.');
    }
  });
});

describe('네이티브로 되는 로그인', () => {
  const native = async (over: Partial<AppDeps>) => {
    const { app, post } = await makeApp(over);
    const { native: list } = (await (await app.request('/auth/providers')).json()) as Json;
    const refused = async (provider: string) => (await post('/auth/native/start', { provider })).body.error?.code;
    return { list, refused };
  };

  it('켜진 제공자만 — 개발용·꺼진 제공자는 404', async () => {
    const { list, refused } = await native({});
    expect(list).toEqual(['google', 'kakao']);
    expect(await refused('dev')).toBe('provider_off');
    expect(await refused('apple')).toBe('provider_off');
  });

  it('웹 주소가 없으면 모두 꺼진다', async () => {
    const { list, refused } = await native({ publicWebUrl: undefined });
    expect(list).toEqual([]);
    expect(await refused('google')).toBe('provider_off');
  });

  it.each([undefined, false])('웹 주소만 넣어서는 켜지지 않는다 (nativeLogin: %s) — 그 값은 초대 링크에도 쓴다', async (nativeLogin) => {
    const { list, refused } = await native({ nativeLogin });
    expect(list).toEqual([]);
    for (const provider of ['google', 'kakao', 'apple', 'dev']) expect(await refused(provider)).toBe('provider_off');
  });

  it('켜져 있을 때 받은 state도, 끈 서버에서는 제공자 화면으로 넘기지도 표로 바꾸지도 않는다', async () => {
    const [on, off] = [await makeApp(), await makeApp({ nativeLogin: false })];
    const { state } = await on.start();
    const { params } = await on.go(state);
    const refused = (await off.go(state)).res;
    expect([refused.status, refused.headers.get('location')]).toEqual([400, null]);
    const body = { state, idToken: await idToken('g-1', params.nonce!) };
    expect(await off.post('/auth/native/finish', body)).toMatchObject(invalid);
    expect((await on.post('/auth/native/finish', body)).status).toBe(200);
  });

  it('서버 설정의 기본은 꺼짐이고 true라고 적어야만 켜진다', () => {
    const read = (value?: string) => envSchema.parse({ PUBLIC_WEB_URL: WEB, AUTH_NATIVE_LOGIN: value }).AUTH_NATIVE_LOGIN;
    expect([read(), read('false'), read('true')]).toEqual([false, false, true]);
  });

  it('코드를 바꿀 수 없으면 카카오만 꺼진다', async () => {
    const { list, refused } = await native({ kakaoExchange: null });
    expect(list).toEqual(['google']);
    expect(await refused('kakao')).toBe('provider_off');
  });
});

describe('막아야 하는 것', () => {
  it('secret이 틀리면 표가 없어진다 — 맞는 secret으로도 다시 못 쓴다', async () => {
    const { post, ticketFor, me } = await makeApp();
    const { ticket, secret } = await ticketFor('g-1');
    expect(await post('/auth/link', { ticket, secret: 'guess' }, me.token)).toMatchObject(invalid);
    expect(await post('/auth/link', { ticket, secret }, me.token)).toMatchObject(invalid);
  });

  it('표와 state는 한 번만', async () => {
    const { post, go, start, ticketFor, me } = await makeApp();
    const used = await ticketFor('g-1');
    expect((await post('/auth/link', { ticket: used.ticket, secret: used.secret }, me.token)).status).toBe(200);
    expect(await post('/auth/signin', { ticket: used.ticket, secret: used.secret })).toMatchObject(invalid);

    // 같은 state로 겹쳐 마쳐도 표는 하나
    const { state } = await start();
    const token = await idToken('g-1', (await go(state)).params.nonce!);
    const both = await Promise.all([1, 2].map(() => post('/auth/native/finish', { state, idToken: token })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 401]);
  });

  it('지어낸 state, 다른 로그인의 nonce를 실은 토큰, 제공자와 다른 모양은 받지 않는다', async () => {
    const { post, go, start } = await makeApp({ kakaoExchange: async () => 'not-a-token' });
    const a = await start();
    const b = await start();
    const nonceA = (await go(a.state)).params.nonce!;
    const [body, mac] = a.state.slice('native.'.length).split('.');
    const swapped = Buffer.from(Buffer.from(body!, 'base64url').toString().replace('google', 'kakao')).toString('base64url');
    for (const state of ['native.forged', 'native.a.b', `native.${swapped}.${mac}`, `native.${body}.`, `${body}.${mac}`]) {
      expect(await post('/auth/native/finish', { state, idToken: await idToken('g-1', nonceA) })).toMatchObject(invalid);
    }
    // a의 토큰을 b의 state에
    const tokenA = await idToken('g-1', nonceA);
    expect(await post('/auth/native/finish', { state: b.state, idToken: tokenA })).toMatchObject(invalid);
    // 거절에 a의 nonce가 쓰이지는 않았다
    expect((await post('/auth/native/finish', { state: a.state, idToken: tokenA })).status).toBe(200);

    expect(await post('/auth/native/finish', { state: (await start()).state, code: 'c' })).toMatchObject(invalid);
    const kakao = await start('kakao');
    expect(await post('/auth/native/finish', { state: kakao.state, code: 'c' })).toMatchObject(invalid);
    expect(await post('/auth/native/finish', { state: (await start('kakao')).state, idToken: 'x' })).toMatchObject(invalid);
  });

  it('로그인 주소를 남에게 보낸 쪽은 표를 못 받는다 — state와 secret만으로는 들어가지 못한다', async () => {
    const { post, go, start, ticketFor, me } = await makeApp();
    const mine = await ticketFor('victim');
    await post('/auth/link', { ticket: mine.ticket, secret: mine.secret }, me.token);

    // 공격자가 시작하고, 피해자가 그 주소에서 로그인을 마쳤다 — 표는 피해자의 브라우저에만 있다
    const attack = await start();
    const { params } = await go(attack.state);
    const done = await post('/auth/native/finish', { state: attack.state, idToken: await idToken('victim', params.nonce!) });
    expect(done.status).toBe(200);
    for (const ticket of [attack.state, attack.secret, params.nonce!]) {
      expect([400, 401]).toContain((await post('/auth/signin', { ticket, secret: attack.secret })).status);
    }
    // 끝난 state로 표를 다시 받지도 못한다
    expect(await post('/auth/native/finish', { state: attack.state, idToken: 'x' })).toMatchObject(invalid);
  });

  it('표는 2분, state는 10분 뒤에 끝난다', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { post, go, start, ticketFor, me } = await makeApp();
    const late = await ticketFor('g-1');
    const waiting = await start();
    const { params } = await go(waiting.state);
    vi.setSystemTime(Date.now() + NATIVE_TICKET_TTL_MS + 1);
    expect(await post('/auth/link', { ticket: late.ticket, secret: late.secret }, me.token)).toMatchObject(invalid);
    vi.setSystemTime(Date.now() + NATIVE_STATE_TTL_MS);
    expect((await go(waiting.state)).res.status).toBe(400);
    const finish = await post('/auth/native/finish', { state: waiting.state, idToken: await idToken('g-1', params.nonce!) });
    expect(finish).toMatchObject(invalid);
  });

  it('서버가 다시 켜져도 하던 로그인을 마친다', async () => {
    const before = await makeApp();
    const { state } = await before.start();
    const { params } = await before.go(state);
    const after = await makeApp();
    expect((await after.post('/auth/native/finish', { state, idToken: await idToken('g-1', params.nonce!) })).status).toBe(200);
  });

  it('세 길은 로그인 잇기와 다른 상한에 센다 — 사람이 보는 길은 짧은 글로 답한다', async () => {
    const { post, go } = await makeApp({ rateLimits: { native: { windowMs: 60_000, max: 3 }, link: { windowMs: 60_000, max: 1 } } });
    expect((await post('/auth/native/start', { provider: 'google' })).status).toBe(200);
    expect((await go('native.none')).res.status).toBe(400);
    expect((await post('/auth/native/finish', { state: 'native.none' })).status).toBe(401);
    expect((await post('/auth/native/start', { provider: 'google' })).status).toBe(429);
    const limited = (await go('native.none')).res;
    expect(limited.status).toBe(429);
    expect(limited.headers.get('content-type')).toMatch(/^text\/plain/);
    expect((await post('/auth/signin', { ticket: 't', secret: 's' })).status).toBe(401);
    expect((await post('/auth/native/finish', { state: 'native.none' })).status).toBe(429);
  });
});

it('아무 로그인도 켜지 않은 서버는 네이티브 목록도 비어 있다', async () => {
  const { app } = await makeApp({ identity: NO_IDENTITY });
  expect(await (await app.request('/auth/providers')).json()).toEqual({ providers: [], webClientIds: {}, native: [] });
});
