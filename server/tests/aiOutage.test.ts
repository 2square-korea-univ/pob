import { eq } from 'drizzle-orm';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createSend } from '../../src/api/http.js';
import type { SendInit } from '../../src/api/session.js';
import type { AdventureResult, ThemeId } from '../../packages/shared/src/index.js';
import { createApp } from '../src/app.js';
import { IMAGE_TIMEOUT_MS, OpenAiImageGenerator } from '../src/avatar/imageClient.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { adventures } from '../src/db/schema.js';
import { ensureCatalog } from '../src/game/starter.js';
import { OpenAiBudget } from '../src/llm/budget.js';
import { FallbackProvider, libraryThenMock } from '../src/llm/index.js';
import { TREG_DECIDE_URL } from '../src/llm/jev/client.js';
import { JEV_TIMEOUT_MS, type StatDecisionRecord } from '../src/llm/jev/decider.js';
import type { LibraryEntry } from '../src/llm/library/types.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { BLOCK_MS, OpenAiResponsesClient } from '../src/llm/openai/client.js';
import { STAT_TIMEOUT_MS } from '../src/llm/openai/statDecider.js';
import { OpenAiAdventureProvider, TRANSLATION_TIMEOUT_MS } from '../src/llm/openai/translator.js';
import { selectStatDecider } from '../src/llm/stats.js';
import { AGREED, agreeToAi, SEND_OK } from './aiConsentHelper.js';

/**
 * AI가 안 될 때도 앱이 돈다 — 운영과 같은 조립(Jev → OpenAI → 키워드 엔진, OpenAI 번역 → 번역 묶음 → 키워드 엔진,
 * 하루 상한, 셀카)을 앱의 보내기(src/api/http.ts)로 처음부터 끝까지 부른다. 바깥 서비스(Treg·OpenAI)만 가짜다.
 * 네트워크·과금 없음.
 *
 * 시계(setTimeout·Date)는 가짜라 운영의 시간 제한(Jev 10초, OpenAI 10·25초, 쉬는 시간 10분)과 앱의 시간 초과를
 * 줄이지 않고 그대로 흘려 본다.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LIBRARY_DIR = path.resolve(HERE, '../translations');
const SELFIE = readFileSync(path.join(HERE, 'fixtures/plaza-48x32.jpg')).toString('base64');
const OPENAI_KEY = 'sk-test-openai';
const TREG_TOKEN = 'treg-test-token';
const BUDGET_MICRO = 5_000_000;

/** 2026-12-25 정오 (한국 시간) */
const NOON = Date.parse('2026-12-25T03:00:00Z');
const DAY = '2026-12-25';

// ── 앱의 시간 초과 (src/api/client.ts) ─────────────────────────
// 서버가 살려 내도 앱이 먼저 포기하면 소용없다. client.ts는 React Native에 기대어 값만 읽어 온다

const CLIENT_SOURCE = readFileSync(path.resolve(HERE, '../../src/api/client.ts'), 'utf8');
function clientMs(name: string): number {
  const found = new RegExp(`const ${name} = (?:WAIT_HOLD_MS \\+ )?([\\d_]+);`).exec(CLIENT_SOURCE);
  if (!found) throw new Error(`src/api/client.ts에서 ${name}을 찾지 못함`);
  return Number(found[1].replaceAll('_', ''));
}
const REQUEST_MS = clientMs('REQUEST_TIMEOUT_MS');
const GENERATE_MS = clientMs('GENERATE_TIMEOUT_MS');
const WAIT_HOLD_MS = clientMs('WAIT_HOLD_MS');
const WAIT_MS = WAIT_HOLD_MS + clientMs('WAIT_TIMEOUT_MS');
const SETTLE_MS = clientMs('SETTLE_TIMEOUT_MS');

// ── 가짜 시계 ─────────────────────────────────────────────────

const realNow = performance.now.bind(performance);
const breathe = () => new Promise<void>((resolve) => setImmediate(resolve));

/** 진짜 시간으로 잠깐 기다린다 — 시계를 돌리지 않고도 끝날 일(DB·토큰 확인)이 끝나게 */
async function idle(isDone: () => boolean, realMs: number) {
  for (const until = realNow() + realMs; !isDone() && realNow() < until; ) await breathe();
}

/** 일이 끝날 때까지 가짜 시계를 흘린다. 그냥 끝나는 요청은 시계를 돌리지 않아 앱의 시간 초과에 걸리지 않는다 */
async function drive<T>(work: Promise<T>): Promise<T> {
  let done = false;
  const settled = work.finally(() => {
    done = true;
  });
  settled.catch(() => {});
  await idle(() => done, 50);
  while (!done) {
    await vi.advanceTimersByTimeAsync(250);
    await idle(() => done, 2);
  }
  return settled;
}

// ── 가짜 바깥 서비스 ───────────────────────────────────────────

type Service = 'jev' | 'story' | 'stats' | 'image';
/** 'hang'은 끝까지 답하지 않음, 'offline'은 연결이 안 됨 */
type Answer = { status: number; body: unknown } | 'hang' | 'offline';

const STAT_KEYS = ['health', 'intellect', 'emotion', 'social', 'will', 'recovery', 'luck', 'fatigue'];

const JEV_OK: Answer = {
  status: 200,
  body: {
    model: 'typesafe/jev-1.14-20261014',
    answers: Object.fromEntries(
      STAT_KEYS.map((k) => [k, { type: 'score', score: k === 'health' ? 3 : k === 'will' ? 2 : 0, confidence: 0.9 }]),
    ),
    usage: { cost: 0.00007 },
  },
};

const STORY = {
  structure: { want: '타고 싶었다', effort: '힘껏 뛰었다', outcome: '아슬아슬하게 탔다' },
  scene: '떠나는 주전자 기차에 뛰어오름',
  title: '뚜껑 닫히기 직전',
  narrative: ['주전자 기차에 올라서자 뚜껑이 닫혔어요.', '이끼 정류장까지 뛰어온 참이었어요.'],
  subtitle: '놓칠까 봐 있는 힘껏 달린 날이에요.',
  titleSlot: 'workout',
  shareCardText: '주전자 기차 뚜껑이 닫히기 직전에 올라탔어요.',
  loot: ['workout'],
  heroTheme: 'dawn',
};

function completed(model: string, text: string): Answer {
  return {
    status: 200,
    body: {
      status: 'completed',
      model,
      output: [{ type: 'message', content: [{ type: 'output_text', text }] }],
      usage: { input_tokens: 2500, output_tokens: 300 },
    },
  };
}

const HEALTHY: Record<Service, Answer> = {
  jev: JEV_OK,
  story: completed('gpt-6.2-sol', JSON.stringify(STORY)),
  stats: completed(
    'gpt-6.1-terra',
    JSON.stringify(Object.fromEntries(STAT_KEYS.map((k) => [k, { stage: k === 'health' ? 4 : 0, confidence: 0.9 }]))),
  ),
  // 그림은 여기서 만들지 않는다 (avatar.test.ts) — 실패만 본다
  image: { status: 500, body: {} },
};

const QUOTA: Answer = {
  status: 429,
  body: { error: { message: 'You exceeded your current quota', type: 'insufficient_quota', code: 'insufficient_quota' } },
};
const BAD_KEY: Answer = { status: 401, body: { error: { message: 'Incorrect API key', code: 'invalid_api_key' } } };
const SERVER_ERROR: Answer = { status: 500, body: '<html>Internal Server Error</html>' };
/** Treg 잔액 없음 */
const NO_BALANCE: Answer = { status: 402, body: { error: 'insufficient balance' } };
const HTML: Answer = { status: 200, body: '<html>점검 중</html>' };

const openAi = (answer: Answer) => ({ story: answer, stats: answer, image: answer });

class Outside {
  answers: Record<Service, Answer> = { ...HEALTHY };
  calls: Record<Service, number> = { jev: 0, story: 0, stats: 0, image: 0 };

  breakDown(answers: Partial<Record<Service, Answer>>) {
    this.answers = { ...HEALTHY, ...answers };
  }

  recover() {
    this.answers = { ...HEALTHY };
  }

  get openAiCalls() {
    return this.calls.story + this.calls.stats + this.calls.image;
  }

  readonly fetch = (async (url: string, init: RequestInit) => {
    const service = this.serviceOf(url, init);
    this.calls[service] += 1;
    const answer = this.answers[service];
    if (answer === 'offline') throw new TypeError('fetch failed');
    if (answer === 'hang') {
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new DOMException('This operation was aborted', 'AbortError')));
      });
    }
    return new Response(typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body), { status: answer.status });
  }) as unknown as typeof fetch;

  private serviceOf(url: string, init: RequestInit): Service {
    if (url === TREG_DECIDE_URL) return 'jev';
    if (url.endsWith('/images/edits')) return 'image';
    const { text } = JSON.parse(String(init.body)) as { text: { format: { name: string } } };
    return text.format.name === 'haru_stats' ? 'stats' : 'story';
  }
}

// ── 서버와 앱 ─────────────────────────────────────────────────

/** 운영과 같은 조립 (src/index.ts, STAT_DECIDER=jev·JEV_PROVIDER=treg·LLM_PROVIDER=openai). 시간 제한은 하나도 바꾸지 않는다 */
async function openServer() {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const outside = new Outside();
  const budget = new OpenAiBudget(db, { recordsPerUser: 30, dailyMicroUsd: BUDGET_MICRO });
  const onCost = (micro: number) => budget.spend(micro);
  const client = new OpenAiResponsesClient({ apiKey: OPENAI_KEY, fetchImpl: outside.fetch, onCost });
  const stats = selectStatDecider({
    setting: 'jev',
    openAiClient: client,
    openAiModel: 'gpt-6.1-terra',
    jev: { provider: 'treg', tregToken: TREG_TOKEN, fetchImpl: outside.fetch },
  });
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new FallbackProvider(
      new OpenAiAdventureProvider({ client, model: 'gpt-6.2-sol' }),
      libraryThenMock(LIBRARY_DIR),
    ),
    cappedProvider: libraryThenMock(LIBRARY_DIR),
    statDecider: stats.decider,
    cappedStatDecider: stats.withoutOpenAi,
    openAiBudget: budget,
    avatarDir: mkdtempSync(path.join(tmpdir(), 'haru-outage-')),
    avatarGenerator: new OpenAiImageGenerator({
      apiKey: OPENAI_KEY,
      model: 'gpt-image-2',
      quality: 'medium',
      fetchImpl: outside.fetch,
      onCost,
    }),
    avatarDailyMicroUsd: 2_000_000,
    quiet: true,
    rateLimits: false,
  });

  /** 앱의 보내기 — 앱의 시간 초과가 지나면 앱처럼 NetworkError로 포기한다 */
  const send = createSend({
    baseUrl: '',
    timeoutMs: REQUEST_MS,
    fetch: (url, init) =>
      new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
        Promise.resolve(app.request(url, init)).then(resolve, reject);
      }),
  });

  const newPhone = async () => {
    const auth = (await drive(send('/auth/anonymous', { method: 'POST', body: { ageBand: 'adult' } }))) as Json;
    agreeToAi(db, auth.user.id, 'record');
    agreeToAi(db, auth.user.id, 'selfie');
    const call = (url: string, init: SendInit = {}): Promise<Json> => drive(send(url, { ...init, token: auth.token }));
    const generate = (rawText: string, early = true): Promise<Json> =>
      call('/adventures/generate', {
        method: 'POST',
        body: { rawText, moodTags: [], date: DAY, locale: 'ko-KR', localMin: 12 * 60, early, consent: AGREED },
        timeoutMs: GENERATE_MS,
      });
    /** 앱의 followLate — pending이 빌 때까지 다시 묻는다 */
    const follow = async (first: AdventureResult): Promise<AdventureResult> => {
      let adventure = first;
      while (adventure.pending?.length) {
        const query = `pending=${adventure.pending.join(',')}&timeoutMs=${WAIT_HOLD_MS}`;
        ({ adventure } = await call(`/adventures/${adventure.id}/wait?${query}`, { timeoutMs: WAIT_MS }));
      }
      return adventure;
    };
    const save = (id: string): Promise<Json> => call(`/adventures/${id}/save`, { method: 'POST', timeoutMs: SETTLE_MS });
    const profile = async () => (await call('/me')).profile;
    return { id: auth.user.id as string, call, generate, follow, save, profile };
  };
  return { db, app, outside, budget, newPhone };
}

type Server = Awaited<ReturnType<typeof openServer>>;
type Phone = Awaited<ReturnType<Server['newPhone']>>;

function stored(server: Server, adventureId: string) {
  const row = server.db.select().from(adventures).where(eq(adventures.id, adventureId)).get()!;
  return { row, decision: JSON.parse(row.statDecisionJson!) as StatDecisionRecord };
}

const titles = new Map<string, Set<string>>();
/** 그 테마 번역 묶음에 있는 제목 */
function libraryTitles(theme: ThemeId): Set<string> {
  let found = titles.get(theme);
  if (!found) {
    const lines = readFileSync(path.join(LIBRARY_DIR, theme, 'library.jsonl'), 'utf8').split('\n').filter(Boolean);
    found = new Set(lines.map((l) => (JSON.parse(l) as LibraryEntry).title));
    titles.set(theme, found);
  }
  return found;
}

/** 그 테마 문장표로 키워드 엔진이 쓰는 제목 */
async function engineTitle(rawText: string, theme: ThemeId) {
  const out = await new MockAdventureProvider().generate({
    rawText,
    moodTags: [],
    activityTags: [],
    date: DAY,
    locale: 'ko-KR',
    profile: { displayName: '모험가', level: 1, className: '', streakDays: 0 },
    theme,
    stillOverseas: SEND_OK,
  });
  return out.title;
}

type Source = 'openai' | 'library' | 'mock';

/** 이야기가 어디서 왔고, 그 사용자의 테마 것인지 */
async function expectStory(server: Server, adventure: AdventureResult, rawText: string, source: Source, theme: ThemeId = 'normal') {
  expect(stored(server, adventure.id).row.generatedBy).toBe(source);
  expect(adventure.themeId).toBe(theme);
  expect(adventure.narrative.length).toBeGreaterThan(0);
  if (source === 'openai') expect(adventure.title).toBe(STORY.title);
  if (source === 'library') {
    expect(libraryTitles(theme)).toContain(adventure.title);
    if (theme !== 'normal') expect(libraryTitles('normal')).not.toContain(adventure.title);
  }
  if (source === 'mock') expect(adventure.title).toBe(await engineTitle(rawText, theme));
}

/** 다 채워진 기록을 저장하고, 원문·보상·전리품이 제자리에 있는지 앱이 보는 화면마다 확인한다 */
async function expectKept(phone: Phone, adventure: AdventureResult, rawText: string) {
  expect(adventure.pending).toBeUndefined();
  expect(adventure.statDeltas.length).toBeGreaterThan(0);
  expect(adventure.xpGained).toBeGreaterThan(0);
  expect(adventure.currencyGained).toBeGreaterThan(0);

  const bag = async () => (await phone.call('/inventory')) as { items: { id: string; quantity: number }[]; currency: { stardust: number } };
  const before = await bag();
  const saved = await phone.save(adventure.id);
  expect(saved.profileDelta.xpGained).toBeGreaterThanOrEqual(adventure.xpGained);
  const after = await bag();
  const count = (b: typeof before, id: string) => b.items.find((i) => i.id === id)?.quantity ?? 0;
  for (const item of adventure.loot) expect(count(after, item.id) - count(before, item.id), item.id).toBe(item.quantity);
  expect(after.currency.stardust - before.currency.stardust).toBeGreaterThanOrEqual(adventure.currencyGained);

  // 일지와 캐릭터 화면
  const journal = (await phone.call('/adventures')).adventures as AdventureResult[];
  expect(journal.find((a) => a.id === adventure.id)).toMatchObject({ title: adventure.title, narrative: adventure.narrative });
  expect((await phone.call('/character')).profile.id).toBe(phone.id);
  // 쓴 문장은 주인에게 그대로 있다
  const mine = (await phone.call('/entries')).entries as { id: string; rawText: string }[];
  expect(mine.find((e) => e.id === adventure.entryId)?.rawText).toBe(rawText);
}

/** 한 줄 쓰기 → 결과가 다 채워질 때까지 → 저장. 채워지기까지 흐른 (가짜) 시간을 돌려준다 */
async function writeAndKeep(phone: Phone, rawText: string) {
  const startedAt = Date.now();
  const first = await phone.generate(rawText);
  // 경험치·별가루는 AI를 기다리지 않고 먼저 온다
  expect(first.adventure.xpGained).toBeGreaterThan(0);
  expect(Date.now() - startedAt).toBeLessThan(SLACK_MS);
  const adventure = await phone.follow(first.adventure);
  const waitedMs = Date.now() - startedAt;
  await expectKept(phone, adventure, rawText);
  return { adventure, waitedMs };
}

/** 바쁜 기계에서 가짜 시계가 조금 앞서 가는 몫 */
const SLACK_MS = 5_000;

/** 번역 묶음에 맞는 씨앗이 있는 기록 / 없는 기록 */
const MATCHED = '버스 타려고 열심히 뛰었다';
const UNMATCHED = '운전면허 필기 붙었다';

// ── 시험 ─────────────────────────────────────────────────────

const written: string[] = [];

// 시험 하나에 요청이 수십 번이라, 다른 일로 바쁜 기계에서는 기본 5초를 넘길 수 있다
vi.setConfig({ testTimeout: 20_000 });

beforeEach(() => {
  written.length = 0;
  for (const level of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => void written.push(args.map(String).join(' ')));
  }
  vi.useFakeTimers({ now: NOON, toFake: ['setTimeout', 'clearTimeout', 'Date'] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  // 장애 로그에 쓴 문장이나 키가 섞이지 않는다
  const logs = written.join('\n');
  for (const secret of [MATCHED, UNMATCHED, OPENAI_KEY, TREG_TOKEN]) expect(logs).not.toContain(secret);
});

interface Case {
  name: string;
  outage: Partial<Record<Service, Answer>>;
  decidedBy: StatDecisionRecord['decidedBy'];
  /** 능력치를 넘긴 이유, 물어본 차례대로 */
  gaveUp: StatDecisionRecord['fallbackReason'][];
  /** 이야기까지 다 채워지는 데 걸리는 시간의 상한 */
  withinMs: number;
}

/** 장애 중에 두 건을 쓰고, 끝난 뒤 한 건을 더 쓴다 */
async function liveThrough({ outage, decidedBy, gaveUp, withinMs }: Case) {
  const server = await openServer();
  const phone = await server.newPhone();
  const translated = outage.story === undefined;

  server.outside.breakDown(outage);
  const first = await writeAndKeep(phone, MATCHED);
  await expectStory(server, first.adventure, MATCHED, translated ? 'openai' : 'library');
  expect(first.adventure.loot.length).toBeGreaterThan(0);
  const { decision } = stored(server, first.adventure.id);
  expect(decision.decidedBy).toBe(decidedBy);
  expect([...(decision.previous ?? []), decision].flatMap((r) => r.fallbackReason ?? [])).toEqual(gaveUp);
  expect(first.waitedMs).toBeLessThan(withinMs + SLACK_MS);

  // 장애가 이어지는 동안 또 써도 된다. 맞는 씨앗이 없으면 키워드 엔진이 쓴다
  const second = await writeAndKeep(phone, UNMATCHED);
  await expectStory(server, second.adventure, UNMATCHED, translated ? 'openai' : 'mock');
  expect(second.waitedMs).toBeLessThan(withinMs + SLACK_MS);

  // 되살아나면 서버를 다시 켜지 않아도 쉬는 시간 뒤에 번역이 돌아온다
  server.outside.recover();
  await vi.advanceTimersByTimeAsync(BLOCK_MS + 1);
  const third = await writeAndKeep(phone, MATCHED);
  await expectStory(server, third.adventure, MATCHED, 'openai');
  expect(stored(server, third.adventure.id).decision.decidedBy).toBe('jev');
}

/** 번역과 능력치 결정은 함께 나간다 — 가장 오래 걸려도 둘 중 긴 쪽이다 */
const WORST_MS = Math.max(TRANSLATION_TIMEOUT_MS, JEV_TIMEOUT_MS + STAT_TIMEOUT_MS);

describe('AI가 안 되는 동안에도 기록은 남고, 끝나면 되돌아온다', () => {
  it.each<Case>([
    { name: 'OpenAI 잔액 없음 (429)', outage: openAi(QUOTA), decidedBy: 'jev', gaveUp: [], withinMs: 0 },
    { name: 'OpenAI 무응답', outage: openAi('hang'), decidedBy: 'jev', gaveUp: [], withinMs: TRANSLATION_TIMEOUT_MS },
  ])('$name, Jev는 됨', liveThrough);

  it.each<Case>([
    { name: '잔액 없음 (402)', outage: { jev: NO_BALANCE }, decidedBy: 'openai', gaveUp: ['call_failed'], withinMs: 0 },
    { name: '서버 오류 (500)', outage: { jev: SERVER_ERROR }, decidedBy: 'openai', gaveUp: ['call_failed'], withinMs: 0 },
    { name: '무응답', outage: { jev: 'hang' }, decidedBy: 'openai', gaveUp: ['timeout'], withinMs: JEV_TIMEOUT_MS },
    { name: '엉뚱한 본문', outage: { jev: HTML }, decidedBy: 'openai', gaveUp: ['invalid_response'], withinMs: 0 },
  ])('Jev $name, OpenAI는 됨', liveThrough);

  it.each<Case>([
    {
      name: '둘 다 잔액 없음',
      outage: { ...openAi(QUOTA), jev: NO_BALANCE },
      decidedBy: 'fallback',
      gaveUp: ['call_failed', 'call_failed'],
      withinMs: 0,
    },
    {
      name: '둘 다 연결 안 됨',
      outage: { ...openAi('offline'), jev: 'offline' },
      decidedBy: 'fallback',
      gaveUp: ['call_failed', 'call_failed'],
      withinMs: 0,
    },
    {
      name: '둘 다 무응답',
      outage: { ...openAi('hang'), jev: 'hang' },
      decidedBy: 'fallback',
      gaveUp: ['timeout', 'timeout'],
      withinMs: WORST_MS,
    },
    {
      // 번역 묶음은 기록 종류(능력치 결정기의 답)를 기다린다
      name: 'Jev 무응답 + OpenAI 잔액 없음',
      outage: { ...openAi(QUOTA), jev: 'hang' },
      decidedBy: 'fallback',
      gaveUp: ['timeout', 'call_failed'],
      withinMs: JEV_TIMEOUT_MS,
    },
    {
      name: 'Jev 서버 오류 + OpenAI 키 거절 (401)',
      outage: { ...openAi(BAD_KEY), jev: SERVER_ERROR },
      decidedBy: 'fallback',
      gaveUp: ['call_failed', 'call_failed'],
      withinMs: 0,
    },
    {
      name: '둘 다 200이지만 엉뚱한 본문',
      outage: { ...openAi(HTML), jev: HTML },
      decidedBy: 'fallback',
      gaveUp: ['invalid_response', 'invalid_response'],
      withinMs: 0,
    },
  ])('$name', liveThrough);

  it('하루 비용 상한에 닿으면 OpenAI는 부르지 않고, 한국 자정에 되돌아온다', async () => {
    const server = await openServer();
    const phone = await server.newPhone();
    server.budget.spend(BUDGET_MICRO);

    const first = await writeAndKeep(phone, MATCHED);
    await expectStory(server, first.adventure, MATCHED, 'library');
    expect(stored(server, first.adventure.id).decision.decidedBy).toBe('jev'); // Jev는 OpenAI 돈이 아니다

    server.outside.breakDown({ jev: NO_BALANCE });
    const second = await writeAndKeep(phone, UNMATCHED);
    await expectStory(server, second.adventure, UNMATCHED, 'mock');
    expect(stored(server, second.adventure.id).decision).toMatchObject({ decidedBy: 'fallback', fallbackReason: 'budget' });
    expect(server.outside.openAiCalls).toBe(0);

    server.outside.recover();
    vi.setSystemTime(Date.parse('2026-12-25T15:00:00Z'));
    const third = await writeAndKeep(phone, MATCHED);
    await expectStory(server, third.adventure, MATCHED, 'openai');
  });

  it.each<ThemeId>(['hunter', 'murim'])('%s 테마로 쓰면 이야기도 그 테마에서 온다', async (theme) => {
    const server = await openServer();
    const phone = await server.newPhone();
    server.outside.breakDown({ ...openAi(QUOTA), jev: NO_BALANCE });
    for (const step of ['record', 'result', 'plan']) await phone.call('/me/tutorial', { method: 'POST', body: { step } });
    await phone.call('/me/theme', { method: 'PUT', body: { themeId: theme } });

    const matched = await writeAndKeep(phone, MATCHED);
    await expectStory(server, matched.adventure, MATCHED, 'library', theme);
    const unmatched = await writeAndKeep(phone, UNMATCHED);
    await expectStory(server, unmatched.adventure, UNMATCHED, 'mock', theme);
  });
});

/** 가장 나쁜 장애: 아무도 답하지 않는다 */
const ALL_HANG = { ...openAi('hang'), jev: 'hang' as const };

describe('둘 다 무응답일 때 앱이 포기하기 전에 끝난다', () => {
  it('결과를 기다리지 않고 저장을 눌러도 번역 묶음 이야기와 전리품으로 저장된다', async () => {
    const server = await openServer();
    const phone = await server.newPhone();
    server.outside.breakDown(ALL_HANG);
    const { adventure } = await phone.generate(MATCHED);
    expect(adventure.pending).toEqual(['stats', 'story']);

    const saved = await phone.save(adventure.id); // SETTLE_TIMEOUT_MS를 넘으면 앱의 보내기가 던진다
    await expectStory(server, saved.adventure, MATCHED, 'library');
    expect(saved.profileDelta.xpGained).toBe(saved.adventure.xpGained);
    const { items } = await phone.call('/inventory');
    for (const item of saved.adventure.loot) expect(items.find((i: Json) => i.id === item.id)?.quantity).toBe(item.quantity);
  });

  it('바로 광장에 올려도 카드에는 이야기만 있고, 쓴 문장은 남이 볼 수 없다', async () => {
    const server = await openServer();
    const [phone, other] = [await server.newPhone(), await server.newPhone()];
    server.outside.breakDown(ALL_HANG);
    const { adventure } = await phone.generate(MATCHED);
    const shared = await phone.call(`/adventures/${adventure.id}/share`, { method: 'POST', timeoutMs: SETTLE_MS });
    expect(libraryTitles('normal')).toContain(shared.post.adventureTitle);

    const feed = await other.call('/feed');
    expect(feed.posts.some((p: Json) => p.adventureTitle === shared.post.adventureTitle)).toBe(true);
    expect(JSON.stringify(feed)).not.toContain(MATCHED);
    for (const url of [`/entries/${adventure.entryId}`, `/adventures/${adventure.id}`]) {
      await expect(other.call(url)).rejects.toMatchObject({ status: 404 });
    }
    expect((await phone.call(`/entries/${adventure.entryId}`)).entry.rawText).toBe(MATCHED);
  });

  it('early를 모르는 옛 앱도 한 번에 다 채운 결과를 받는다', async () => {
    const server = await openServer();
    const phone = await server.newPhone();
    server.outside.breakDown(ALL_HANG);
    const { adventure, generatedBy, statsDecidedBy } = await phone.generate(MATCHED, false);
    expect({ generatedBy, statsDecidedBy }).toEqual({ generatedBy: 'library', statsDecidedBy: 'fallback' });
    await expectStory(server, adventure, MATCHED, 'library');
    await expectKept(phone, adventure, MATCHED);
  });

  it.each([
    ['결과 화면', { early: true }],
    ['대기열에서 바로 저장', { autoSave: true }],
  ])('계획 "그대로 했어"도 기록이 된다 — %s', async (_name, how) => {
    const server = await openServer();
    const phone = await server.newPhone();
    server.outside.breakDown(ALL_HANG);
    const { plan } = await phone.call('/me/plans', {
      method: 'POST',
      body: { date: DAY, startMin: 600, endMin: 660, part: 'evening', act: 'run', title: '러닝', consent: AGREED },
    });
    const xpOf = async () => {
      const { level, xp } = await phone.profile();
      return { level, xp };
    };
    const before = await xpOf();
    const answer = { method: 'POST', body: { result: 'kept', consent: AGREED, ...how }, timeoutMs: GENERATE_MS };
    const checked = await phone.call(`/me/plans/${plan.id}/check`, answer);
    const adventure = await phone.follow(checked.generated.adventure);
    expect(checked.plan).toMatchObject({ status: 'kept', entryId: adventure.entryId });
    await expectStory(server, adventure, '러닝', 'library');
    if (checked.saved) expect(checked.saved.profileDelta.xpGained).toBeGreaterThanOrEqual(adventure.xpGained);
    else await expectKept(phone, adventure, '러닝');
    const after = await xpOf();
    expect(after).not.toEqual(before);

    // 같은 답을 다시 보내도 기록·보상은 한 번이다
    expect((await phone.call(`/me/plans/${plan.id}/check`, answer)).alreadyChecked).toBe(true);
    expect(await xpOf()).toEqual(after);
  });
});

describe('셀카 캐릭터가 안 되면 윤슬 그대로', () => {
  it.each<{ name: string; image: Answer; reason: string; open: boolean; afterMs: number }>([
    { name: '잔액 없음', image: QUOTA, reason: 'closed', open: false, afterMs: 0 },
    { name: '연결 안 됨', image: 'offline', reason: 'failed', open: true, afterMs: 0 },
    { name: '무응답', image: 'hang', reason: 'failed', open: true, afterMs: IMAGE_TIMEOUT_MS },
  ])('$name', async ({ image, reason, open, afterMs }) => {
    const server = await openServer();
    const phone = await server.newPhone();
    server.outside.breakDown({ ...openAi(QUOTA), image });
    const view = async () => (await phone.call('/me/avatar')).avatar;

    const sent = await phone.call('/me/avatar/selfie', { method: 'POST', body: { data: SELFIE }, timeoutMs: 30_000 });
    expect(sent.avatar.job.state).toBe('making');
    // 그리는 동안에도, 안 된 뒤에도 기록과 캐릭터 화면은 그대로 돈다
    await writeAndKeep(phone, MATCHED);
    await vi.advanceTimersByTimeAsync(afterMs);
    await idle(() => false, 20);
    expect(await view()).toMatchObject({ current: null, job: { state: 'failed', reason }, selfiesLeft: 3, selfieOpen: open });
    await writeAndKeep(phone, UNMATCHED);

    // 닫혔던 셀카는 쉬는 시간 뒤에 다시 열린다
    await vi.advanceTimersByTimeAsync(BLOCK_MS + 1);
    expect((await view()).selfieOpen).toBe(true);
  });

  it('하루 비용 상한에 닿으면 보내기 전에 닫힌다', async () => {
    const server = await openServer();
    const phone = await server.newPhone();
    server.budget.spend(BUDGET_MICRO);
    await expect(phone.call('/me/avatar/selfie', { method: 'POST', body: { data: SELFIE } })).rejects.toMatchObject({
      status: 503,
      code: 'selfie_closed',
    });
    expect((await phone.call('/me/avatar')).avatar).toMatchObject({ current: null, selfieOpen: false });
    expect(server.outside.calls.image).toBe(0);
  });
});
