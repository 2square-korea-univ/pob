import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';

import {
  nicknameKey,
  nicknameProblem,
  NICKNAME_PERIOD_MS,
  RESERVED_NICKNAMES,
} from '../../packages/shared/src/nickname.js';
import { shiftIsoDate, todayIso } from '../../packages/shared/src/index.js';
import { createIdentityVerifier } from '../src/accounts/identity.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { comments, nicknameHolds, users } from '../src/db/schema.js';
import { seedDemoFeed } from '../src/db/seed.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { sweepPlaza } from '../src/plaza/sweep.js';
import { canUseNickname } from '../src/social/nicknames.js';
import { TERMS_START } from './helpers/terms.js';

/**
 * 겹치지 않는 닉네임 — 규칙(공용)과 API (docs/API_SPEC.md "닉네임"). 옛 사용자 옮기기는 nicknameMigration.test.ts.
 * 인메모리 SQLite + mock 프로바이더. 과금·바깥 호출 없음.
 */

type Json = any;

const SECRET = 'nickname-test-secret';
/** 바뀐 약관이 시행되는 순간 — 그 전에는 닉네임이 없다 (nicknameTerms.test.ts) */
const START = TERMS_START;
const DAY = 24 * 60 * 60 * 1000;
const TEMPORARY = /^모험가\d{6}$/;
const iso = (ms: number) => new Date(ms).toISOString();

describe('닉네임 규칙', () => {
  it.each([
    '별빛', '가'.repeat(12), 'a'.repeat(12), 'Ab._45', 'a1', '1가', 'ㄱㄴ', 'a.b.c', '_별_', '모험가123456', '숫자123456',
    // 묶인 말을 품었지만 뜻이 다른 말
    'badminton', 'supporter', '마약김밥', '시발점', '대마법사', '대마왕', '엄마약손', '다시발랄', '운영체제',
  ])('%s — 쓸 수 있다', (name) => {
    expect(nicknameProblem(name)).toBeNull();
    // 자모로 풀린 한글(NFD)로 와도 같다 — 글자 수도 합친 뒤에 센다
    expect(nicknameProblem(name.normalize('NFD'))).toBeNull();
  });

  it.each([
    ['띄어쓰기는 빼 주세요', ['두 명', ' 별빛', '별빛\n', '별\u3000빛']],
    ['이메일은 빼 주세요', ['a@b', 'me@example.com']],
    ['숫자는 6자리까지만 써 주세요', ['010.123.4567', '숫자1234567', '1a2b3c4d5e6f7', '별빛20261225']],
    ['한글, 영문, 숫자, 밑줄(_), 마침표(.)만 써 주세요', ['별🌙', 'a-b', '별빛!', 'café', '月光', '별\u200b빛']],
    ['2~12자로 적어 주세요', ['', '눈', 'a', '가'.repeat(13), 'a'.repeat(13)]],
    ['마침표는 글자 사이에 하나씩만 써 주세요', ['.별빛', '별빛.', '별..빛', '..']],
    ['한글이나 영문을 섞어 주세요', ['12', '12_34', '1.2', '__']],
    [
      '쓸 수 없는 닉네임이에요',
      [
        // 운영 이름과 NPC 이름 — 대소문자와 기호를 섞어도
        '하루던전', '운영자', '관리자', 'ADMIN', 'Official', 'support', '윤슬', '윤.슬', '_윤슬_', '민지', '현우', '소희', '모험가',
        // 운영자로 보이는 이름
        'haru_admin', 'ad.min', 'admin1', '광장운영자', '하루던전공식', '운.영.자', 'my_support', 'official.kr',
        '운영팀', '광장운영진', '고객센터', '노바프로토콜', 'NobaProtocol', 'HaruDungeon', 'officiaI', 'Off1cial.kr', 'adm1n', 'supp0rt',
        // 광장 글의 금지 낱말 (닉네임만의 더 엄한 목록은 nicknameWords.test.ts)
        '씨발', '도.박', '마_약', '성매매', 'ㅅㅂ', '토토사이트', '마약김밥마약',
      ],
    ],
  ])('거절 — %s', (message, names) => {
    for (const name of names) expect(nicknameProblem(name), name).toBe(message);
  });

  it('겹침은 한글 NFC, 영문 소문자로 본다', () => {
    expect(nicknameKey('별빛.A_B2'.normalize('NFD'))).toBe('별빛.a_b2');
  });
});

async function setup({ limited = false, quiet = true } = {}) {
  const { db } = createDb(':memory:');
  // 서버가 켜질 때와 같은 차례 (src/index.ts)
  runMigrations(db);
  await ensureCatalog(db);
  await seedDemoFeed(db);
  let now = START;
  /** 번역에 부른 이름 */
  const called: string[] = [];
  const provider = new MockAdventureProvider();
  const generate = provider.generate.bind(provider);
  provider.generate = (input) => {
    called.push(input.profile.displayName);
    return generate(input);
  };
  const app = createApp({
    db,
    jwtSecret: SECRET,
    corsOrigin: '*',
    provider,
    quiet,
    features: { social: true },
    clock: () => now,
    rateLimits: limited ? {} : false,
    identity: createIdentityVerifier({ audiences: {}, devLogin: true }),
  });

  async function account(nickname?: string) {
    const created = (await (await app.request('/auth/anonymous', { method: 'POST', body: '{"ageBand":"adult"}' })).json()) as Json;
    const call = async (method: string, url: string, body?: unknown): Promise<{ status: number; json: Json }> => {
      const res = await app.request(url, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${created.token}` },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: res.status, json: await res.json() };
    };
    const name = (value: string) => call('PUT', '/me/nickname', { nickname: value });
    const me = {
      id: created.profile.id as string,
      token: created.token as string,
      profile: created.profile as Json,
      call,
      name,
      /** 이 사람에게 이 닉네임이 쓸 수 있다고 나오나 */
      canUse: async (value: string) => {
        const res = await call('GET', `/nicknames/${encodeURIComponent(value)}/available`);
        expect(res.status).toBe(200);
        return res.json.available as boolean;
      },
      loadProfile: async () => (await call('GET', '/me')).json.profile as Json,
    };
    if (nickname) expect((await name(nickname)).status).toBe(200);
    return me;
  }

  return {
    app,
    db,
    account,
    called,
    /** 시계를 START에서 이만큼 지난 때로 */
    at: (ms: number) => {
      now = START + ms;
    },
  };
}

type Account = Awaited<ReturnType<Awaited<ReturnType<typeof setup>>['account']>>;

const refusal = (res: { status: number; json: Json }) => [res.status, res.json.error?.code];

describe('PUT /me/nickname', () => {
  it('고르기 전에도 기록은 남기고, 친구·초대는 닉네임부터 고른다', async () => {
    const { account } = await setup();
    const me = await account();
    expect(me.profile.name).toMatch(TEMPORARY);
    expect(me.profile.nicknameState).toEqual({ pick: 'first', changedAt: null, previous: null });

    expect((await me.call('POST', '/adventures/generate', { rawText: '아침에 산책했다' })).status).toBe(201);
    for (const [method, url] of [['GET', '/friends'], ['POST', '/invites'], ['GET', '/invites/K7P2QX'], ['POST', '/invites/K7P2QX/accept']]) {
      expect(refusal(await me.call(method, url)), url).toEqual([409, 'nickname_required']);
    }

    const picked = await me.name('하늘.Run'.normalize('NFD'));
    expect(picked.status).toBe(200);
    expect(picked.json.profile.name).toBe('하늘.Run');
    expect(picked.json.profile.nicknameState).toMatchObject({ pick: null, changedAt: null });
    expect((await me.call('GET', '/friends')).status).toBe(200);
    expect((await me.call('POST', '/invites')).status).toBe(200);
  });

  it('임시 닉네임을 그대로 쓰겠다고 하면 고른 것이 된다', async () => {
    const { account } = await setup();
    const me = await account();
    const kept = await me.name(me.profile.name);
    expect(kept.status).toBe(200);
    expect(kept.json.profile.name).toBe(me.profile.name);
    expect(kept.json.profile.nicknameState).toEqual({ pick: null, changedAt: null, previous: null });
    expect((await me.call('GET', '/friends')).status).toBe(200);
  });

  it('처음 고르기는 횟수에 들지 않고, 그다음부터 꼭 30일에 한 번', async () => {
    const { account, at } = await setup();
    const me = await account('별빛');
    at(1);
    const changed = await me.name('햇빛');
    expect(changed.json.profile.nicknameState.changedAt).toBe(iso(START + 1));
    // 같은 닉네임을 다시 보내는 것은 바꾸기가 아니다
    expect((await me.name('햇빛')).json.profile.nicknameState).toEqual(changed.json.profile.nicknameState);

    at(1 + NICKNAME_PERIOD_MS - 1);
    expect(refusal(await me.name('달빛'))).toEqual([409, 'nickname_cooldown']);
    expect((await me.loadProfile()).name).toBe('햇빛');
    at(1 + NICKNAME_PERIOD_MS);
    const again = await me.name('달빛');
    expect(again.status).toBe(200);
    expect(again.json.profile.nicknameState.changedAt).toBe(iso(START + 1 + NICKNAME_PERIOD_MS));
  });

  it('바꾸기 전 닉네임은 30일 동안 나만 되돌리고, 되돌려도 다음에 바꿀 수 있는 때는 그대로다', async () => {
    const { account, at } = await setup();
    const me = await account('별빛');
    const other = await account();
    at(DAY);
    const changedAt = iso(START + DAY);
    const changed = await me.name('햇빛');
    expect(changed.json.profile.nicknameState).toEqual({
      pick: null,
      changedAt,
      previous: { name: '별빛', until: iso(START + DAY + NICKNAME_PERIOD_MS) },
    });
    expect(refusal(await other.name('별빛'))).toEqual([409, 'nickname_taken']);
    expect([await me.canUse('별빛'), await other.canUse('별빛')]).toEqual([true, false]);

    at(11 * DAY);
    const restored = await me.name('별빛');
    expect(restored.status).toBe(200);
    expect(restored.json.profile.name).toBe('별빛');
    // 되돌리기는 한 번 — 둘을 번갈아 쥐지 못한다
    expect(restored.json.profile.nicknameState).toEqual({ pick: null, changedAt, previous: null });
    expect(refusal(await me.name('햇빛'))).toEqual([409, 'nickname_cooldown']);
    expect(refusal(await other.name('햇빛'))).toEqual([409, 'nickname_taken']);
    expect(refusal(await me.name('달빛'))).toEqual([409, 'nickname_cooldown']);

    // 되돌린 때가 아니라 처음 바꾼 때부터 30일
    at(DAY + NICKNAME_PERIOD_MS);
    expect((await me.name('달빛')).status).toBe(200);
    // 묶음은 꼭 30일 뒤에 풀려 아무나 쓴다
    at(11 * DAY + NICKNAME_PERIOD_MS - 1);
    expect(refusal(await other.name('햇빛'))).toEqual([409, 'nickname_taken']);
    at(11 * DAY + NICKNAME_PERIOD_MS);
    expect((await other.name('햇빛')).status).toBe(200);
  });

  it('놓은 임시 닉네임은 되돌릴 닉네임으로 알려 주지 않고, 되돌리면서 놓은 닉네임은 바꾸기로만 다시 갖는다', async () => {
    const { account, at } = await setup();
    const me = await account('별빛');
    expect((await me.loadProfile()).nicknameState.previous).toBeNull();
    at(DAY);
    await me.name('햇빛');
    at(20 * DAY);
    await me.name('별빛');
    at(DAY + NICKNAME_PERIOD_MS);
    expect(await me.canUse('햇빛')).toBe(true); // 내가 묶은 것이라 아직 묶여 있어도
    const again = await me.name('햇빛');
    expect(again.json.profile.nicknameState).toMatchObject({
      changedAt: iso(START + DAY + NICKNAME_PERIOD_MS),
      previous: { name: '별빛' },
    });
  });

  it('기한이 지난 옛 닉네임은 되돌릴 수 있다고 알려 주지 않는다', async () => {
    const { account, at } = await setup();
    const me = await account('별빛');
    at(1);
    await me.name('햇빛');
    at(1 + NICKNAME_PERIOD_MS);
    expect((await me.loadProfile()).nicknameState.previous).toBeNull();
  });

  it('대소문자나 한글 조합만 다르면 같은 닉네임이다', async () => {
    const { account } = await setup();
    const me = await account('하늘.Run');
    const other = await account();
    for (const same of ['하늘.run', '하늘.RUN', '하늘.Run'.normalize('NFD')]) {
      expect(refusal(await other.name(same)), same).toEqual([409, 'nickname_taken']);
      expect([await me.canUse(same), await other.canUse(same)], same).toEqual([true, false]);
    }
    // 본인은 대소문자를 고칠 수 있고, 같은 닉네임이라 고치기 전 모양을 따로 묶지 않는다
    const { previous } = (await me.loadProfile()).nicknameState;
    const respelled = (await me.name('하늘.RUN')).json.profile;
    expect(respelled).toMatchObject({ name: '하늘.RUN', nicknameState: { previous } });
  });

  it('규칙에 안 맞으면 까닭을 그대로 보여 줄 말로 거절하고, 쓸 수 있는지도 아니라고 한다', async () => {
    const { account } = await setup();
    const me = await account();
    for (const name of [...RESERVED_NICKNAMES, '두 명', '01012345678', '눈', '도박']) {
      const res = await me.name(name);
      expect(refusal(res), name).toEqual([400, 'invalid_nickname']);
      expect(res.json.error.message, name).toBe(nicknameProblem(name));
      expect(await me.canUse(name), name).toBe(false);
    }
    expect((await me.loadProfile()).name).toBe(me.profile.name);
  });

  it('스무 명이 같은 닉네임을 동시에 고르면 꼭 한 명만 갖는다', async () => {
    const { account, db } = await setup();
    const people = await Promise.all(Array.from({ length: 20 }, () => account()));
    expect(new Set(people.map((p) => p.profile.name)).size).toBe(20);

    const results = await Promise.all(people.map((p, i) => p.name(i % 2 ? '하늘.Run' : '하늘.run')));
    const winners = people.filter((_, i) => results[i].status === 200);
    expect(winners).toHaveLength(1);
    for (const lost of results.filter((r) => r.status !== 200)) expect(refusal(lost)).toEqual([409, 'nickname_taken']);

    const owners = db.select().from(users).all().filter((u) => u.nickname?.toLowerCase() === '하늘.run');
    expect(owners.map((u) => u.id)).toEqual([winners[0].id]);
    // 진 사람은 임시 닉네임 그대로고 다시 고를 수 있다
    const loser = people.find((p) => p !== winners[0])!;
    expect(await loser.loadProfile()).toMatchObject({ name: loser.profile.name, nicknameState: { pick: 'first' } });
  });

  it('PUT /me/profile의 displayName도 같은 규칙으로 닉네임을 바꾼다', async () => {
    const { account } = await setup();
    await account('별빛');
    const me = await account();
    const rename = (displayName: string) => me.call('PUT', '/me/profile', { displayName });
    expect(refusal(await rename('운영자'))).toEqual([400, 'invalid_nickname']);
    expect(refusal(await rename('별빛'))).toEqual([409, 'nickname_taken']);
    expect((await rename('햇빛')).json.profile).toMatchObject({ name: '햇빛', nicknameState: { pick: null, changedAt: null } });
    expect((await rename('달빛')).status).toBe(200);
    expect(refusal(await rename('노을빛'))).toEqual([409, 'nickname_cooldown']);
  });
});

// 앱은 고르기 화면이 보여 주던 닉네임을 from으로 같이 보낸다
describe('고르기 화면에서 다시 온 요청', () => {
  const pickFrom = (me: Pick<Account, 'call'>, from: string) => (nickname: string) => me.call('PUT', '/me/nickname', { nickname, from });

  it('답이 끊겨 같은 닉네임을 다시 보내면 된 것이고, 바꾸기로 세지 않는다', async () => {
    const { account } = await setup();
    const me = await account();
    const pick = pickFrom(me, me.profile.name);
    expect((await pick('별빛')).status).toBe(200);
    const again = await pick('별빛');
    expect(again.status).toBe(200);
    expect(again.json.profile).toMatchObject({ name: '별빛', nicknameState: { pick: null, changedAt: null } });
  });

  it('이미 고른 뒤의 "그대로 쓰기"는 고른 닉네임을 건드리지 않는다', async () => {
    const { account } = await setup();
    const me = await account();
    const pick = pickFrom(me, me.profile.name);
    await pick('별빛');
    const kept = await pick(me.profile.name);
    expect(kept.status).toBe(200);
    expect(kept.json.profile).toMatchObject({ name: '별빛', nicknameState: { pick: null, changedAt: null } });
  });

  it.each(['별빛', null])('먼저 고른 것이 %s(null은 그대로 쓰기)여도 다른 닉네임으로 한 번은 바꾸기로 세지 않는다', async (first) => {
    const { account, at } = await setup();
    const me = await account();
    const pick = pickFrom(me, me.profile.name);
    const picked = first ?? me.profile.name;
    await pick(picked);
    const again = await pick('달빛');
    expect(again.status).toBe(200);
    expect(again.json.profile).toMatchObject({ name: '달빛', nicknameState: { pick: null, changedAt: null } });
    // 놓은 닉네임은 남이 못 가져간다
    expect((await (await account()).name(picked)).status).toBe(409);

    // 그다음부터는 from을 보내도 센다
    at(1);
    expect((await pick('햇빛')).json.profile.nicknameState.changedAt).toBe(iso(START + 1));
    expect(refusal(await pick('물결'))).toEqual([409, 'nickname_cooldown']);
  });

  it('한 번 바꾼 뒤나 30일을 기다리는 동안에는 from으로 피해 가지 못한다', async () => {
    const { account, at } = await setup();
    const me = await account('별빛');
    at(1);
    await me.name('햇빛');
    for (const from of ['별빛', '햇빛', me.profile.name]) {
      expect(refusal(await pickFrom(me, from)('달빛'))).toEqual([409, 'nickname_cooldown']);
    }
    // 되돌린 뒤에도
    await me.name('별빛');
    expect(refusal(await pickFrom(me, '햇빛')('달빛'))).toEqual([409, 'nickname_cooldown']);
  });

  it('남이 쓰는 닉네임과 규칙은 그대로 본다', async () => {
    const { account } = await setup();
    await account('달빛');
    const me = await account();
    const pick = pickFrom(me, me.profile.name);
    await pick('별빛');
    expect(refusal(await pick('달빛'))).toEqual([409, 'nickname_taken']);
    expect(refusal(await pick('운영자'))).toEqual([400, 'invalid_nickname']);
    expect((await me.loadProfile()).name).toBe('별빛');
  });
});

describe('새 기기에서 고른 닉네임', () => {
  /** 새 기기에서 닉네임을 고른 빈 계정을 두고, 로그인을 이은 전 계정으로 들어온다 */
  async function twoDevices() {
    const made = await setup();
    const old = await made.account('옛이름');
    expect((await old.call('POST', '/auth/link', { provider: 'dev', idToken: 'my-login' })).status).toBe(200);
    const left = await made.account('별빛');
    const release = async (token: string) => {
      const res = await old.call('POST', '/me/nickname/release', { token });
      expect(res.status).toBe(200);
      return res.json.released as boolean;
    };
    return { ...made, old, left, release };
  }

  it('두고 온 빈 계정에서 풀려 전 계정이 바로 쓴다', async () => {
    const { db, at, old, left, release } = await twoDevices();
    expect(await release(left.token)).toBe(true);
    const after = await left.loadProfile();
    expect(after.name).toMatch(TEMPORARY);
    expect(after.nicknameState).toEqual({ pick: 'first', changedAt: null, previous: null });
    expect(await release(left.token)).toBe(false);

    // 새로 보관하는 것은 없다
    expect(db.select().from(nicknameHolds).where(eq(nicknameHolds.nicknameKey, '별빛')).get()).toBeUndefined();
    at(1);
    const got = await old.name('별빛');
    expect(got.json.profile).toMatchObject({ name: '별빛', nicknameState: { changedAt: iso(START + 1) } });
  });

  it('전 계정이 30일을 기다리는 중이면 풀어도 바로 바꾸지는 못한다', async () => {
    const { at, old, left, release } = await twoDevices();
    at(1);
    await old.name('새이름');
    expect(await release(left.token)).toBe(true);
    expect(refusal(await old.name('별빛'))).toEqual([409, 'nickname_cooldown']);
  });

  // 로그인 답이 끊기면 앱은 그 계정에 그대로 남는다 — 로그인만으로 닉네임을 잃으면 안 된다
  it('로그인만으로는 풀지 않는다', async () => {
    const { app, left } = await twoDevices();
    const res = await app.request('/auth/signin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'dev', idToken: 'my-login' }),
    });
    expect(res.status).toBe(200);
    expect((await left.loadProfile()).name).toBe('별빛');
  });

  type Made = Awaited<ReturnType<typeof twoDevices>>;
  it.each<[string, (made: Made) => Promise<unknown>]>([
    ['직접 쓴 기록', ({ left }) => left.call('POST', '/adventures/generate', { rawText: '동네를 걸었다', moodTags: [], activityTags: [] })],
    ['이은 로그인', ({ left }) => left.call('POST', '/auth/link', { provider: 'dev', idToken: 'another-login' })],
    ['보낸 초대', ({ left }) => left.call('POST', '/invites')],
    ['친구', async ({ account, left }) => {
      const { json } = await (await account('친구')).call('POST', '/invites');
      return left.call('POST', `/invites/${json.code}/accept`);
    }],
    // 댓글 쓰기는 닫혔다 — 전에 남긴 것
    ['남긴 댓글', async ({ db, left }) => {
      const feed = await left.call('GET', '/feed');
      db.insert(comments).values({ id: 'c', postId: feed.json.posts[0].id, userId: left.profile.id, body: '좋아요', createdAt: iso(START) }).run();
      return feed;
    }],
  ])('두고 온 계정에 %s(이)가 있으면 풀지 않는다', async (_what, leave) => {
    const made = await twoDevices();
    const did = (await leave(made)) as { status: number };
    expect([200, 201]).toContain(did.status);
    expect(await made.release(made.left.token)).toBe(false);
    expect((await made.left.loadProfile()).name).toBe('별빛');
  });

  it('지금 쓰는 토큰만 받는다 — 고친 토큰, 자리를 넘긴 옛 토큰, 내 토큰이면 아무것도 바뀌지 않는다', async () => {
    const { old, left, release } = await twoDevices();
    expect(await release('not-a-token')).toBe(false);
    expect(await release(left.token.slice(0, -6) + 'AAAAAA')).toBe(false);
    expect(await release(old.token)).toBe(false);
    expect((await old.loadProfile()).name).toBe('옛이름');
    const renewed = await left.call('POST', '/auth/refresh');
    expect(await release(left.token)).toBe(false);
    expect(await release(renewed.json.token)).toBe(true);
  });
});

describe('닉네임 API 막기', () => {
  it('로그인하지 않으면 401', async () => {
    const { app } = await setup();
    expect((await app.request('/nicknames/별빛/available')).status).toBe(401);
    expect((await app.request('/me/nickname', { method: 'PUT', body: '{"nickname":"별빛"}' })).status).toBe(401);
  });

  it('쓸 수 있는지 보기와 바꾸기는 저마다 사람당 1분에 열 번', async () => {
    const { account } = await setup({ limited: true });
    const me = await account();
    const other = await account();
    const check = (who: typeof me) => who.call('GET', '/nicknames/test/available');

    for (let i = 0; i < 10; i++) expect((await check(me)).status).toBe(200);
    const stopped = await check(me);
    expect(refusal(stopped)).toEqual([429, 'rate_limited']);
    expect(stopped.json.error.message).toBe('잠시 뒤에 다시 해 주세요');

    // 거절된 것도 센다 — 거절 응답도 누가 쓰는지 알려 주는 셈이라
    for (let i = 0; i < 10; i++) expect((await me.name('운영자')).status).toBe(400);
    expect(refusal(await me.name('별빛'))).toEqual([429, 'rate_limited']);
    // 옛 길(PUT /me/profile)로 돌아가도 같은 횟수다
    expect(refusal(await me.call('PUT', '/me/profile', { displayName: '별빛' }))).toEqual([429, 'rate_limited']);

    expect((await check(other)).status).toBe(200);
    expect((await other.name('별빛')).status).toBe(200);
  });
});

describe('요청 로그', () => {
  it('확인하거나 고른 닉네임은 남지 않는다 — 운영처럼 /api 아래에 붙여도', async () => {
    const lines: string[] = [];
    const log = vi.spyOn(console, 'log').mockImplementation((...args) => void lines.push(args.join(' ')));
    try {
      const { app, account } = await setup({ quiet: false });
      const me = await account();
      const secret = 'Secret_1';
      expect(await me.canUse(secret)).toBe(true);
      const site = new Hono().mount('/api', app.fetch);
      const headers = { Authorization: `Bearer ${me.token}` };
      expect((await site.request(`/api/nicknames/${secret}/available`, { headers })).status).toBe(200);
      expect((await me.name(secret)).status).toBe(200);
      expect(lines.join('\n')).toContain('/me/nickname');
      expect(lines.join('\n')).not.toContain(secret);
    } finally {
      log.mockRestore();
    }
  });
});

describe('계정을 지우면', () => {
  it('지금·옛 닉네임을 30일 묶되 누구 것인지도 무슨 이름인지도 남기지 않는다', async () => {
    const { account, at, db } = await setup();
    const gone = await account('old.name');
    const next = await account();
    at(DAY);
    expect((await gone.name('New.Name')).status).toBe(200);
    at(11 * DAY);
    expect((await gone.call('DELETE', '/me')).status).toBe(200);

    const tables = db.all<{ name: string }>(`select name from sqlite_master where type = 'table'`);
    const everything = tables.map(({ name }) => JSON.stringify(db.all(`select * from "${name}"`))).join('\n').toLowerCase();
    expect(everything).toContain(next.id);
    for (const trace of [gone.id, 'old.name', 'new.name', gone.profile.name]) expect(everything).not.toContain(trace);
    const erased = db.select().from(nicknameHolds).all().filter((h) => h.until !== null);
    expect(erased.length).toBeGreaterThanOrEqual(2);
    for (const hold of erased) {
      expect(hold).toMatchObject({ userId: null, name: null, nicknameKey: expect.stringMatching(/^[0-9a-f]{64}$/) });
    }

    // 비교값은 서버 비밀값으로만 맞춰 볼 수 있다 — DB만으로는 흔한 이름을 넣어 봐도 모른다
    const withSecret = (secret: string) => canUseNickname(db, next.id, 'new.name', START + 11 * DAY, secret);
    expect([withSecret(SECRET), withSecret('another-secret')]).toEqual([false, true]);

    // 옛 닉네임은 바꾼 때부터, 마지막 닉네임은 지운 때부터 꼭 30일
    for (const [name, since] of [['OLD.name', DAY], ['new.name', 11 * DAY]] as const) {
      at(since + NICKNAME_PERIOD_MS - 1);
      expect(await next.canUse(name), name).toBe(false);
      expect(refusal(await next.name(name)), name).toEqual([409, 'nickname_taken']);
      at(since + NICKNAME_PERIOD_MS);
      expect(await next.canUse(name), name).toBe(true);
    }
    expect((await next.name('new.name')).status).toBe(200);
  });

  it('기한이 지난 비교값은 한 시간마다 도는 청소가 지우고, 운영·NPC 이름은 계속 묶어 둔다', async () => {
    const { account, db } = await setup();
    const gone = await account('별빛');
    await gone.call('DELETE', '/me');
    const holds = () => db.select().from(nicknameHolds).all();
    const reserved = holds().filter((h) => h.until === null);
    const erased = holds().length - reserved.length;
    expect(erased).toBeGreaterThan(0);

    const sweep = (ms: number) => sweepPlaza(db, '/nonexistent/plaza-photos', START + ms).nicknameHolds;
    expect(sweep(NICKNAME_PERIOD_MS - 1)).toBe(0);
    expect(sweep(NICKNAME_PERIOD_MS)).toBe(erased);
    expect(holds()).toEqual(reserved);
    expect(reserved.map((h) => h.name).sort()).toEqual([...RESERVED_NICKNAMES].sort());
  });
});

describe('다른 사람에게 보이는 이름', () => {
  it('번역에는 고른 닉네임만 부르고, 임시 닉네임이면 모험가라고 부른다', async () => {
    const { account, called } = await setup();
    const me = await account();
    await me.call('POST', '/adventures/generate', { rawText: '공원에서 걸었다' });
    await me.name('별빛');
    await me.call('POST', '/adventures/generate', { rawText: '책을 읽었다' });
    expect(called).toEqual(['모험가', '별빛']);
  });

  it('새 DB의 예시 글도 NPC 이름으로 보이고, 같은 닉네임은 DB도 막는다', async () => {
    const { db, account } = await setup();
    const me = await account('별빛');
    const { posts } = (await me.call('GET', '/feed')).json;
    expect(new Set(posts.map((p: Json) => p.author.name))).toEqual(new Set(['민지', '현우', '소희']));
    const copy = { ...db.select().from(users).where(eq(users.id, me.id)).get()!, id: 'copy' };
    expect(() => db.insert(users).values(copy).run()).toThrow(/UNIQUE.*nickname_key/);
  });

  it('이미 올린 카드·댓글·광장 글과 초대·친구 목록에 지금 닉네임만 보인다', async () => {
    const { account, db } = await setup();
    const me = await account();
    const other = await account('구경꾼');

    // 고르기 전(임시 닉네임)에 올려 둔다
    const { adventure } = (await me.call('POST', '/adventures/generate', { rawText: '공원에서 걸었다' })).json;
    const card = (await me.call('POST', `/adventures/${adventure.id}/share`)).json.post;
    db.insert(comments).values({ id: 'c', postId: card.id, userId: me.id, body: '오늘도 걸었어요', createdAt: iso(START) }).run();
    await me.call('PUT', '/plaza/me', { region: '서울 마포구' });
    const written = await me.call('POST', '/plaza/posts', {
      hobbyId: 'running',
      region: '서울 마포구',
      title: '금요 나이트런 같이 달려요',
      body: '6분대 페이스로 천천히 7km 달려요.',
      contact: 'https://open.kakao.com/o/example',
      photoIds: [],
      detail: { kind: 'meetup', startsAt: `${shiftIsoDate(todayIso(), 3)}T19:30`, online: false },
      adultConfirmed: false,
    });
    expect(written.status).toBe(201);

    type Place = [where: string, who: typeof me, method: string, url: string, nameOf: (json: Json) => string, body?: unknown];
    const reactions = `/feed/${card.id}/reactions`;
    const posted: Place[] = [
      ['공유 카드 (본인)', me, 'POST', `/adventures/${adventure.id}/share`, (r) => r.post.author.name],
      ['공유 카드 목록', other, 'GET', '/feed', (r) => r.posts[0].author.name],
      ['반응 남기기', other, 'POST', reactions, (r) => r.post.author.name, { type: 'blessing' }],
      ['반응 거두기', other, 'DELETE', `${reactions}/blessing`, (r) => r.post.author.name],
      ['댓글', other, 'GET', `/feed/${card.id}/comments`, (r) => r.comments[0].author.name],
      ['광장 글 목록', other, 'GET', '/plaza/feed', (r) => r.posts[0].author.name],
      ['광장 글 상세', other, 'GET', `/plaza/posts/${written.json.post.id}`, (r) => r.post.author.name],
      ['내 광장 글', me, 'GET', '/plaza/posts/mine', (r) => r.posts[0].author.name],
    ];
    const expectShown = async (places: Place[], name: string, before: string[]) => {
      for (const [where, who, method, url, nameOf, body] of places) {
        const res = await who.call(method, url, body);
        expect(res.status, where).toBe(200);
        expect(nameOf(res.json), where).toBe(name);
        for (const old of before) expect(JSON.stringify(res.json), where).not.toContain(old);
      }
    };
    await expectShown(posted, me.profile.name, []);

    expect((await me.name('지난이름')).status).toBe(200);
    const { code } = (await me.call('POST', '/invites')).json;
    expect((await me.name('새이름')).status).toBe(200);
    const invited: Place[] = [
      ['초대 미리보기', other, 'GET', `/invites/${code}`, (r) => r.inviterName],
      ['초대 받기', other, 'POST', `/invites/${code}/accept`, (r) => r.inviterName],
      ['친구 목록', other, 'GET', '/friends', (r) => r.friends[0].name],
    ];
    await expectShown([...posted, ...invited], '새이름', [me.profile.name, '지난이름']);
    // 카드 줄에도 옛 닉네임이 남지 않는다 (앞 버전이 읽는 칸)
    expect(db.all(`select distinct author_name as name from feed_posts where adventure_id = '${adventure.id}'`)).toEqual([{ name: '새이름' }]);
  });
});
