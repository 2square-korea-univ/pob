import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

import * as age from '../../packages/shared/src/age.js';
import type { AgeBand, FriendContext } from '../../packages/shared/src/age.js';
import { type PlazaPostDraft, shiftIsoDate, todayIso } from '../../packages/shared/src/index.js';
import { createIdentityVerifier } from '../src/accounts/identity.js';
import { type AppDeps, createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { comments, plazaAds, plazaPhotos, users } from '../src/db/schema.js';
import { seedDemoFeed } from '../src/db/seed.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { ageDenial, type AgeDenial } from '../src/middleware/ageGate.js';
import { createSite } from '../src/web.js';
import { afterTerms, TERMS_START } from './helpers/terms.js';

/**
 * 나이 구간 규칙과 서버 게이트 (파티 기획 6.4·6.5). 기대값은 코드가 아니라 구현 계약에서 옮겨 적었다.
 * 인메모리 SQLite + mock 프로바이더, 과금·바깥 호출 없음. 해외 AI 길은 ageAi.test.ts.
 */

type Band = AgeBand | null;
/** 응답 본문 — 칸 모양을 모르는 채 읽는다 */
interface Json {
  [key: string]: Json;
}

const BANDS: readonly Band[] = [null, 'under14', 'teen', 'adult'];
const CONTEXTS: readonly FriendContext[] = ['search', 'party', 'guild'];
const TODAY = todayIso();
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADMIN_TOKEN = 'test-admin-token-0123456789abcdef';
const PHOTO = fs.readFileSync(path.join(HERE, 'fixtures/plaza-48x32.jpg')).toString('base64');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-age-'));
afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }));

// ── 1. 공용 규칙 ──────────────────────────────────────────────

describe('나이 규칙 (packages/shared/src/age.ts)', () => {
  it('구간은 셋이고 그 밖의 값은 구간이 아니다', () => {
    expect(age.AGE_BANDS).toEqual(['under14', 'teen', 'adult']);
    for (const band of age.AGE_BANDS) expect(age.isAgeBand(band), band).toBe(true);
    for (const value of [null, undefined, '', 'Teen', 'under 14', 'toString', 14, ['teen'], {}]) {
      expect(age.isAgeBand(value), String(value)).toBe(false);
    }
    // 아이가 동의한 뒤 파티를 못 쓰게 하던 옛 규칙은 없앴다
    expect(Object.keys(age)).not.toContain('canUseSocial');
  });

  it.each<[string, (band: Band) => boolean, [boolean, boolean, boolean, boolean]]>([
    // 차례: 고르기 전(null), under14, teen, adult
    ['needsGuardianConsent', age.needsGuardianConsent, [false, true, false, false]],
    ['canJoinSocial', age.canJoinSocial, [false, true, true, true]],
    ['searchableByDefault', age.searchableByDefault, [false, false, false, true]],
    ['canHostOffline', age.canHostOffline, [false, false, false, true]],
    ['canReadPlaza', age.canReadPlaza, [true, false, true, true]],
    ['canWritePlaza', age.canWritePlaza, [false, false, true, true]],
    ['canOfferLesson', age.canOfferLesson, [false, false, false, true]],
    ['canUseOverseasAi', age.canUseOverseasAi, [true, false, true, true]],
    ['showsPlazaPost 과외', (band) => age.showsPlazaPost(band, 'lesson'), [true, false, false, true]],
    ['showsPlazaPost 모임', (band) => age.showsPlazaPost(band, 'meetup'), [true, false, true, true]],
  ])('%s', (_name, rule, expected) => {
    expect(BANDS.map(rule)).toEqual(expected);
  });

  it.each<[Band, [boolean, boolean, boolean]]>([
    // 차례: under14, teen, adult로 바꾸기
    [null, [true, true, true]],
    ['under14', [true, true, true]],
    ['teen', [false, true, true]],
    ['adult', [false, false, true]],
  ])('canSetAge: %s에서는 같은 값이거나 위로만', (current, expected) => {
    expect(age.AGE_BANDS.map((next) => age.canSetAge(current, next))).toEqual(expected);
  });

  const pairs = BANDS.flatMap((a) => BANDS.map((b) => [a, b] as const));

  it.each<[FriendContext, string[]]>([
    ['search', ['teen-teen', 'adult-adult']],
    ['guild', ['teen-teen', 'adult-adult']],
    ['party', ['teen-teen', 'teen-adult', 'adult-teen', 'adult-adult']],
  ])('canFriendRequest(%s): 열여섯 짝 중 이것만 된다', (context, allowed) => {
    expect(pairs.filter(([a, b]) => age.canFriendRequest(a, b, context)).map(([a, b]) => `${a}-${b}`)).toEqual(allowed);
  });

  it('친구 신청은 어느 쪽이 먼저 보내도 같다', () => {
    for (const context of CONTEXTS) {
      for (const [a, b] of pairs) {
        expect(age.canFriendRequest(a, b, context), `${context} ${a}-${b}`).toBe(age.canFriendRequest(b, a, context));
      }
    }
  });

  it.each<[string, boolean | undefined, string[]]>([
    ['고르지 않았으면 성인끼리만', undefined, ['adult-adult']],
    ['켜 두어도 같은 구간끼리만', true, ['teen-teen', 'adult-adult']],
    ['끄면 아무에게도 나오지 않는다', false, []],
  ])('searchableBy: %s', (_name, searchable, allowed) => {
    const found = pairs.filter(([viewer, target]) => age.searchableBy(viewer, target, searchable));
    expect(found.map(([viewer, target]) => `${viewer}-${target}`)).toEqual(allowed);
  });
});

// ── 2. 게이트 표 ──────────────────────────────────────────────

describe('서버 게이트 (ageDenial)', () => {
  const ask = (route: string, band: Band, consented = false) => {
    const [method, url] = route.split(' ');
    return ageDenial({ method, path: url, band, asking: true, consented });
  };
  const table = (routes: string[], band: Band, consented: boolean, expected: AgeDenial | null) => {
    expect(routes.map((r) => `${r} → ${ask(r, band, consented)}`)).toEqual(routes.map((r) => `${r} → ${expected}`));
  };

  const ALWAYS = [
    'PUT /me/age',
    'POST /auth/link',
    'DELETE /me',
    'DELETE /entries/e1',
    'DELETE /adventures/a1/share',
    'DELETE /me/plans/p1',
    'DELETE /me/avatar',
    'DELETE /friends/u1',
    'DELETE /parties/p1',
    'DELETE /feed/f1/reactions/cheer',
    'DELETE /plaza/blocks/b1',
  ];
  const READ = ['/me', '/entries', '/entries/e1', '/adventures', '/adventures/a1', '/adventures/a1/wait', '/me/plans', '/me/avatar', '/character', '/inventory', '/world'].map((p) => `GET ${p}`);
  const RECORD = [
    'POST /entries',
    'POST /adventures/generate',
    'POST /adventures/a1/save',
    'POST /me/plans',
    'PATCH /me/plans/p1',
    'POST /me/plans/p1/check',
    'POST /me/avatar/selfie',
    'PUT /me/avatar/picks',
    'PUT /me/profile',
  ];
  const SOCIAL = [
    'GET /friends',
    'POST /friends/requests',
    'POST /invites',
    'GET /invites/ABCDEF',
    'POST /invites/ABCDEF/accept',
    'GET /party',
    'POST /parties',
    'GET /parties/p1',
    'GET /social/search',
  ];
  const PLAZA_READ = ['GET /plaza/me', 'GET /plaza/feed', 'GET /plaza/posts/mine', 'GET /plaza/posts/p1', 'GET /plaza/blocks', 'GET /feed', 'GET /feed/f1/comments'];
  const PLAZA_LIGHT = [
    'PUT /plaza/me',
    'POST /plaza/posts/p1/close',
    'POST /plaza/posts/p1/report',
    'POST /plaza/posts/p1/report-author',
    'POST /plaza/ads/a1/report',
    'POST /plaza/posts/p1/block',
    'POST /feed/f1/reactions',
  ];
  const PLAZA_WRITE = [
    'POST /plaza/posts',
    'PUT /plaza/posts/p1',
    'POST /plaza/photos',
    'POST /plaza/posts/p1/contact',
    'POST /feed/f1/comments',
    // 목록에 없는 광장 쓰기는 막는 쪽이 기본값
    'POST /plaza/posts/p1/boost',
    'PATCH /plaza/posts/p1',
    'PUT /feed/f1',
    'PUT /plaza/posts/p1/close/again',
    'POST /plaza/ads/a1',
    'POST /plaza/ads/a1/report/again',
  ];
  const SHARE = ['POST /adventures/a1/share'];

  it('나이 고르기·계정 잇기·지우기는 누구나 늘 된다', () => {
    for (const band of BANDS) for (const consented of [false, true]) table(ALWAYS, band, consented, null);
  });

  it('teen·adult는 게이트에 걸리지 않는다', () => {
    const all = [...READ, ...RECORD, ...SOCIAL, ...PLAZA_READ, ...PLAZA_LIGHT, ...PLAZA_WRITE, ...SHARE];
    table(all, 'teen', false, null);
    table(all, 'adult', false, null);
  });

  it('고르기 전: 기록·광장 보기는 되고, 친구·파티와 광장 쓰기는 나이부터', () => {
    table([...READ, ...RECORD, ...PLAZA_READ, ...PLAZA_LIGHT], null, false, null);
    table([...SOCIAL, ...PLAZA_WRITE], null, false, 'age_required');
    // 공유는 라우트가 나만 보기로 저장하고 막는다
    table(SHARE, null, false, null);
  });

  it('만 14세 미만, 동의 전: 내 기록 읽기만. 광장은 닫혀 있고 나머지는 보호자부터', () => {
    table(READ, 'under14', false, null);
    table([...RECORD, ...SOCIAL, ...PLAZA_LIGHT, ...PLAZA_WRITE, ...SHARE], 'under14', false, 'guardian_required');
    table(PLAZA_READ, 'under14', false, 'plaza_closed');
  });

  it('만 14세 미만, 동의 뒤: 기록과 친구는 되고 광장은 그대로 닫혀 있다', () => {
    table([...READ, ...RECORD, ...SOCIAL], 'under14', true, null);
    table([...PLAZA_READ, ...PLAZA_LIGHT, ...PLAZA_WRITE, ...SHARE], 'under14', true, 'plaza_closed');
  });

  it('이름이 비슷한 다른 길은 광장·친구로 보지 않는다', () => {
    table(['GET /plazas', 'GET /feedback', 'GET /friendship', 'POST /me/invites-seen'], null, false, null);
  });
});

// ── 서버 준비 ─────────────────────────────────────────────────

type Row = [method: string, url: string, body?: unknown];

async function make(over: Partial<AppDeps> = {}, mount = '') {
  const { db, sqlite } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
    features: { social: true },
    identity: createIdentityVerifier({ audiences: {}, devLogin: true }),
    plazaPhotoDir: path.join(TMP, 'photos'),
    avatarDir: path.join(TMP, 'avatars'),
    clock: afterTerms,
    ...over,
  });
  const site = createSite(app, { root: TMP, files: new Set(), pages: [], notFound: null, version: null });
  const request = async (url: string, init?: RequestInit) => (mount ? site.request(mount + url, init) : app.request(url, init));
  const call = async (token: string | null, method: string, url: string, body?: unknown) => {
    const res = await request(url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: (await res.json()) as Json };
  };
  const signUp = async (ageBand?: 'teen' | 'adult') => {
    const { status, json } = await call(null, 'POST', '/auth/anonymous', { ageBand });
    expect(status).toBe(201);
    const token = String(json.token);
    // 받은 임시 닉네임을 그대로 쓴다 — 고르기 전이면 친구 길이 나이 다음에 닉네임을 묻는다 (시행 전에는 닉네임이 없다)
    if (json.profile.nicknameState) expect((await call(token, 'PUT', '/me/nickname', { nickname: json.profile.name })).status).toBe(200);
    return { id: String(json.profile.id), token, call: (method: string, url: string, body?: unknown) => call(token, method, url, body) };
  };
  const names = (sqlite.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite!_%' escape '!'").all() as { name: string }[]).map((r) => r.name);
  /** 모든 표의 모든 줄 */
  const dump = () => Object.fromEntries(names.map((name) => [name, sqlite.prepare(`select * from "${name}"`).all()]));
  const userRow = (id: string) => db.select().from(users).where(eq(users.id, id)).get()!;
  /** 나이 구간이 생기기 전부터 있던 계정으로 (null) */
  const forget = (id: string) => db.update(users).set({ ageBand: null, ageBandSetAt: null }).where(eq(users.id, id)).run();
  return { db, request, call, signUp, dump, userRow, forget };
}

type Made = Awaited<ReturnType<typeof make>>;
type Account = Awaited<ReturnType<Made['signUp']>>;

async function setAge(who: Account, ageBand: AgeBand) {
  const res = await who.call('PUT', '/me/age', { ageBand });
  expect([res.status, res.json.ageBand]).toEqual([200, ageBand]);
}

const idsOf = (list: Json) => Array.from(list as unknown as { id: string }[], (item) => item.id);
const bodiesOf = (list: Json) => Array.from(list as unknown as { body: string }[], (item) => item.body);

/** 모두 403 code이고, 막힌 요청은 표에 아무것도 남기지 않는다 */
async function expectDenied(t: Made, who: Account, rows: Row[], code: AgeDenial) {
  const before = t.dump();
  const got: string[] = [];
  for (const [method, url, body] of rows) {
    const { status, json } = await who.call(method, url, body);
    got.push(`${method} ${url} ${status} ${json.error?.code}`);
  }
  expect(got).toEqual(rows.map(([method, url]) => `${method} ${url} 403 ${code}`));
  expect(t.dump()).toEqual(before);
}

/** 모두 2xx */
async function expectWorks(who: Account, rows: Row[]) {
  const got: string[] = [];
  for (const [method, url, body] of rows) {
    const { status, json } = await who.call(method, url, body);
    got.push(`${method} ${url} ${status >= 200 && status < 300 ? 'ok' : `${status} ${json.error?.code}`}`);
  }
  expect(got).toEqual(rows.map(([method, url]) => `${method} ${url} ok`));
}

function draft(over: Partial<PlazaPostDraft> = {}): PlazaPostDraft {
  return {
    hobbyId: 'running',
    region: '서울 마포구',
    title: '금요 나이트런 같이 달려요',
    body: '6분대 페이스로 천천히 7km 달려요.',
    contact: 'https://open.kakao.com/o/example',
    photoIds: [],
    detail: { kind: 'meetup', startsAt: `${shiftIsoDate(TODAY, 3)}T19:30`, online: false },
    adultConfirmed: false,
    ...over,
  };
}

const lesson = (title: string) =>
  draft({ title, detail: { kind: 'lesson', subject: '통기타', online: false, price: 30000 }, adultConfirmed: true });

const RAW = '비 맞으면서 출근하고 저녁엔 한강에서 5km 달렸다';

async function record(who: Account, rawText: string) {
  const { status, json } = await who.call('POST', '/adventures/generate', { rawText, date: TODAY });
  expect(status).toBe(201);
  return { id: String(json.adventure.id), entryId: String(json.adventure.entryId) };
}

/**
 * 기록·계획·공유 카드·광장 글·사진·댓글·초대가 모두 있는 두 사람. me의 나이 구간을 시험이 바꾼다.
 * 사진은 운영자가 확인한 것으로, 댓글은 쓰기가 닫히기 전에 남긴 것으로 DB에 바로 넣는다.
 * draftId는 만들기만 하고 아직 저장하지 않은 기록이다.
 */
async function lived(t: Made) {
  const make1 = async (rawText: string, comment: string) => {
    const who = await t.signUp('adult');
    const made = await record(who, rawText);
    const shared = await who.call('POST', `/adventures/${made.id}/share`);
    const photo = await who.call('POST', '/plaza/photos', { data: PHOTO });
    const post = await who.call('POST', '/plaza/posts', draft({ photoIds: [String(photo.json.photo.id)] }));
    const photoId = String(photo.json.photo.id);
    t.db.update(plazaPhotos).set({ review: 'approved' }).where(eq(plazaPhotos.id, photoId)).run();
    const invite = await who.call('POST', '/invites');
    expect([shared.status, photo.status, post.status, invite.status]).toEqual([200, 201, 201, 200]);
    return {
      ...who,
      comment,
      adventureId: made.id,
      entryId: made.entryId,
      cardId: String(shared.json.post.id),
      postId: String(post.json.post.id),
      photoId,
      code: String(invite.json.code),
    };
  };
  const me = await make1(RAW, '내가 남긴 댓글');
  const other = await make1('퇴근하고 동네 한 바퀴 걸었다', '남이 남긴 댓글');
  const plan = await me.call('POST', '/me/plans', { date: TODAY, startMin: 1200, endMin: 1260, act: 'walk', title: '산책' });
  const { id: draftId } = await record(me, '늦잠 자고 푹 쉬었다');
  const createdAt = new Date().toISOString();
  t.db
    .insert(comments)
    .values([
      { id: 'comment-of-me', postId: other.cardId, userId: me.id, body: me.comment, createdAt },
      { id: 'comment-of-other', postId: me.cardId, userId: other.id, body: other.comment, createdAt },
    ])
    .run();
  await expectWorks(me, [
    ['POST', `/feed/${other.cardId}/reactions`, { type: 'cheer' }],
    ['PUT', '/plaza/me', { region: '서울 마포구' }],
  ]);
  await expectWorks(other, [
    ['POST', `/feed/${me.cardId}/reactions`, { type: 'blessing' }],
  ]);
  return { me: { ...me, planId: String(plan.json.plan.id), draftId }, other };
}

type Lived = Awaited<ReturnType<typeof lived>>;

const readRows = ({ me }: Lived): Row[] => [
  ['GET', '/me'],
  ['GET', '/entries'],
  ['GET', `/entries/${me.entryId}`],
  ['GET', '/adventures'],
  ['GET', `/adventures/${me.adventureId}`],
  ['GET', `/adventures/${me.adventureId}/wait?timeoutMs=0`],
  ['GET', `/me/plans?from=${TODAY}&to=${TODAY}`],
  ['GET', '/me/quests'],
  ['GET', '/me/avatar'],
  ['GET', '/character'],
  ['GET', '/inventory'],
  ['GET', '/world'],
];

const plazaReadRows = ({ me, other }: Lived): Row[] => [
  ['GET', '/plaza/me'],
  ['GET', '/plaza/feed'],
  ['GET', '/plaza/posts/mine'],
  ['GET', `/plaza/posts/${me.postId}`],
  ['GET', `/plaza/posts/${other.postId}`],
  ['GET', '/plaza/blocks'],
  ['GET', '/feed'],
  ['GET', `/feed/${other.cardId}/comments`],
];

const recordRows = ({ me }: Lived): Row[] => [
  ['POST', '/entries', { rawText: '책을 조금 읽었다', date: TODAY }],
  ['POST', '/adventures/generate', { rawText: '설거지를 했다', date: TODAY }],
  ['POST', '/adventures/generate', { rawText: '친구와 밥을 먹었다', date: TODAY, early: true }],
  ['POST', '/adventures/generate', { entryId: me.entryId }],
  ['POST', `/adventures/${me.draftId}/save`],
  ['POST', '/me/plans', { date: TODAY, startMin: 600, endMin: 660, act: 'cook', title: '점심 만들기' }],
  ['PATCH', `/me/plans/${me.planId}`, { title: '저녁 산책' }],
  ['POST', `/me/plans/${me.planId}/check`, { result: 'changed', text: '대신 집에서 스트레칭했다' }],
  ['PUT', '/me/profile', { displayName: '새이름' }],
  ['PUT', '/me/theme', { themeId: 'normal' }],
];

const plazaWriteRows = ({ me, other }: Lived): Row[] => [
  ['POST', '/plaza/posts', draft({ title: '토요 아침런' })],
  ['PUT', `/plaza/posts/${me.postId}`, draft({ title: '시간 바꿨어요' })],
  ['POST', '/plaza/photos', { data: PHOTO }],
  ['POST', `/plaza/posts/${other.postId}/contact`],
];

const reportRows = ({ other }: Lived): Row[] => [
  ['POST', `/plaza/posts/${other.postId}/report`, { reason: 'other' }],
  ['POST', `/plaza/posts/${other.postId}/report-author`, { reason: 'other' }],
  ['POST', '/plaza/ads/test-ad/report', { reason: 'other' }],
];
const withAd = (t: Made) =>
  t.db
    .insert(plazaAds)
    .values({ id: 'test-ad', advertiser: '러닝 가게', brandMark: '런', title: '러닝화', meta: '', cta: '보기', url: 'https://ad.example', createdAt: '2026-12-01T00:00:00.000Z' })
    .run();

const socialRows = ({ other }: Lived): Row[] => [
  ['POST', '/invites'],
  ['GET', `/invites/${other.code}`],
  ['POST', `/invites/${other.code}/accept`],
  ['GET', '/friends'],
];

// ── 3. 새 사용자 ──────────────────────────────────────────────

describe('POST /auth/anonymous', () => {
  it('만 14세 미만이면 403 guardian_required이고 어느 표에도 한 줄도 남지 않는다', async () => {
    const t = await make();
    const before = t.dump();
    const res = await t.call(null, 'POST', '/auth/anonymous', { ageBand: 'under14', deviceName: 'kid-phone' });
    expect(res.status).toBe(403);
    expect(res.json).toEqual({ error: { code: 'guardian_required', message: '보호자 동의 준비 중이에요.' } });
    expect(t.dump()).toEqual(before);
    for (const table of ['users', 'sessions', 'entries', 'adventures']) expect(before[table], table).toEqual([]);
  });

  it.each(['teen', 'adult'] as const)('%s이면 구간과 고른 때를 적고 프로필에도 싣는다', async (ageBand) => {
    const t = await make();
    const from = Date.now();
    const { status, json } = await t.call(null, 'POST', '/auth/anonymous', { ageBand });
    expect(status).toBe(201);
    const row = t.userRow(String(json.profile.id));
    expect(row.ageBand).toBe(ageBand);
    expect(Date.parse(row.ageBandSetAt!)).toBeGreaterThanOrEqual(from);
    expect(Date.parse(row.ageBandSetAt!)).toBeLessThanOrEqual(Date.now());
    expect(json.profile).toMatchObject({ ageBand, ageBandSetAt: row.ageBandSetAt });
    const me = await t.call(String(json.token), 'GET', '/me');
    expect(me.json.profile).toMatchObject({ ageBand, ageBandSetAt: row.ageBandSetAt });
  });

  it('구간이 없으면(옛 웹 묶음) 고르기 전 계정이 된다 — 본문이 비어도 같다', async () => {
    const t = await make();
    for (const body of [undefined, {}, { deviceName: 'old-web' }]) {
      const { status, json } = await t.call(null, 'POST', '/auth/anonymous', body);
      expect(status).toBe(201);
      expect(json.profile).toMatchObject({ ageBand: null, ageBandSetAt: null });
    }
  });

  it('모르는 구간은 400이고 계정을 만들지 않는다', async () => {
    const t = await make();
    expect((await t.call(null, 'POST', '/auth/anonymous', { ageBand: 'child' })).status).toBe(400);
    expect(t.dump().users).toEqual([]);
  });
});

// ── 4. 나이 구간 바꾸기 ───────────────────────────────────────

describe('PUT /me/age', () => {
  const LONG_AGO = '2026-01-02T03:04:05.000Z';
  const putAs = async (t: Made, current: Band, ageBand: unknown) => {
    const who = await t.signUp();
    t.db.update(users).set({ ageBand: current, ageBandSetAt: current && LONG_AGO }).where(eq(users.id, who.id)).run();
    return { who, res: await who.call('PUT', '/me/age', { ageBand }) };
  };

  it.each<[Band, AgeBand]>([
    [null, 'under14'],
    [null, 'teen'],
    [null, 'adult'],
    ['under14', 'teen'],
    ['under14', 'adult'],
    ['teen', 'adult'],
  ])('%s → %s: 바꾸고 고른 때를 새로 적는다', async (current, next) => {
    const t = await make();
    const from = Date.now();
    const { who, res } = await putAs(t, current, next);
    const row = t.userRow(who.id);
    expect(res).toEqual({ status: 200, json: { ageBand: next, ageBandSetAt: row.ageBandSetAt } });
    expect(row.ageBand).toBe(next);
    expect(Date.parse(row.ageBandSetAt!)).toBeGreaterThanOrEqual(from);
  });

  it.each(age.AGE_BANDS)('%s에서 같은 값을 다시 고르면 처음 고른 때가 남는다', async (band) => {
    const t = await make();
    const { who, res } = await putAs(t, band, band);
    expect(res).toEqual({ status: 200, json: { ageBand: band, ageBandSetAt: LONG_AGO } });
    expect(t.userRow(who.id)).toMatchObject({ ageBand: band, ageBandSetAt: LONG_AGO });
  });

  it.each<[AgeBand, AgeBand]>([
    ['teen', 'under14'],
    ['adult', 'under14'],
    ['adult', 'teen'],
  ])('%s → %s: 내리기는 403 age_downgrade이고 줄이 그대로다', async (current, next) => {
    const t = await make();
    const who = await t.signUp(current as 'teen' | 'adult');
    await expectWorks(who, [['GET', '/me']]);
    const before = t.userRow(who.id);
    const res = await who.call('PUT', '/me/age', { ageBand: next });
    expect([res.status, res.json.error.code]).toEqual([403, 'age_downgrade']);
    expect(t.userRow(who.id)).toEqual(before);
  });

  it('모르는 값·빈 값은 400, 토큰이 없으면 401 — 아무것도 바뀌지 않는다', async () => {
    const t = await make();
    const who = await t.signUp('teen');
    const before = t.userRow(who.id);
    for (const body of [{ ageBand: 'child' }, { ageBand: null }, { ageBand: 20 }, {}]) {
      expect((await who.call('PUT', '/me/age', body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await t.call(null, 'PUT', '/me/age', { ageBand: 'adult' })).status).toBe(401);
    expect((await t.call('not-a-token', 'PUT', '/me/age', { ageBand: 'adult' })).status).toBe(401);
    expect(t.userRow(who.id)).toEqual(before);
  });
});

// ── 5. 고르기 전 계정 ─────────────────────────────────────────

describe.each([
  ['API 주소 그대로', ''],
  ['웹과 한 주소 (/api)', '/api'],
])('나이를 고르기 전 계정 — %s', (_name, mount) => {
  it('읽기·기록·저장·계획·광장 보기·신고·차단·내 글 닫기·응원·지우기는 된다', async () => {
    const t = await make({}, mount);
    const w = await lived(t);
    const { me, other } = w;
    withAd(t);
    t.forget(me.id);
    await expectWorks(me, [
      ...readRows(w),
      ...plazaReadRows(w),
      ...recordRows(w),
      ['PUT', '/plaza/me', { region: '서울 강남구', hobbies: ['running'] }],
      ['POST', `/plaza/posts/${me.postId}/close`],
      ['POST', `/feed/${other.cardId}/reactions`, { type: 'potion' }],
      ['DELETE', `/feed/${other.cardId}/reactions/potion`],
      ...reportRows(w),
      ['POST', `/plaza/posts/${other.postId}/block`],
    ]);
    const { blocks } = (await me.call('GET', '/plaza/blocks')).json;
    await expectWorks(me, [
      ['DELETE', `/plaza/blocks/${idsOf(blocks)[0]}`],
      ['DELETE', `/adventures/${me.adventureId}/share`],
      ['DELETE', `/me/plans/${me.planId}`],
      ['DELETE', `/entries/${me.entryId}`],
      ['POST', '/auth/link', { provider: 'dev', idToken: `device-key-${mount}` }],
      ['DELETE', '/me'],
    ]);
  });

  it.each([
    ['시행 전', () => TERMS_START - 1],
    ['시행 뒤', afterTerms],
  ])('글·사람·광고 신고가 모두 운영자 목록에 올라간다 — %s', async (_when, clock) => {
    const t = await make({ clock, adminToken: ADMIN_TOKEN }, mount);
    const w = await lived(t);
    withAd(t);
    t.forget(w.me.id);
    await expectWorks(w.me, reportRows(w));
    const { json } = await t.call(ADMIN_TOKEN, 'GET', '/admin/plaza/queue');
    expect([idsOf(json.posts), Array.from(json.people as unknown as { userId: string }[], (p) => p.userId), idsOf(json.ads)]).toEqual([
      [w.other.postId],
      [w.other.id],
      ['test-ad'],
    ]);
    expect(JSON.stringify(json), '신고한 사람은 싣지 않는다').not.toContain(w.me.id);
  });

  it('광장 쓰기와 친구·초대는 403 age_required이고 아무것도 남기지 않는다. 구간을 고르면 같은 요청이 된다', async () => {
    const t = await make({}, mount);
    const w = await lived(t);
    t.forget(w.me.id);
    const rows = [...plazaWriteRows(w), ...socialRows(w)];
    await expectDenied(t, w.me, rows, 'age_required');
    const { json } = await w.me.call('POST', '/invites');
    expect(json.error.message).toBe('나이 구간을 먼저 골라 주세요.');
    await setAge(w.me, 'teen');
    await expectWorks(w.me, rows);
  });

  it('공유는 403 age_required이고 그 기록은 나만 보기로 남는다 — 거절을 받고 버리는 옛 앱도 기록을 잃지 않게', async () => {
    const t = await make({}, mount);
    const { me } = await lived(t);
    t.forget(me.id);
    const cards = t.dump().feed_posts;
    const xp = async () => Number((await me.call('GET', '/me')).json.profile.xp);
    const before = await xp();
    for (const url of [`/adventures/${me.draftId}/share`, `/adventures/${me.draftId}/%73hare`, `/%61dventures/${me.draftId}/share`]) {
      const { status, json } = await me.call('POST', url);
      expect([status, json.error?.code], url).toEqual([403, 'age_required']);
    }
    expect(t.dump().feed_posts).toEqual(cards);
    expect(idsOf((await me.call('GET', '/adventures')).json.adventures)).toContain(me.draftId);
    // 보상은 한 번 — 새 앱이 이어서 저장을 불러도 그대로다
    const once = await xp();
    expect(once).toBeGreaterThan(before);
    await me.call('POST', `/adventures/${me.draftId}/save`);
    expect(await xp()).toBe(once);
    await setAge(me, 'teen');
    await expectWorks(me, [['POST', `/adventures/${me.draftId}/share`]]);
  });

  it('주소 모양을 바꿔도 막힌 쓰기가 들어가지 않는다', async () => {
    const t = await make({}, mount);
    const w = await lived(t);
    t.forget(w.me.id);
    const before = t.dump();
    for (const url of ['/%70laza/posts', '/plaza/%70osts', '/plaza/posts/', '/plaza//posts', '//plaza/posts', '/PLAZA/posts', '/plaza/posts?x=/close']) {
      const res = await w.me.call('POST', url, draft());
      expect(res.status, url).toBeGreaterThanOrEqual(403);
    }
    expect(t.dump()).toEqual(before);
  });
});

// ── 6. 쓰던 사람이 만 14세 미만을 골랐을 때 ───────────────────

/** 예전부터 쓰던 계정이 처음 고르는 길로 만 14세 미만이 된다 */
async function becomesUnder14(t: Made, who: Account) {
  t.forget(who.id);
  await setAge(who, 'under14');
}

describe('쓰던 계정이 만 14세 미만이 되면', () => {
  it('지난 기록·결과·프로필은 원문까지 그대로 읽힌다. 구간 말고는 어느 줄도 바뀌지 않는다', async () => {
    const t = await make();
    const w = await lived(t);
    const readAll = async () => {
      const out: Record<string, Json> = {};
      for (const [method, url] of readRows(w)) {
        const { status, json } = await w.me.call(method, url);
        expect(status, url).toBe(200);
        out[url] = json;
      }
      return out;
    };
    const seen = await readAll();
    const rows = t.dump();

    await becomesUnder14(t, w.me);
    expect(t.dump()).toEqual({ ...rows, users: t.dump().users });
    expect(t.dump().users).toHaveLength(rows.users.length);

    const after = await readAll();
    const { ageBand, ageBandSetAt, updatedAt } = t.userRow(w.me.id);
    expect(ageBand).toBe('under14');
    // 피로도는 지금 시각으로 세는 값이라 견주지 않는다
    const profileOf = (url: string) => ({ ...seen[url].profile, ageBand, ageBandSetAt, fatigue: after[url].profile.fatigue });
    expect(after).toEqual({
      ...seen,
      '/me': { user: { ...seen['/me'].user, ageBand, ageBandSetAt, updatedAt }, profile: profileOf('/me') },
      '/character': { ...seen['/character'], profile: profileOf('/character') },
    });
    expect(after[`/entries/${w.me.entryId}`].entry.rawText).toBe(RAW);
    expect(idsOf(after['/adventures'].adventures)).toContain(w.me.adventureId);
  });

  it.each([
    ['API 주소 그대로', ''],
    ['웹과 한 주소 (/api)', '/api'],
  ])('새 기록·사진·저장·공유·계획·친구는 guardian_required, 광장 보기는 plaza_closed — %s', async (_name, mount) => {
    const t = await make({}, mount);
    const w = await lived(t);
    withAd(t);
    await becomesUnder14(t, w.me);
    await expectDenied(
      t,
      w.me,
      [
        ...recordRows(w),
        ['POST', '/me/avatar/selfie', { data: PHOTO }],
        ['PUT', '/me/avatar/picks', { hair: 'black', outfit: 'red' }],
        ['POST', '/me/tutorial', { step: 'record' }],
        ['POST', '/me/first-reward/open'],
        ['PUT', '/me/first-reward/coat', { worn: true }],
        ...plazaWriteRows(w),
        ['POST', `/adventures/${w.me.draftId}/share`],
        ['PUT', '/plaza/me', { region: '서울 강남구' }],
        ['POST', `/plaza/posts/${w.me.postId}/close`],
        ['POST', `/feed/${w.other.cardId}/reactions`, { type: 'potion' }],
        ['POST', `/feed/${w.other.cardId}/comments`, { body: '한 번 더 응원해요' }],
        ...reportRows(w),
        ...socialRows(w),
      ],
      'guardian_required',
    );
    await expectDenied(t, w.me, plazaReadRows(w), 'plaza_closed');
    expect((await w.me.call('GET', '/feed')).json.error.message).toBe('광장은 만 14세부터 열려요.');
  });

  it('광장에서 내리기·기록 지우기·계정 잇기·계정 지우기는 된다', async () => {
    const t = await make();
    const w = await lived(t);
    await becomesUnder14(t, w.me);
    const has = (table: string, id: string) => (t.dump()[table] as { id: string }[]).some((r) => r.id === id);

    await expectWorks(w.me, [['DELETE', `/adventures/${w.me.adventureId}/share`]]);
    expect([has('feed_posts', w.me.cardId), has('adventures', w.me.adventureId)]).toEqual([false, true]);
    await expectWorks(w.me, [['DELETE', `/entries/${w.me.entryId}`]]);
    expect([has('entries', w.me.entryId), has('adventures', w.me.adventureId)]).toEqual([false, false]);

    await expectWorks(w.me, [['POST', '/auth/link', { provider: 'dev', idToken: 'kid-device-key' }]]);
    const back = await t.call(null, 'POST', '/auth/signin', { provider: 'dev', idToken: 'kid-device-key' });
    expect([back.status, back.json.userId]).toEqual([200, w.me.id]);

    await expectWorks(w.me, [['DELETE', '/me']]);
    expect([has('users', w.me.id), has('users', w.other.id)]).toEqual([false, true]);
    expect((await w.me.call('GET', '/me')).status).toBe(401);
  });

  it('감춘 카드에 남긴 응원도 남긴 사람이 거둘 수 있다 — 카드 주인도, 남도', async () => {
    const t = await make();
    const w = await lived(t);
    await expectWorks(w.me, [['POST', `/feed/${w.me.cardId}/reactions`, { type: 'cheer' }]]);
    await becomesUnder14(t, w.me);
    await w.me.call('DELETE', `/feed/${w.me.cardId}/reactions/cheer`);
    await w.other.call('DELETE', `/feed/${w.me.cardId}/reactions/blessing`);
    const left = (t.dump().reactions as { post_id: string }[]).filter((r) => r.post_id === w.me.cardId);
    expect(left).toEqual([]);
  });

  it('teen으로 올리면 막혔던 것이 모두 다시 된다', async () => {
    const t = await make();
    const w = await lived(t);
    await becomesUnder14(t, w.me);
    await setAge(w.me, 'teen');
    await expectWorks(w.me, [
      ...readRows(w),
      ...plazaReadRows(w),
      ...recordRows(w),
      ...plazaWriteRows(w),
      ['POST', `/feed/${w.other.cardId}/reactions`, { type: 'potion' }],
      ...socialRows(w),
    ]);
  });
});

// ── 7. 이미 공개한 것 ─────────────────────────────────────────

describe('만 14세 미만이 전에 공개한 것', () => {
  const NO_CODE = 'ZZZZZZ';

  /** viewer에게 me의 것이 어떻게 보이는지 */
  async function look({ me, other }: Lived, t: Made) {
    const plaza = await other.call('GET', '/plaza/feed');
    const feed = await other.call('GET', '/feed');
    const comments = await other.call('GET', `/feed/${other.cardId}/comments`);
    const cards = Array.from(feed.json.posts as unknown as { id: string; commentsCount: number }[]);
    const status = async (method: string, url: string, body?: unknown) => (await other.call(method, url, body)).status;
    return {
      plazaList: idsOf(plaza.json.posts).includes(me.postId),
      plazaDetail: await status('GET', `/plaza/posts/${me.postId}`),
      contact: await status('POST', `/plaza/posts/${me.postId}/contact`),
      photo: (await t.request(`/plaza/photos/${me.photoId}`)).status,
      card: cards.some((card) => card.id === me.cardId),
      reaction: await status('POST', `/feed/${me.cardId}/reactions`, { type: 'cheer' }),
      myComment: bodiesOf(comments.json.comments).includes(me.comment),
      commentCount: cards.find((card) => card.id === other.cardId)?.commentsCount,
      invitePreview: await status('GET', `/invites/${me.code}`),
    };
  }
  const SHOWN = {
    plazaList: true,
    plazaDetail: 200,
    contact: 200,
    photo: 200,
    card: true,
    reaction: 200,
    myComment: true,
    commentCount: 1,
    invitePreview: 200,
  };
  const HIDDEN = {
    plazaList: false,
    plazaDetail: 404,
    contact: 404,
    photo: 404,
    card: false,
    reaction: 404,
    myComment: false,
    commentCount: 0,
    invitePreview: 404,
  };

  it('남에게는 없는 것처럼 보이고, 지우지는 않으며, 구간을 올리면 다시 보인다', async () => {
    const t = await make();
    const w = await lived(t);
    expect(await look(w, t)).toEqual(SHOWN);

    await becomesUnder14(t, w.me);
    const rows = t.dump();
    expect(await look(w, t)).toEqual(HIDDEN);
    expect(t.dump()).toEqual(rows);

    await setAge(w.me, 'teen');
    expect(await look(w, t)).toEqual(SHOWN);
  });

  it('남의 글과 카드는 그대로 보인다 — 나이를 고르지 않은 사람 것도', async () => {
    const t = await make();
    await seedDemoFeed(t.db);
    const w = await lived(t);
    t.forget(w.other.id);
    await becomesUnder14(t, w.me);
    const viewer = await t.signUp();
    expect(idsOf((await viewer.call('GET', '/plaza/feed')).json.posts)).toEqual([w.other.postId]);
    const cards = idsOf((await viewer.call('GET', '/feed')).json.posts);
    expect(cards).toContain(w.other.cardId);
    expect(cards).toContain('post-minji-subway');
    expect(cards).not.toContain(w.me.cardId);
  });

  it('감춘 카드의 댓글 목록도 없는 카드와 같은 답이다', async () => {
    const t = await make();
    const w = await lived(t);
    await becomesUnder14(t, w.me);
    expect(await w.other.call('GET', `/feed/${w.me.cardId}/comments`)).toEqual(await w.other.call('GET', '/feed/no-such-card/comments'));
  });

  it.each<[string, (t: Made, who: Account) => unknown]>([
    ['만 14세 미만', becomesUnder14],
    ['나이를 고르지 않은 사람', (t, who) => t.forget(who.id)],
  ])('초대한 사람이 %s이면 보기도 받기도 없는 코드와 같은 답이고, 올리면 받는다', async (_name, change) => {
    const t = await make();
    const w = await lived(t);
    await change(t, w.me);
    const rows = t.dump();
    const none = await w.other.call('GET', `/invites/${NO_CODE}`);
    expect(none.status).toBe(404);
    expect(await w.other.call('GET', `/invites/${w.me.code}`)).toEqual(none);
    expect(await w.other.call('POST', `/invites/${w.me.code}/accept`)).toEqual(await w.other.call('POST', `/invites/${NO_CODE}/accept`));
    expect(t.dump()).toEqual(rows);

    await setAge(w.me, 'teen');
    await expectWorks(w.other, [['POST', `/invites/${w.me.code}/accept`]]);
    expect(t.dump().friendships).toHaveLength(1);
  });

  it('이미 친구인 사람의 친구 목록은 바뀌지 않는다', async () => {
    const t = await make();
    const w = await lived(t);
    await expectWorks(w.other, [['POST', `/invites/${w.me.code}/accept`]]);
    const before = await w.other.call('GET', '/friends');
    await becomesUnder14(t, w.me);
    expect(await w.other.call('GET', '/friends')).toEqual(before);
  });
});

// ── 8. 과외 글·계정 지키기 카드·기능 스위치 ───────────────────

describe('과외 글은 쓰기도 고치기도 성인만', () => {
  it('teen은 성인이라고 표시해도 쓰지 못한다. 다른 글은 된다', async () => {
    const t = await make();
    const teen = await t.signUp('teen');
    const res = await teen.call('POST', '/plaza/posts', lesson('통기타 알려 드려요'));
    expect([res.status, res.json.error.code]).toEqual([400, 'adult_required']);
    expect(t.dump().plaza_posts).toEqual([]);
    await expectWorks(teen, [['POST', '/plaza/posts', draft()]]);
    await setAge(teen, 'adult');
    await expectWorks(teen, [['POST', '/plaza/posts', lesson('통기타 알려 드려요')]]);
  });

  it('예전에 쓴 과외 글은 teen을 고르면 남에게 감추고, 본인에게는 까닭을 준다. 지우지 않는다', async () => {
    const t = await make();
    const who = await t.signUp('adult');
    const other = await t.signUp('adult');
    const photo = String((await who.call('POST', '/plaza/photos', { data: PHOTO })).json.photo.id);
    const id = String((await who.call('POST', '/plaza/posts', { ...lesson('통기타 알려 드려요'), photoIds: [photo] })).json.post.id);
    const meetup = String((await who.call('POST', '/plaza/posts', draft())).json.post.id);
    t.db.update(plazaPhotos).set({ review: 'approved' }).where(eq(plazaPhotos.id, photo)).run();
    const seenBy = async (viewer: Account) => ({
      feed: idsOf((await viewer.call('GET', '/plaza/feed')).json.posts).filter((post) => post === id || post === meetup).length,
      lesson: (await viewer.call('GET', `/plaza/posts/${id}`)).status,
      contact: (await viewer.call('POST', `/plaza/posts/${id}/contact`)).status,
      photo: (await t.request(`/plaza/photos/${photo}`)).status,
      meetup: (await viewer.call('GET', `/plaza/posts/${meetup}`)).status,
    });
    const shown = { feed: 2, lesson: 200, contact: 200, photo: 200, meetup: 200 };
    expect(await seenBy(other)).toEqual(shown);
    // 고르지 않은 계정의 글은 그대로 보인다
    t.forget(who.id);
    expect(await seenBy(other)).toEqual(shown);
    const posts = t.dump().plaza_posts;

    await setAge(who, 'teen');
    expect(await seenBy(other)).toEqual({ feed: 1, lesson: 404, contact: 404, photo: 404, meetup: 200 });
    expect(t.dump().plaza_posts).toEqual(posts);
    const mine = (await who.call('GET', '/plaza/posts/mine')).json.posts as unknown as { id: string; hiddenForAge?: true }[];
    expect(mine.map((post) => [post.id, post.hiddenForAge]).sort()).toEqual([[id, true], [meetup, undefined]].sort());
    expect((await who.call('GET', `/plaza/posts/${id}`)).json.post.hiddenForAge).toBe(true);
    const ownPhoto = (token: string) => t.request(`/plaza/photos/${photo}`, { headers: { Authorization: `Bearer ${token}` } });
    expect([(await ownPhoto(who.token)).status, (await ownPhoto(other.token)).status], '감춘 글의 사진은 쓴 사람만').toEqual([200, 404]);
    // 닫을 수는 있다
    await expectWorks(who, [['POST', `/plaza/posts/${id}/close`]]);

    await setAge(who, 'adult');
    expect((await other.call('GET', `/plaza/posts/${id}`)).json.post).not.toHaveProperty('hiddenForAge');
  });

  it('예전에 쓴 과외 글도 teen이면 고치지 못한다', async () => {
    const t = await make();
    const who = await t.signUp('adult');
    const id = String((await who.call('POST', '/plaza/posts', lesson('통기타 알려 드려요'))).json.post.id);
    t.forget(who.id);
    await setAge(who, 'teen');
    const before = t.dump().plaza_posts;
    const res = await who.call('PUT', `/plaza/posts/${id}`, lesson('값을 바꿨어요'));
    expect([res.status, res.json.error.code]).toEqual([400, 'adult_required']);
    expect(t.dump().plaza_posts).toEqual(before);
    await setAge(who, 'adult');
    await expectWorks(who, [['PUT', `/plaza/posts/${id}`, lesson('값을 바꿨어요')]]);
  });
});

describe('POST /me/recovery-card', () => {
  const card = async (who: Account) => {
    const { status, json } = await who.call('POST', '/me/recovery-card');
    expect(status).toBe(200);
    return json;
  };
  const befriend = async (host: Account, guest: Account) => {
    const { code } = (await host.call('POST', '/invites')).json;
    await expectWorks(guest, [['POST', `/invites/${code}/accept`]]);
  };

  it('친구가 없으면 false, 처음 생기면 한 번만 true — 초대한 쪽과 받은 쪽을 따로 센다', async () => {
    const t = await make();
    const host = await t.signUp('teen');
    const guest = await t.signUp('adult');
    expect(await card(host)).toEqual({ show: false });
    await befriend(host, guest);
    expect(await card(host)).toEqual({ show: true });
    expect(await card(host)).toEqual({ show: false });
    // 같은 때 여러 번 물어도 한 번만
    const together = await Promise.all([card(guest), card(guest), card(guest)]);
    expect(together.map((r) => String(r.show)).sort()).toEqual(['false', 'false', 'true']);
    // 친구가 더 생겨도 다시 조르지 않는다
    await befriend(host, await t.signUp('teen'));
    expect(await card(host)).toEqual({ show: false });
  });

  it('로그인을 이었으면 친구가 있어도 false', async () => {
    const t = await make();
    const host = await t.signUp('teen');
    await expectWorks(host, [['POST', '/auth/link', { provider: 'dev', idToken: 'host-device-key' }]]);
    await befriend(host, await t.signUp('teen'));
    expect(await card(host)).toEqual({ show: false });
  });
});

describe('기능 스위치 guardian은 동의가 아니다', () => {
  it.each<[string, AppDeps['features']]>([
    ['guardian만', { guardian: true }],
    ['모두', { social: true, party: true, guardian: true }],
  ])('%s 켜도 만 14세 미만은 여전히 보호자 동의 전이다', async (_name, features) => {
    const t = await make({ features });
    const refused = await t.call(null, 'POST', '/auth/anonymous', { ageBand: 'under14' });
    expect([refused.status, refused.json.error.code]).toEqual([403, 'guardian_required']);
    const who = await t.signUp();
    await setAge(who, 'under14');
    await expectDenied(
      t,
      who,
      [
        ['POST', '/entries', { rawText: RAW, date: TODAY }],
        ['POST', '/adventures/generate', { rawText: RAW, date: TODAY }],
        ['POST', '/me/plans', { date: TODAY, startMin: 600, endMin: 660, act: 'cook', title: '점심' }],
        ...(features?.social ? ([['GET', '/friends'], ['POST', '/invites']] satisfies Row[]) : []),
      ],
      'guardian_required',
    );
    await expectDenied(t, who, [['GET', '/plaza/feed'], ['GET', '/feed']], 'plaza_closed');
  });
});
