import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it, vi } from 'vitest';

import type { AgeBand } from '../../packages/shared/src/age.js';
import { todayIso } from '../../packages/shared/src/index.js';
import { type AppDeps, createApp } from '../src/app.js';
import type { AvatarImageGenerator, ImageResult } from '../src/avatar/imageClient.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { adventures, avatars, dailyUsage, profiles, users } from '../src/db/schema.js';
import { ensureCatalog } from '../src/game/starter.js';
import { OpenAiBudget } from '../src/llm/budget.js';
import type { StatDecider } from '../src/llm/jev/index.js';
import { ClaudeAdventureProvider } from '../src/llm/claudeProvider.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import type { AdventureGenerationInput, AdventureGenerationProvider, ProviderName } from '../src/llm/provider.js';
import { StatDeciderChain } from '../src/llm/stats.js';
import type { Recipients } from '../src/ai/consent.js';
import { AGREED, agreeToAi } from './aiConsentHelper.js';
import { afterTerms } from './helpers/terms.js';

/**
 * 만 14세 미만의 기록과 그림은 보호자가 동의해도 해외 AI로 나가지 않는다 (구현 계약 3절).
 * 번역·능력치 결정기·그림 생성은 모두 부른 횟수를 세는 가짜다. 과금·바깥 호출 없음.
 */

/** 응답 본문 — 칸 모양을 모르는 채 읽는다 */
interface Json {
  [key: string]: Json;
}

const TODAY = todayIso();
const RAW = '학교 끝나고 친구랑 운동장에서 달렸다';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const PHOTO = fs.readFileSync(path.join(HERE, 'fixtures/plaza-48x32.jpg')).toString('base64');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-age-ai-'));
afterAll(() => fs.rmSync(TMP, { recursive: true, force: true }));

/** 받은 원문을 적어 두는 프로바이더 — 이야기는 키워드 엔진 값 */
class SpyProvider implements AdventureGenerationProvider {
  readonly storyOnly = true;
  readonly recipients: Recipients;
  readonly seen: string[] = [];
  private readonly engine = new MockAdventureProvider();
  constructor(readonly name: ProviderName) {
    this.recipients = name === 'library' ? [] : ['openai'];
  }
  generate(input: AdventureGenerationInput) {
    this.seen.push(input.rawText);
    return this.engine.generate(input);
  }
}

class SpyDecider implements StatDecider {
  readonly recipients = ['openai'] as const;
  readonly seen: string[] = [];
  async decide(input: AdventureGenerationInput) {
    this.seen.push(input.rawText);
    return { statDeltas: null, record: { decidedBy: 'fallback' as const, fallbackReason: 'no_stats' as const }, kind: null };
  }
}

/** 부르면 세고 실패한다 — 불렸는지만 본다 */
class SpyGenerator implements AvatarImageGenerator {
  readonly recipients = ['openai'] as const;
  sheets = 0;
  coats = 0;
  available() {
    return true;
  }
  async generateSheet(): Promise<ImageResult> {
    this.sheets++;
    throw new Error('시험용 그림 생성');
  }
  async generateCoat(): Promise<ImageResult> {
    this.coats++;
    throw new Error('시험용 그림 생성');
  }
}

async function make(over: Partial<AppDeps> = {}) {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const primary = new SpyProvider('openai');
  const capped = new SpyProvider('claude');
  const domestic = new SpyProvider('library');
  const decider = new SpyDecider();
  const cappedDecider = new SpyDecider();
  const generator = new SpyGenerator();
  const budget = new OpenAiBudget(db, { recordsPerUser: 30, dailyMicroUsd: 5_000_000 });
  const admit = vi.spyOn(budget, 'admit');
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: primary,
    cappedProvider: capped,
    domesticProvider: domestic,
    statDecider: decider,
    cappedStatDecider: cappedDecider,
    openAiBudget: budget,
    avatarGenerator: generator,
    avatarDir: path.join(TMP, 'avatars'),
    plazaPhotoDir: path.join(TMP, 'photos'),
    features: { social: true },
    hasGuardianConsent: () => true,
    quiet: true,
    rateLimits: false,
    clock: afterTerms,
    ...over,
  });
  /** under14는 가입으로 만들 수 없다 — 고르기 전 계정이 PUT /me/age로 고른다 */
  const signUp = async (band: AgeBand | null) => {
    const res = await app.request('/auth/anonymous', { method: 'POST' });
    const made = (await res.json()) as Json;
    const call = async (method: string, url: string, body?: unknown) => {
      const r = await app.request(url, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${made.token}` },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: r.status, json: (await r.json()) as Json };
    };
    // 동의한 사람도 나이로 막히는지 본다
    agreeToAi(db, String(made.profile.id), 'record');
    agreeToAi(db, String(made.profile.id), 'selfie');
    // 받은 임시 닉네임을 그대로 쓴다 — 고르기 전이면 친구 길이 나이 다음에 닉네임을 묻는다
    expect((await call('PUT', '/me/nickname', { nickname: made.profile.name })).status).toBe(200);
    if (band) expect((await call('PUT', '/me/age', { ageBand: band })).status).toBe(200);
    return { id: String(made.profile.id), call };
  };
  /** 해외로 나갈 수 있는 길을 부른 횟수 (번역, 능력치, 상한에 걸렸을 때의 번역·능력치, OpenAI 건수) */
  const overseas = () => ({
    primary: primary.seen.length,
    decider: decider.seen.length,
    capped: capped.seen.length + cappedDecider.seen.length,
    admitted: admit.mock.calls.length,
  });
  return { app, db, primary, domestic, decider, generator, signUp, overseas };
}

type Made = Awaited<ReturnType<typeof make>>;
type Account = Awaited<ReturnType<Made['signUp']>>;

const NONE = { primary: 0, decider: 0, capped: 0, admitted: 0 };

/** 기록 한 건을 만들고 이야기·능력치가 다 찰 때까지 기다린다 */
async function record(who: Account, body: object) {
  const { status, json } = await who.call('POST', '/adventures/generate', { rawText: RAW, date: TODAY, consent: AGREED, ...body });
  expect(status).toBe(201);
  const id = String(json.adventure.id);
  let adventure = json.adventure;
  for (let i = 0; i < 20 && adventure.pending; i++) {
    adventure = (await who.call('GET', `/adventures/${id}/wait?timeoutMs=1000`)).json.adventure;
  }
  expect(adventure.pending).toBeUndefined();
  return id;
}

const generatedBy = (t: Made, id: string) => t.db.select().from(adventures).where(eq(adventures.id, id)).get()!.generatedBy;

describe('만 14세 미만의 기록 (보호자가 동의한 뒤)', () => {
  it.each([false, true])('early:%s — 번역은 서버 안 프로바이더만, 결정기·OpenAI 건수는 부르지 않는다', async (early) => {
    const t = await make();
    const kid = await t.signUp('under14');
    const id = await record(kid, { early });
    expect(t.domestic.seen).toEqual([RAW]);
    expect(generatedBy(t, id)).toBe('library');
    expect(t.overseas()).toEqual(NONE);
    expect(t.db.select().from(dailyUsage).all()).toEqual([]);
  });

  it('이미 있는 기록으로 만들 때와 계획 묻기로 남긴 기록도 같다', async () => {
    const t = await make();
    const kid = await t.signUp('under14');
    const entry = await kid.call('POST', '/entries', { rawText: RAW, date: TODAY, consent: AGREED });
    await record(kid, { rawText: undefined, entryId: entry.json.entry.id });
    for (const early of [false, true]) {
      const plan = await kid.call('POST', '/me/plans', { date: TODAY, startMin: 600, endMin: 660, act: 'cook', title: '점심 만들기', consent: AGREED });
      const check = await kid.call('POST', `/me/plans/${plan.json.plan.id}/check`, { result: 'changed', text: `대신 책을 읽었다 ${early}`, early, consent: AGREED });
      expect(check.status).toBe(201);
      await kid.call('GET', `/adventures/${check.json.generated.adventure.id}/wait?timeoutMs=1000`);
    }
    expect(t.domestic.seen).toHaveLength(3);
    expect(t.overseas()).toEqual(NONE);
  });

  it('서버 안 프로바이더를 따로 주지 않으면 키워드 엔진이다', async () => {
    const t = await make({ domesticProvider: undefined });
    const kid = await t.signUp('under14');
    expect(generatedBy(t, await record(kid, {}))).toBe('mock');
    expect(t.overseas()).toEqual(NONE);
  });

  it.each<AgeBand | null>(['teen', 'adult', null])('%s의 기록은 평소대로 — 번역·결정기·건수 하나씩', async (band) => {
    const t = await make();
    const who = await t.signUp(band);
    for (const early of [false, true]) expect(generatedBy(t, await record(who, { early }))).toBe('openai');
    expect(t.overseas()).toEqual({ primary: 2, decider: 2, capped: 0, admitted: 2 });
    expect(t.domestic.seen).toEqual([]);
  });

  it('teen으로 올린 다음 기록부터 평소대로 간다', async () => {
    const t = await make();
    const who = await t.signUp('under14');
    await record(who, {});
    expect((await who.call('PUT', '/me/age', { ageBand: 'teen' })).status).toBe(200);
    expect(generatedBy(t, await record(who, { rawText: '저녁에 책을 읽었다' }))).toBe('openai');
    expect(t.primary.seen).toEqual(['저녁에 책을 읽었다']);
    expect(t.decider.seen).toEqual(['저녁에 책을 읽었다']);
  });
});

describe('번역을 기다리는 사이', () => {
  /** 앞 결정기가 답하는 동안 사용자가 무언가를 한다 — 다음 결정기가 원문을 받는지 본다 */
  async function whileDeciding(act: (who: Account) => Promise<unknown>) {
    let who: Account | undefined;
    const next = new SpyDecider();
    const first = new SpyDecider();
    const decide = first.decide.bind(first);
    first.decide = async (input) => {
      await act(who!);
      return decide(input);
    };
    const t = await make({ statDecider: new StatDeciderChain([first, next]) });
    who = await t.signUp(null);
    await who.call('POST', '/adventures/generate', { rawText: RAW, date: TODAY, consent: AGREED });
    return [first.seen.length, next.seen.length];
  }

  it('계정을 지우면 다음 결정기에 원문을 보내지 않는다', async () => {
    expect(await whileDeciding((who) => who.call('DELETE', '/me'))).toEqual([1, 0]);
  });

  it('만 14세 미만을 골라도 같고, 아무 일도 없으면 다음 결정기에 묻는다', async () => {
    expect(await whileDeciding((who) => who.call('PUT', '/me/age', { ageBand: 'under14' }))).toEqual([1, 0]);
    expect(await whileDeciding(async () => {})).toEqual([1, 1]);
  });

  it('Claude 프로바이더는 실패해도 스스로 다시 보내지 않는다', async () => {
    const calls = vi.fn(async () => new Response('{"type":"error","error":{"type":"overloaded_error","message":"x"}}', { status: 529 }));
    vi.stubGlobal('fetch', calls);
    try {
      const input = { rawText: RAW, moodTags: [], activityTags: [], date: TODAY, locale: 'ko-KR', profile: { displayName: '모험가', level: 1, className: '새내기', streakDays: 1 }, theme: 'normal', recentTitles: [], stillOverseas: () => true };
      await expect(new ClaudeAdventureProvider('fake-key').generate(input as unknown as AdventureGenerationInput)).rejects.toThrow();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(calls).toHaveBeenCalledTimes(1);
  });
});

describe('동의가 여는 것과 열지 않는 것', () => {
  it('기록 저장·친구 초대는 되고, 광장은 보기도 쓰기도 공유도 plaza_closed', async () => {
    const t = await make();
    const kid = await t.signUp('under14');
    const teen = await t.signUp('teen');
    const id = await record(kid, {});
    const code = String((await teen.call('POST', '/invites')).json.code);
    for (const [method, url] of [
      ['POST', `/adventures/${id}/save`],
      ['POST', '/invites'],
      ['GET', `/invites/${code}`],
      ['POST', `/invites/${code}/accept`],
      ['GET', '/friends'],
    ]) {
      expect((await kid.call(method, url)).status, `${method} ${url}`).toBe(200);
    }
    const teenCard = await teen.call('POST', `/adventures/${await record(teen, {})}/share`);
    const cardId = teenCard.json.post.id;
    for (const [method, url, body] of [
      ['GET', '/plaza/me'],
      ['GET', '/plaza/feed'],
      ['GET', '/plaza/posts/mine'],
      ['GET', '/feed'],
      ['GET', `/feed/${cardId}/comments`],
      ['PUT', '/plaza/me', { region: '서울 마포구' }],
      ['POST', '/plaza/posts', {}],
      ['POST', '/plaza/photos', { data: PHOTO }],
      ['POST', `/feed/${cardId}/reactions`, { type: 'cheer' }],
      ['POST', `/feed/${cardId}/comments`, { body: '안녕' }],
      ['POST', `/adventures/${id}/share`],
    ] as [string, string, unknown?][]) {
      const { status, json } = await kid.call(method, url, body);
      expect([status, json.error?.code], `${method} ${url}`).toEqual([403, 'plaza_closed']);
    }
  });

  it('동의는 사람마다 — 다른 아이의 동의로 열리지 않고, 가입 문도 열지 않는다', async () => {
    const consented = new Set<string>();
    const t = await make({ hasGuardianConsent: (userId) => consented.has(userId) });
    const kid = await t.signUp('under14');
    const another = await t.signUp('under14');
    consented.add(kid.id);
    const write = { rawText: RAW, date: TODAY };
    expect((await kid.call('POST', '/entries', write)).status).toBe(201);
    const refused = await another.call('POST', '/entries', write);
    expect([refused.status, refused.json.error.code]).toEqual([403, 'guardian_required']);
    const door = await t.app.request('/auth/anonymous', { method: 'POST', body: JSON.stringify({ ageBand: 'under14' }) });
    expect(door.status).toBe(403);
  });
});

describe('만 14세 미만의 내 캐릭터', () => {
  /**
   * 예전에 셀카로 만든 캐릭터가 있고 코트 차림은 아직 없는 계정. 첫 레벨업은 했고 선물은 아직이라 코트를 미리 그릴 차례다.
   * 그림은 색 고르기로 만들고 출처만 셀카로 바꾼다 — 그림 생성을 부르지 않고 준비한다
   */
  async function withSelfie(t: Made, band: AgeBand) {
    const who = await t.signUp(null);
    expect((await who.call('PUT', '/me/avatar/picks', { hair: 'black', outfit: 'red' })).status).toBe(200);
    await settled(who);
    t.db.update(avatars).set({ source: 'selfie', picksJson: null, coatKey: null }).where(eq(avatars.userId, who.id)).run();
    t.db.update(profiles).set({ level: 2 }).where(eq(profiles.userId, who.id)).run();
    t.db.update(users).set({ ageBand: band, ageBandSetAt: new Date().toISOString() }).where(eq(users.id, who.id)).run();
    return who;
  }
  async function settled(who: Account) {
    for (let i = 0; i < 400; i++) {
      const { status, json } = await who.call('GET', '/me/avatar');
      expect(status).toBe(200);
      if (String(json.avatar.coatMaking) === 'false') return json.avatar;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error('코트 그리기가 끝나지 않음');
  }
  /** 그리기가 시작된 적도, 실패로 끝난 적도 없다 */
  const untouched = (t: Made, who: Account) => {
    expect([t.generator.sheets, t.generator.coats]).toEqual([0, 0]);
    const row = t.db.select().from(avatars).where(eq(avatars.userId, who.id)).get()!;
    expect([row.coatKey, row.coatFailedAt, row.source]).toEqual([null, null, 'selfie']);
  };

  it('동의 전: 캐릭터는 보이지만 보기만으로 그리기가 시작되지 않는다', async () => {
    const t = await make({ hasGuardianConsent: undefined });
    const kid = await withSelfie(t, 'under14');
    const { status, json } = await kid.call('GET', '/me/avatar');
    expect(status).toBe(200);
    expect(json.avatar).toMatchObject({ current: { source: 'selfie' }, coatMaking: false, selfieOpen: false });
    untouched(t, kid);
  });

  it('동의 뒤: 보기·선물 열기·코트 입기·셀카 어느 길로도 그림이 나가지 않는다', async () => {
    const t = await make();
    const kid = await withSelfie(t, 'under14');
    expect((await kid.call('GET', '/me/avatar')).json.avatar).toMatchObject({ coatMaking: false, selfieOpen: false });
    untouched(t, kid);
    expect((await kid.call('POST', '/me/first-reward/open')).status).toBe(200);
    expect(String((await settled(kid)).coatMaking)).toBe('false');
    untouched(t, kid);
    expect((await kid.call('PUT', '/me/first-reward/coat', { worn: true })).status).toBe(200);
    await settled(kid);
    untouched(t, kid);
    const selfie = await kid.call('POST', '/me/avatar/selfie', { data: PHOTO });
    expect([selfie.status, selfie.json.error.code]).toEqual([503, 'selfie_closed']);
    await settled(kid);
    untouched(t, kid);
  });

  it('같은 계정이 teen이면 그 길들이 그림 생성을 부른다 (위 시험이 헛돌지 않는지)', async () => {
    const t = await make();
    const viewed = await withSelfie(t, 'teen');
    await viewed.call('GET', '/me/avatar');
    await settled(viewed);
    expect(t.generator.coats).toBe(1);

    const opened = await withSelfie(t, 'teen');
    await opened.call('POST', '/me/first-reward/open');
    await settled(opened);
    expect(t.generator.coats).toBe(2);

    const selfie = await opened.call('POST', '/me/avatar/selfie', { data: PHOTO });
    expect(selfie.status).toBe(202);
    for (let i = 0; i < 200 && t.generator.sheets === 0; i++) await new Promise((resolve) => setTimeout(resolve, 25));
    expect(t.generator.sheets).toBe(1);
  });

  it('색만 고른 캐릭터는 코트까지 서버 안에서 그린다', async () => {
    const t = await make();
    const kid = await t.signUp('under14');
    expect((await kid.call('PUT', '/me/avatar/picks', { hair: 'blonde', outfit: 'purple' })).status).toBe(200);
    const avatar = await settled(kid);
    expect(avatar.current).toMatchObject({ source: 'picked', coatKey: expect.stringMatching(/^[0-9a-f]{32}$/) });
    expect([t.generator.sheets, t.generator.coats]).toEqual([0, 0]);
  });
});
