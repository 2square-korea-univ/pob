import { sign } from 'hono/jwt';
import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { createIdentityVerifier } from '../src/accounts/identity.js';
import { createKakaoExchange, type KakaoExchange } from '../src/accounts/kakao.js';
import { createNonceIssuer, NONCE_TTL_MS } from '../src/accounts/nonce.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';

/**
 * 웹 로그인 (docs/API_SPEC.md "계정 지키기") — nonce로 되풀이 막기, 카카오 코드 바꾸기, 웹 클라이언트 id.
 * 가짜 JWKS·가짜 카카오만 쓴다 (바깥 호출 없음).
 */

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const now = () => Math.floor(Date.now() / 1000);

function rsaKey(kid: string) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const priv = { ...(privateKey.export({ format: 'jwk' }) as object), kid, alg: 'RS256' };
  const pub = { ...(publicKey.export({ format: 'jwk' }) as object), kid, alg: 'RS256', use: 'sig' };
  return { priv, pub };
}

describe('로그인 nonce', () => {
  it('서버가 준 nonce는 한 번만 — 토큰의 nonce가 그 값이거나 그 SHA-256이어야 한다', () => {
    const nonces = createNonceIssuer('test-secret-1234');
    const a = nonces.issue().nonce;
    expect(nonces.consume(a, 'other')).toBe(false);
    expect(nonces.consume(a, null)).toBe(false);
    expect(nonces.consume(a, a)).toBe(true);
    // 같은 nonce를 다시 내밀면 받지 않는다
    expect(nonces.consume(a, a)).toBe(false);
    // iOS 네이티브 로그인처럼 토큰에 해시가 실려 와도 된다
    const b = nonces.issue().nonce;
    expect(nonces.consume(b, crypto.createHash('sha256').update(b).digest('hex'))).toBe(true);
  });

  it('서버가 주지 않은 값·고친 값·끝난 값은 받지 않는다', () => {
    let clock = Date.parse('2026-12-11T00:00:00Z');
    const nonces = createNonceIssuer('test-secret-1234', () => clock);
    const made = createNonceIssuer('another-secret-99').issue().nonce;
    expect(nonces.consume(made, made)).toBe(false);
    const issued = nonces.issue().nonce;
    const [rand, expires, mac] = issued.split('.');
    const longer = `${rand}.${Number(expires) + 60_000}.${mac}`;
    expect(nonces.consume(longer, longer)).toBe(false);
    clock += NONCE_TTL_MS + 1;
    expect(nonces.consume(issued, issued)).toBe(false);
  });
});

describe('카카오 코드 바꾸기', () => {
  it('REST API 키·돌아오는 주소·코드(와 켠 경우 secret)를 보내고 id_token만 꺼낸다', async () => {
    const sent: { url: string; body: string }[] = [];
    const exchange = createKakaoExchange({
      restApiKey: 'rest-key',
      clientSecret: 'shh',
      fetch: (async (url: string, init: RequestInit) => {
        sent.push({ url, body: String(init.body) });
        return new Response(JSON.stringify({ access_token: 'a', refresh_token: 'r', id_token: 'kakao.id.token' }), { status: 200 });
      }) as never,
    });
    expect(await exchange('code-1', 'https://haru.example/auth/callback')).toBe('kakao.id.token');
    expect(sent[0].url).toBe('https://kauth.kakao.com/oauth/token');
    const form = new URLSearchParams(sent[0].body);
    expect(Object.fromEntries(form)).toEqual({
      grant_type: 'authorization_code',
      client_id: 'rest-key',
      redirect_uri: 'https://haru.example/auth/callback',
      code: 'code-1',
      client_secret: 'shh',
    });
    const refused = createKakaoExchange({ restApiKey: 'rest-key', fetch: (async () => new Response('{}', { status: 400 })) as never });
    expect(await refused('bad', 'https://haru.example/auth/callback')).toBeNull();
  });
});

async function makeApp(kakaoExchange: KakaoExchange | null = null) {
  const key = rsaKey('k1');
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const identity = createIdentityVerifier({
    audiences: { google: ['web-client.apps.example', 'ios-client.apps.example'], kakao: ['rest-key'] },
    fetchJwks: async () => [key.pub as never],
  });
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
    identity,
    kakaoExchange,
  });
  const post = async (path: string, body: unknown, token?: string) => {
    const res = await app.request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Json };
  };
  const googleToken = (sub: string, nonce?: string) =>
    sign(
      { iss: 'https://accounts.google.com', aud: 'web-client.apps.example', sub, exp: now() + 600, iat: now(), ...(nonce ? { nonce } : {}) },
      key.priv as never,
    );
  return { app, post, googleToken };
}

describe('POST /auth/link·/auth/signin — nonce', () => {
  it('웹 클라이언트 id는 목록의 첫 id', async () => {
    const { app } = await makeApp();
    const body = (await (await app.request('/auth/providers')).json()) as Json;
    expect(body.providers).toEqual(['google', 'kakao']);
    expect(body.webClientIds).toEqual({ google: 'web-client.apps.example', kakao: 'rest-key' });
  });

  it('서버가 준 nonce를 실은 토큰만 받고, 같은 토큰을 다시 내밀면 받지 않는다', async () => {
    const { post, googleToken } = await makeApp();
    const me = await post('/auth/anonymous', {});
    const { nonce } = (await post('/auth/nonce', {})).body;
    expect(typeof nonce).toBe('string');

    // nonce 없는 토큰·nonce를 내지 않은 요청·다른 nonce는 401
    expect((await post('/auth/link', { provider: 'google', idToken: await googleToken('g-1'), nonce }, me.body.token)).status).toBe(401);
    const idToken = await googleToken('g-1', nonce);
    expect((await post('/auth/link', { provider: 'google', idToken }, me.body.token)).status).toBe(401);
    const other = (await post('/auth/nonce', {})).body.nonce;
    expect((await post('/auth/link', { provider: 'google', idToken, nonce: other }, me.body.token)).status).toBe(401);

    const linked = await post('/auth/link', { provider: 'google', idToken, nonce }, me.body.token);
    expect(linked.status).toBe(200);
    expect(linked.body.linked).toEqual(['google']);

    // 새어 나간 같은 토큰으로 다른 기기에서 들어가려 해도 그 nonce는 이미 썼다
    const replay = await post('/auth/signin', { provider: 'google', idToken, nonce });
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe('invalid_identity');

    // 새 nonce로 받은 새 토큰이면 그 계정으로 들어간다
    const fresh = (await post('/auth/nonce', {})).body.nonce;
    const signin = await post('/auth/signin', { provider: 'google', idToken: await googleToken('g-1', fresh), nonce: fresh });
    expect(signin.status).toBe(200);
    expect(signin.body.userId).toBe(me.body.profile.id);
  });

  it('카카오 — 코드를 id_token으로 바꿔 준다. 돌아오는 주소는 /auth/callback만', async () => {
    const calls: string[] = [];
    const { post } = await makeApp(async (code, redirectUri) => {
      calls.push(`${code} ${redirectUri}`);
      return code === 'good' ? 'kakao.id.token' : null;
    });
    const ok = await post('/auth/kakao/token', { code: 'good', redirectUri: 'https://haru.example/auth/callback' });
    expect(ok).toEqual({ status: 200, body: { idToken: 'kakao.id.token' } });
    expect((await post('/auth/kakao/token', { code: 'bad', redirectUri: 'https://haru.example/auth/callback' })).status).toBe(401);
    for (const redirectUri of ['https://haru.example/elsewhere', 'http://haru.example/auth/callback', 'https://haru.example/auth/callback?x=1', 'not a url']) {
      expect((await post('/auth/kakao/token', { code: 'good', redirectUri })).status).toBe(400);
    }
    expect((await post('/auth/kakao/token', { code: 'good', redirectUri: 'http://localhost:8081/auth/callback' })).status).toBe(200);
    expect(calls).toHaveLength(3);
  });

  it('카카오를 켜지 않았으면 코드 바꾸기도 404', async () => {
    const { post } = await makeApp(null);
    const res = await post('/auth/kakao/token', { code: 'good', redirectUri: 'https://haru.example/auth/callback' });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('provider_off');
  });
});
