import { describe, expect, it } from 'vitest';

import { createSession, type StoredSession } from '../../src/api/session.js';
import {
  authorizeUrl,
  awaitNativeReturn,
  LOGIN_PENDING_TTL_MS,
  LOGIN_RETURN_KEY,
  loginReturnScript,
  type NativeBrowser,
  type NativeReturn,
  nativeReturnUrl,
  parsePending,
  type PendingLogin,
  readLoginReturn,
  readNativeHandoff,
  readNativeReturn,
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

describe('네이티브 앱이 연 브라우저 — 웹이 받아 앱에 넘긴다', () => {
  it('state가 native.로 시작하면 앱에 넘길 로그인 — 토큰은 # 뒤, 코드는 ? 뒤에서', () => {
    expect(readNativeHandoff(`${REDIRECT}#state=native.a&id_token=g.t.k`)).toEqual({ state: 'native.a', back: { kind: 'idToken', idToken: 'g.t.k' } });
    expect(readNativeHandoff(`${REDIRECT}?code=k-code&state=native.a`)).toEqual({ state: 'native.a', back: { kind: 'code', code: 'k-code' } });
    expect(readNativeHandoff(`${REDIRECT}?error=access_denied&state=native.a`)).toEqual({ state: 'native.a', back: { kind: 'cancel' } });
    expect(readNativeHandoff(`${REDIRECT}#error=server_error&state=native.a`)).toEqual({ state: 'native.a', back: { kind: 'error' } });
    expect(readNativeHandoff(`${REDIRECT}#state=native.a`)).toEqual({ state: 'native.a', back: { kind: 'error' } });
  });

  it('웹이 시작한 로그인·빈 주소는 아니다', () => {
    for (const href of [`${REDIRECT}#state=state-1&id_token=g.t.k`, `${REDIRECT}?code=c&state=x.native.`, REDIRECT, 'not a url']) {
      expect(readNativeHandoff(href)).toBeNull();
    }
  });

  it('앱 주소에는 state와 표(또는 까닭)만 싣고, 앱은 제 state일 때만 읽는다', () => {
    const backs: NativeReturn[] = [{ kind: 'ticket', ticket: 'a+b/c=' }, { kind: 'cancel' }, { kind: 'error' }];
    for (const back of backs) {
      const url = nativeReturnUrl('native.a.mac', back);
      expect(url.startsWith('pob://auth/callback?state=native.a')).toBe(true);
      expect(readNativeReturn(url, 'native.a.mac')).toEqual(back);
      expect(readNativeReturn(url, 'native.b.mac')).toBeNull();
    }
    expect(readNativeReturn('https://evil.example/auth/callback?state=native.a.mac&ticket=t', 'native.a.mac')).toBeNull();
    expect(readNativeReturn('pob://plan', 'native.a.mac')).toBeNull();
  });

  it('마치지 못한 로그인은 서버 서명을 뗀 state를 싣는다 — 가로챈 앱이 그 로그인을 이어서 할 수 없다', () => {
    for (const back of [{ kind: 'cancel' }, { kind: 'error' }] as const) {
      const url = nativeReturnUrl('native.a.mac', back);
      expect(url).not.toContain('mac');
      expect(readNativeReturn(url.replace('state=native.a', 'state=native.a.mac'), 'native.a.mac')).toBeNull();
    }
    // 표는 온전한 state와 함께일 때만 받는다
    expect(readNativeReturn('pob://auth/callback?state=native.a&ticket=t', 'native.a.mac')).toBeNull();
  });
});

describe('앱이 브라우저에서 돌아온 것을 한 번만 받는다', () => {
  const done = nativeReturnUrl('native.a', { kind: 'ticket', ticket: 't-1' });
  const ticket = { kind: 'ticket', ticket: 't-1' };

  /** 창이 닫히는 때와 앱으로 주소가 들어오는 때를 시험이 정한다 */
  function browser() {
    let settle: { resolve: (r: { type: string; url?: string }) => void; reject: (e: Error) => void };
    const listeners = new Set<(url: string) => void>();
    let closed = 0;
    const fake: NativeBrowser = {
      open: () => new Promise((resolve, reject) => (settle = { resolve, reject })),
      listen: (onUrl) => {
        listeners.add(onUrl);
        return () => listeners.delete(onUrl);
      },
      close: () => closed++,
    };
    return {
      fake,
      ends: (type: string, url?: string) => settle.resolve({ type, url }),
      fails: () => settle.reject(new Error('already open')),
      arrives: (url: string) => listeners.forEach((l) => l(url)),
      listening: () => listeners.size,
      closed: () => closed,
    };
  }

  it('창이 주소를 돌려주면 그것으로 (iOS)', async () => {
    const b = browser();
    const back = awaitNativeReturn('native.a', b.fake, 10_000);
    b.ends('success', done);
    expect(await back).toEqual(ticket);
    expect(b.listening()).toBe(0);
    expect(b.closed()).toBe(0);
  });

  it('안드로이드에서 dismiss가 먼저 와도 뒤따라온 주소로 마친다', async () => {
    const b = browser();
    const back = awaitNativeReturn('native.a', b.fake, 10_000);
    b.ends('dismiss');
    await Promise.resolve();
    b.arrives(done);
    expect(await back).toEqual(ticket);
    expect(b.listening()).toBe(0);
  });

  it('다른 브라우저에서 앱으로 바로 들어오면 남은 창을 닫는다', async () => {
    const b = browser();
    const back = awaitNativeReturn('native.a', b.fake, 10_000);
    b.arrives(done);
    expect(await back).toEqual(ticket);
    expect(b.closed()).toBe(1);
  });

  it('사용자가 닫으면 cancel — dismiss는 잠깐 더 듣고 나서', async () => {
    const closed = browser();
    const cancel = awaitNativeReturn('native.a', closed.fake, 10_000);
    closed.ends('cancel');
    expect(await cancel).toEqual({ kind: 'cancel' });
    const dismissed = browser();
    const later = awaitNativeReturn('native.a', dismissed.fake, 5);
    dismissed.ends('dismiss');
    expect(await later).toEqual({ kind: 'cancel' });
    expect(dismissed.listening()).toBe(0);
  });

  it('모르는 state는 버리고, 창을 열지 못하면 error', async () => {
    const b = browser();
    const back = awaitNativeReturn('native.a', b.fake, 5);
    b.arrives(nativeReturnUrl('native.other', { kind: 'ticket', ticket: 'evil' }));
    b.ends('success', nativeReturnUrl('native.other', { kind: 'ticket', ticket: 'evil' }));
    expect(await back).toEqual({ kind: 'cancel' });
    expect(b.closed()).toBe(0);
    const broken = browser();
    const failed = awaitNativeReturn('native.a', broken.fake, 5);
    broken.fails();
    expect(await failed).toEqual({ kind: 'error' });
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
