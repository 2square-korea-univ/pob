import { describe, expect, it } from 'vitest';

import { createSession, type StoredSession } from '../../src/api/session.js';
import {
  authorizeUrl,
  LOGIN_PENDING_TTL_MS,
  LOGIN_RETURN_KEY,
  loginReturnScript,
  parsePending,
  type PendingLogin,
  readLoginReturn,
  safeReturnTo,
} from '../../src/api/webLogin.js';

/** 웹 로그인 (src/api/webLogin.ts) — 제공자 화면 주소, 돌아온 주소 읽기, 들어간 계정으로 세션 바꾸기 (src/api/session.ts adopt) */

const REDIRECT = 'https://haru.example/auth/callback';
const AT = Date.parse('2026-12-11T10:00:00Z');

const pending = (over: Partial<PendingLogin> = {}): PendingLogin => ({
  provider: 'google',
  intent: 'link',
  nonce: 'nonce-1',
  state: 'state-1',
  redirectUri: REDIRECT,
  returnTo: '/',
  at: AT,
  ...over,
});

describe('제공자 로그인 화면 주소', () => {
  const args = { clientId: 'client-1', redirectUri: REDIRECT, nonce: 'nonce-1', state: 'state-1' };
  const params = (url: string) => Object.fromEntries(new URL(url).searchParams);

  it('Google — id_token을 # 뒤로, 범위는 openid뿐', () => {
    const url = authorizeUrl('google', args);
    expect(url.startsWith('https://accounts.google.com/o/oauth2/v2/auth?')).toBe(true);
    expect(params(url)).toEqual({
      client_id: 'client-1',
      redirect_uri: REDIRECT,
      response_type: 'id_token',
      scope: 'openid',
      nonce: 'nonce-1',
      state: 'state-1',
      prompt: 'select_account',
    });
  });

  it('Apple — 범위 없이 code id_token을 # 뒤로 (이름·이메일을 묻지 않는다)', () => {
    const url = authorizeUrl('apple', args);
    expect(url.startsWith('https://appleid.apple.com/auth/authorize?')).toBe(true);
    expect(params(url)).toEqual({
      client_id: 'client-1',
      redirect_uri: REDIRECT,
      response_type: 'code id_token',
      response_mode: 'fragment',
      nonce: 'nonce-1',
      state: 'state-1',
    });
  });

  it('카카오 — 인가 코드를 ? 뒤로, 범위는 openid뿐', () => {
    const url = authorizeUrl('kakao', args);
    expect(url.startsWith('https://kauth.kakao.com/oauth/authorize?')).toBe(true);
    expect(params(url)).toEqual({
      client_id: 'client-1',
      redirect_uri: REDIRECT,
      response_type: 'code',
      scope: 'openid',
      nonce: 'nonce-1',
      state: 'state-1',
    });
  });
});

describe('돌아온 주소 읽기', () => {
  it('Google·Apple은 # 뒤의 id_token, 카카오는 ? 뒤의 code', () => {
    expect(readLoginReturn(`${REDIRECT}#state=state-1&id_token=g.t.k`, pending(), AT + 1000)).toEqual({ kind: 'idToken', idToken: 'g.t.k' });
    expect(readLoginReturn(`${REDIRECT}#code=c1&id_token=a.t.k&state=state-1`, pending({ provider: 'apple' }), AT)).toEqual({
      kind: 'idToken',
      idToken: 'a.t.k',
    });
    expect(readLoginReturn(`${REDIRECT}?code=k-code&state=state-1`, pending({ provider: 'kakao' }), AT)).toEqual({ kind: 'code', code: 'k-code' });
  });

  it('이 기기에서 시작한 로그인이 아니면(state가 다르거나 적은 것이 없거나 10분이 지났으면) 받지 않는다', () => {
    expect(readLoginReturn(`${REDIRECT}#state=other&id_token=g.t.k`, pending(), AT)).toEqual({ kind: 'error' });
    expect(readLoginReturn(`${REDIRECT}#state=state-1&id_token=g.t.k`, null, AT)).toEqual({ kind: 'error' });
    expect(readLoginReturn(`${REDIRECT}#state=state-1&id_token=g.t.k`, pending(), AT + LOGIN_PENDING_TTL_MS + 1)).toEqual({ kind: 'error' });
    // 카카오 code를 # 뒤에 실어 와도 받지 않는다
    expect(readLoginReturn(`${REDIRECT}#code=k-code&state=state-1`, pending({ provider: 'kakao' }), AT)).toEqual({ kind: 'error' });
  });

  it('닫기·취소는 cancel, 다른 오류는 error', () => {
    expect(readLoginReturn(`${REDIRECT}#error=access_denied&state=state-1`, pending(), AT)).toEqual({ kind: 'cancel' });
    expect(readLoginReturn(`${REDIRECT}#error=user_cancelled_authorize&state=state-1`, pending({ provider: 'apple' }), AT)).toEqual({ kind: 'cancel' });
    expect(readLoginReturn(`${REDIRECT}?error=access_denied&state=state-1`, pending({ provider: 'kakao' }), AT)).toEqual({ kind: 'cancel' });
    expect(readLoginReturn(`${REDIRECT}#error=invalid_request&state=state-1`, pending(), AT)).toEqual({ kind: 'error' });
  });

  it('적어 둔 것 읽기 — 모양이 다르면 버리고, 돌아갈 화면은 앱 안의 길만', () => {
    expect(parsePending(JSON.stringify(pending({ returnTo: '/character' })))?.returnTo).toBe('/character');
    expect(parsePending(JSON.stringify({ ...pending(), returnTo: 'https://evil.example' }))?.returnTo).toBe('/');
    expect(parsePending(JSON.stringify({ ...pending(), provider: 'dev' }))).toBeNull();
    expect(parsePending(JSON.stringify({ ...pending(), nonce: '' }))).toBeNull();
    expect(parsePending('{')).toBeNull();
    expect(safeReturnTo('//evil.example')).toBe('/');
    expect(safeReturnTo('/auth/callback')).toBe('/');
    expect(safeReturnTo('/plaza/mine')).toBe('/plaza/mine');
  });
});

describe('페이지 머리 스크립트 — 돌아온 주소의 토큰을 앱보다 먼저 옮기고 주소창에서 지운다', () => {
  function run(href: string) {
    const url = new URL(href);
    const stored = new Map<string, string>();
    const replaced: string[] = [];
    const env = {
      location: { pathname: url.pathname, hash: url.hash, search: url.search, href },
      sessionStorage: { setItem: (k: string, v: string) => stored.set(k, v) },
      history: { replaceState: (_s: unknown, _t: string, to: string) => replaced.push(to) },
    };
    new Function('location', 'sessionStorage', 'history', loginReturnScript())(env.location, env.sessionStorage, env.history);
    return { stored, replaced };
  }

  it('/auth/callback에 # 또는 ? 가 붙어 오면 옮기고 길만 남긴다', () => {
    const google = run(`${REDIRECT}#state=s&id_token=a.b.c`);
    expect(google.stored.get(LOGIN_RETURN_KEY)).toBe(`${REDIRECT}#state=s&id_token=a.b.c`);
    expect(google.replaced).toEqual(['/auth/callback']);
    const kakao = run(`${REDIRECT}?code=k&state=s`);
    expect(kakao.stored.get(LOGIN_RETURN_KEY)).toBe(`${REDIRECT}?code=k&state=s`);
  });

  it('다른 화면·빈 주소는 건드리지 않는다', () => {
    expect(run('https://haru.example/character#x=1').replaced).toEqual([]);
    expect(run(REDIRECT).replaced).toEqual([]);
  });
});

describe('들어간 계정으로 세션 바꾸기', () => {
  function memoryStore(initial: StoredSession | null) {
    let value = initial;
    const archived: StoredSession[] = [];
    return {
      store: {
        load: async () => value,
        save: async (next: StoredSession) => {
          value = next;
        },
        clear: async () => {
          value = null;
        },
        archive: async (old: StoredSession) => {
          archived.unshift(old);
        },
      },
      peek: () => value,
      archived,
    };
  }
  const send = async () => {
    throw new Error('보내지 않는다');
  };

  it('다른 계정이면 지금 세션을 다른 자리에 남기고 바꾼다', async () => {
    const device = memoryStore({ token: 'anon-token', account: 'anon' });
    const session = createSession({ store: device.store, send });
    await session.adopt({ token: 'linked-token', account: 'linked' });
    expect(device.peek()).toEqual({ token: 'linked-token', account: 'linked' });
    expect(device.archived).toEqual([{ token: 'anon-token', account: 'anon' }]);
    expect(await session.token()).toBe('linked-token');
  });

  it('같은 계정이면 새 토큰만 쓴다 (남기지 않는다)', async () => {
    const device = memoryStore({ token: 'old', account: 'me' });
    await createSession({ store: device.store, send }).adopt({ token: 'new', account: 'me' });
    expect(device.peek()).toEqual({ token: 'new', account: 'me' });
    expect(device.archived).toEqual([]);
  });

  it('남기지 못하면 바꾸지 않는다', async () => {
    const device = memoryStore({ token: 'anon-token', account: 'anon' });
    const failing = { ...device.store, archive: async () => Promise.reject(new Error('저장소가 잠김')) };
    await expect(createSession({ store: failing, send }).adopt({ token: 'linked-token', account: 'linked' })).rejects.toThrow();
    expect(device.peek()).toEqual({ token: 'anon-token', account: 'anon' });
  });
});
