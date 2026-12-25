import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sign } from 'hono/jwt';
import crypto from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';

import { shiftIsoDate, todayIso } from '../../packages/shared/src/index.js';
import { createIdentityVerifier } from '../src/accounts/identity.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { TERMS_START } from './helpers/terms.js';

/**
 * 바뀐 약관의 시행일이 서버 동작을 켠다 (packages/shared/src/newTerms.ts). 시계를 고정해 앞·순간·뒤를 본다.
 * 시행 전에는 나이 구간·로그인 확인 시각·카카오 알림을 받지도 저장하지도 않고, 앱에 나이를 물으라고 알리지도 않는다.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-terms-switch-'));
afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }));

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const PRIVATE = { ...(privateKey.export({ format: 'jwk' }) as object), kid: 'k1', alg: 'RS256' };
const PUBLIC = { ...(publicKey.export({ format: 'jwk' }) as object), kid: 'k1', alg: 'RS256', use: 'sig' };
const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** 카카오에서 연결을 끊었다는 알림 (kakaoEvents.test.ts와 같은 모양) */
function unlinked(sub: string) {
  const at = Math.floor(Date.now() / 1000) + 5;
  const event = 'https://schemas.openid.net/secevent/oauth/event-type/user-unlinked';
  const input = `${part({ kid: 'k1', typ: 'secevent+jwt', alg: 'RS256' })}.${part({ aud: 'rest-key', sub, iss: 'https://kauth.kakao.com', toe: at, iat: at, jti: 'j1', events: { [event]: { subject: { sub } } } })}`;
  return `${input}.${crypto.sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url')}`;
}

async function server(now: number, postponedTo?: string) {
  const { db, sqlite } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const clock = { now };
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
    features: { social: true },
    identity: createIdentityVerifier({ audiences: { kakao: ['rest-key'] }, fetchJwks: async () => [PUBLIC as never] }),
    plazaPhotoDir: path.join(TMP, 'photos'),
    clock: () => clock.now,
    newTermsPostponedTo: postponedTo,
  });
  const call = async (token: string | null, method: string, url: string, body?: unknown) => {
    const res = await app.request(url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json().catch(() => null)) as Json };
  };
  const signUp = async (ageBand?: string) => {
    const { status, body } = await call(null, 'POST', '/auth/anonymous', { ageBand });
    expect(status).toBe(201);
    return { profile: body.profile as Json, call: (method: string, url: string, send?: unknown) => call(body.token, method, url, send) };
  };
  const login = async (who: { call: (method: string, url: string, send?: unknown) => Promise<{ status: number; body: Json }> }, url: string, sub: string) => {
    const { nonce } = (await call(null, 'POST', '/auth/nonce')).body;
    const at = Math.floor(Date.now() / 1000);
    const idToken = await sign({ iss: 'https://kauth.kakao.com', aud: 'rest-key', sub, nonce, iat: at, exp: at + 600 }, PRIVATE as never);
    return who.call('POST', url, { provider: 'kakao', idToken, nonce });
  };
  /** 바뀐 약관으로 새로 모으는 칸 — 값이 있는 것만 */
  const collected = () => ({
    users: sqlite.prepare('select age_band, age_band_set_at, recovery_card_seen_at, login_lost_provider from users').all().filter((row) => Object.values(row as object).some(Boolean)),
    verified: sqlite.prepare('select verified_at from auth_identities where verified_at is not null').all().length,
    identities: sqlite.prepare('select 1 from auth_identities').all().length,
  });
  return { clock, call, signUp, login, collected };
}

type Who = Awaited<ReturnType<Awaited<ReturnType<typeof server>>['signUp']>>;

const draft = (over: Json = {}) => ({
  hobbyId: 'running',
  region: '서울 마포구',
  title: '금요 나이트런 같이 달려요',
  body: '6분대 페이스로 천천히 7km 달려요.',
  contact: 'https://open.kakao.com/o/example',
  detail: { kind: 'meetup', startsAt: `${shiftIsoDate(todayIso(), 3)}T19:30`, online: false },
  ...over,
});
const lesson = draft({ title: '통기타 알려 드려요', detail: { kind: 'lesson', subject: '통기타', online: false, price: 30000 }, adultConfirmed: true });

/** 나이로 막힐 수 있는 일을 차례로 하고 상태만 모은다 */
async function tryAll(who: Who) {
  const made = (await who.call('POST', '/adventures/generate', { rawText: '퇴근하고 동네 한 바퀴 걸었다' })).body.adventure.id;
  const share = await who.call('POST', `/adventures/${made}/share`);
  const post = await who.call('POST', '/plaza/posts', draft());
  return {
    share: share.status,
    post: post.status,
    lesson: (await who.call('POST', '/plaza/posts', lesson)).status,
    invite: (await who.call('POST', '/invites')).status,
    feed: (await who.call('GET', '/plaza/feed')).status,
  };
}
const OPEN = { share: 200, post: 201, lesson: 201, invite: 200, feed: 200 };
const ASKED = { share: 403, post: 403, lesson: 403, invite: 403, feed: 200 };

describe('시행 전 — 예전과 똑같다', () => {
  it('구간을 보내도 저장하지 않고, 프로필에 구간 칸을 싣지 않으며, 아무것도 막지 않는다', async () => {
    const s = await server(TERMS_START - 1);
    const who = await s.signUp('adult');
    expect(who.profile).not.toHaveProperty('ageBand');
    expect(who.profile).not.toHaveProperty('ageBandSetAt');
    expect(await tryAll(who)).toEqual(OPEN);
    expect(await who.call('PUT', '/me/age', { ageBand: 'adult' })).toMatchObject({ status: 404, body: { error: { code: 'not_found' } } });
    expect((await who.call('GET', '/me')).body.profile).not.toHaveProperty('ageBand');
    expect(s.collected().users).toEqual([]);
  });

  it('초대한 사람이 구간이 없어도 친구가 되고, 계정 지키기 카드는 띄우지도 적지도 않는다', async () => {
    const s = await server(TERMS_START - 1);
    const [host, guest] = [await s.signUp(), await s.signUp()];
    const { code } = (await host.call('POST', '/invites')).body;
    expect((await guest.call('GET', `/invites/${code}`)).status).toBe(200);
    expect((await guest.call('POST', `/invites/${code}/accept`)).status).toBe(200);
    expect((await host.call('POST', '/me/recovery-card')).body).toEqual({ show: false });
    expect(s.collected().users).toEqual([]);
  });

  it('로그인을 잇고 들어가도 확인한 때를 적지 않고, 카카오 알림은 없는 길이다', async () => {
    const s = await server(TERMS_START - 1);
    const who = await s.signUp();
    expect((await s.login(who, '/auth/link', '701541')).status).toBe(200);
    expect((await s.login(who, '/auth/link', '701541')).body.already).toBe(true);
    expect((await s.login(who, '/auth/signin', '701541')).status).toBe(200);
    expect(await s.call(null, 'POST', '/auth/kakao/events', unlinked('701541'))).toMatchObject({ status: 404, body: { error: { code: 'not_found' } } });
    expect(s.collected()).toEqual({ users: [], verified: 0, identities: 1 });
  });
});

describe('시행되는 순간 — 서버를 다시 켜지 않아도 켜진다', () => {
  it('쓰던 계정은 프로필에 빈 구간 칸이 생기고, 고를 때까지 공유·광장 글·초대만 막힌다', async () => {
    const s = await server(TERMS_START - 1);
    const who = await s.signUp();
    expect(await tryAll(who)).toEqual(OPEN);
    s.clock.now = TERMS_START;
    expect((await s.call(null, 'GET', '/features')).body.newTerms.inForce).toBe(true);
    expect((await who.call('GET', '/me')).body.profile).toMatchObject({ ageBand: null, ageBandSetAt: null });
    expect(await tryAll(who)).toEqual(ASKED);
    expect((await who.call('PUT', '/me/age', { ageBand: 'adult' })).status).toBe(200);
    expect((await who.call('PUT', '/me/age', { ageBand: 'teen' })).body.error.code).toBe('age_downgrade');
    expect(await who.call('GET', '/me')).toMatchObject({ body: { profile: { ageBand: 'adult' } } });
  });

  it('그때부터 로그인을 확인한 때를 적고, 카카오 알림을 받는다', async () => {
    const s = await server(TERMS_START - 1);
    const who = await s.signUp();
    await s.login(who, '/auth/link', '701541');
    s.clock.now = TERMS_START;
    await s.login(who, '/auth/signin', '701541');
    expect(s.collected()).toMatchObject({ verified: 1, identities: 1 });
    expect((await s.call(null, 'POST', '/auth/kakao/events', unlinked('701541'))).status).toBe(202);
    expect(s.collected()).toMatchObject({ users: [{ login_lost_provider: 'kakao' }], identities: 0 });
  });
});

it('시행 전에 이어 확인한 때가 비어 있는 로그인도, 시행 뒤 끊김 알림이 오면 지운다', async () => {
  const s = await server(TERMS_START - 1);
  await s.login(await s.signUp(), '/auth/link', '701541');
  s.clock.now = TERMS_START;
  expect((await s.call(null, 'POST', '/auth/kakao/events', unlinked('701541'))).status).toBe(202);
  expect(s.collected()).toMatchObject({ identities: 0, users: [{ login_lost_provider: 'kakao' }] });
});

describe('시행 뒤 — 새 계정과 미루기', () => {
  it('고른 구간이 계정에 남고, 만 14세 미만은 계정을 만들지 않는다', async () => {
    const s = await server(TERMS_START + 86_400_000);
    const adult = await s.signUp('adult');
    expect(adult.profile.ageBand).toBe('adult');
    expect((await s.call(null, 'POST', '/auth/anonymous', { ageBand: 'under14' })).status).toBe(403);
  });

  it('서버 설정으로 미루면 그날까지 예전대로다', async () => {
    const s = await server(TERMS_START, '2027-02-01');
    const who = await s.signUp('adult');
    expect(who.profile).not.toHaveProperty('ageBand');
    s.clock.now = Date.parse('2027-02-01T00:00:00+09:00');
    expect((await who.call('GET', '/me')).body.profile.ageBand).toBeNull();
  });

  it('시행한 뒤에 미뤄도 이미 만 14세 미만을 고른 사람은 그대로 지킨다', async () => {
    const s = await server(TERMS_START);
    const [kid, unasked] = [await s.signUp(), await s.signUp()];
    expect((await kid.call('PUT', '/me/age', { ageBand: 'under14' })).status).toBe(200);
    s.clock.now = TERMS_START - 1; // 미룬 것과 같다
    expect((await kid.call('GET', '/me')).body.profile.ageBand).toBe('under14');
    expect((await kid.call('POST', '/adventures/generate', { rawText: '책을 읽었다' })).body.error.code).toBe('guardian_required');
    expect((await kid.call('GET', '/plaza/feed')).body.error.code).toBe('plaza_closed');
    expect((await kid.call('PUT', '/me/age', { ageBand: 'teen' })).status).toBe(200);
    expect(await tryAll(unasked)).toEqual(OPEN);
  });
});
