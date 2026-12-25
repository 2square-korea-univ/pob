import Database from 'better-sqlite3';
import { and, eq } from 'drizzle-orm';
import { sign } from 'hono/jwt';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createIdentityVerifier } from '../src/accounts/identity.js';
import { readKakaoEvent } from '../src/accounts/kakaoEvents.js';
import { createApp } from '../src/app.js';
import { createDb, type DB, runMigrations } from '../src/db/index.js';
import { ResidueCleaner } from '../src/db/residue.js';
import { authIdentities, entries, friendships, sessions, users } from '../src/db/schema.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { afterTerms } from './helpers/terms.js';

/**
 * 카카오 연결 해제 알림 (docs/API_SPEC.md "카카오가 부르는 알림"). 시험용 키로 서명한 모의 요청만 쓴다 — 바깥 호출 없음.
 */

type Json = any;

const UNLINKED = 'https://schemas.openid.net/secevent/oauth/event-type/user-unlinked';
const LINKED = 'https://schemas.openid.net/secevent/oauth/event-type/user-linked';
const PATH = '/auth/kakao/events';
const seconds = (offset = 0) => Math.floor(Date.now() / 1000) + offset;

function rsaKey(kid: string) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    kid,
    privateKey,
    priv: { ...(privateKey.export({ format: 'jwk' }) as object), kid, alg: 'RS256' },
    pub: { ...(publicKey.export({ format: 'jwk' }) as object), kid, alg: 'RS256', use: 'sig' },
  };
}
const kakao = rsaKey('kakao-1');
const forger = rsaKey('kakao-1');

const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

function setToken(payload: Json, { key = kakao, header = {} }: { key?: typeof kakao; header?: Json } = {}) {
  const input = `${part({ kid: key.kid, typ: 'secevent+jwt', alg: 'RS256', ...header })}.${part(payload)}`;
  return `${input}.${crypto.sign('RSA-SHA256', Buffer.from(input), key.privateKey).toString('base64url')}`;
}

/** 카카오 문서의 본보기 그대로 (aud·sub·iss·txm·toe·iat·app_id·jti·events) */
function unlinked(sub: string, over: Json = {}) {
  return {
    aud: 'rest-key',
    sub,
    iss: 'https://kauth.kakao.com',
    txm: '1ec82fca-ae18-471a-ab07-d94a2c2c0b12',
    toe: seconds(5),
    iat: seconds(5),
    app_id: '123345',
    jti: crypto.randomUUID(),
    events: { [UNLINKED]: { subject: { sub, subject_type: 'iss-sub', iss: 'https://kauth.kakao.com' }, reason: 'UNLINK_FROM_APPS' } },
    ...over,
  };
}

let db: DB;
let app: ReturnType<typeof createApp>;
let jwks: () => Promise<Json[]>;
let jwksCalls: number;
/** 서버 시계를 앞으로 돌린 만큼 (ms) */
let later: number;
/** 지운 글자를 비우라고 부른 만큼 (AppDeps.onDeleted) */
let cleanRequests: number;

async function open(databaseUrl: string, clean: (sqlite: Database.Database) => () => void = () => () => {}) {
  const opened = createDb(databaseUrl);
  db = opened.db;
  runMigrations(db);
  await ensureCatalog(db);
  jwksCalls = 0;
  later = 0;
  cleanRequests = 0;
  jwks = async () => [kakao.pub];
  const requestClean = clean(opened.sqlite);
  app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
    identity: createIdentityVerifier({
      audiences: { google: ['g-web'], kakao: ['rest-key'] },
      fetchJwks: async () => {
        jwksCalls += 1;
        return (await jwks()) as never;
      },
      clock: () => Date.now() + later,
    }),
    clock: afterTerms,
    onDeleted: () => {
      cleanRequests += 1;
      requestClean();
    },
  });
  return opened;
}

beforeEach(async () => {
  await open(':memory:');
});

async function call(method: string, path: string, token?: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as Json };
}

const notify = (token: string) => app.request(PATH, { method: 'POST', headers: { 'Content-Type': 'application/secevent+jwt', Accept: 'application/json' }, body: token });

async function login(path: '/auth/link' | '/auth/signin', provider: 'kakao' | 'google', sub: string, token?: string) {
  const { nonce } = (await call('POST', '/auth/nonce')).body;
  const idToken = await sign(
    { iss: provider === 'kakao' ? 'https://kauth.kakao.com' : 'https://accounts.google.com', aud: provider === 'kakao' ? 'rest-key' : 'g-web', sub, exp: seconds(600), iat: seconds(), nonce },
    kakao.priv as never,
  );
  return { idToken, ...(await call('POST', path, token, { provider, idToken, nonce })) };
}

async function newUser() {
  const res = await call('POST', '/auth/anonymous', undefined, { ageBand: 'adult' });
  return { id: res.body.profile.id as string, token: res.body.token as string };
}

const linkRow = (subject: string) => db.select().from(authIdentities).where(and(eq(authIdentities.provider, 'kakao'), eq(authIdentities.subject, subject))).get();
const profile = async (token: string) => (await call('GET', '/me', token)).body.profile as Json;

describe('카카오 연결 해제', () => {
  it('그 회원번호의 연결만 지운다 — 계정·기록·쓰던 기기는 그대로, 다음에 켤 때 알린다', async () => {
    const [me, other] = [await newUser(), await newUser()];
    expect((await login('/auth/link', 'kakao', '701541', me.token)).status).toBe(200);
    expect((await login('/auth/link', 'kakao', '701542', other.token)).status).toBe(200);
    const before = { users: db.select().from(users).all().length, entries: db.select().from(entries).all().length, sessions: db.select().from(sessions).all().length };

    const res = await notify(setToken(unlinked('701541')));
    expect(res.status).toBe(202);
    expect(await res.text()).toBe('');

    expect(linkRow('701541')).toBeUndefined();
    expect(linkRow('701542')).toBeDefined();
    expect({ users: db.select().from(users).all().length, entries: db.select().from(entries).all().length, sessions: db.select().from(sessions).all().length }).toEqual(before);
    expect(await profile(me.token)).toMatchObject({ linkedProviders: [], loginLost: 'kakao' });
    expect(await profile(other.token)).toMatchObject({ linkedProviders: ['kakao'], loginLost: null });
    // 끊긴 카카오로는 들어갈 수 없다
    expect((await login('/auth/signin', 'kakao', '701541')).body.error.code).toBe('not_linked');
  });

  it('같은 알림이 다시 와도 결과가 같다 — 닫은 알림도 다시 뜨지 않는다', async () => {
    const me = await newUser();
    await login('/auth/link', 'kakao', '701541', me.token);
    const token = setToken(unlinked('701541'));
    expect((await notify(token)).status).toBe(202);
    expect((await call('POST', '/me/login-lost/seen', me.token)).body).toEqual({ loginLost: null });
    expect((await notify(token)).status).toBe(202);
    expect((await notify(setToken(unlinked('701541')))).status).toBe(202);
    expect(await profile(me.token)).toMatchObject({ linkedProviders: [], loginLost: null });
  });

  it('없는 회원번호도 202 — 아무것도 바꾸지 않는다', async () => {
    const me = await newUser();
    await login('/auth/link', 'kakao', '701541', me.token);
    expect((await notify(setToken(unlinked('999')))).status).toBe(202);
    expect(linkRow('701541')).toBeDefined();
  });

  it('다른 로그인이 남아 있으면 카카오만 지우고 알리지 않는다', async () => {
    const me = await newUser();
    await login('/auth/link', 'kakao', '701541', me.token);
    await login('/auth/link', 'google', '701541', me.token);
    expect((await notify(setToken(unlinked('701541')))).status).toBe(202);
    expect(await profile(me.token)).toMatchObject({ linkedProviders: ['google'], loginLost: null });
  });

  it('다시 이으면 알림이 사라지고, 그 전에 끊은 늦은 알림은 새 연결을 지우지 않는다', async () => {
    const me = await newUser();
    await login('/auth/link', 'kakao', '701541', me.token);
    const late = setToken(unlinked('701541', { toe: seconds(-60), iat: seconds(5) }));
    await notify(setToken(unlinked('701541')));
    expect((await login('/auth/link', 'kakao', '701541', me.token)).status).toBe(200);
    expect(await profile(me.token)).toMatchObject({ linkedProviders: ['kakao'], loginLost: null });
    expect((await notify(late)).status).toBe(202);
    expect(linkRow('701541')).toBeDefined();
  });

  it('이은 줄이 오래됐어도, 끊은 뒤에 그 카카오로 다시 들어왔으면 지우지 않는다', async () => {
    const me = await newUser();
    await login('/auth/link', 'kakao', '701541', me.token);
    const old = new Date(Date.now() - 3_600_000).toISOString();
    db.update(authIdentities).set({ createdAt: old, verifiedAt: old }).run();
    expect((await login('/auth/signin', 'kakao', '701541')).status).toBe(200);
    await notify(setToken(unlinked('701541', { toe: seconds(-600) })));
    expect(linkRow('701541')).toBeDefined();
    // 확인한 때가 없는 옛 줄은 이은 때로 견준다
    db.update(authIdentities).set({ verifiedAt: null }).run();
    await notify(setToken(unlinked('701541', { toe: seconds(-600) })));
    expect(linkRow('701541')).toBeUndefined();
  });

  it('카카오 웹훅 테스트 도구의 모양(toe·app_id 없음)도 받고, 다른 이벤트는 202만', async () => {
    const me = await newUser();
    await login('/auth/link', 'kakao', '701541', me.token);
    const other = unlinked('701541', { events: { [LINKED]: { subject: { sub: '701541', subject_type: 'iss-sub', iss: 'https://kauth.kakao.com' } } } });
    expect((await notify(setToken(other))).status).toBe(202);
    expect(linkRow('701541')).toBeDefined();
    expect((await notify(setToken(unlinked('701541', { toe: undefined, app_id: undefined })))).status).toBe(202);
    expect(linkRow('701541')).toBeUndefined();
  });
});

describe('지운 회원번호 비우기 (docs/PRIVACY_AND_SAFETY.md 6.5)', () => {
  const MINE = '4012345678';
  const OTHERS = '4087654321';
  let dir: string;
  let file: string;
  let sqlite: Database.Database;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-unlink-'));
    ({ sqlite, dbPath: file } = await open(`file:${path.join(dir, 'haru.sqlite')}`, (opened) => {
      const cleaner = new ResidueCleaner(opened, { log: () => {} });
      return () => cleaner.request();
    }));
  });
  afterEach(() => {
    sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** 이 글자가 바이트로 들어 있는 파일 */
  const holding = (word: string, of = file) => ['', '-wal', '-journal'].filter((ext) => fs.existsSync(of + ext) && fs.readFileSync(of + ext).includes(word));
  const backup = async () => {
    const out = path.join(dir, 'backup.sqlite');
    const reader = new Database(file, { readonly: true });
    await reader.backup(out);
    reader.close();
    return out;
  };
  /** 모든 표의 모든 줄 */
  const contents = () => {
    const tables = sqlite.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%'").all() as { name: string }[];
    return Object.fromEntries(tables.map(({ name }) => [name, sqlite.prepare(`select * from "${name}"`).all() as Json[]]));
  };
  /** 카카오를 잇고 기록도 하나 남긴 사람 */
  const linkedUser = async (sub: string) => {
    const user = await newUser();
    expect((await login('/auth/link', 'kakao', sub, user.token)).status).toBe(200);
    expect((await call('POST', '/adventures/generate', user.token, { rawText: '한강에서 3km 뛰었다' })).status).toBeLessThan(300);
    return user;
  };

  it('DB 파일·WAL·새 백업에서 없어지고, 다른 계정과 기록은 그대로다. 비우기는 한 번만 부른다', async () => {
    const [me] = [await linkedUser(MINE), await linkedUser(OTHERS)];
    expect(holding(MINE)).not.toEqual([]);
    const before = contents();

    expect((await notify(setToken(unlinked(MINE)))).status).toBe(202);
    expect(cleanRequests).toBe(1);
    const after = contents();
    expect(after).toEqual({
      ...before,
      auth_identities: before.auth_identities.filter((row) => row.subject !== MINE),
      users: before.users.map((row) => (row.id === me.id ? { ...row, login_lost_provider: 'kakao' } : row)),
    });

    await vi.waitFor(() => expect(holding(MINE)).toEqual([]), { timeout: 4000 });
    const copy = await backup();
    expect(holding(MINE, copy)).toEqual([]);
    // 찾는 방법이 맞는지 — 이어져 있는 번호는 두 파일에서 그대로 보인다
    expect(holding(OTHERS)).toEqual(['']);
    expect(holding(OTHERS, copy)).toEqual(['']);
    expect(contents()).toEqual(after);
    expect(sqlite.pragma('integrity_check', { simple: true })).toBe('ok');
  });

  it('같은 알림이 다시 와도 비우기를 또 부르지 않는다', async () => {
    await linkedUser(MINE);
    const token = setToken(unlinked(MINE));
    await notify(token);
    const after = contents();
    expect((await notify(token)).status).toBe(202);
    expect((await notify(setToken(unlinked(MINE)))).status).toBe(202);
    expect(cleanRequests).toBe(1);
    expect(contents()).toEqual(after);
  });

  it.each<[string, () => string]>([
    ['없는 회원번호', () => setToken(unlinked('4099999999'))],
    ['다른 이벤트', () => setToken(unlinked(MINE, { events: { [LINKED]: { subject: { sub: MINE, subject_type: 'iss-sub', iss: 'https://kauth.kakao.com' } } } }))],
    ['로그인을 확인하기 전에 끊은 늦은 알림', () => setToken(unlinked(MINE, { toe: seconds(-60) }))],
  ])('%s → 202, 자료는 그대로고 비우지 않는다', async (_name, make) => {
    await linkedUser(MINE);
    const before = contents();
    expect((await notify(make())).status).toBe(202);
    expect(cleanRequests).toBe(0);
    expect(contents()).toEqual(before);
  });
});

describe('카카오가 보내지 않은 것', () => {
  const cases: [string, () => string | Promise<string>, string][] = [
    ['다른 키로 서명', () => setToken(unlinked('701541'), { key: forger }), 'invalid_key'],
    ['카카오에 없는 kid', () => setToken(unlinked('701541'), { header: { kid: 'nope' } }), 'invalid_key'],
    ['본문을 고침', () => { const [h, , s] = setToken(unlinked('1')).split('.'); return `${h}.${part(unlinked('701541'))}.${s}`; }, 'invalid_key'],
    ['서명 없음', () => { const [h, p] = setToken(unlinked('701541')).split('.'); return `${h}.${p}.`; }, 'invalid_key'],
    ['alg none', () => setToken(unlinked('701541'), { header: { alg: 'none' } }), 'invalid_request'],
    ['HS256', () => setToken(unlinked('701541'), { header: { alg: 'HS256' } }), 'invalid_request'],
    ['typ이 JWT', () => setToken(unlinked('701541'), { header: { typ: 'JWT' } }), 'invalid_request'],
    ['다른 앱', () => setToken(unlinked('701541', { aud: 'other-app' })), 'invalid_audience'],
    ['다른 발급자', () => setToken(unlinked('701541', { iss: 'https://evil.example' })), 'invalid_issuer'],
    ['겉과 속의 회원번호가 다름', () => setToken({ ...unlinked('701541'), sub: '2' }), 'invalid_request'],
    ['때가 없음', () => setToken(unlinked('701541', { toe: undefined, iat: undefined })), 'invalid_request'],
    ['토큰이 아님', () => 'app_id=1&user_id=701541&referrer_type=UNLINK_FROM_APPS', 'invalid_request'],
    ['빈 본문', () => '', 'invalid_request'],
    ['너무 큼', () => setToken(unlinked('701541', { pad: 'x'.repeat(20_000) })), 'invalid_request'],
  ];
  it.each(cases)('%s → 400, 연결은 그대로', async (_name, make, err) => {
    const me = await newUser();
    await login('/auth/link', 'kakao', '701541', me.token);
    later = 61_000;
    const res = await notify(await make());
    expect(res.status).toBe(400);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect((await res.json()) as Json).toEqual({ err, description: expect.any(String) });
    expect(linkRow('701541')).toBeDefined();
    expect(cleanRequests).toBe(0);
  });

  it('로그인 id_token은 알림으로 통하지 않고, 알림은 로그인에 쓸 수 없다', async () => {
    const me = await newUser();
    const linked = await login('/auth/link', 'kakao', '701541', me.token);
    expect((await notify(linked.idToken)).status).toBe(400);
    const { nonce } = (await call('POST', '/auth/nonce')).body;
    const res = await call('POST', '/auth/signin', undefined, { provider: 'kakao', idToken: setToken(unlinked('701541', { nonce, exp: seconds(600) })), nonce });
    expect(res.status).toBe(401);
  });

  it('공개 키를 받지 못하면 429 — 거절로 답하지 않아 카카오가 다시 보낸다', async () => {
    jwks = async () => {
      throw new Error('down');
    };
    expect((await notify(setToken(unlinked('701541')))).status).toBe(429);
    const slow = createIdentityVerifier({ audiences: { kakao: ['rest-key'] }, fetchJwks: () => new Promise(() => {}) });
    expect(await readKakaoEvent(setToken(unlinked('701541')), slow, 20)).toEqual({ ok: false, reason: 'keys_unavailable' });
  });

  it('카카오가 방금 키를 바꿨으면 429 — 1분 뒤 다시 온 알림은 새 키로 받는다', async () => {
    const me = await newUser();
    await login('/auth/link', 'kakao', '701541', me.token);
    const next = rsaKey('kakao-2');
    jwks = async () => [next.pub];
    const token = setToken(unlinked('701541'), { key: next });
    expect((await notify(token)).status).toBe(429);
    expect(linkRow('701541')).toBeDefined();
    later = 61_000;
    expect((await notify(token)).status).toBe(202);
    expect(linkRow('701541')).toBeUndefined();
    expect(jwksCalls).toBe(2);
  });

  it('공개 키는 겹쳐 와도 한 번만 받으러 가고, 못 받으면 5초 쉰다 — 아는 키면 받아 둔 것으로 본다', async () => {
    const [a, b] = await Promise.all([notify(setToken(unlinked('1'))), notify(setToken(unlinked('2')))]);
    expect([a.status, b.status, jwksCalls]).toEqual([202, 202, 1]);

    const good = jwks;
    jwks = async () => {
      throw new Error('down');
    };
    later = 25 * 3_600_000;
    expect((await notify(setToken(unlinked('3')))).status).toBe(202);
    expect((await notify(setToken(unlinked('3'), { header: { kid: 'new' } }))).status).toBe(429);
    expect(jwksCalls).toBe(2);
    jwks = good;
    later += 6_000;
    expect((await notify(setToken(unlinked('3'), { header: { kid: 'new' } }))).status).toBe(400);
    expect(jwksCalls).toBe(3);
  });

  it('우리에게 온 것이 아니면 공개 키를 받으러 가지 않는다', async () => {
    await notify(setToken(unlinked('701541', { aud: 'other-app' })));
    await notify('x.y.z');
    expect(jwksCalls).toBe(0);
  });

  it('카카오가 꺼진 서버면 404', async () => {
    const off = createApp({ db, jwtSecret: 'test-secret-1234', corsOrigin: '*', provider: new MockAdventureProvider(), quiet: true, rateLimits: false, clock: afterTerms });
    expect((await off.request(PATH, { method: 'POST', body: setToken(unlinked('1')) })).status).toBe(404);
  });

  it('연결 끊김 알림을 닫으면 계정 지키기 카드가 이어서 권하지 않는다 — 끊긴 적 없이 부르면 카드는 그대로', async () => {
    const [me, friend] = [await newUser(), await newUser()];
    const [userA, userB] = [me.id, friend.id].sort();
    db.insert(friendships).values({ userA, userB, source: 'invite', createdAt: new Date().toISOString() }).run();
    await login('/auth/link', 'kakao', '701541', me.token);
    await notify(setToken(unlinked('701541')));
    await call('POST', '/me/login-lost/seen', me.token);
    expect((await call('POST', '/me/recovery-card', me.token)).body).toEqual({ show: false });
    await call('POST', '/me/login-lost/seen', friend.token);
    expect((await call('POST', '/me/recovery-card', friend.token)).body).toEqual({ show: true });
  });

  it('끊김 알림이 떠 있는 동안 계정 지키기 카드를 겹쳐 띄우지 않는다', async () => {
    const [me, friend] = [await newUser(), await newUser()];
    const [userA, userB] = [me.id, friend.id].sort();
    db.insert(friendships).values({ userA, userB, source: 'invite', createdAt: new Date().toISOString() }).run();
    await login('/auth/link', 'kakao', '701541', me.token);
    await notify(setToken(unlinked('701541')));
    expect((await profile(me.token)).loginLost).toBe('kakao');
    expect((await call('POST', '/me/recovery-card', me.token)).body).toEqual({ show: false });
    expect((await profile(me.token)).loginLost).toBe('kakao');
  });

  it('닫기는 로그인한 사람 것만 — 토큰 없이는 401', async () => {
    expect((await call('POST', '/me/login-lost/seen')).status).toBe(401);
  });
});
