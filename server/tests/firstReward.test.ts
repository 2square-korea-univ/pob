import { eq } from 'drizzle-orm';
import { sign } from 'hono/jwt';
import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { createIdentityVerifier, type IdentityVerifier } from '../src/accounts/identity.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { adventures, authIdentities, friendships, invites, plans, profiles } from '../src/db/schema.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { normalizeInviteCode } from '../src/social/invites.js';
import {
  boostBonusXp,
  boostDaysLeft,
  claimXpBoost,
  EMPTY_FIRST_REWARD,
  getThemeText,
  isFirstRewardDue,
  openFirstReward,
  parseFirstReward,
  POUCH_ITEMS,
  THEME_IDS,
  XP_BOOST_DAYS,
} from '../../packages/shared/src/index.js';

/**
 * 첫 레벨업 선물(아공간 주머니·겨울 코트·경험치 버프권), 계정 지키기(로그인), 친구 초대 — docs/GAME_SYSTEM.md 24절.
 * mock 프로바이더와 가짜 JWKS만 쓴다 (과금·바깥 호출 없음).
 */

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const AT = '2026-12-10T12:00:00.000Z';
const DAY = 24 * 60 * 60 * 1000;
const plus = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();

describe('첫 레벨업 선물 규칙 (공용)', () => {
  it('열면 주머니·코트(입은 채로)가 들어오고, 로그인 전 버프권은 보관이다', () => {
    const opened = openFirstReward(EMPTY_FIRST_REWARD, AT, false);
    expect(opened).toEqual({ openedAt: AT, coatWorn: true, boost: { state: 'held', heldAt: AT } });
    // 다시 열어도 그대로
    expect(openFirstReward(opened, plus(AT, DAY), true)).toBe(opened);
  });

  it('로그인한 계정이 열면 버프권을 바로 받아 7일 동안 켜진다', () => {
    const opened = openFirstReward(EMPTY_FIRST_REWARD, AT, true);
    expect(opened.boost).toEqual({ state: 'active', startsAt: AT, endsAt: plus(AT, XP_BOOST_DAYS * DAY) });
  });

  it('보관한 버프권은 받은 때부터 7일 — 받은 버프권을 다시 받아도 기간이 늘지 않는다', () => {
    const held = openFirstReward(EMPTY_FIRST_REWARD, AT, false);
    const later = plus(AT, 3 * DAY);
    const claimed = claimXpBoost(held, later);
    expect(claimed.boost).toEqual({ state: 'active', startsAt: later, endsAt: plus(later, 7 * DAY) });
    expect(claimXpBoost(claimed, plus(later, DAY))).toBe(claimed);
  });

  it('버프는 [받은 때, 7일 뒤) 사이에 쓴 기록에만, 기록 경험치의 0.5배', () => {
    const { boost } = openFirstReward(EMPTY_FIRST_REWARD, AT, true);
    expect(boostBonusXp(80, boost, plus(AT, -1))).toBe(0);
    expect(boostBonusXp(80, boost, AT)).toBe(40);
    expect(boostBonusXp(65, boost, plus(AT, 6 * DAY))).toBe(33); // 32.5 → 33
    expect(boostBonusXp(80, boost, plus(AT, 7 * DAY))).toBe(0);
    expect(boostBonusXp(80, { state: 'held', heldAt: AT }, AT)).toBe(0);
    expect(boostBonusXp(80, null, AT)).toBe(0);
    expect(boostDaysLeft(boost, plus(AT, 1000))).toBe(7);
    expect(boostDaysLeft(boost, plus(AT, 6.5 * DAY))).toBe(1);
    expect(boostDaysLeft(boost, plus(AT, 8 * DAY))).toBe(0);
  });

  it('첫 레벨업(Lv 2 또는 튜토리얼 마침) 뒤, 열기 전까지만 차례다', () => {
    const tutorial = { steps: {}, completedAt: null, unlockSeenAt: null };
    expect(isFirstRewardDue({ level: 1, tutorial }, EMPTY_FIRST_REWARD)).toBe(false);
    expect(isFirstRewardDue({ level: 2, tutorial }, EMPTY_FIRST_REWARD)).toBe(true);
    expect(isFirstRewardDue({ level: 1, tutorial: { ...tutorial, completedAt: AT } }, EMPTY_FIRST_REWARD)).toBe(true);
    expect(isFirstRewardDue({ level: 2, tutorial }, openFirstReward(EMPTY_FIRST_REWARD, AT, false))).toBe(false);
  });

  it('저장된 값 읽기 — 모르는 모양은 버린다', () => {
    expect(parseFirstReward({})).toEqual(EMPTY_FIRST_REWARD);
    expect(parseFirstReward({ openedAt: AT, coatWorn: 'yes', boost: { state: 'active', startsAt: 'x' } })).toEqual({
      openedAt: AT,
      coatWorn: false,
      boost: null,
    });
  });

  it('세 테마 모두 선물 셋의 이름(12자 이하)·설명(24자 이하)이 있다', () => {
    for (const id of THEME_IDS) {
      const text = getThemeText(id);
      for (const item of POUCH_ITEMS) {
        expect(text.keepsakes[item].name.length, `${id}.${item}`).toBeLessThanOrEqual(12);
        expect(text.keepsakes[item].description.length, `${id}.${item}`).toBeLessThanOrEqual(24);
      }
    }
  });
});

// ── 서버 ─────────────────────────────────────────────────────

const DEV_IDENTITY = createIdentityVerifier({ audiences: {}, devLogin: true });

async function makeApp(identity: IdentityVerifier = DEV_IDENTITY) {
  const { db } = createDb(':memory:');
  runMigrations(db);
  // 새 계정의 스타터 팩이 전리품 칸 목록을 가리킨다
  await ensureCatalog(db);
  const app = createApp({
    features: { social: true },
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
    identity,
    publicWebUrl: 'https://haru.example',
  });
  return { db, app };
}

type Made = Awaited<ReturnType<typeof makeApp>>;
type App = Made['app'];

async function newAccount(app: App, name?: string) {
  const res = await app.request('/auth/anonymous', {
    method: 'POST',
    body: JSON.stringify({ ageBand: 'teen' }),
    headers: { 'Content-Type': 'application/json' },
  });
  const body = (await res.json()) as Json;
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${body.token}` };
  const call = async (path: string, init: { method?: string; body?: unknown } = {}) => {
    const r = await app.request(path, {
      method: init.method ?? 'GET',
      headers,
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    return { status: r.status, body: (await r.json()) as Json };
  };
  // 바뀐 약관 시행 앞뒤 어느 날에 돌려도 이름이 정해지는 길 — 시행 뒤에는 이것이 닉네임이다
  if (name) expect((await call('/me/profile', { method: 'PUT', body: { displayName: name } })).status).toBe(200);
  return { userId: body.profile.id as string, headers, call };
}

/** 첫 레벨업을 한 계정 (튜토리얼 흐름이 넣는 경험치 대신 레벨만 올린다) */
async function leveledAccount(db: Made['db'], app: App) {
  const account = await newAccount(app);
  db.update(profiles).set({ level: 2, nextLevelXp: 345 }).where(eq(profiles.userId, account.userId)).run();
  return account;
}

describe('POST /me/first-reward/*', () => {
  it('첫 레벨업 전에는 열리지 않는다', async () => {
    const { app } = await makeApp();
    const me = await newAccount(app);
    const res = await me.call('/me/first-reward/open', { method: 'POST' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('not_yet');
  });

  it('열면 프로필에 주머니·코트가 생기고, 숫자(경험치·별가루·가방)는 그대로다', async () => {
    const { db, app } = await makeApp();
    const me = await leveledAccount(db, app);
    const before = (await me.call('/me')).body.profile;
    expect(before.firstReward).toEqual(EMPTY_FIRST_REWARD);
    expect(before.linkedProviders).toEqual([]);

    const res = await me.call('/me/first-reward/open', { method: 'POST' });
    expect(res.status).toBe(200);
    expect(res.body.firstReward.coatWorn).toBe(true);
    expect(res.body.firstReward.boost.state).toBe('held');
    const after = res.body.profile;
    for (const key of ['level', 'xp', 'stardust', 'memoryStones', 'inventory', 'stats', 'titleKeys'] as const) {
      expect(after[key], key).toEqual(before[key]);
    }
    // 다시 열어도 같은 선물
    const again = await me.call('/me/first-reward/open', { method: 'POST' });
    expect(again.body.firstReward).toEqual(res.body.firstReward);
  });

  it('버프권은 로그인해야 받는다 — 로그인 전 403, 이은 뒤 7일', async () => {
    const { db, app } = await makeApp();
    const me = await leveledAccount(db, app);
    await me.call('/me/first-reward/open', { method: 'POST' });
    const refused = await me.call('/me/first-reward/boost', { method: 'POST' });
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe('login_required');

    const providers = await app.request('/auth/providers');
    expect(((await providers.json()) as Json).providers).toEqual(['dev']);
    const link = await me.call('/auth/link', { method: 'POST', body: { provider: 'dev', idToken: 'device-secret-1' } });
    expect(link.status).toBe(200);
    expect(link.body.linked).toEqual(['dev']);

    const claimed = await me.call('/me/first-reward/boost', { method: 'POST' });
    expect(claimed.status).toBe(200);
    const boost = claimed.body.firstReward.boost;
    expect(boost.state).toBe('active');
    expect(Date.parse(boost.endsAt) - Date.parse(boost.startsAt)).toBe(7 * DAY);
    expect(claimed.body.profile.linkedProviders).toEqual(['dev']);
  });

  it('버프가 켜진 동안 쓴 기록은 기록 경험치(연속 기록 보너스 뺀 것)의 0.5배를 더 받는다', async () => {
    const { db, app } = await makeApp();
    const plain = await leveledAccount(db, app);
    const boosted = await leveledAccount(db, app);
    await boosted.call('/auth/link', { method: 'POST', body: { provider: 'dev', idToken: 'device-secret-2' } });
    await boosted.call('/me/first-reward/open', { method: 'POST' });

    const write = async (me: typeof plain, rawText: string, date: string, early: boolean) => {
      const res = await me.call('/adventures/generate', { method: 'POST', body: { rawText, date, early } });
      expect(res.status).toBe(201);
      const id = res.body.adventure.id as string;
      const saved = await me.call(`/adventures/${id}/save`, { method: 'POST' });
      return saved.body.adventure as Json;
    };
    // 이틀 이어 써서 둘째 기록에 연속 기록 보너스가 붙게 — 버프는 그 보너스에 곱하지 않는다
    for (const [i, early] of [false, true].entries()) {
      const date = `2026-12-1${i}`;
      const a = await write(plain, '퇴근하고 헬스장 갔어요', date, early);
      const b = await write(boosted, '퇴근하고 헬스장 갔어요', date, early);
      const streak = a.streakBonusXp ?? 0;
      expect(b.streakBonusXp ?? 0).toBe(streak);
      expect(a.boostBonusXp).toBeUndefined();
      expect(b.boostBonusXp).toBe(Math.round((a.xpGained - streak) * 0.5));
      expect(b.xpGained).toBe(a.xpGained + b.boostBonusXp);
      expect(b.currencyGained).toBe(a.currencyGained);
    }
    // 저장한 두 기록 모두 버프 몫이 기록에 남는다 (지우면 그 기록 경험치와 함께 빠진다)
    const saved = db.select().from(adventures).where(eq(adventures.userId, boosted.userId)).all().filter((r) => r.isSaved && r.generatedBy !== 'starter');
    expect(saved.filter((r) => r.boostBonusXp > 0)).toHaveLength(2);
  });

  it('계획을 끝낸 기록 — 버프는 기록 경험치에만, 계획 완수 보너스(+20)에는 곱하지 않는다', async () => {
    const { db, app } = await makeApp();
    const plain = await leveledAccount(db, app);
    const boosted = await leveledAccount(db, app);
    await boosted.call('/auth/link', { method: 'POST', body: { provider: 'dev', idToken: 'device-secret-3' } });
    await boosted.call('/me/first-reward/open', { method: 'POST' });

    const keep = async (me: typeof plain) => {
      const made = await me.call('/me/plans', {
        method: 'POST',
        body: { date: '2026-12-10', startMin: 19 * 60, endMin: 20 * 60, act: 'run', title: '러닝' },
      });
      const id = made.body.plan.id as string;
      // 계획을 세운 때를 앞으로 당긴다 (세우자마자 끝낸 계획은 보너스가 없다)
      db.update(plans).set({ createdAt: new Date(Date.now() - 2 * 3_600_000).toISOString() }).where(eq(plans.id, id)).run();
      const res = await me.call(`/me/plans/${id}/check`, { method: 'POST', body: { result: 'kept' } });
      expect(res.status).toBe(201);
      return res.body.generated.adventure as Json;
    };
    const a = await keep(plain);
    const b = await keep(boosted);
    const planBonus = a.plan.done.bonusXp as number;
    expect(planBonus).toBeGreaterThan(0);
    expect(b.plan.done.bonusXp).toBe(planBonus);
    const recordXp = a.xpGained - planBonus - (a.streakBonusXp ?? 0);
    expect(b.boostBonusXp).toBe(Math.round(recordXp * 0.5));
    expect(b.xpGained).toBe(a.xpGained + b.boostBonusXp);
  });

  it('코트 입기·벗기 — 열기 전에는 409', async () => {
    const { db, app } = await makeApp();
    const me = await leveledAccount(db, app);
    expect((await me.call('/me/first-reward/coat', { method: 'PUT', body: { worn: false } })).status).toBe(409);
    await me.call('/me/first-reward/open', { method: 'POST' });
    const off = await me.call('/me/first-reward/coat', { method: 'PUT', body: { worn: false } });
    expect(off.body.firstReward.coatWorn).toBe(false);
    expect((await me.call('/me')).body.profile.firstReward.coatWorn).toBe(false);
  });
});

// ── 계정 지키기 (OIDC id_token) ──────────────────────────────

async function rsaKey(kid: string) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const priv = { ...(privateKey.export({ format: 'jwk' }) as object), kid, alg: 'RS256' };
  const pub = { ...(publicKey.export({ format: 'jwk' }) as object), kid, alg: 'RS256', use: 'sig' };
  return { priv, pub };
}

describe('계정 지키기 — ID 토큰 확인', () => {
  const now = () => Math.floor(Date.now() / 1000);

  it('aud·iss·서명·끝난 때가 맞는 토큰만 받고, sub만 꺼낸다', async () => {
    const key = await rsaKey('k1');
    const other = await rsaKey('k1');
    let fetched = 0;
    const verifier = createIdentityVerifier({
      audiences: { google: ['web-client.apps.example'] },
      fetchJwks: async () => {
        fetched += 1;
        return [key.pub as never];
      },
    });
    expect(verifier.providers()).toEqual(['google']);
    const claims = { iss: 'https://accounts.google.com', aud: 'web-client.apps.example', sub: 'g-123', email: 'x@example.com', exp: now() + 600, iat: now() };
    expect(await verifier.verify('google', await sign(claims, key.priv as never))).toEqual({ ok: true, subject: 'g-123', nonce: null });
    expect(await verifier.verify('google', await sign({ ...claims, nonce: 'n-1' }, key.priv as never))).toEqual({ ok: true, subject: 'g-123', nonce: 'n-1' });
    expect((await verifier.verify('google', await sign({ ...claims, aud: 'someone-else' }, key.priv as never))).ok).toBe(false);
    expect((await verifier.verify('google', await sign({ ...claims, iss: 'https://evil.example' }, key.priv as never))).ok).toBe(false);
    expect((await verifier.verify('google', await sign({ ...claims, exp: now() - 10 }, key.priv as never))).ok).toBe(false);
    expect((await verifier.verify('google', await sign(claims, other.priv as never))).ok).toBe(false);
    expect(await verifier.verify('apple', await sign(claims, key.priv as never))).toEqual({ ok: false, reason: 'provider_off' });
    expect(await verifier.verify('dev', 'anything-long')).toEqual({ ok: false, reason: 'provider_off' });
    // 공개 키는 한 번 받아 둔다
    expect(fetched).toBe(1);
  });

  it('한 제공자 계정은 한 기록에만 — 다른 계정에 이으면 409, 이은 계정으로 들어가면 같은 계정', async () => {
    const { db, app } = await makeApp();
    const a = await newAccount(app);
    const b = await newAccount(app);
    expect((await a.call('/auth/link', { method: 'POST', body: { provider: 'dev', idToken: 'same-device-key' } })).status).toBe(200);
    // 같은 계정에 다시 이어도 그대로
    expect((await a.call('/auth/link', { method: 'POST', body: { provider: 'dev', idToken: 'same-device-key' } })).body.already).toBe(true);
    const taken = await b.call('/auth/link', { method: 'POST', body: { provider: 'dev', idToken: 'same-device-key' } });
    expect(taken.status).toBe(409);
    expect(taken.body.error.code).toBe('identity_taken');
    // 같은 곳의 다른 계정을 하나 더 잇지는 않는다
    const second = await a.call('/auth/link', { method: 'POST', body: { provider: 'dev', idToken: 'another-device-key' } });
    expect(second.body.error.code).toBe('provider_taken');

    const signin = await app.request('/auth/signin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'dev', idToken: 'same-device-key' }),
    });
    const body = (await signin.json()) as Json;
    expect(body.userId).toBe(a.userId);
    const me = await app.request('/me', { headers: { Authorization: `Bearer ${body.token}` } });
    expect(((await me.json()) as Json).profile.id).toBe(a.userId);
    // 이메일·이름은 저장하지 않는다
    const rows = db.select().from(authIdentities).all();
    expect(Object.keys(rows[0]).sort()).toEqual(['createdAt', 'id', 'provider', 'subject', 'userId', 'verifiedAt']);
  });

  it('키가 없는 환경에서는 로그인 단추가 없고 토큰도 받지 않는다', async () => {
    const { app } = await makeApp(createIdentityVerifier({ audiences: {} }));
    expect(((await (await app.request('/auth/providers')).json()) as Json).providers).toEqual([]);
    const me = await newAccount(app);
    const res = await me.call('/auth/link', { method: 'POST', body: { provider: 'dev', idToken: 'device-secret-1' } });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('provider_off');
  });
});

// ── 친구 초대 ────────────────────────────────────────────────

describe('친구 초대 링크·코드', () => {
  it('코드 모양 — 빈칸·소문자는 고치고, 헷갈리는 글자(0·O·1·I)는 받지 않는다', () => {
    expect(normalizeInviteCode('k7p 2qx')).toBe('K7P2QX');
    expect(normalizeInviteCode('K7P-2QX')).toBe('K7P2QX');
    expect(normalizeInviteCode('K7P2Q0')).toBeNull();
    expect(normalizeInviteCode('K7P2Q')).toBeNull();
  });

  it('초대를 받으면 서로 친구 — 보상(경험치·별가루·가방)은 그대로다', async () => {
    const { db, app } = await makeApp();
    const host = await newAccount(app, '하늘지기');
    const guest = await newAccount(app, '여행자');

    const first = await host.call('/invites', { method: 'POST' });
    expect(first.body.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(first.body.url).toBe(`https://haru.example/i/${first.body.code}`);
    // 다시 불러도 같은 코드
    expect((await host.call('/invites', { method: 'POST' })).body.code).toBe(first.body.code);

    const own = await host.call(`/invites/${first.body.code}`);
    expect(own.body.error.code).toBe('own_invite');

    const before = (await guest.call('/me')).body.profile;
    const preview = await guest.call(`/invites/${first.body.code.toLowerCase()}`);
    expect(preview.body).toEqual({ inviterName: '하늘지기', expiresAt: first.body.expiresAt, already: false });
    // 미리보기에는 이름만 — 레벨·기록·상태가 없다
    expect(Object.keys(preview.body).sort()).toEqual(['already', 'expiresAt', 'inviterName']);

    const accepted = await guest.call(`/invites/${first.body.code}/accept`, { method: 'POST' });
    expect(accepted.body).toEqual({ inviterName: '하늘지기', already: false });
    const twice = await guest.call(`/invites/${first.body.code}/accept`, { method: 'POST' });
    expect(twice.body.already).toBe(true);
    expect(db.select().from(invites).all()[0].uses).toBe(1);

    expect((await host.call('/friends')).body.friends).toHaveLength(1);
    expect((await guest.call('/friends')).body.friends[0].name).toBe('하늘지기');

    const after = (await guest.call('/me')).body.profile;
    for (const key of ['level', 'xp', 'stardust', 'inventory', 'stats'] as const) expect(after[key], key).toEqual(before[key]);
  });

  it('기한이 지난 초대는 410, 없는 코드는 404', async () => {
    const { db, app } = await makeApp();
    const host = await newAccount(app, '하늘지기');
    const guest = await newAccount(app, '여행자');
    const { code } = (await host.call('/invites', { method: 'POST' })).body;
    db.update(invites).set({ expiresAt: '2000-01-01T00:00:00.000Z' }).run();
    expect((await guest.call(`/invites/${code}/accept`, { method: 'POST' })).status).toBe(410);
    expect((await guest.call('/invites/ZZZZZZ')).status).toBe(404);
    // 기한이 지나면 새 코드를 준다
    expect((await host.call('/invites', { method: 'POST' })).body.code).not.toBe(code);
  });

  it('계정을 지우면 친구·초대·이은 로그인도 지운다', async () => {
    const { db, app } = await makeApp();
    const host = await newAccount(app, '하늘지기');
    const guest = await newAccount(app, '여행자');
    await host.call('/auth/link', { method: 'POST', body: { provider: 'dev', idToken: 'device-secret-9' } });
    const { code } = (await host.call('/invites', { method: 'POST' })).body;
    await guest.call(`/invites/${code}/accept`, { method: 'POST' });
    expect((await host.call('/me', { method: 'DELETE' })).status).toBe(200);
    expect(db.select().from(friendships).all()).toEqual([]);
    expect(db.select().from(invites).all()).toEqual([]);
    expect(db.select().from(authIdentities).all()).toEqual([]);
    expect((await guest.call('/friends')).body.friends).toEqual([]);
  });
});
