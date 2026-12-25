import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { createDb, runMigrations, type DB } from '../src/db/index.js';
import { adventures, dailyUsage } from '../src/db/schema.js';
import { envSchema } from '../src/env.js';
import { ensureCatalog } from '../src/game/starter.js';
import { OpenAiBudget } from '../src/llm/budget.js';
import { FallbackProvider } from '../src/llm/index.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { OpenAiResponsesClient } from '../src/llm/openai/client.js';
import { costMicro, estimateCostMicro } from '../src/llm/openai/pricing.js';
import { OpenAiAdventureProvider } from '../src/llm/openai/translator.js';
import type { AdventureGenerationInput, AdventureGenerationProvider, ProviderName } from '../src/llm/provider.js';
import { kstDay, SERVICE, usageOf } from '../src/usage.js';
import { AGREED, agreeToAi, REAL_RECIPIENTS, SEND_OK } from './aiConsentHelper.js';

/**
 * OpenAI 하루 상한 (llm/budget.ts) — 시계를 돌려 본다. 네트워크·과금 없음 (OpenAI 응답은 가짜).
 * 사람당 하루 30건, 서비스 전체 하루 $5, 하루는 한국 시간 자정에 새로 시작한다.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const RECORDS = 30;
const BUDGET_MICRO = 5_000_000; // $5

/** 2026-12-10 23:59 (한국 시간) = 14:59 UTC */
const BEFORE_MIDNIGHT = Date.parse('2026-12-10T14:59:00Z');
/** 2026-12-11 00:00 (한국 시간) */
const AFTER_MIDNIGHT = Date.parse('2026-12-10T15:00:00Z');

class Clock {
  constructor(public ms: number) {}
  now = () => this.ms;
}

function freshDb(): DB {
  const { db } = createDb(':memory:');
  runMigrations(db);
  return db;
}

/** 부를 때마다 세는 가짜 프로바이더 — 이야기는 키워드 엔진 값 */
function spyProvider(name: ProviderName) {
  const mock = new MockAdventureProvider();
  const spy = {
    name,
    storyOnly: true,
    recipients: REAL_RECIPIENTS[name],
    calls: 0,
    async generate(input: AdventureGenerationInput) {
      spy.calls += 1;
      return mock.generate(input);
    },
  };
  return spy satisfies AdventureGenerationProvider;
}

async function setup(options: { provider: AdventureGenerationProvider; budget: OpenAiBudget; db: DB }) {
  await ensureCatalog(options.db);
  const capped = spyProvider('library');
  const app = createApp({
    db: options.db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: options.provider,
    cappedProvider: capped,
    openAiBudget: options.budget,
    quiet: true,
    rateLimits: false,
    today: () => '2026-12-10',
  });
  const signIn = async () => {
    const auth = await app.request('/auth/anonymous', { method: 'POST' });
    const { token, user } = (await auth.json()) as { token: string; user: { id: string } };
    agreeToAi(options.db, user.id);
    const record = async (rawText = '퇴근하고 동네 한 바퀴 걸었다'): Promise<Json> => {
      const res = await app.request('/adventures/generate', {
        method: 'POST',
        body: JSON.stringify({ rawText, date: '2026-12-10', consent: AGREED }),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      expect(res.status).toBe(201);
      return res.json();
    };
    return { userId: user.id, record };
  };
  return { capped, signIn };
}

function statDecision(db: DB, adventureId: string): Json {
  const row = db.select().from(adventures).where(eq(adventures.id, adventureId)).get()!;
  return row.statDecisionJson ? JSON.parse(row.statDecisionJson) : null;
}

describe('하루 = 한국 시간', () => {
  it('kstDay: 한국 자정에 날짜가 바뀐다 (UTC 15시)', () => {
    expect(kstDay(BEFORE_MIDNIGHT)).toBe('2026-12-10');
    expect(kstDay(AFTER_MIDNIGHT)).toBe('2026-12-11');
    // UTC로는 아직 12월 10일 아침이어도 한국은 같은 날
    expect(kstDay(Date.parse('2026-12-09T15:00:00Z'))).toBe('2026-12-10');
  });

  it('기본 상한: 사람당 30건, $5 — app.env에서 바꿀 수 있다', () => {
    const defaults = envSchema.parse({});
    expect(defaults.OPENAI_DAILY_RECORDS_PER_USER).toBe(30);
    expect(defaults.OPENAI_DAILY_BUDGET_USD).toBe(5);
    expect(defaults.PLAZA_PHOTO_DAILY_MB).toBe(30);
    const set = envSchema.parse({ OPENAI_DAILY_RECORDS_PER_USER: '12', OPENAI_DAILY_BUDGET_USD: '2.5', PLAZA_PHOTO_DAILY_MB: '' });
    expect(set.OPENAI_DAILY_RECORDS_PER_USER).toBe(12);
    expect(set.OPENAI_DAILY_BUDGET_USD).toBe(2.5);
    expect(set.PLAZA_PHOTO_DAILY_MB).toBe(30);
  });
});

describe('OpenAiBudget', () => {
  it('사람당: 30건째까지 OpenAI, 31건째부터 그날 끝까지 넘긴다 — 다른 사람은 따로 센다', () => {
    const clock = new Clock(Date.parse('2026-12-10T01:00:00Z'));
    const budget = new OpenAiBudget(freshDb(), { recordsPerUser: RECORDS, dailyMicroUsd: BUDGET_MICRO }, clock.now, () => {});
    for (let i = 1; i <= RECORDS; i++) expect(budget.admit('u1'), `${i}건째`).toEqual({ allowed: true });
    expect(budget.recordsToday('u1')).toBe(30);
    expect(budget.admit('u1')).toEqual({ allowed: false, reason: 'user' });
    clock.ms = BEFORE_MIDNIGHT; // 같은 날 밤 11시 59분까지
    expect(budget.admit('u1')).toEqual({ allowed: false, reason: 'user' });
    expect(budget.recordsToday('u1')).toBe(30); // 넘긴 기록은 세지 않는다
    expect(budget.admit('u2')).toEqual({ allowed: true });
  });

  it('자정 넘김: 한국 시간 0시가 되면 다시 30건', () => {
    const clock = new Clock(BEFORE_MIDNIGHT);
    const budget = new OpenAiBudget(freshDb(), { recordsPerUser: RECORDS, dailyMicroUsd: BUDGET_MICRO }, clock.now, () => {});
    for (let i = 0; i < RECORDS; i++) budget.admit('u1');
    expect(budget.admit('u1').allowed).toBe(false);
    clock.ms = AFTER_MIDNIGHT;
    expect(budget.today()).toBe('2026-12-11');
    expect(budget.recordsToday('u1')).toBe(0);
    for (let i = 1; i <= RECORDS; i++) expect(budget.admit('u1').allowed, `다음 날 ${i}건째`).toBe(true);
    expect(budget.admit('u1')).toEqual({ allowed: false, reason: 'user' });
  });

  it('$5 넘김: 그날 쓴 돈이 $5에 닿으면 모든 사람을 넘기고, 자정에 풀린다', () => {
    const clock = new Clock(Date.parse('2026-12-10T05:00:00Z'));
    const logs: string[] = [];
    const budget = new OpenAiBudget(
      freshDb(),
      { recordsPerUser: RECORDS, dailyMicroUsd: BUDGET_MICRO },
      clock.now,
      (m) => logs.push(m),
    );
    budget.spend(4_999_999);
    expect(budget.admit('u1')).toEqual({ allowed: true }); // $4.999999 — 아직 아래
    budget.spend(1); // 딱 $5
    expect(budget.admit('u1')).toEqual({ allowed: false, reason: 'service' });
    expect(budget.admit('new-user')).toEqual({ allowed: false, reason: 'service' });
    budget.spend(30_000); // 이미 나가 있던 응답이 늦게 와도 센다
    expect(budget.spentToday()).toBe(5_030_000);
    // 로그는 하루에 한 번, 금액은 운영 로그에만
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('$5.00');
    clock.ms = Date.parse('2026-12-10T15:00:00Z'); // 한국 자정
    expect(budget.spentToday()).toBe(0);
    expect(budget.admit('u1')).toEqual({ allowed: true });
  });

  it('서버를 다시 켜도 그날 값이 이어진다 (DB에 센다)', () => {
    const db = freshDb();
    const clock = new Clock(Date.parse('2026-12-10T05:00:00Z'));
    const first = new OpenAiBudget(db, { recordsPerUser: 2, dailyMicroUsd: BUDGET_MICRO }, clock.now, () => {});
    first.admit('u1');
    first.admit('u1');
    first.spend(1_000);
    const second = new OpenAiBudget(db, { recordsPerUser: 2, dailyMicroUsd: BUDGET_MICRO }, clock.now, () => {});
    expect(second.admit('u1')).toEqual({ allowed: false, reason: 'user' });
    expect(second.spentToday()).toBe(1_000);
    expect(usageOf(db, '2026-12-10', SERVICE, 'openai_micro_usd')).toBe(1_000);
  });
});

describe('클라이언트 비용 알림', () => {
  const body = { model: 'gpt-6.2-sol', max_output_tokens: 4_000, input: 'x' };

  it('응답마다 토큰 수 × 모델 단가를 알린다 (쓸 수 없는 응답도)', async () => {
    const costs: number[] = [];
    const usage = { input_tokens: 2500, input_tokens_details: { cached_tokens: 2000 }, output_tokens: 300 };
    const replies = [
      { status: 'completed', model: 'gpt-6.2-sol-2026-11-20', output: [{ type: 'message', content: [{ type: 'output_text', text: '{}' }] }], usage },
      { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, model: 'gpt-6.2-sol', usage },
    ];
    let i = 0;
    const fetchImpl = (async () => new Response(JSON.stringify(replies[i++]))) as unknown as typeof fetch;
    const client = new OpenAiResponsesClient({ apiKey: 'sk-test', fetchImpl, log: () => {}, onCost: (m) => costs.push(m) });
    await client.create(body, 1_000, SEND_OK);
    await expect(client.create(body, 1_000, SEND_OK)).rejects.toThrow();
    // 500×$2 + 2000×$0.1 + 300×$10 (100만 토큰당) = 4,200µ$
    expect(costs).toEqual([4_200, 4_200]);
    expect(costMicro('gpt-6.2-sol', usage)).toBe(4_200);
  });

  it('가격표에 없는 모델은 표에서 가장 비싼 값, 시간 초과는 요청 크기로 넘치게 어림해 센다', async () => {
    const costs: number[] = [];
    const usage = { input_tokens: 1000, output_tokens: 100 };
    const fetchImpl = (async () =>
      new Response(
        JSON.stringify({ status: 'completed', model: 'gpt-9-new', output: [{ type: 'message', content: [{ type: 'output_text', text: '{}' }] }], usage }),
      )) as unknown as typeof fetch;
    const client = new OpenAiResponsesClient({ apiKey: 'sk-test', fetchImpl, log: () => {}, onCost: (m) => costs.push(m) });
    const res = await client.create({ ...body, model: 'gpt-9-new' }, 1_000, SEND_OK);
    expect(res.costMicro).toBeNull(); // 결정 기록에는 모른다고 남기고
    expect(costs).toEqual([1000 * 8 + 100 * 40]); // 상한에는 가장 비싼 값(gpt-6.2-astra)으로

    const hang = (() => new Promise<Response>(() => {})) as unknown as typeof fetch;
    const slow = new OpenAiResponsesClient({ apiKey: 'sk-test', fetchImpl: hang, log: () => {}, onCost: (m) => costs.push(m) });
    await expect(slow.create(body, 5, SEND_OK)).rejects.toThrow();
    expect(costs[1]).toBe(estimateCostMicro(body));
    expect(costs[1]).toBeGreaterThanOrEqual(4_000 * 10); // 출력을 다 쓴 것으로
  });
});

describe('기록 흐름에서', () => {
  it('31건째 기록은 OpenAI를 부르지 않고 번역 묶음·키워드 엔진으로 — 결과는 평소 모양, 자정 뒤엔 다시 OpenAI', async () => {
    const db = freshDb();
    const clock = new Clock(Date.parse('2026-12-10T12:00:00Z')); // 한국 밤 9시
    const budget = new OpenAiBudget(db, { recordsPerUser: RECORDS, dailyMicroUsd: BUDGET_MICRO }, clock.now, () => {});
    const paid = spyProvider('openai');
    const { capped, signIn } = await setup({ provider: paid, budget, db });
    const me = await signIn();

    for (let i = 1; i <= RECORDS; i++) {
      const res = await me.record();
      expect(res.generatedBy, `${i}건째`).toBe('openai');
    }
    expect(paid.calls).toBe(30);
    expect(capped.calls).toBe(0);

    const thirtyFirst = await me.record();
    expect(paid.calls).toBe(30);
    expect(capped.calls).toBe(1);
    expect(thirtyFirst.generatedBy).toBe('library');
    expect(thirtyFirst.adventure.title).toBeTruthy();
    expect(thirtyFirst.adventure.narrative.length).toBeGreaterThan(0);
    expect(thirtyFirst.adventure.xpGained).toBeGreaterThan(0);
    // 화면으로 가는 응답에 상한·금액 말이 없다
    expect(JSON.stringify(thirtyFirst)).not.toMatch(/상한|budget|\$|달러|OpenAI/i);
    // 능력치도 결정기를 부르지 않았다 (결정 기록에만 이유)
    expect(statDecision(db, thirtyFirst.adventure.id)).toMatchObject({ decidedBy: 'fallback', fallbackReason: 'budget' });

    // 다른 사람은 영향 없음
    const other = await signIn();
    expect((await other.record()).generatedBy).toBe('openai');

    clock.ms = Date.parse('2026-12-10T15:00:00Z'); // 한국 자정
    expect((await me.record()).generatedBy).toBe('openai');
    expect(paid.calls).toBe(32);
  });

  it('$5 넘김: 진짜 클라이언트가 응답 비용을 더하고, $5에 닿은 뒤로는 모든 사람이 번역 묶음으로', async () => {
    const db = freshDb();
    const clock = new Clock(Date.parse('2026-12-10T03:00:00Z'));
    const budget = new OpenAiBudget(db, { recordsPerUser: RECORDS, dailyMicroUsd: BUDGET_MICRO }, clock.now, () => {});
    // 응답 한 번이 $2.5 — 출력 25만 토큰 × gpt-6.2-sol $10/100만
    const story = {
      structure: { want: '걷고 싶었다', effort: '한 바퀴 돌았다', outcome: '개운했다' },
      scene: '이끼 골목을 한 바퀴',
      title: '이끼 골목 한 바퀴',
      narrative: ['이끼 골목을 천천히 한 바퀴 돌았어요.', '돌아오는 길에 바람이 시원했어요.'],
      subtitle: '천천히 걸은 저녁이에요.',
      titleSlot: 'recovery',
      shareCardText: '이끼 골목을 한 바퀴 돌았어요.',
      loot: ['recovery'],
      heroTheme: 'sunset',
    };
    let openAiCalls = 0;
    const fetchImpl = (async () => {
      openAiCalls += 1;
      return new Response(
        JSON.stringify({
          status: 'completed',
          model: 'gpt-6.2-sol',
          output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(story) }] }],
          usage: { input_tokens: 0, output_tokens: 250_000 },
        }),
      );
    }) as unknown as typeof fetch;
    const client = new OpenAiResponsesClient({
      apiKey: 'sk-test',
      fetchImpl,
      log: () => {},
      onCost: (m) => budget.spend(m),
    });
    const provider = new FallbackProvider(
      new OpenAiAdventureProvider({ client, model: 'gpt-6.2-sol', log: () => {} }),
      new MockAdventureProvider(),
    );
    const { capped, signIn } = await setup({ provider, budget, db });
    const a = await signIn();
    const b = await signIn();

    expect((await a.record()).generatedBy).toBe('openai'); // $2.5
    expect(budget.spentToday()).toBe(2_500_000);
    expect((await b.record()).generatedBy).toBe('openai'); // $5.0 — 닿음
    expect(budget.spentToday()).toBe(5_000_000);
    expect(openAiCalls).toBe(2);

    expect((await a.record()).generatedBy).toBe('library');
    expect((await b.record()).generatedBy).toBe('library');
    const c = await signIn();
    expect((await c.record()).generatedBy).toBe('library');
    expect(openAiCalls).toBe(2);
    expect(capped.calls).toBe(3);

    clock.ms = Date.parse('2026-12-10T15:00:00Z'); // 한국 자정 — 새 하루
    expect((await c.record()).generatedBy).toBe('openai');
    expect(openAiCalls).toBe(3);
    // 지난 날 줄은 그대로 남아 있다 (청소가 30일 뒤 지운다)
    const days = db.select({ day: dailyUsage.day }).from(dailyUsage).where(eq(dailyUsage.subject, SERVICE)).all();
    expect(days.map((d) => d.day).sort()).toEqual(['2026-12-10', '2026-12-11']);
  });
});
