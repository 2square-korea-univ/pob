import { asc, desc, eq, sql } from 'drizzle-orm';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  AI_CONSENT,
  AVATAR_SHEET_ORDER,
  movedPlan,
  shiftIsoDate,
  todayIso,
  type AdventureResult,
  type AiConsentScope,
  type AiConsentView,
  type AvatarView,
  type Plan,
} from '../../packages/shared/src/index.js';
import { backfillStayHome, createAiConsent, isDisclosed, NoConsentError, openAiRecipients, recipientsOf } from '../src/ai/consent.js';
import { createApp } from '../src/app.js';
import { OpenAiImageGenerator, type AvatarImageGenerator } from '../src/avatar/imageClient.js';
import { loadAvatarKit } from '../src/avatar/kit.js';
import { encodePng } from '../src/avatar/raster.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { adventures, aiConsents, avatars, entries, plans, profiles, users } from '../src/db/schema.js';
import { ensureCatalog } from '../src/game/starter.js';
import { BudgetCappedStatDecider, OpenAiBudget } from '../src/llm/budget.js';
import { ClaudeAdventureProvider } from '../src/llm/claudeProvider.js';
import { FallbackProvider, libraryThenMock } from '../src/llm/index.js';
import { OPENROUTER_DECISIONS_URL, OpenRouterJevClient, TREG_DECIDE_URL, TregJevClient } from '../src/llm/jev/client.js';
import { JevStatDecider, type StatDecider, type StatDecisionRecord } from '../src/llm/jev/decider.js';
import { DEFAULT_JEV_MODEL } from '../src/llm/jev/questions.js';
import { LocalAdventureProvider } from '../src/llm/localProvider.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { OpenAiResponsesClient } from '../src/llm/openai/client.js';
import { OpenAiStatDecider } from '../src/llm/openai/statDecider.js';
import { OpenAiAdventureProvider } from '../src/llm/openai/translator.js';
import type { AdventureGenerationInput, AdventureGenerationProvider } from '../src/llm/provider.js';
import { selectStatDecider, StatDeciderChain } from '../src/llm/stats.js';
import { Operations } from '../src/ops/operations.js';

/**
 * 외부 AI로 나가는 길마다, 동의가 없으면 요청이 0건인지 본다 (docs/PRIVACY_AND_SAFETY.md 11절).
 *
 * 진짜 클라이언트와 결정기를 한 앱에 다 묶고 fetch만 가짜로 바꿔 실제로 나갈 주소와 본문을 받아 적는다 (네트워크·과금 없음).
 * 글은 모두 실패로 답해 한 기록이 넘어갈 수 있는 곳을 끝까지 지나가게 한다: Treg → OpenRouter → OpenAI 결정기, OpenAI 번역.
 * 0건 시험이 헛돌지 않게, 같은 길이 동의하면 정말 나가는지도 함께 본다.
 */

interface Saved {
  adventure: AdventureResult;
  profileDelta: { xpGained: number };
  inventoryDelta: unknown[];
}
/** 이 시험이 읽는 응답 칸 — 길마다 이 가운데 몇 개가 온다 */
interface Body extends Saved {
  error: { code: string; details: { consent: AiConsentView } };
  consent: AiConsentView;
  avatar: AvatarView;
  adventures: AdventureResult[];
  entry: { id: string };
  plan: Plan;
  plans: Plan[];
  generated: { adventure: AdventureResult };
  saved: Saved;
  alreadyChecked?: boolean;
}

// 1536×1024 시트를 진짜로 자르고 여섯 장을 다시 쓰는 시험이 있어, 바쁜 컴퓨터에서는 기본 5초를 넘긴다
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LIBRARY_DIR = path.resolve(HERE, '../translations');
const DAY = '2026-12-10';
const OPENAI_TEXT_URL = 'https://api.openai.com/v1/responses';
const OPENAI_IMAGE_URL = 'https://api.openai.com/v1/images/edits';

const TREG = 'Treg';
const OPENROUTER = 'OpenRouter';
const DECIDER = 'OpenAI 결정기';
const STORY = 'OpenAI 번역';
const SELFIE = 'OpenAI 셀카';
const COAT = 'OpenAI 코트';
const ALL_TEXT = [DECIDER, OPENROUTER, STORY, TREG].sort();

// ── 시험이 만든 그림 ───────────────────────────────────────────

/** 셀카 노릇을 하는 작은 PNG */
const SELFIE_PNG = (() => {
  const png = new PNG({ width: 48, height: 32 });
  for (let i = 0; i < 48 * 32; i++) png.data.set([(i * 5) % 256, 120, 90, 255], i * 4);
  return PNG.sync.write(png);
})();

/** 자홍 바탕 3×2 칸마다 몸 하나 — 그림 생성이 돌려주는 시트 흉내 (avatar.test.ts와 같은 모양) */
const SHEET_BASE64 = (() => {
  const W = 1536;
  const png = new PNG({ width: W, height: 1024 });
  for (let i = 0; i < W * 1024; i++) png.data.set([255, 0, 255, 255], i * 4);
  const fill = (x0: number, y0: number, x1: number, y1: number, rgb: [number, number, number]) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) png.data.set([...rgb, 255], (y * W + x) * 4);
  };
  for (let cell = 0; cell < 6; cell++) {
    const cx = (cell % 3) * 512 + 256;
    const bottom = Math.floor(cell / 3) * 512 + 480;
    fill(cx - 100, bottom - 400, cx + 100, bottom, [60, 30, 25]);
    fill(cx - 94, bottom - 394, cx + 94, bottom - 220, [120, 70, 50]);
    fill(cx - 94, bottom - 220, cx + 94, bottom - 6, [90, 150, 220]);
  }
  return PNG.sync.write(png).toString('base64');
})();

/** 전에 셀카로 만든 여섯 모습 파일 — 막는 검사가 빠지면 코트 시트를 정말 만들어 보낼 수 있게 진짜 그림을 둔다 */
let drawnBefore = '';
beforeAll(() => {
  drawnBefore = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-consent-drawn-'));
  const { hero } = loadAvatarKit();
  for (const mood of AVATAR_SHEET_ORDER) fs.writeFileSync(path.join(drawnBefore, `${mood}@2x.png`), encodePng(hero[mood]));
});

const folders: string[] = [];
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(() => {
  for (const dir of [drawnBefore, ...folders]) fs.rmSync(dir, { recursive: true, force: true });
});

// ── 바깥 ──────────────────────────────────────────────────────

interface Sent {
  place: string;
  url: string;
  /** JSON 본문, 그림이면 글 칸을 이은 것 */
  body: string;
  /** 보낸 그림 이름 */
  files: string[];
  /** 넘겨주는 주소를 만나면 어떻게 하는지 */
  redirect?: RequestInit['redirect'];
}

function read(url: string, init: RequestInit | undefined): Sent {
  if (init?.body instanceof FormData) {
    const files = init.body.getAll('image[]').map((f) => (f as File).name);
    const texts = [...init.body.entries()].filter(([, v]) => typeof v === 'string').map(([k, v]) => `${k}=${String(v)}`);
    const place = url !== OPENAI_IMAGE_URL ? url : files.some((f) => f.startsWith('selfie')) ? SELFIE : COAT;
    return { place, url, body: texts.join('\n'), files };
  }
  const body = String(init?.body ?? '');
  if (url === TREG_DECIDE_URL) return { place: TREG, url, body, files: [] };
  if (url === OPENROUTER_DECISIONS_URL) return { place: OPENROUTER, url, body, files: [] };
  if (url === OPENAI_TEXT_URL) {
    const { text } = JSON.parse(body) as { text: { format: { name: string } } };
    return { place: text.format.name === 'haru_stats' ? DECIDER : STORY, url, body, files: [] };
  }
  return { place: url, url, body, files: [] };
}

const json = (body: unknown, status = 200) => () => new Response(JSON.stringify(body), { status });
const DOWN = json({}, 500);

class Outside {
  readonly sent: Sent[] = [];
  /** 곳마다 답. 적지 않은 글은 실패(500), 그림은 시트 한 장 */
  answers: Record<string, () => Response> = {};
  private gates = new Map<string, Promise<void>>();

  /** 이 곳의 답을 붙잡는다 — 돌려준 함수를 부르면 답이 온다 */
  hold(place: string): () => void {
    let release = () => {};
    this.gates.set(place, new Promise<void>((resolve) => (release = resolve)));
    return () => {
      this.gates.delete(place);
      release();
    };
  }

  /** 이 곳으로 요청이 나갈 때까지 기다린다 */
  async until(place: string) {
    await vi.waitFor(() => expect(this.places()).toContain(place), { timeout: 30_000, interval: 5 });
  }

  places(): string[] {
    return this.sent.map((s) => s.place).sort();
  }

  count(place: string): number {
    return this.sent.filter((s) => s.place === place).length;
  }

  readonly fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const sent = { ...read(input instanceof Request ? input.url : String(input), init), redirect: init?.redirect };
    this.sent.push(sent);
    await this.gates.get(sent.place);
    const answer = this.answers[sent.place];
    if (answer) return answer();
    if (sent.place === SELFIE || sent.place === COAT) {
      return json({ data: [{ b64_json: SHEET_BASE64 }], usage: { input_tokens: 3000, output_tokens: 1372 } })();
    }
    return DOWN();
  }) as typeof fetch;
}

// ── 서버 ──────────────────────────────────────────────────────

interface Options {
  /** all: 글이 가는 곳을 한 줄로 다 묶는다. jev·openai: 운영 설정 그대로 고른 것 (llm/stats.ts) */
  stats?: 'all' | 'jev' | 'openai';
  recordsPerUser?: number;
  provider?: AdventureGenerationProvider;
  cappedProvider?: AdventureGenerationProvider;
  statDecider?: StatDecider;
  avatarGenerator?: AvatarImageGenerator;
}

async function openServer(options: Options = {}) {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const out = new Outside();
  // 클라이언트마다 끼우지 않고 전역을 바꾼다 — 몰래 fetch를 부르는 곳이 있어도 여기 적힌다
  vi.stubGlobal('fetch', out.fetch);
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const quiet = () => {};
  const budget = new OpenAiBudget(db, { recordsPerUser: options.recordsPerUser ?? 30, dailyMicroUsd: 5_000_000 }, Date.now, quiet);
  const onCost = (micro: number) => budget.spend(micro);
  const client = new OpenAiResponsesClient({ apiKey: 'sk-test', log: quiet, onCost });
  const jev = (c: TregJevClient | OpenRouterJevClient) => new JevStatDecider({ client: c, model: DEFAULT_JEV_MODEL, log: quiet });
  const asksJev = [jev(new TregJevClient('treg-test')), jev(new OpenRouterJevClient('or-test'))];
  const stats =
    (options.stats ?? 'all') === 'all'
      ? {
          decider: new StatDeciderChain([...asksJev, new OpenAiStatDecider({ client, model: 'gpt-6.1-terra', log: quiet })]),
          withoutOpenAi: new StatDeciderChain([...asksJev, new BudgetCappedStatDecider()]),
        }
      : selectStatDecider({
          setting: options.stats as 'jev' | 'openai',
          openAiClient: client,
          openAiModel: 'gpt-6.1-terra',
          jev: { provider: 'treg', tregToken: 'treg-test', log: quiet },
          log: quiet,
        });
  const ops = new Operations({ db, budget, log: quiet });
  const clock = { ms: Date.now() };
  /** 나이로 막힌 계정 (운영은 나이 구간에서 정한다) */
  const blocked = new Set<string>();
  /** 허락을 몇 번까지 물을 수 있는지 — 그다음부터는 안 된다. 시작할 때와 보내기 바로 앞을 가른다 */
  const asks = { left: Infinity };
  const avatarDir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-consent-'));
  folders.push(avatarDir);
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider:
      options.provider ?? new FallbackProvider(new OpenAiAdventureProvider({ client, model: 'gpt-6.2-sol', log: quiet }), libraryThenMock(LIBRARY_DIR)),
    cappedProvider: options.cappedProvider ?? libraryThenMock(LIBRARY_DIR),
    domesticProvider: libraryThenMock(LIBRARY_DIR),
    statDecider: options.statDecider ?? stats.decider,
    cappedStatDecider: stats.withoutOpenAi,
    ageAllowsOverseas: (userId) => !blocked.has(userId) && asks.left-- > 0,
    openAiBudget: budget,
    clock: () => clock.ms,
    avatarDir,
    avatarGenerator:
      options.avatarGenerator ?? new OpenAiImageGenerator({ apiKey: 'sk-test', model: 'gpt-image-2', quality: 'medium', log: quiet, onCost }),
    avatarDailyMicroUsd: 2_000_000,
    ops,
    quiet: true,
    rateLimits: false,
  });

  /** 응답 뒤에 이어 하는 일(능력치·이야기·셀카·코트)이 모두 끝날 때까지 */
  const settle = () => ops.drain(45_000);

  async function signUp() {
    const auth = (await (await app.request('/auth/anonymous', { method: 'POST' })).json()) as { token: string; user: { id: string } };
    const id = auth.user.id;
    const call = async (method: string, url: string, body?: unknown): Promise<{ status: number; json: Body }> => {
      const res = await app.request(url, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      return { status: res.status, json: (await res.json()) as Body };
    };
    const answer = (scope: AiConsentScope, granted: boolean, version: string | null = AI_CONSENT[scope].version) =>
      call('PUT', '/me/ai-consent', { scope, granted, ...(version === null ? {} : { version }) });
    const agree = async (...scopes: AiConsentScope[]) => {
      for (const scope of scopes) expect((await answer(scope, true)).status).toBe(200);
    };
    const withdraw = async (...scopes: AiConsentScope[]) => {
      for (const scope of scopes) expect((await answer(scope, false)).status).toBe(200);
    };
    const consent = async () => (await call('GET', '/me/ai-consent')).json.consent;
    const avatar = async () => (await call('GET', '/me/avatar')).json.avatar;
    const sendSelfie = () => call('POST', '/me/avatar/selfie', { data: SELFIE_PNG.toString('base64') });

    /** 앱처럼 뒤 작업을 이어 받고 나만 보기로 저장한다 */
    const finish = async (first: AdventureResult): Promise<AdventureResult> => {
      let adventure = first;
      while (adventure.pending?.length) {
        ({ adventure } = (await call('GET', `/adventures/${adventure.id}/wait?pending=${adventure.pending.join(',')}&timeoutMs=5000`)).json);
      }
      const saved = await call('POST', `/adventures/${adventure.id}/save`);
      expect(saved.status).toBe(200);
      expect(saved.json.profileDelta.xpGained).toBeGreaterThan(0);
      expect(saved.json.inventoryDelta.length).toBeGreaterThan(0);
      return adventure;
    };
    /** 앱의 api.generateAdventure (src/api/client.ts) */
    const write = async (rawText: string, extra: object = {}) => {
      const res = await call('POST', '/adventures/generate', {
        rawText,
        moodTags: ['tired'],
        date: DAY,
        localMin: 21 * 60,
        locale: 'ko-KR',
        early: true,
        ...extra,
      });
      expect(res.status).toBe(201);
      return res.json.adventure;
    };
    const plan = async (title: string, id?: string) => {
      const res = await call('POST', '/me/plans', { ...(id ? { id } : {}), date: DAY, startMin: 19 * 60, endMin: 20 * 60, act: 'run', title });
      expect(res.status).toBe(201);
      db.update(plans).set({ createdAt: new Date(Date.now() - 2 * 3_600_000).toISOString() }).where(eq(plans.id, res.json.plan.id)).run();
      return res.json.plan.id;
    };

    return { id, token: auth.token, call, answer, agree, withdraw, consent, avatar, sendSelfie, finish, write, plan };
  }

  const consentRows = (userId: string) => db.select().from(aiConsents).where(eq(aiConsents.userId, userId)).orderBy(asc(aiConsents.id)).all();
  const decisionOf = (adventureId: string) =>
    JSON.parse(db.select().from(adventures).where(eq(adventures.id, adventureId)).get()!.statDecisionJson!) as StatDecisionRecord;
  /** 옛 글에 답한 줄 */
  const answeredBefore = (userId: string, scope: AiConsentScope, granted: boolean) =>
    db.insert(aiConsents).values({ userId, scope, granted, version: `${scope}-2026-01-01`, createdAt: '2026-01-01T00:00:00.000Z' }).run();
  /** 전에 셀카로 만든 캐릭터가 있고 코트 차림은 아직 없는 사람. 첫 레벨업은 지났다 */
  const hasSelfieCharacter = (userId: string) => {
    const key = crypto.randomBytes(16).toString('hex');
    fs.cpSync(drawnBefore, path.join(avatarDir, key), { recursive: true });
    const at = new Date().toISOString();
    db.insert(avatars).values({ userId, imageKey: key, source: 'selfie', imageCreatedAt: at, selfieCount: 1, createdAt: at, updatedAt: at }).run();
    db.update(profiles).set({ level: 2 }).where(eq(profiles.userId, userId)).run();
    return key;
  };

  return { db, app, out, ops, budget, blocked, asks, clock, avatarDir, settle, signUp, consentRows, decisionOf, answeredBefore, hasSelfieCharacter };
}

type Server = Awaited<ReturnType<typeof openServer>>;
type Person = Awaited<ReturnType<Server['signUp']>>;

// ── 나가는 길 ──────────────────────────────────────────────────

/** 기록 원문이 나갈 수 있는 길 전부. 앱이 실제로 보내는 차례와 본문 그대로, 저장까지 하고 결과를 돌려준다 */
const RECORD_ROUTES: readonly (readonly [string, (p: Person) => Promise<AdventureResult>])[] = [
  ['기록 (early true, 지금 앱)', async (p) => p.finish(await p.write('스쿼시 치고 왔다'))],
  ['기록 (early 없이, 옛 앱)', async (p) => p.finish(await p.write('스쿼시 치고 왔다', { early: false }))],
  [
    '써 둔 기록으로 만들기 (entryId)',
    async (p) => {
      const { entry } = (await p.call('POST', '/entries', { rawText: '스쿼시 치고 왔다', date: DAY })).json;
      const res = await p.call('POST', '/adventures/generate', { entryId: entry.id, early: true });
      expect(res.status).toBe(201);
      return p.finish(res.json.adventure);
    },
  ],
  [
    '계획 "그대로 했어"',
    async (p) => {
      const res = await p.call('POST', `/me/plans/${await p.plan('스쿼시')}/check`, { result: 'kept', early: true });
      expect(res.status).toBe(201);
      return p.finish(res.json.generated.adventure);
    },
  ],
  [
    '계획 "바꿔서 했어"',
    async (p) => {
      const res = await p.call('POST', `/me/plans/${await p.plan('스쿼시')}/check`, { result: 'changed', text: '동네를 걸었다', early: true });
      expect(res.status).toBe(201);
      return p.finish(res.json.generated.adventure);
    },
  ],
  // 대기열 — src/state/Plans.tsx send: 계획을 만들고 autoSave로 답한다 (결과 화면이 없어 서버가 바로 저장한다)
  ...(['kept', 'changed'] as const).map(
    (result) =>
      [
        `못 보낸 계획 답 다시 보내기 (${result})`,
        async (p: Person) => {
          const id = await p.plan('스쿼시', crypto.randomUUID());
          const body = { result, ...(result === 'changed' ? { text: '동네를 걸었다' } : {}), autoSave: true };
          const res = await p.call('POST', `/me/plans/${id}/check`, body);
          expect(res.status).toBe(201);
          expect(res.json.saved.profileDelta.xpGained).toBeGreaterThan(0);
          expect(res.json.saved.inventoryDelta.length).toBeGreaterThan(0);
          // 같은 답을 또 보내도 새로 만들지 않는다
          expect((await p.call('POST', `/me/plans/${id}/check`, body)).json.alreadyChecked).toBe(true);
          return res.json.saved.adventure;
        },
      ] as const,
  ),
  // 대기열 — src/state/AppState.tsx sendQueuedRecords: 앱이 정한 id와 쓴 때를 붙여 보내고, 이야기를 기다리지 않고 저장한다
  [
    '못 보낸 기록 다시 보내기',
    async (p) => {
      const body = { id: crypto.randomUUID(), date: todayIso(), writtenAt: new Date(Date.now() - 3_600_000).toISOString() };
      const first = await p.write('스쿼시 치고 왔다', body);
      const saved = await p.call('POST', `/adventures/${first.id}/save`);
      expect(saved.status).toBe(200);
      expect(saved.json.profileDelta.xpGained).toBeGreaterThan(0);
      // 응답을 못 받은 줄 알고 또 보내면 같은 결과를 준다
      const again = await p.call('POST', '/adventures/generate', { rawText: '스쿼시 치고 왔다', moodTags: ['tired'], locale: 'ko-KR', early: true, ...body });
      expect([again.status, again.json.adventure.id]).toEqual([200, first.id]);
      return again.json.adventure;
    },
  ],
];

/** 기록이 끝까지 됐는지 — 이야기·능력치·전리품이 있고, 일지에 남았다 */
async function expectWhole(p: Person, adventure: AdventureResult) {
  expect(adventure.pending).toBeUndefined();
  expect(adventure.title.length).toBeGreaterThan(0);
  expect(adventure.narrative.length).toBeGreaterThan(0);
  expect(adventure.statDeltas.length).toBeGreaterThan(0);
  expect(adventure.loot.length).toBeGreaterThan(0);
  expect(adventure.xpGained).toBeGreaterThan(0);
  const journal = (await p.call('GET', '/adventures')).json.adventures;
  expect(journal.map((a) => a.id)).toContain(adventure.id);
}

/** 외부로 보내면 안 되는 사람 — 두 자료 모두 */
const SILENT: readonly (readonly [string, (t: Server, p: Person) => Promise<void>])[] = [
  ['답한 적 없음', async () => {}],
  ['보내지 않겠다고 함', async (_t, p) => p.withdraw('record', 'selfie')],
  [
    '동의했다가 거둠',
    async (_t, p) => {
      await p.agree('record', 'selfie');
      await p.withdraw('record', 'selfie');
    },
  ],
  [
    '옛 글에 동의함',
    async (t, p) => {
      t.answeredBefore(p.id, 'record', true);
      t.answeredBefore(p.id, 'selfie', true);
    },
  ],
  [
    '동의했지만 나이로 막힘',
    async (t, p) => {
      await p.agree('record', 'selfie');
      t.blocked.add(p.id);
    },
  ],
];

// ── 1. 상태 × 나가는 길 ────────────────────────────────────────

describe.each(SILENT)('외부로 보내지 않는다 — %s', (_name, prepare) => {
  it.each(RECORD_ROUTES)('%s: 요청 0건, 기록은 끝까지 된다', async (_route, run) => {
    const t = await openServer();
    const p = await t.signUp();
    await prepare(t, p);
    const adventure = await run(p);
    await t.settle();
    expect(t.out.sent).toEqual([]);
    await expectWhole(p, adventure);
    // 부르려다 만 것도 아니다 — 처음부터 서버 안에서 만들었다
    expect(t.decisionOf(adventure.id)).toMatchObject({ decidedBy: 'fallback', fallbackReason: 'no_consent' });
    expect(t.decisionOf(adventure.id).route).toBeUndefined();
    expect(t.db.select().from(adventures).where(eq(adventures.id, adventure.id)).get()!.generatedBy).toMatch(/^(library|mock)$/);
  });

  it('셀카: 503으로 닫혀 있고 요청 0건, 색 고르기는 코트 차림까지 된다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    await prepare(t, p);
    const before = await p.avatar();
    expect(before.selfieOpen).toBe(false);
    const res = await p.sendSelfie();
    expect([res.status, res.json.error.code]).toEqual([503, 'selfie_closed']);
    const picked = await p.call('PUT', '/me/avatar/picks', { hair: 'black', outfit: 'red' });
    expect(picked.status).toBe(200);
    expect(picked.json.avatar.current?.source).toBe('picked');
    await t.settle();
    expect((await p.avatar()).current?.coatKey).toMatch(/^[0-9a-f]{32}$/);
    expect(t.out.sent).toEqual([]);
  });

  it('코트: 셀카 캐릭터가 있어도 열어 보기·선물 열기·코트 입기가 그리기를 시작하지 않는다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    await prepare(t, p);
    const key = t.hasSelfieCharacter(p.id);
    expect(await p.avatar()).toMatchObject({ coatMaking: false, current: { key, coatKey: null } });
    expect((await p.call('POST', '/me/first-reward/open')).status).toBe(200);
    expect((await p.avatar()).coatMaking).toBe(false);
    for (const worn of [false, true]) expect((await p.call('PUT', '/me/first-reward/coat', { worn })).status).toBe(200);
    expect(await p.avatar()).toMatchObject({ coatMaking: false, current: { key, source: 'selfie', coatKey: null } });
    await t.settle();
    expect(t.out.sent).toEqual([]);
    // 오늘은 못 그린다고 적어 두지 않는다 — 동의하면 바로 그릴 수 있어야 한다
    expect(t.db.select().from(avatars).get()!.coatFailedAt).toBeNull();
  });
});

// ── 2. 이미 쓰던 사람과 옛 앱 ──────────────────────────────────

describe('이미 쓰던 사람', () => {
  it('답한 줄이 없는 계정과 동의를 모르는 옛 앱도 기록이 끝까지 되고, 새 앱은 둘 다 물어야 한다고 안다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    // 업데이트 전부터 있던 것: 저장한 기록들과 셀카 캐릭터. /me/ai-consent는 한 번도 부르지 않는다
    await p.finish(await p.write('헬스장에서 운동했다', { early: false }));
    const key = t.hasSelfieCharacter(p.id);
    expect(t.consentRows(p.id)).toEqual([]);

    for (const [, run] of RECORD_ROUTES.slice(0, 2)) await expectWhole(p, await run(p));
    const avatar = await p.avatar();
    // 옛 앱은 selfieOpen만 읽고 색 고르기를 연다. 지금 캐릭터는 그대로다
    expect(avatar).toMatchObject({ selfieOpen: false, selfieAsk: true, current: { key, source: 'selfie' } });
    expect((await p.sendSelfie()).status).toBe(503);
    expect((await p.avatar()).current?.key).toBe(key);
    await t.settle();
    expect(t.out.sent).toEqual([]);
    expect(t.consentRows(p.id)).toEqual([]);

    const unanswered = { granted: false, ask: true, canTurnOn: true, answer: null, decidedAt: null };
    expect(await p.consent()).toEqual({ record: unanswered, selfie: unanswered });
  });

  it('동의하기 전에 쓴 기록의 원문은 나중에 동의해도 나가지 않는다 (지어낸 이야기만 간다)', async () => {
    const t = await openServer();
    const p = await t.signUp();
    await p.finish(await p.write('은하코트에서 스쿼시 치고 왔다'));
    await p.agree('record');
    await p.finish(await p.write('동네를 걸었다'));
    expect(t.out.places()).toEqual(ALL_TEXT);
    for (const { place, body } of t.out.sent) expect(body, place).not.toContain('은하코트');
  });
});

// ── 3. 동의하면 나가고, 두 동의는 서로 새지 않는다 ───────────────

describe('동의하면 나간다', () => {
  it.each(RECORD_ROUTES)('기록만 동의 — %s: 글 쪽 네 곳 모두, 그림은 0건', async (_route, run) => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('record');
    await expectWhole(p, await run(p));
    await t.settle();
    expect(t.out.places()).toEqual(ALL_TEXT);
  });

  it('기록만 동의하면 셀카와 코트는 0건이다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('record');
    expect(await p.avatar()).toMatchObject({ selfieOpen: false, selfieAsk: true });
    expect((await p.sendSelfie()).status).toBe(503);
    t.db.delete(avatars).run();
    t.hasSelfieCharacter(p.id);
    expect((await p.avatar()).coatMaking).toBe(false);
    expect((await p.call('POST', '/me/first-reward/open')).status).toBe(200);
    await t.settle();
    expect(t.out.sent).toEqual([]);
  });

  it('셀카만 동의하면 셀카와 코트만 나가고 기록 글은 0건이다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('selfie');
    for (const [, run] of RECORD_ROUTES.slice(0, 2)) await expectWhole(p, await run(p));
    expect(t.out.sent).toEqual([]);

    expect(await p.avatar()).toMatchObject({ selfieOpen: true, selfieAsk: false });
    expect((await p.sendSelfie()).status).toBe(202);
    await t.settle();
    expect(t.out.sent.map((s) => [s.place, s.files])).toEqual([
      [SELFIE, ['selfie.png', 'style.png']],
      [COAT, ['avatar.png', 'coat.png']],
    ]);
    expect((await p.avatar()).current).toMatchObject({ source: 'selfie', coatKey: expect.stringMatching(/^[0-9a-f]{32}$/) });
  });

  it('외부 AI가 답하면 그 답을 쓴다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('record');
    const statKeys = ['health', 'intellect', 'emotion', 'social', 'will', 'recovery', 'luck', 'fatigue'];
    t.out.answers[TREG] = json({
      model: DEFAULT_JEV_MODEL,
      answers: Object.fromEntries(statKeys.map((k) => [k, { type: 'score', score: k === 'health' ? 3 : 0, confidence: 0.9 }])),
    });
    const story = {
      structure: { want: '치고 싶었다', effort: '힘껏 쳤다', outcome: '이겼다' },
      scene: '벽을 두드리는 북채',
      title: '메아리 벽의 북소리',
      narrative: ['메아리 벽 앞에서 북채를 들었어요.', '벽이 먼저 박자를 놓쳤어요.'],
      subtitle: '벽과 박자를 맞춘 날이에요.',
      titleSlot: 'workout',
      shareCardText: '메아리 벽과 박자를 맞췄어요.',
      loot: ['workout'],
      heroTheme: 'dawn',
    };
    t.out.answers[STORY] = json({
      status: 'completed',
      model: 'gpt-6.2-sol',
      output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(story) }] }],
      usage: { input_tokens: 2500, output_tokens: 300 },
    });
    const adventure = await p.finish(await p.write('스쿼시 치고 왔다'));
    expect(adventure.title).toBe(story.title);
    expect(t.decisionOf(adventure.id).decidedBy).toBe('jev');
    // Treg가 정했으면 다음 결정기에는 묻지 않는다
    expect(t.out.places()).toEqual([STORY, TREG].sort());
  });
});

describe('거절하고 쓴 글(stayHome)은 동의가 남아 있어도 나가지 않는다', () => {
  // 앱이 거절을 저장하지 못했거나, 쌓아 둔 글이 동의한 뒤에 온다 (src/state/aiConsentFlow.ts AskAnswer 'home')
  const ROUTES: readonly (readonly [string, (p: Person) => Promise<AdventureResult>])[] = [
    ['기록', async (p) => p.finish(await p.write('스쿼시 치고 왔다', { stayHome: true }))],
    ['못 보낸 기록 다시 보내기', async (p) => p.finish(await p.write('스쿼시 치고 왔다', { stayHome: true, id: crypto.randomUUID(), date: todayIso() }))],
    [
      '계획 "그대로 했어"',
      async (p) => p.finish((await p.call('POST', `/me/plans/${await p.plan('스쿼시')}/check`, { result: 'kept', early: true, stayHome: true })).json.generated.adventure),
    ],
    [
      '못 보낸 계획 답 다시 보내기',
      async (p) => (await p.call('POST', `/me/plans/${await p.plan('스쿼시')}/check`, { result: 'changed', text: '동네를 걸었다', autoSave: true, stayHome: true })).json.saved.adventure,
    ],
  ];
  it.each(ROUTES)('%s', async (_name, run) => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('record', 'selfie');
    await expectWhole(p, await run(p));
    await t.settle();
    expect(t.out.sent).toEqual([]);
    expect(t.budget.recordsToday(p.id)).toBe(0);
    // 그 글만이다 — 다음 글은 동의대로 나간다
    await p.finish(await p.write('헬스장에서 운동했다'));
    await t.settle();
    expect(t.out.places()).toEqual(ALL_TEXT);
  });

  it('표시는 기록에 남는다 — 나중에 표시 없이 다시 만들어도 나가지 않는다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('record');
    const first = await p.finish(await p.write('스쿼시 치고 왔다', { stayHome: true }));
    const again = await p.call('POST', '/adventures/generate', { entryId: first.entryId, early: true });
    expect(again.status).toBe(201);
    await p.finish(again.json.adventure);
    await t.settle();
    expect(t.out.sent).toEqual([]);
  });

  it('이미 있던 기록을 거절하고 다시 보내면 그때부터 나가지 않는다. 다음에 표시가 없어도 풀리지 않는다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('record');
    const { entry } = (await p.call('POST', '/entries', { rawText: '스쿼시 치고 왔다', date: DAY })).json;
    for (const extra of [{ stayHome: true }, {}, { stayHome: false }]) {
      const res = await p.call('POST', '/adventures/generate', { entryId: entry.id, early: true, ...extra });
      expect(res.status).toBe(201);
      await p.finish(res.json.adventure);
      expect(t.db.select().from(entries).where(eq(entries.id, entry.id)).get()!.stayHome).toBe(true);
    }
    await t.settle();
    expect(t.out.sent).toEqual([]);
  });

  it('만들다 끊겨 같은 id로 다시 온 기록도 표시가 붙는다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('record');
    const id = crypto.randomUUID();
    const at = new Date().toISOString();
    t.db.insert(entries).values({ id, userId: p.id, rawText: '스쿼시 치고 왔다', date: todayIso(), createdAt: at, updatedAt: at }).run();
    await p.finish(await p.write('스쿼시 치고 왔다', { id, date: todayIso(), stayHome: true }));
    await t.settle();
    expect(t.out.sent).toEqual([]);
  });

  it('거절하고 쓴 할 일 기록이 만든 계획은 "그대로 했어"도 나가지 않는다. 새로 쓴 글과 직접 넣은 계획은 동의대로 나간다', async () => {
    const t = await openServer();
    const check = async (p: Person, id: string, body: object) => {
      const res = await p.call('POST', `/me/plans/${id}/check`, { early: true, ...body });
      expect(res.status).toBe(201);
      await p.finish(res.json.generated.adventure);
      await t.settle();
      return t.out.sent.splice(0);
    };
    /** "스쿼시 치러 갑니다"를 거절하고 쓴 사람과, 서버가 거기서 뽑아 넣은 계획 "스쿼시" */
    const intend = async () => {
      const p = await t.signUp();
      await p.agree('record');
      await p.write('스쿼시 치러 갑니다', { moodTags: [], stayHome: true });
      await t.settle();
      const made = t.db.select().from(plans).where(eq(plans.userId, p.id)).get()!;
      expect(made).toMatchObject({ title: '스쿼시', status: 'planned', sourceEntryId: expect.any(String) });
      return [p, made.id] as const;
    };
    expect(await check(...(await intend()), { result: 'kept' })).toEqual([]);

    const changed = await check(...(await intend()), { result: 'changed', text: '동네를 걸었다' });
    expect(changed.map((s) => s.place).sort()).toEqual(ALL_TEXT);
    for (const { place, body } of changed) expect(body, place).not.toContain('스쿼시');

    const typed = await t.signUp();
    await typed.agree('record');
    expect((await check(typed, await typed.plan('스쿼시'), { result: 'kept' })).map((s) => s.place).sort()).toEqual(ALL_TEXT);
  });

  it('거절하고 쓴 글에서 나온 계획은 다른 날로 옮겨도 나가지 않는다 — 처음에 표시가 없던 기록에 나중에 붙어도 같다', async () => {
    const t = await openServer();
    for (const marked of ['처음부터', '나중에']) {
      const p = await t.signUp();
      await p.agree('record');
      const { entryId } = await p.write('스쿼시 치러 갑니다', { moodTags: [], stayHome: marked === '처음부터' });
      if (marked === '나중에') await p.call('POST', '/adventures/generate', { entryId, early: true, stayHome: true });
      await t.settle();
      t.out.sent.splice(0);
      const [made] = (await p.call('GET', `/me/plans?from=${DAY}&to=${shiftIsoDate(DAY, 2)}`)).json.plans;
      expect(made, marked).toMatchObject({ title: '스쿼시', stayHome: true });
      // 앱의 "내일로 옮기기" (계획 탭 carry)
      const moved = (await p.call('POST', '/me/plans', movedPlan(made!, shiftIsoDate(DAY, 1)))).json.plan;
      expect(moved.stayHome).toBe(true);
      const res = await p.call('POST', `/me/plans/${moved.id}/check`, { result: 'kept', early: true });
      expect(res.status).toBe(201);
      await p.finish(res.json.generated.adventure);
      await t.settle();
      expect(t.out.sent, marked).toEqual([]);
    }
  });

  it('표시를 모르는 옛 앱이 내일로 옮긴 계획에도 표시가 따라가고, 같은 이름을 직접 넣으면 붙지 않는다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('record');
    await p.write('스쿼시 치러 갑니다', { moodTags: [], stayHome: true });
    await t.settle();
    const made = t.db.select().from(plans).where(eq(plans.userId, p.id)).get()!;
    const add = async (extra: object) =>
      (await p.call('POST', '/me/plans', { ...tomorrow, ...extra })).json.plan.stayHome;
    const tomorrow = { date: shiftIsoDate(DAY, 1), startMin: made.startMin, endMin: made.endMin, act: 'other', title: '스쿼시' };
    expect(await add({})).toBeUndefined(); // 아직 옮긴 것이 아니다
    expect((await p.call('POST', `/me/plans/${made.id}/check`, { result: 'skipped' })).status).toBe(200);
    expect(await add({})).toBe(true);
    // 새 앱이 넣은 것, 몇 주 뒤나 다른 시각에 넣은 것, 다른 이름은 옮긴 것이 아니다
    expect(await add({ stayHome: false })).toBeUndefined();
    expect(await add({ date: shiftIsoDate(DAY, 21) })).toBeUndefined();
    expect(await add({ startMin: 60, endMin: 120 })).toBeUndefined();
    expect(await add({ title: '걷기' })).toBeUndefined();
    const other = await t.signUp();
    expect((await other.call('POST', '/me/plans', tomorrow)).json.plan.stayHome).toBeUndefined();
  });

  it('이름을 다른 것으로 바꾼 계획은 거절하고 쓴 글에서 나온 이름이 아니다. 시각만 바꾸면 그대로다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('record');
    await p.write('스쿼시 치러 갑니다', { moodTags: [], stayHome: true });
    await t.settle();
    const { id } = t.db.select().from(plans).where(eq(plans.userId, p.id)).get()!;
    const patch = async (body: object) => (await p.call('PATCH', `/me/plans/${id}`, body)).json.plan.stayHome;
    expect(await patch({ startMin: 600, endMin: 660 })).toBe(true);
    expect(await patch({ title: '스쿼시' })).toBe(true);
    expect(await patch({ act: 'walk', title: '걷기' })).toBeUndefined();
  });

  it('동의를 묻기 전 버전으로 되돌려 둔 동안 거절한 사람이 쓴 글에는 서버가 다시 켜질 때 표시가 붙는다', async () => {
    const t = await openServer();
    const [refused, agreed, silent] = [await t.signUp(), await t.signUp(), await t.signUp()];
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 25, 0, minute)).toISOString();
    const answer = (userId: string, granted: boolean, minute: number) =>
      t.db.insert(aiConsents).values({ userId, scope: 'record', granted, version: AI_CONSENT.record.version, createdAt: at(minute) }).run();
    const write = (userId: string, id: string, minute: number) => {
      t.db.insert(entries).values({ id, userId, rawText: '스쿼시 치러 갑니다', date: DAY, createdAt: at(minute), updatedAt: at(minute) }).run();
      t.db
        .insert(plans)
        .values({ id: `p-${id}`, userId, date: DAY, startMin: 600, endMin: 660, act: 'other', title: '스쿼시', status: 'planned', sourceEntryId: id, stayHome: null, createdAt: at(minute), updatedAt: at(minute) })
        .run();
    };
    write(refused.id, 'before', 1);
    answer(refused.id, false, 2);
    write(refused.id, 'while', 3);
    answer(refused.id, true, 4);
    write(refused.id, 'after', 5);
    answer(agreed.id, true, 2);
    t.db.insert(aiConsents).values({ userId: agreed.id, scope: 'selfie', granted: false, createdAt: at(3) }).run();
    write(agreed.id, 'agreed', 4);
    write(silent.id, 'silent', 3);
    expect(backfillStayHome(t.db)).toBe(1);
    expect(t.db.select().from(entries).all().filter((e) => e.stayHome).map((e) => e.id)).toEqual(['while']);
    expect(t.db.select().from(plans).all().filter((e) => e.stayHome).map((e) => e.id)).toEqual(['p-while']);
    expect(backfillStayHome(t.db)).toBe(0);
    expect(fs.readFileSync(path.join(HERE, '../src/index.ts'), 'utf8')).toContain('backfillStayHome(db)');
  });

  it('되돌려 둔 동안 내일로 옮긴 계획에도 표시가 붙는다 — 또 옮긴 것까지. 새 버전이 넣거나 이름을 바꾼 계획은 건드리지 않는다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('record');
    await p.write('스쿼시 치러 갑니다', { moodTags: [], stayHome: true });
    await t.settle();
    const made = t.db.select().from(plans).where(eq(plans.userId, p.id)).get()!;
    t.db.update(plans).set({ status: 'skipped' }).where(eq(plans.id, made.id)).run();
    /** 원래 계획에서 며칠 뒤의 같은 계획. 앞 버전이 넣은 것은 표시 칸이 비어 있다 */
    const put = (id: string, days: number, extra: Partial<typeof made> = {}) =>
      t.db.insert(plans).values({ ...made, id, date: shiftIsoDate(made.date, days), status: 'planned', sourceEntryId: null, stayHome: null, ...extra }).run();
    const other = await t.signUp();
    put('또 옮긴 것', 2);
    put('옮긴 것', 1, { status: 'skipped' });
    put('이틀 띄운 것', 4);
    put('다른 시각', 1, { startMin: made.startMin + 60, endMin: made.endMin + 60 });
    put('다른 이름', 1, { title: '걷기' });
    put('다른 사람', 1, { userId: other.id });
    put('새 버전이 넣은 것', 1, { stayHome: false });
    put('이름을 바꾼 것', 0, { title: '걷기', stayHome: false, sourceEntryId: made.sourceEntryId });
    expect(backfillStayHome(t.db)).toBe(0); // 기록에는 이미 표시가 있다
    const rows = t.db.select().from(plans).all();
    expect(rows.filter((r) => r.stayHome).map((r) => r.id)).toEqual([made.id, '또 옮긴 것', '옮긴 것']);
    expect(rows.filter((r) => r.stayHome === null)).toEqual([]);

    const res = await p.call('POST', '/me/plans/또 옮긴 것/check', { result: 'kept', early: true });
    expect(res.status).toBe(201);
    await p.finish(res.json.generated.adventure);
    await t.settle();
    expect(t.out.sent).toEqual([]);
  });

  it('이 칸을 모르는 앞 버전이 넣은 계획은 표시가 비어 있고, 이 버전이 넣은 것은 늘 정해져 있다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    const id = await p.plan('스쿼시');
    expect(t.db.select().from(plans).where(eq(plans.id, id)).get()!.stayHome).toBe(false);
    t.db.run(sql`insert into plans (id, user_id, date, start_min, end_min, act, title, created_at, updated_at)
      values ('old', ${p.id}, ${DAY}, 600, 660, 'other', '스쿼시', ${DAY}, ${DAY})`);
    expect(t.db.select().from(plans).where(eq(plans.id, 'old')).get()!.stayHome).toBeNull();
  });

  it('거절해 둔 사람의 글은 표시 없이 와도(옛 앱) 거절하고 쓴 글이다 — 나중에 동의해도 그 글과 그 글이 만든 계획은 나가지 않는다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('record');
    await p.withdraw('record');
    const { entryId } = await p.write('스쿼시 치러 갑니다', { moodTags: [] });
    await t.settle();
    const made = t.db.select().from(plans).where(eq(plans.userId, p.id)).get()!;
    await p.agree('record');
    expect((await p.call('POST', '/adventures/generate', { entryId, early: true })).status).toBe(201);
    await p.finish((await p.call('POST', `/me/plans/${made.id}/check`, { result: 'kept', early: true })).json.generated.adventure);
    await t.settle();
    expect(t.out.sent).toEqual([]);
  });

  it('서버 안에서 만든 이야기는 나중에 동의한 기록에 최근 이야기로 실리지 않는다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    const home = await p.finish(await p.write('스쿼시 치고 왔다'));
    await p.agree('record');
    t.out.answers[STORY] = json({ output: [], usage: {} }, 500);
    await p.finish(await p.write('동네를 걸었다'));
    await t.settle();
    expect(t.out.places()).toEqual(ALL_TEXT);
    // 이 컴퓨터의 로컬 LLM이 쓴 이야기도 서버 안에서 만든 것이다
    t.db.update(adventures).set({ generatedBy: 'local' }).where(eq(adventures.id, home.id)).run();
    await p.finish(await p.write('책을 읽었다'));
    await t.settle();
    expect(t.out.sent.length).toBeGreaterThan(ALL_TEXT.length);
    for (const { place, body } of t.out.sent) {
      expect(body, place).not.toContain('스쿼시');
      for (const line of [home.title, ...home.narrative]) expect(body, place).not.toContain(line);
    }
  });
});

// ── 4. 기다리는 사이 ───────────────────────────────────────────

describe('기다리는 사이 거두면 이어지는 요청이 나가지 않는다', () => {
  const CLOSE: readonly (readonly [string, (t: Server, p: Person) => Promise<unknown>])[] = [
    ['동의를 거둠', (_t, p) => p.withdraw('record')],
    ['나이로 막힘', async (t, p) => t.blocked.add(p.id)],
    ['계정을 지움', async (_t, p) => expect((await p.call('DELETE', '/me')).status).toBe(200)],
    [
      '그 기록을 지움',
      async (t, p) => {
        const { entryId } = t.db.select().from(adventures).where(eq(adventures.userId, p.id)).orderBy(desc(adventures.createdAt)).all().find((a) => a.storyPending)!;
        expect((await p.call('DELETE', `/entries/${entryId}`)).status).toBe(200);
      },
    ],
  ];

  it.each(CLOSE)('early 기록의 뒤 작업 — %s: Treg 답을 기다리는 사이면 OpenRouter와 OpenAI 결정기는 0건', async (_name, close) => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('record');
    const release = t.out.hold(TREG);
    const adventure = await p.write('스쿼시 치고 왔다');
    expect(adventure.pending).toContain('stats');
    expect(t.out.places()).toEqual([STORY, TREG].sort());
    await close(t, p);
    release();
    await t.settle();
    expect(t.out.places()).toEqual([STORY, TREG].sort());
  });

  it('early 기록: 거둔 뒤에도 기록은 끝까지 되고 저장된다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('record');
    const release = t.out.hold(TREG);
    const first = await p.write('스쿼시 치고 왔다');
    await p.withdraw('record');
    release();
    const adventure = await p.finish(first);
    await expectWhole(p, adventure);
    expect(t.decisionOf(adventure.id)).toMatchObject({ decidedBy: 'fallback', fallbackReason: 'no_consent' });
    // 다음 기록은 처음부터 서버 안에서 만든다
    await p.finish(await p.write('동네를 걸었다'));
    expect(t.out.places()).toEqual([STORY, TREG].sort());
  });

  it.each([
    ['운영 (Jev → OpenAI)', 'jev', TREG, [STORY, TREG]],
    ['OpenAI 먼저 (OpenAI → Jev)', 'openai', DECIDER, [DECIDER, STORY]],
  ] as const)('early 없이 보낸 기록 — %s: 앞 결정기를 기다리는 사이 거두면 다음 결정기는 0건', async (_name, stats, first, wanted) => {
    const t = await openServer({ stats });
    const p = await t.signUp();
    await p.agree('record');
    const release = t.out.hold(first);
    const writing = p.write('스쿼시 치고 왔다', { early: false });
    await t.out.until(first);
    await p.withdraw('record');
    release();
    await expectWhole(p, await p.finish(await writing));
    await t.settle();
    expect(t.out.places()).toEqual([...wanted].sort());
  });

  it('셀카를 그리는 사이 거두면 코트는 0건이고, 다시 동의하면 그때 셀카 없이 코트만 그린다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('selfie');
    const release = t.out.hold(SELFIE);
    expect((await p.sendSelfie()).status).toBe(202);
    await t.out.until(SELFIE);
    await p.withdraw('selfie');
    release();
    await t.settle();
    // 이미 보낸 셀카의 결과는 받는다. 그 뒤로는 열어 보거나 코트를 입어도 나가지 않는다
    expect((await p.avatar()).current).toMatchObject({ source: 'selfie', coatKey: null });
    t.db.update(profiles).set({ level: 2 }).where(eq(profiles.userId, p.id)).run();
    expect((await p.call('POST', '/me/first-reward/open')).status).toBe(200);
    await t.settle();
    expect(t.out.places()).toEqual([SELFIE]);

    await p.agree('selfie');
    await t.settle();
    expect(t.out.sent.map((s) => [s.place, s.files])).toEqual([
      [SELFIE, ['selfie.png', 'style.png']],
      [COAT, ['avatar.png', 'coat.png']],
    ]);
    expect((await p.avatar()).current?.coatKey).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe('시작할 때 된다고 했어도 보내기 바로 앞에서 다시 묻는다', () => {
  it.each([true, false])('기록(early %s): 두 번째 물음부터 안 되면 네 곳 모두 0건이고 기록은 끝까지 된다', async (early) => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('record');
    t.asks.left = 1;
    const adventure = await p.finish(await p.write('스쿼시 치고 왔다', { early }));
    expect(t.out.sent).toEqual([]);
    await expectWhole(p, adventure);
    // 부르지 않은 것을 AI가 안 되는 것으로 세지 않는다
    expect(t.ops.check().ai).toEqual({});
  });

  it('셀카: 두 번째 물음부터 안 되면 0건이고, 닫혀서 못 그린 것이라 횟수가 줄지 않는다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('selfie');
    t.asks.left = 1;
    expect((await p.sendSelfie()).status).toBe(202);
    await t.settle();
    expect(t.out.sent).toEqual([]);
    expect(await p.avatar()).toMatchObject({ current: null, job: { state: 'failed', reason: 'closed' }, selfiesLeft: 3 });
    expect(t.ops.check().ai).toEqual({});
  });

  it('코트: 두 번째 물음부터 안 되면 0건이고, 다시 되면 그날 바로 그린다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('selfie');
    t.hasSelfieCharacter(p.id);
    t.asks.left = 1;
    expect((await p.avatar()).coatMaking).toBe(true);
    await t.settle();
    expect(t.out.sent).toEqual([]);
    expect(t.ops.check().ai).toEqual({});
    t.asks.left = Infinity;
    await p.avatar();
    await t.settle();
    expect(t.out.places()).toEqual([COAT]);
  });

  it('코트를 그리기 바로 앞에서 캐릭터를 지우면 지운 그림이 나가지 않는다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('selfie');
    const key = t.hasSelfieCharacter(p.id);
    // 지우기 요청이 시트를 만드는 사이에 끼어든 순간 — 파일은 이미 읽었고 줄만 비었다
    const readFile = fs.readFileSync;
    let read = 0;
    vi.spyOn(fs, 'readFileSync').mockImplementation(((file: fs.PathOrFileDescriptor, ...rest: never[]) => {
      const bytes = readFile(file, ...rest);
      if (String(file).includes(key) && ++read === AVATAR_SHEET_ORDER.length) {
        t.db.update(avatars).set({ imageKey: null, source: null }).where(eq(avatars.userId, p.id)).run();
      }
      return bytes;
    }) as typeof fs.readFileSync);
    expect((await p.avatar()).coatMaking).toBe(true);
    await t.settle();
    expect(read).toBe(AVATAR_SHEET_ORDER.length);
    expect(t.out.sent).toEqual([]);
    expect((await p.avatar()).current).toBeNull();
  });

  it('넘겨주는 주소로는 따라가지 않는다 — 글을 보내는 네 곳과 그림 두 장 모두', async () => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('record', 'selfie');
    await p.finish(await p.write('스쿼시 치고 왔다'));
    expect((await p.sendSelfie()).status).toBe(202);
    await t.settle();
    expect(t.out.places()).toEqual([...ALL_TEXT, SELFIE, COAT].sort());
    for (const { place, redirect } of t.out.sent) expect(redirect, place).toBe('error');
  });

  it('클라이언트마다: 안 된다고 하면 fetch를 부르지 않고 no_consent로 넘긴다', async () => {
    const t = await openServer();
    const quiet = () => {};
    const no = () => false;
    const input: AdventureGenerationInput = {
      rawText: '스쿼시 치고 왔다',
      moodTags: [],
      activityTags: [],
      date: DAY,
      locale: 'ko-KR',
      profile: { displayName: '모험가', level: 1, className: '', streakDays: 0 },
      stillOverseas: no,
    };
    const client = new OpenAiResponsesClient({ apiKey: 'sk-test', log: quiet });
    await expect(client.create({ model: 'gpt-6.2-sol' }, 1000, no)).rejects.toMatchObject({ kind: 'no_consent' });
    await expect(new OpenAiAdventureProvider({ client, model: 'gpt-6.2-sol', log: quiet }).generate(input)).rejects.toMatchObject({ kind: 'no_consent' });
    for (const decider of [
      new JevStatDecider({ client: new TregJevClient('t'), model: DEFAULT_JEV_MODEL, log: quiet }),
      new JevStatDecider({ client: new OpenRouterJevClient('o'), model: DEFAULT_JEV_MODEL, log: quiet }),
      new OpenAiStatDecider({ client, model: 'gpt-6.1-terra', log: quiet }),
    ]) {
      expect((await decider.decide(input)).record).toMatchObject({ fallbackReason: 'no_consent', failureKind: 'no_consent' });
    }
    const images = new OpenAiImageGenerator({ apiKey: 'sk-test', model: 'gpt-image-2', quality: 'medium', log: quiet });
    await expect(images.generateSheet({ bytes: SELFIE_PNG, mime: 'image/png' }, SELFIE_PNG, no)).rejects.toMatchObject({ kind: 'no_consent' });
    await expect(images.generateCoat(SELFIE_PNG, SELFIE_PNG, no)).rejects.toMatchObject({ kind: 'no_consent' });
    await expect(new ClaudeAdventureProvider('sk-ant-test').generate(input)).rejects.toBeInstanceOf(NoConsentError);
    const remote = new LocalAdventureProvider({ baseUrl: 'http://192.0.2.1:8766/v1', model: 'some-model' });
    await expect(remote.generate(input)).rejects.toBeInstanceOf(NoConsentError);
    expect(t.out.sent).toEqual([]);
  });
});

// ── 5. 글의 판 ────────────────────────────────────────────────

describe('글이 바뀌면', () => {
  it.each(['record', 'selfie'] as const)('%s: 옛 글의 동의는 동의가 아니다 — 다시 묻고, 지금 글에 동의해야 켜진다', async (scope) => {
    const t = await openServer();
    const p = await t.signUp();
    t.answeredBefore(p.id, scope, true);
    expect((await p.consent())[scope]).toEqual({ granted: false, ask: true, canTurnOn: true, answer: 'agree', decidedAt: '2026-01-01T00:00:00.000Z' });

    // 옛 글을 띄운 앱이 보낸 동의, 판을 안 적은 동의, 다른 자료의 판은 받지 않는다
    const other = scope === 'record' ? 'selfie' : 'record';
    for (const version of [`${scope}-2026-01-01`, null, AI_CONSENT[other].version]) {
      const res = await p.answer(scope, true, version);
      expect([res.status, res.json.error.code]).toEqual([409, 'consent_outdated']);
      expect(res.json.error.details.consent[scope]).toMatchObject({ granted: false, ask: true });
    }
    expect(t.consentRows(p.id)).toHaveLength(1);
    await p.finish(await p.write('스쿼시 치고 왔다'));
    expect((await p.sendSelfie()).status).toBe(503);
    expect(t.out.sent).toEqual([]);

    const now = await p.answer(scope, true);
    expect(now.json.consent[scope]).toMatchObject({ granted: true, ask: false });
  });

  it('옛 글의 거절은 거절이다 — 다시 묻지 않고 보내지 않는다. 켜고 싶으면 켤 수 있다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    t.answeredBefore(p.id, 'record', false);
    t.answeredBefore(p.id, 'selfie', false);
    const refused = { granted: false, ask: false, canTurnOn: true, answer: 'refuse', decidedAt: '2026-01-01T00:00:00.000Z' };
    expect(await p.consent()).toEqual({ record: refused, selfie: refused });
    await p.finish(await p.write('스쿼시 치고 왔다'));
    expect(t.out.sent).toEqual([]);
    await p.agree('record');
    await p.finish(await p.write('동네를 걸었다'));
    expect(t.out.places()).toEqual(ALL_TEXT);
  });

  it('옛 글에 동의했다가 새 글을 거절하면 다시 묻지 않는다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    t.answeredBefore(p.id, 'record', true);
    await p.withdraw('record');
    expect((await p.consent()).record).toMatchObject({ granted: false, ask: false });
    expect(t.consentRows(p.id).map((r) => [r.granted, r.version])).toEqual([
      [true, 'record-2026-01-01'],
      [false, AI_CONSENT.record.version],
    ]);
  });
});

// ── 6. 나이 ───────────────────────────────────────────────────

describe('나이로 막힌 계정', () => {
  it('켤 수 없고 묻지도 않는다. 거두기는 받고, 막힘이 풀려도 거둔 것은 거둔 것이다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    await p.agree('record', 'selfie');
    t.blocked.add(p.id);
    const consent = await p.consent();
    for (const scope of ['record', 'selfie'] as const) {
      expect(consent[scope]).toMatchObject({ granted: false, ask: false, canTurnOn: false });
      for (const version of [AI_CONSENT[scope].version, `${scope}-2026-01-01`]) {
        const res = await p.answer(scope, true, version);
        expect([res.status, res.json.error.code]).toEqual([403, 'consent_unavailable']);
        expect(res.json.error.details.consent[scope]).toMatchObject({ granted: false, ask: false, canTurnOn: false });
      }
    }
    // 셀카도 물어서 열 수 있는 것처럼 보이지 않는다
    expect(await p.avatar()).toMatchObject({ selfieOpen: false, selfieAsk: false });
    expect(t.consentRows(p.id)).toHaveLength(2);

    await p.withdraw('record');
    expect(t.consentRows(p.id).map((r) => [r.scope, r.granted])).toEqual([
      ['record', true],
      ['selfie', true],
      ['record', false],
    ]);
    t.blocked.delete(p.id);
    expect((await p.consent()).record).toMatchObject({ granted: false, ask: false, canTurnOn: true });
    expect((await p.consent()).selfie.granted).toBe(true);
    await p.finish(await p.write('스쿼시 치고 왔다'));
    expect(t.out.sent).toEqual([]);
  });

  it('답한 적 없는 계정도 막혀 있으면 묻지 않는다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    t.blocked.add(p.id);
    const closed = { granted: false, ask: false, canTurnOn: false, answer: null, decidedAt: null };
    expect(await p.consent()).toEqual({ record: closed, selfie: closed });
  });
});

// ── 7. 동의 글에 없는 곳 ───────────────────────────────────────

describe('동의 글에 없는 곳으로는 동의가 있어도 보내지 않는다', () => {
  /** Claude 노릇 — 부르면 세고 키워드 엔진 값을 준다 */
  function hidden(recipients: AdventureGenerationProvider['recipients'] = 'undisclosed') {
    const mock = new MockAdventureProvider();
    const calls: string[] = [];
    const provider: AdventureGenerationProvider = {
      name: 'claude',
      recipients,
      generate: async (input) => {
        calls.push(input.rawText);
        return mock.generate(input);
      },
    };
    return { provider, calls };
  }
  /** 전에 동의해 둔 사람 — 이 서버에서는 켤 수 없으므로 표에 바로 넣는다 */
  const agreedEarlier = (t: Server, userId: string) => {
    for (const scope of ['record', 'selfie'] as const) {
      t.db.insert(aiConsents).values({ userId, scope, granted: true, version: AI_CONSENT[scope].version, createdAt: new Date().toISOString() }).run();
    }
  };

  it.each(['provider', 'cappedProvider'] as const)('%s가 밝히지 않은 회사면 글은 아무 데도 가지 않고 기록은 끝까지 된다', async (slot) => {
    const { provider, calls } = hidden();
    const wrapped = new FallbackProvider(provider, new MockAdventureProvider());
    expect(wrapped.recipients).toBe('undisclosed');
    const t = await openServer({ [slot]: wrapped });
    const p = await t.signUp();
    agreedEarlier(t, p.id);
    expect((await p.consent()).record).toMatchObject({ granted: false, ask: false, canTurnOn: false });
    expect((await p.answer('record', true)).status).toBe(403);
    for (const [, run] of RECORD_ROUTES.slice(0, 2)) await expectWhole(p, await run(p));
    expect(calls).toEqual([]);
    expect(t.out.sent).toEqual([]);
    // 셀카는 밝힌 회사로만 가므로 그대로 된다
    expect((await p.consent()).selfie.granted).toBe(true);
  });

  it('능력치 결정기가 밝히지 않은 회사여도 같다', async () => {
    const calls: string[] = [];
    const statDecider: StatDecider = {
      recipients: 'undisclosed',
      decide: async (input) => {
        calls.push(input.rawText);
        return { statDeltas: null, record: { decidedBy: 'fallback', fallbackReason: 'disabled' }, kind: null };
      },
    };
    const t = await openServer({ statDecider });
    const p = await t.signUp();
    agreedEarlier(t, p.id);
    await expectWhole(p, await p.finish(await p.write('스쿼시 치고 왔다')));
    expect(calls).toEqual([]);
    expect(t.out.sent).toEqual([]);
  });

  it('그림 생성기가 밝히지 않은 회사거나, 셀카 글에 없는 회사면 셀카와 코트가 닫힌다', async () => {
    for (const recipients of ['undisclosed', ['openai', 'treg']] as const) {
      const calls: string[] = [];
      const refuse = (what: string) => async () => {
        calls.push(what);
        throw new Error('부르면 안 된다');
      };
      const avatarGenerator: AvatarImageGenerator = { recipients, available: () => true, generateSheet: refuse('셀카'), generateCoat: refuse('코트') };
      const t = await openServer({ avatarGenerator });
      const p = await t.signUp();
      agreedEarlier(t, p.id);
      expect(await p.avatar()).toMatchObject({ selfieOpen: false, selfieAsk: false });
      expect((await p.sendSelfie()).status).toBe(503);
      t.db.delete(avatars).run();
      t.hasSelfieCharacter(p.id);
      await p.avatar();
      await t.settle();
      expect(calls).toEqual([]);
    }
  });

  it('밝히는 규칙: 하나라도 모르면 전체가 모르는 것이고, 자료마다 그 글의 회사만 된다', () => {
    expect(recipientsOf([{ recipients: ['openai'] }, { recipients: 'undisclosed' }, { recipients: [] }])).toBe('undisclosed');
    expect(recipientsOf([{ recipients: ['openai'] }, { recipients: ['openai', 'treg'] }])).toEqual(['openai', 'treg']);
    expect(isDisclosed('record', ['openai', 'treg', 'openrouter', 'typesafe'])).toBe(true);
    expect(isDisclosed('selfie', ['openai'])).toBe(true);
    expect(isDisclosed('selfie', ['openai', 'treg'])).toBe(false);
    expect(isDisclosed('record', 'undisclosed')).toBe(false);
  });

  it('로컬 LLM은 이 컴퓨터일 때만 서버 안이다 — 비슷한 이름이나 옆 컴퓨터는 밝히지 않은 곳', () => {
    const at = (baseUrl: string) => new LocalAdventureProvider({ baseUrl }).recipients;
    for (const url of ['http://localhost:8766/v1', 'http://127.0.0.1:8766/v1', 'http://[::1]:8766/v1']) expect(at(url), url).toEqual([]);
    for (const url of ['http://192.168.0.9:8766/v1', 'https://localhost.example.com/v1', 'https://127.0.0.1.example.com/v1', 'https://localhost@example.com/v1']) {
      expect(at(url), url).toBe('undisclosed');
    }
  });

  it('OpenAI 주소를 다른 회사로 바꾸면 밝히지 않은 곳이다 — 이 컴퓨터(시험용)는 OpenAI와 똑같이 묻는다', async () => {
    const parts = (baseUrl: string) => {
      const client = new OpenAiResponsesClient({ apiKey: 'sk-test', baseUrl });
      return [
        client,
        new OpenAiAdventureProvider({ client, model: 'gpt-6.2-sol' }),
        new OpenAiStatDecider({ client, model: 'gpt-6.1-terra' }),
        new OpenAiImageGenerator({ apiKey: 'sk-test', model: 'gpt-image-2', quality: 'medium', baseUrl }),
      ].map((part) => part.recipients);
    };
    for (const url of ['https://api.openai.com/v1', 'http://localhost:9999/v1', 'http://127.0.0.1:9999/v1']) {
      expect(openAiRecipients(url), url).toEqual(['openai']);
      expect(parts(url), url).toEqual(Array(4).fill(['openai']));
    }
    for (const url of ['https://openrouter.ai/api/v1', 'https://api.openai.com.example.com/v1', 'http://10.0.0.2/v1']) {
      expect(parts(url), url).toEqual(Array(4).fill('undisclosed'));
    }
  });

  it('여럿을 묶은 것은 하나라도 밝히지 않은 곳이면 전체가 그렇다', () => {
    const quiet = () => {};
    const outside: StatDecider = { recipients: 'undisclosed', decide: async () => ({ statDeltas: null, record: { decidedBy: 'fallback', fallbackReason: 'disabled' }, kind: null }) };
    const jev = new JevStatDecider({ client: new TregJevClient('t'), model: DEFAULT_JEV_MODEL, log: quiet });
    expect(new StatDeciderChain([jev, outside]).recipients).toBe('undisclosed');
    expect(new StatDeciderChain([jev, new BudgetCappedStatDecider()]).recipients).toEqual(jev.recipients);
    expect(new FallbackProvider(new MockAdventureProvider(), hidden().provider).recipients).toBe('undisclosed');
    const gateway = new OpenAiResponsesClient({ apiKey: 'sk-test', baseUrl: 'https://gateway.example.com/v1', log: quiet });
    const chosen = selectStatDecider({ setting: 'jev', openAiClient: gateway, openAiModel: 'gpt-6.1-terra', jev: { provider: 'treg', tregToken: 't', log: quiet }, log: quiet });
    expect(chosen.decider.recipients).toBe('undisclosed');
    expect(chosen.withoutOpenAi.recipients).toEqual(jev.recipients);
  });

  it('Claude는 동의 글과 처리방침에 넣기 전까지 밝히지 않은 곳이다', () => {
    const { recipients } = new ClaudeAdventureProvider('sk-ant-test');
    expect(recipients).toBe('undisclosed');
    for (const scope of ['record', 'selfie'] as const) expect(isDisclosed(scope, recipients)).toBe(false);
  });

  it('동의가 없을 때 쓰는 프로바이더가 밖으로 보내는 것이면 서버가 뜨지 않는다', () => {
    const { db } = createDb(':memory:');
    runMigrations(db);
    const start = (domesticProvider: AdventureGenerationProvider) =>
      createApp({ db, jwtSecret: 'test-secret-1234', corsOrigin: '*', provider: new MockAdventureProvider(), domesticProvider, quiet: true });
    expect(() => start(hidden().provider)).toThrow('domesticProvider');
    expect(() => start(hidden(['openai']).provider)).toThrow('domesticProvider');
    expect(() => start(libraryThenMock(LIBRARY_DIR))).not.toThrow();
  });

  it('밖으로 보내지 않는 서버는 묻지 않는다', () => {
    const { db } = createDb(':memory:');
    runMigrations(db);
    const consent = createAiConsent({ db, clock: Date.now, recipients: { record: [], selfie: [] }, ageAllowsOverseas: () => true });
    const off = { granted: false, ask: false, canTurnOn: false, answer: null, decidedAt: null };
    expect(consent.viewOf('누구든')).toEqual({ record: off, selfie: off });

    // 외부 AI를 켰던 때의 답은 쉬는 동안에도 보인다 — 거둘 수 있어야 하고, 거절은 거절이다
    const at = '2026-12-01T00:00:00.000Z';
    db.insert(users).values({ id: 'ann', displayName: 'ann', createdAt: at, updatedAt: at }).run();
    db.insert(aiConsents).values({ userId: 'ann', scope: 'record', granted: true, version: AI_CONSENT.record.version, createdAt: at }).run();
    expect(consent.viewOf('ann').record).toEqual({ ...off, answer: 'agree', decidedAt: at });
    expect(consent.decide('ann', { scope: 'record', granted: false, version: AI_CONSENT.record.version }).ok).toBe(true);
    expect(consent.viewOf('ann').record).toMatchObject({ ...off, answer: 'refuse', decidedAt: expect.any(String) });
  });
});

// ── 8. 저장 ───────────────────────────────────────────────────

describe('답을 남긴다', () => {
  it('거절은 앱이 보여 준 글의 판으로 남고, 판을 말하지 않았으면 비워 둔다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    for (const version of ['record-2026-01-01', null, AI_CONSENT.record.version]) expect((await p.answer('record', false, version)).status).toBe(200);
    expect(t.consentRows(p.id).map((r) => [r.granted, r.version])).toEqual([
      [false, 'record-2026-01-01'],
      [false, null],
      [false, AI_CONSENT.record.version],
    ]);
  });

  it('답마다 판과 시각이 있는 줄이 더해지고 앞 줄은 그대로다. 같은 답은 줄을 늘리지 않는다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    const start = t.clock.ms;
    const at = (n: number) => new Date(start + n * 1000).toISOString();
    const steps: [AiConsentScope, boolean][] = [
      ['record', false],
      ['record', false],
      ['record', true],
      ['record', true],
      ['selfie', true],
      ['record', false],
      ['record', true],
    ];
    let before: ReturnType<Server['consentRows']> = [];
    for (const [i, [scope, granted]] of steps.entries()) {
      t.clock.ms = start + i * 1000;
      expect((await p.answer(scope, granted)).status).toBe(200);
      const rows = t.consentRows(p.id);
      expect(rows.slice(0, before.length)).toEqual(before);
      before = rows;
    }
    const { version: record } = AI_CONSENT.record;
    expect(before.map((r) => [r.scope, r.granted, r.version, r.createdAt])).toEqual([
      ['record', false, record, at(0)],
      ['record', true, record, at(2)],
      ['selfie', true, AI_CONSENT.selfie.version, at(4)],
      ['record', false, record, at(5)],
      ['record', true, record, at(6)],
    ]);
    const { consent } = (await p.answer('record', true)).json;
    expect(consent.record).toEqual({ granted: true, ask: false, canTurnOn: true, answer: 'agree', decidedAt: at(6) });
    expect(await p.consent()).toEqual(consent);
  });

  it('다른 사람의 동의는 내 것이 아니고, 남이 거둬도 내 동의는 남는다', async () => {
    const t = await openServer();
    const [a, b] = [await t.signUp(), await t.signUp()];
    await a.agree('record', 'selfie');
    expect((await b.consent()).record).toMatchObject({ granted: false, ask: true });
    await b.finish(await b.write('스쿼시 치고 왔다'));
    expect((await b.sendSelfie()).status).toBe(503);
    expect(t.out.sent).toEqual([]);
    await b.withdraw('record');
    await a.finish(await a.write('동네를 걸었다'));
    expect(t.out.places()).toEqual(ALL_TEXT);
    for (const { place, body } of t.out.sent) expect(body, place).not.toContain('스쿼시');
  });

  it('계정을 지우면 답한 줄도 사라지고 남의 줄은 남는다', async () => {
    const t = await openServer();
    const [a, b] = [await t.signUp(), await t.signUp()];
    await a.agree('record', 'selfie');
    await b.agree('record');
    expect((await a.call('DELETE', '/me')).status).toBe(200);
    expect(t.db.select().from(aiConsents).all().map((r) => r.userId)).toEqual([b.id]);
    expect((await a.call('GET', '/me/ai-consent')).status).toBe(401);
  });

  it('로그인 없이는 읽지도 바꾸지도 못하고, 모르는 자료나 빠진 답은 400이다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    expect((await t.app.request('/me/ai-consent')).status).toBe(401);
    const body = JSON.stringify({ scope: 'record', granted: true, version: AI_CONSENT.record.version });
    expect((await t.app.request('/me/ai-consent', { method: 'PUT', body, headers: { 'Content-Type': 'application/json' } })).status).toBe(401);
    for (const bad of [{ scope: 'plaza', granted: true }, { scope: 'record' }, { scope: 'record', granted: 'true' }, { granted: true }]) {
      expect((await p.call('PUT', '/me/ai-consent', bad)).status, JSON.stringify(bad)).toBe(400);
    }
    expect(t.db.select().from(aiConsents).all()).toEqual([]);
  });
});

// ── 9. 상한과 운영 상태 ────────────────────────────────────────

describe('보내지 않은 것은 세지 않는다', () => {
  it('동의 없는 기록은 OpenAI 하루 건수를 쓰지 않는다 — 나중에 동의하면 그날 몫이 그대로 있다', async () => {
    const t = await openServer({ recordsPerUser: 1 });
    const p = await t.signUp();
    for (const [, run] of RECORD_ROUTES.slice(0, 3)) await run(p);
    expect(t.budget.recordsToday(p.id)).toBe(0);
    expect(t.budget.spentToday()).toBe(0);
    await p.agree('record');
    await p.finish(await p.write('동네를 걸었다'));
    expect(t.budget.recordsToday(p.id)).toBe(1);
    expect(t.out.places()).toEqual(ALL_TEXT);
    // 하루 몫을 다 쓴 뒤에는 OpenAI로 가지 않는다. 거두면 남은 곳으로도 가지 않는다
    t.out.sent.length = 0;
    await p.finish(await p.write('헬스장에서 운동했다'));
    expect(t.out.places()).toEqual([OPENROUTER, TREG].sort());
    t.out.sent.length = 0;
    await p.withdraw('record');
    await p.finish(await p.write('요가를 했다'));
    expect(t.out.sent).toEqual([]);
  });

  it('동의 없는 기록과 셀카는 운영 상태에 AI 호출로도 실패로도 남지 않는다', async () => {
    const t = await openServer();
    const p = await t.signUp();
    for (const [, run] of RECORD_ROUTES.slice(0, 4)) await run(p);
    await p.sendSelfie();
    await t.settle();
    const { ai, issues, http } = t.ops.check();
    expect([ai, issues, http.errors]).toEqual([{}, [], 0]);
  });

  it('기다리는 사이 거둬 부르지 않은 곳도 실패로 세지 않는다 — 부른 곳만 남는다', async () => {
    const t = await openServer({ stats: 'jev' });
    const p = await t.signUp();
    await p.agree('record');
    const release = t.out.hold(TREG);
    const first = await p.write('스쿼시 치고 왔다');
    await p.withdraw('record');
    release();
    await p.finish(first);
    const { ai } = t.ops.check();
    expect(Object.keys(ai).sort()).toEqual(['jev_stats', 'openai_story']);
  });
});

// ── 10. 나가는 길이 늘면 ────────────────────────────────────────

describe('서버에서 밖으로 나가는 코드', () => {
  /**
   * 네트워크를 쓰는 파일 전부. 새 파일이 걸리면: 사용자의 글·사진을 외부 AI로 보내는지 보고, 보내면 요청 바로 앞에 동의 검사를 넣고
   * 위 시험에 그 길을 더한 뒤 여기에 적는다. calls는 그 파일에서 요청을 보내는 자리의 수다 — 늘어도 같은 확인을 한다.
   */
  const KNOWN: Record<string, { calls: number; what: string; consent: string }> = {
    'llm/openai/client.ts': { calls: 1, what: 'OpenAI — 기록 번역과 능력치', consent: '막는다: create()가 보내기 바로 앞에서 묻는다' },
    'llm/jev/client.ts': { calls: 2, what: 'Treg와 OpenRouter — 능력치와 기록 종류', consent: '막는다: 부르는 곳이 JevStatDecider.decide() 하나이고 거기서 묻는다' },
    'llm/jev/index.ts': { calls: 0, what: '위 클라이언트를 고른다 (시험의 가짜 fetch를 넘길 뿐)', consent: '보내지 않는다' },
    'avatar/imageClient.ts': { calls: 1, what: 'OpenAI 그림 — 셀카와 코트', consent: '막는다: edit()가 보내기 바로 앞에서 묻는다' },
    'llm/claudeProvider.ts': { calls: 1, what: 'Anthropic — 꺼져 있다 (LLM_PROVIDER=claude)', consent: '동의 글에 없는 곳(undisclosed)이라 켜도 보내지 않는다' },
    'llm/localProvider.ts': { calls: 2, what: '이 컴퓨터의 LLM. 하나는 모델 이름 묻기', consent: '이 컴퓨터가 아니면 undisclosed라 보내지 않는다' },
    'accounts/identity.ts': { calls: 1, what: 'Apple·Google·카카오 로그인의 공개 열쇠 받기', consent: '필요 없다: 사용자의 글·사진을 보내지 않는다' },
    'accounts/kakao.ts': { calls: 1, what: '카카오 로그인 코드 바꾸기', consent: '필요 없다: 사용자의 글·사진을 보내지 않는다' },
    'web.ts': { calls: 0, what: '들어온 요청을 API로 넘긴다', consent: '보내지 않는다' },
    'index.ts': { calls: 0, what: '들어오는 요청을 받는 서버', consent: '보내지 않는다' },
  };
  const NETWORK =
    /\bfetch(?:Impl)?\b|@anthropic-ai\/|(?:from|import|require)\s*\(?\s*['"](?:node:)?(?:https?|http2|net|tls|dgram|child_process|undici|axios|got|openai|ws)(?:\/[^'"]*)?['"]|\b(?:WebSocket|EventSource|XMLHttpRequest)\b/;
  const CALL = /\b(?:fetch|fetchImpl|doFetch)\s*\(|\.messages\s*\.\s*\w+\s*\(/g;

  const SRC = path.resolve(HERE, '../src');
  const code = (file: string) =>
    fs
      .readFileSync(path.join(SRC, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|\s)\/\/.*$/gm, '$1');
  const files = (fs.readdirSync(SRC, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts')).map((f) => f.split(path.sep).join('/'));

  it('네트워크를 쓰는 파일과 요청을 보내는 자리의 수가 아는 것과 같다', () => {
    const found = Object.fromEntries(files.filter((f) => NETWORK.test(code(f))).map((f) => [f, code(f).match(CALL)?.length ?? 0]));
    expect(found).toEqual(Object.fromEntries(Object.entries(KNOWN).map(([f, k]) => [f, k.calls])));
  });

  it('외부 AI 클라이언트는 동의를 묻는 곳에서만 부른다', () => {
    const users = (pattern: RegExp) => files.filter((f) => pattern.test(code(f))).sort();
    expect(users(/\bclient\.call\(/)).toEqual(['llm/jev/decider.ts']);
    expect(users(/\bnew (?:Treg|OpenRouter)JevClient\(/)).toEqual(['llm/jev/index.ts']);
    expect(users(/\bclient\.create\(/)).toEqual(['llm/openai/statDecider.ts', 'llm/openai/translator.ts']);
    expect(users(/\.generate(?:Sheet|Coat)\(/)).toEqual(['avatar/routes.ts']);
  });

  it('새 패키지가 들어오면 밖으로 보내는 것인지 본다', () => {
    const { dependencies } = JSON.parse(fs.readFileSync(path.resolve(HERE, '../package.json'), 'utf8')) as { dependencies: Record<string, string> };
    expect(Object.keys(dependencies).sort()).toEqual([
      '@anthropic-ai/sdk', // claudeProvider.ts
      '@hono/node-server',
      'better-sqlite3',
      'dotenv',
      'drizzle-orm',
      'hono',
      'pngjs',
      'zod',
    ]);
  });
});
