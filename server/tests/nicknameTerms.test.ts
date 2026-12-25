import type Database from 'better-sqlite3';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';

import { deleteAccountById } from '../src/accounts/deleteRequest.js';
import { type AppDeps, createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { seedDemoFeed } from '../src/db/seed.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { ensureNicknames } from '../src/social/nicknames.js';
import { TERMS_START } from './helpers/terms.js';

/**
 * 닉네임은 바뀐 약관의 시행일(packages/shared/src/newTerms.ts)에 켜진다. 시계를 고정해 앞·순간·뒤, 미루기, 다시 켜기를 본다.
 * 시행 전에는 닉네임을 만들지도 저장하지도 보여 주지도 막지도 않고, 켜는 일은 시행 뒤 첫 요청이 한다.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
type Sqlite = InstanceType<typeof Database>;

const SECRET = 'nickname-terms-secret';
const HOUR = 3_600_000;
const TEMPORARY = /^모험가\d{6}$/;
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-nickname-terms-'));
afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }));
let files = 0;

/** 파일 DB 위의 서버. boot는 서버를 다시 켜는 것 — 같은 파일을 새로 열고 설정을 바꿀 수 있다 */
async function server(now: number, over: Partial<AppDeps> = {}) {
  const file = path.join(TMP, `terms-${files++}.sqlite`);
  const clock = { now };
  /** 번역에 부른 이름 */
  const called: string[] = [];
  const boot = async (settings: Partial<AppDeps> = {}) => {
    const { db, sqlite } = createDb(`file:${file}`);
    runMigrations(db);
    await ensureCatalog(db);
    await seedDemoFeed(db);
    const provider = new MockAdventureProvider();
    const generate = provider.generate.bind(provider);
    provider.generate = (input) => {
      called.push(input.profile.displayName);
      return generate(input);
    };
    return { db, sqlite, app: createApp({ db, jwtSecret: SECRET, corsOrigin: '*', provider, quiet: true, rateLimits: false, features: { social: true }, clock: () => clock.now, ...over, ...settings }) };
  };
  let running = await boot();
  const call = async (token: string | null, method: string, url: string, body?: unknown) => {
    const res = await running.app.request(url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json().catch(() => null)) as Json, retryAfter: res.headers.get('Retry-After') };
  };
  /** name을 주면 앞 버전 길로 이름을 정한다 (시행 전) */
  const signUp = async (name?: string) => {
    const { status, body } = await call(null, 'POST', '/auth/anonymous', { ageBand: 'adult' });
    expect(status).toBe(201);
    const who = {
      id: body.profile.id as string,
      token: body.token as string,
      profile: body.profile as Json,
      call: (method: string, url: string, send?: unknown) => call(body.token, method, url, send),
      me: async () => (await call(body.token, 'GET', '/me')).body.profile as Json,
    };
    if (name) expect((await who.call('PUT', '/me/profile', { displayName: name })).status).toBe(200);
    return who;
  };
  const all = <T = Record<string, unknown>>(sql: string) => running.sqlite.prepare(sql).all() as T[];
  return {
    clock,
    called,
    signUp,
    call,
    all,
    get sqlite(): Sqlite {
      return running.sqlite;
    },
    get db() {
      return running.db;
    },
    /** 나이를 고른다 — 시행 뒤 친구 길은 나이 다음에 닉네임을 묻는다 */
    adult: (who: { id: string }) => running.sqlite.prepare("update users set age_band = 'adult' where id = ?").run(who.id),
    restart: async (settings: Partial<AppDeps> = {}) => {
      running.sqlite.close();
      running = await boot(settings);
    },
    /** 닉네임이 새로 적는 것 모두 — 시행 전에는 비어 있어야 한다 */
    collected: () => ({
      users: all('select nickname, nickname_key, nickname_changed_at, nickname_pick, nickname_repick from users').filter((row) => Object.values(row).some((v) => v !== null)),
      holds: all('select * from nickname_holds'),
    }),
    nameOf: (who: { id: string }) => running.sqlite.prepare('select nickname, nickname_pick as pick, display_name as displayName from users where id = ?').get(who.id) as Json,
  };
}
type Server = Awaited<ReturnType<typeof server>>;
type Who = Awaited<ReturnType<Server['signUp']>>;

const NOTHING = { users: [], holds: [] };
const NICKNAME_ROUTES: [method: string, url: string, body?: unknown][] = [
  ['GET', `/nicknames/${encodeURIComponent('별빛')}/available`],
  ['PUT', '/me/nickname', { nickname: '별빛' }],
  ['POST', '/me/nickname/release', { token: 'x' }],
];

/** 기록을 남겨 카드로 올리고, 거기 댓글이 있던 것으로 한다(댓글 쓰기는 닫혔다). 다른 사람이 그 이름들을 어떻게 보나 */
async function publish(s: Server, who: Who) {
  const { adventure } = (await who.call('POST', '/adventures/generate', { rawText: '공원에서 걸었다' })).body;
  const card = (await who.call('POST', `/adventures/${adventure.id}/share`)).body.post;
  s.sqlite.prepare("insert into comments (id, post_id, user_id, body, created_at) values (?, ?, ?, '오늘도 걸었어요', '2026-12-25')").run(`c-${card.id}`, card.id, who.id);
  const { code } = (await who.call('POST', '/invites')).body;
  return async (viewer: Who) => ({
    card: (await viewer.call('GET', '/feed')).body.posts.find((p: Json) => p.id === card.id).author.name,
    comment: (await viewer.call('GET', `/feed/${card.id}/comments`)).body.comments[0].author.name,
    invite: (await viewer.call('GET', `/invites/${code}`)).body.inviterName,
  });
}

describe('시행 1ms 전까지 — 예전과 똑같다', () => {
  it('이름은 지금까지의 이름이고, 새로 받거나 적거나 알리거나 막는 것이 없다', async () => {
    const s = await server(TERMS_START - 1);
    const [me, twin, viewer] = [await s.signUp('🌙 하늘'), await s.signUp('🌙 하늘'), await s.signUp()];
    expect(viewer.profile.name).toBe('모험가');
    for (const who of [me, twin]) {
      expect((await who.me()).name).toBe('🌙 하늘');
      expect(await who.me()).not.toHaveProperty('nicknameState');
    }
    const seen = await publish(s, me);
    expect(await seen(viewer)).toEqual({ card: '🌙 하늘', comment: '🌙 하늘', invite: '🌙 하늘' });
    // 이름을 고르지 않은 사람도 친구가 된다
    const { code } = (await me.call('POST', '/invites')).body;
    expect((await viewer.call('POST', `/invites/${code}/accept`)).status).toBe(200);
    expect((await viewer.call('GET', '/friends')).body.friends[0].name).toBe('🌙 하늘');
    // 이름은 몇 번이든 바꾸고, 이미 올린 카드의 이름은 올린 때 그대로다
    for (const displayName of ['도박왕', '바뀐 이름']) expect((await me.call('PUT', '/me/profile', { displayName })).status).toBe(200);
    expect(await seen(viewer)).toEqual({ card: '🌙 하늘', comment: '바뀐 이름', invite: '바뀐 이름' });
    expect(s.called).toEqual(['🌙 하늘']);
    expect(s.collected()).toEqual(NOTHING);
  });

  it('계정 응답 어디에도 닉네임 칸이 없다', async () => {
    const s = await server(TERMS_START - 1);
    const joined = await s.call(null, 'POST', '/auth/anonymous', { ageBand: 'adult' });
    const answers = [
      joined,
      await s.call(joined.body.token, 'GET', '/me'),
      await s.call(joined.body.token, 'PUT', '/me/profile', { displayName: '별빛' }),
    ];
    for (const { body } of answers) {
      expect(body.user.id).toBe(body.profile.id);
      expect(JSON.stringify(body)).not.toMatch(/nickname/i);
    }
  });

  it('닉네임 길은 없는 길과 같은 답이다 — 로그인했든 안 했든', async () => {
    const s = await server(TERMS_START - 1);
    const me = await s.signUp();
    for (const [method, url, body] of NICKNAME_ROUTES) {
      // 같은 자리의 없는 길 (/me 아래는 로그인부터 묻는다)
      const missing = url.replace('nickname', 'no-such-path');
      for (const call of [me.call, (...args: Parameters<Who['call']>) => s.call(null, ...args)]) {
        expect(await call(method, url, body), url).toEqual(await call(method, missing, body));
      }
      expect((await me.call(method, url, body)).status, url).toBe(404);
    }
    expect(s.collected()).toEqual(NOTHING);
  });

  it('계정을 지워도 이름을 묶지 않는다 — 앱에서도 메일 요청으로도', async () => {
    const s = await server(TERMS_START - 1);
    const [a, b] = [await s.signUp('별빛'), await s.signUp('달빛')];
    expect((await a.call('DELETE', '/me')).status).toBe(200);
    expect(deleteAccountById(s.db, b.id, { photos: TMP, avatars: TMP }, null)).toBe(true);
    expect(s.collected()).toEqual(NOTHING);
  });

  it('서버를 다시 켜도 만들지 않는다', async () => {
    const s = await server(TERMS_START - 1);
    await s.signUp('별빛');
    await s.restart();
    await s.call(null, 'GET', '/features');
    expect(s.collected()).toEqual(NOTHING);
  });
});

describe('시행되는 순간 — 서버를 다시 켜지 않아도 첫 요청이 켠다', () => {
  it('겹친 사람은 모두 새로 고르고, 혼자 쓰던 이름은 그대로다. 보이는 이름이 한꺼번에 닉네임이 된다', async () => {
    const s = await server(TERMS_START - 1);
    const [sky, twin, alone, viewer] = [await s.signUp('하늘'), await s.signUp('하늘'), await s.signUp('별빛'), await s.signUp()];
    const [seenSky, seenAlone] = [await publish(s, sky), await publish(s, alone)];
    for (const who of [sky, twin, alone, viewer]) s.adult(who);
    expect(await seenSky(alone)).toEqual({ card: '하늘', comment: '하늘', invite: '하늘' });
    expect(s.collected()).toEqual(NOTHING);

    s.clock.now = TERMS_START;
    // 로그인하지 않은 아무 요청이나
    expect((await s.call(null, 'GET', '/features')).body.newTerms.inForce).toBe(true);
    expect(s.all('select 1 from users where nickname is null')).toEqual([]);
    for (const who of [sky, twin, viewer]) {
      expect(await who.me()).toMatchObject({ name: expect.stringMatching(TEMPORARY), nicknameState: { pick: 'moved', changedAt: null, previous: null } });
    }
    expect(await alone.me()).toMatchObject({ name: '별빛', nicknameState: { pick: null } });

    const { name } = await sky.me();
    expect(await seenSky(alone)).toEqual({ card: name, comment: name, invite: name });
    // 이름이 그대로인 사람은 고를 것 없이 친구 길을 쓰고, 바뀐 사람은 닉네임부터 고른다
    expect((await alone.call('GET', '/friends')).status).toBe(200);
    for (const [method, url] of [['GET', '/friends'], ['POST', '/invites']]) {
      expect(await twin.call(method, url)).toMatchObject({ status: 409, body: { error: { code: 'nickname_required' } } });
    }
    expect((await twin.call('PUT', '/me/nickname', { nickname: '별빛' })).body.error.code).toBe('nickname_taken');
    expect((await twin.call('PUT', '/me/nickname', { nickname: '하늘' })).status).toBe(200);
    expect((await sky.call('PUT', '/me/nickname', { nickname: '하늘' })).body.error.code).toBe('nickname_taken');
    expect(await seenAlone(twin)).toEqual({ card: '별빛', comment: '별빛', invite: '별빛' });
  });

  it('나이를 고르지 않은 사람에게는 나이부터 묻는다', async () => {
    const s = await server(TERMS_START - 1);
    const me = await s.signUp();
    s.clock.now = TERMS_START;
    expect((await me.call('GET', '/friends')).body.error.code).toBe('age_required');
    expect((await me.call('PUT', '/me/age', { ageBand: 'adult' })).status).toBe(200);
    expect((await me.call('GET', '/friends')).body.error.code).toBe('nickname_required');
    // 만 14세 미만은 보호자가 먼저다. 닉네임도 고르지 못한다
    const kid = await s.signUp();
    s.sqlite.prepare("update users set age_band = 'under14' where id = ?").run(kid.id);
    for (const [method, url, body] of [['GET', '/friends'], ['PUT', '/me/nickname', { nickname: '별빛' }]] as const) {
      expect((await kid.call(method, url, body)).body.error.code, url).toBe('guardian_required');
    }
  });

  it('첫 요청이 가입이어도, 새 계정은 첫 닉네임을 고르는 사람이고 있던 사람은 옮긴 사람이다', async () => {
    const s = await server(TERMS_START - 1);
    const old = await s.signUp();
    s.clock.now = TERMS_START;
    const fresh = await s.signUp();
    expect(fresh.profile).toMatchObject({ name: expect.stringMatching(TEMPORARY), nicknameState: { pick: 'first' } });
    expect(await old.me()).toMatchObject({ nicknameState: { pick: 'moved' } });
  });

  it('첫 요청이 계정 지우기면 그 닉네임도 비교값으로만 묶는다 — 메일 요청으로 지워도', async () => {
    const s = await server(TERMS_START - 1);
    const [a, b, next] = [await s.signUp('별빛'), await s.signUp('달빛'), await s.signUp()];
    s.clock.now = TERMS_START;
    expect((await a.call('DELETE', '/me')).status).toBe(200);
    expect(deleteAccountById(s.db, b.id, { photos: TMP, avatars: TMP }, { now: s.clock.now, secret: SECRET })).toBe(true);
    const until = new Date(TERMS_START + 30 * 24 * HOUR).toISOString();
    expect(s.all('select * from nickname_holds where until is not null')).toEqual(
      [1, 2].map(() => ({ nickname_key: expect.stringMatching(/^[0-9a-f]{64}$/), name: null, user_id: null, until })),
    );
    for (const nickname of ['별빛', '달빛']) {
      expect((await next.call('PUT', '/me/nickname', { nickname })).body.error.code, nickname).toBe('nickname_taken');
    }
  });

  it('두 서버가 같은 DB에서 동시에 첫 요청을 받아도 한 번만 옮긴다', async () => {
    const s = await server(TERMS_START - 1);
    const people = [await s.signUp('하늘'), await s.signUp('하늘'), await s.signUp('별빛')];
    const other = createDb(`file:${(s.sqlite as Json).name}`);
    const twin = createApp({ db: other.db, jwtSecret: SECRET, corsOrigin: '*', provider: new MockAdventureProvider(), quiet: true, rateLimits: false, clock: () => s.clock.now });
    s.clock.now = TERMS_START;
    const [mine, theirs] = await Promise.all([
      people[0].me(),
      (async () => ((await (await twin.request('/me', { headers: { Authorization: `Bearer ${people[0].token}` } })).json()) as Json).profile)(),
    ]);
    expect(mine.name).toMatch(TEMPORARY);
    expect(theirs).toEqual(mine);
    expect(s.nameOf(people[2])).toMatchObject({ nickname: '별빛', pick: null });
    other.sqlite.close();
  });
});

describe('다시 켜기와 되돌리기', () => {
  it('시행 뒤에 다시 켜면 아무것도 바뀌지 않고, 앞 버전으로 되돌린 사이 생긴 사람만 이어서 받는다', async () => {
    const s = await server(TERMS_START - 1);
    const [sky, twin] = [await s.signUp('하늘'), await s.signUp('하늘')];
    s.clock.now = TERMS_START;
    expect((await sky.call('PUT', '/me/nickname', { nickname: '새벽길' })).status).toBe(200);
    const users = () => s.all('select * from users order by rowid');
    const before = users();
    await s.restart();
    await s.call(null, 'GET', '/features');
    expect(users()).toEqual(before);

    // 앞 버전은 닉네임 칸을 모르고 만든다. 겹쳐서 비워 둔 이름은 뒤늦게 온 사람도 못 가져간다
    const insert = s.sqlite.prepare(`insert into users (id, display_name, created_at, updated_at) values (?, ?, '2027-01-03', '2027-01-03')`);
    for (const [id, name] of [['late-1', '하늘'], ['late-2', '새벽길'], ['late-3', '바람개비']]) insert.run(id, name);
    await s.restart();
    await s.call(null, 'GET', '/features');
    expect(users().slice(0, before.length)).toEqual(before);
    for (const id of ['late-1', 'late-2']) expect(s.nameOf({ id })).toMatchObject({ nickname: expect.stringMatching(TEMPORARY), pick: 'moved' });
    expect(s.nameOf({ id: 'late-3' })).toMatchObject({ nickname: '바람개비', pick: null });
    expect(await twin.me()).toMatchObject({ nicknameState: { pick: 'moved' } });
  });

  it('못 채우면(막힌 DB) 요청은 계속되고, 10초 뒤에 다시 한다', async () => {
    const s = await server(TERMS_START - 1);
    const me = await s.signUp('별빛');
    s.adult(me);
    s.sqlite.exec("create trigger stuck before update of nickname on users begin select raise(abort, 'stuck'); end");
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      s.clock.now = TERMS_START;
      expect(await me.me()).toMatchObject({ name: '모험가' });
      expect(await me.me()).not.toHaveProperty('nicknameState');
      expect((await me.call('POST', '/adventures/generate', { rawText: '공원에서 걸었다' })).status).toBe(201);
      expect((await me.call('GET', '/friends')).body.error.code).toBe('nickname_required');
      expect(errors).toHaveBeenCalledTimes(1);
      expect(String(errors.mock.calls[0])).not.toContain('별빛');
      s.sqlite.exec('drop trigger stuck');
      s.clock.now = TERMS_START + 9_999;
      expect((await me.me()).name).toBe('모험가');
      s.clock.now = TERMS_START + 10_000;
      expect(await me.me()).toMatchObject({ name: '별빛', nicknameState: { pick: null } });
      expect(errors).toHaveBeenCalledTimes(1);
    } finally {
      errors.mockRestore();
    }
  });
});

describe('닉네임을 다 채우기 전에 고르면', () => {
  /** 채우기가 한 번 실패한 서버. 막은 것은 바로 풀지만 다시 채우는 것은 10초 뒤다 */
  async function halfway() {
    const s = await server(TERMS_START - 1);
    const [plain, sole] = [await s.signUp(), await s.signUp('별빛')];
    s.sqlite.exec("create trigger stuck before insert on nickname_holds begin select raise(abort, 'stuck'); end");
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    s.clock.now = TERMS_START;
    await s.call(null, 'GET', '/features');
    expect(errors).toHaveBeenCalledTimes(1);
    errors.mockRestore();
    s.sqlite.exec('drop trigger stuck');
    return { s, plain, sole, saved: () => ['users', 'nickname_holds', 'feed_posts'].map((table) => s.all(`select * from ${table} order by rowid`)) };
  }
  const NOT_READY = { status: 503, retryAfter: '10', body: { error: { code: 'nickname_not_ready', message: '닉네임을 준비하고 있어요. 잠시 뒤에 다시 해 주세요' } } };

  it('503으로 다시 하라고 하고 아무것도 바꾸지 않는다 — 채워지면 같은 요청이 첫 고르기로 된다', async () => {
    const { s, plain, saved } = await halfway();
    const before = saved();
    s.clock.now = TERMS_START + 9_999;
    expect(await plain.call('PUT', '/me/nickname', { nickname: '새벽길' })).toEqual(NOT_READY);
    expect(await plain.call('PUT', '/me/profile', { displayName: '새벽길', avatarKey: 'moon' })).toEqual(NOT_READY);
    // 규칙에 안 맞는 닉네임은 그대로 그 까닭을 듣는다
    expect((await plain.call('PUT', '/me/nickname', { nickname: '운영자' })).body.error.code).toBe('invalid_nickname');
    expect(saved()).toEqual(before);

    s.clock.now = TERMS_START + 10_000;
    const picked = await plain.call('PUT', '/me/nickname', { nickname: '새벽길' });
    expect(picked).toMatchObject({ status: 200, body: { profile: { name: '새벽길', nicknameState: { pick: null, changedAt: null, previous: null } } } });
    // 첫 바꾸기는 바로 되고, 그때부터 30일을 센다
    const at = new Date(s.clock.now).toISOString();
    expect(await plain.call('PUT', '/me/nickname', { nickname: '저녁길' })).toMatchObject({ status: 200, body: { profile: { nicknameState: { changedAt: at } } } });
    expect((await plain.call('PUT', '/me/nickname', { nickname: '아침길' })).body.error.code).toBe('nickname_cooldown');
  });

  it('새로 온 사람이 아직 못 옮긴 이름을 먼저 가져가지 못한다', async () => {
    const { s, sole } = await halfway();
    const fresh = await s.signUp();
    expect(fresh.profile.nicknameState).toMatchObject({ pick: 'first' });
    expect(await fresh.call('PUT', '/me/nickname', { nickname: '별빛' })).toEqual(NOT_READY);
    s.clock.now = TERMS_START + 10_000;
    expect((await fresh.call('PUT', '/me/nickname', { nickname: '별빛' })).body.error.code).toBe('nickname_taken');
    expect(await sole.me()).toMatchObject({ name: '별빛', nicknameState: { pick: null, changedAt: null } });
    expect((await fresh.call('PUT', '/me/nickname', { nickname: '달빛' })).body.profile.nicknameState).toMatchObject({ pick: null, changedAt: null });
  });
});

describe('채움 로그', () => {
  const fills = (log: { mock: { calls: unknown[][] } }) => log.mock.calls.map(String).filter((line) => line.includes('닉네임'));

  it('옮긴 사람이 있으면 한 줄이고, 다른 서버가 먼저 옮겨 0명이면 찍지 않는다', async () => {
    const s = await server(TERMS_START - 1, { quiet: false });
    await s.signUp('하늘');
    await s.signUp('하늘');
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      s.clock.now = TERMS_START;
      await s.call(null, 'GET', '/features');
      await s.call(null, 'GET', '/features');
      // 예시 글의 NPC 셋도 센다
      expect(fills(log)).toEqual(['[db] 닉네임 채움 — 사용자 5 (겹친 사람 2, 임시 닉네임 2)']);

      // 빈 사람이 있는 것을 보고 잠그려는 사이 다른 서버가 먼저 옮긴다
      s.sqlite.prepare("insert into users (id, display_name, created_at, updated_at) values ('late', '바람개비', '2027-01-03', '2027-01-03')").run();
      const other = createDb(`file:${(s.sqlite as Json).name}`);
      const transaction = s.db.transaction.bind(s.db);
      const spy = vi.spyOn(s.db, 'transaction').mockImplementationOnce(((...args: Parameters<typeof transaction>) => {
        expect(ensureNicknames(other.db, SECRET, s.clock.now)).toMatchObject({ users: 1 });
        return transaction(...args);
      }) as typeof transaction);
      await s.call(null, 'GET', '/features');
      expect(spy).toHaveBeenCalledTimes(1);
      expect(s.nameOf({ id: 'late' })).toMatchObject({ nickname: '바람개비', pick: null });
      expect(fills(log)).toHaveLength(1);
      other.sqlite.close();
    } finally {
      log.mockRestore();
    }
  });
});

describe('시행일 미루기 (NEW_TERMS_POSTPONED_TO)', () => {
  const LATER = Date.parse('2027-02-01T00:00:00+09:00');

  it('미루면 그날 0시까지 없고, 그 순간 켜진다', async () => {
    const s = await server(TERMS_START, { newTermsPostponedTo: '2027-02-01' });
    const me = await s.signUp('별빛');
    s.clock.now = LATER - 1;
    expect(await me.me()).not.toHaveProperty('nicknameState');
    expect((await me.call('PUT', '/me/nickname', { nickname: '달빛' })).status).toBe(404);
    expect(s.collected()).toEqual(NOTHING);
    s.clock.now = LATER;
    expect(await me.me()).toMatchObject({ name: '별빛', nicknameState: { pick: null } });
  });

  it('켜진 뒤에 미루면 앞 동작으로 돌아가고, 다시 켜지면 고른 닉네임이 그대로 있다', async () => {
    const s = await server(TERMS_START - 1);
    const [sky, twin] = [await s.signUp('하늘'), await s.signUp('하늘')];
    const seen = await publish(s, sky);
    s.clock.now = TERMS_START;
    expect((await sky.call('PUT', '/me/nickname', { nickname: '새벽길' })).status).toBe(200);
    const temporary = (await twin.me()).name;

    await s.restart({ newTermsPostponedTo: '2027-02-01' });
    const kept = s.collected();
    // 고른 사람은 고른 이름으로, 고르지 않은 사람은 원래 이름으로
    expect([(await sky.me()).name, (await twin.me()).name]).toEqual(['새벽길', '하늘']);
    expect(await sky.me()).not.toHaveProperty('nicknameState');
    expect(await seen(twin)).toEqual({ card: '새벽길', comment: '새벽길', invite: '새벽길' });
    expect((await twin.call('GET', '/friends')).status).toBe(200);
    expect((await twin.call('PUT', '/me/nickname', { nickname: '달빛' })).status).toBe(404);
    const late = await s.signUp('새벽길');
    expect(s.collected()).toEqual(kept);

    await s.restart();
    expect([(await sky.me()).name, (await twin.me()).name]).toEqual(['새벽길', temporary]);
    expect(await late.me()).toMatchObject({ name: expect.stringMatching(TEMPORARY), nicknameState: { pick: 'moved' } });
  });

  it('미룬 동안 지운 계정은 새로 묶지 않고, 묶여 있던 옛 닉네임 글자도 함께 지운다', async () => {
    const s = await server(TERMS_START);
    const me = await s.signUp();
    for (const nickname of ['옛닉네임', '새닉네임']) expect((await me.call('PUT', '/me/nickname', { nickname })).status).toBe(200);
    expect(s.all("select name from nickname_holds where user_id is not null and name is not null")).toEqual([{ name: '옛닉네임' }]);
    await s.restart({ newTermsPostponedTo: '2027-02-01' });
    expect((await me.call('DELETE', '/me')).status).toBe(200);
    expect(s.all('select * from nickname_holds where until is not null')).toEqual([]);
    expect(JSON.stringify(s.all('select * from users'))).not.toContain('닉네임');
  });
});
