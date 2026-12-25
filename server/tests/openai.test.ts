import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { adventures, feedPosts, userInventory } from '../src/db/schema.js';
import { envSchema } from '../src/env.js';
import { ensureCatalog } from '../src/game/starter.js';
import { FallbackProvider } from '../src/llm/index.js';
import type { JevClient } from '../src/llm/jev/client.js';
import { JevStatDecider, type StatDecider } from '../src/llm/jev/decider.js';
import { DEFAULT_JEV_MODEL } from '../src/llm/jev/questions.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { BLOCK_MS, OpenAiCallError, OpenAiResponsesClient } from '../src/llm/openai/client.js';
import { costMicro } from '../src/llm/openai/pricing.js';
import {
  confidenceFromProbabilities,
  OpenAiStatDecider,
  stageProbabilities,
  statJsonSchema,
} from '../src/llm/openai/statDecider.js';
import { LOOT_SLOTS, NORMAL_THEME, TITLE_SLOTS } from '../../packages/shared/src/index.js';
import { buildTranslationInstructions } from '../src/llm/openai/translationPrompt.js';
import {
  leakedPrivacyKinds,
  OpenAiAdventureProvider,
  pickStoryLoot,
  TranslationRejectedError,
} from '../src/llm/openai/translator.js';
import type { AdventureGenerationInput } from '../src/llm/provider.js';
import { selectStatDecider, StatDeciderChain } from '../src/llm/stats.js';
import { AGREED, agreeToAi, REAL_RECIPIENTS, SEND_OK } from './aiConsentHelper.js';
import { lootSlotsOf } from './helpers/loot.js';

/**
 * OpenAI 번역·능력치 결정 테스트. 네트워크 없음, 과금 없음 — OpenAI 응답은 전부 가짜다.
 * 실제 호출은 openai.live.test.ts에서 RUN_LIVE_LLM_TESTS=true일 때만 한다.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const JEV_DIR = path.resolve(HERE, '../../docs/experiments/jev-vs-claude-2026-12-03/jev-en');

function input(rawText: string, extra: Partial<AdventureGenerationInput> = {}): AdventureGenerationInput {
  return {
    rawText,
    moodTags: [],
    activityTags: [],
    date: '2026-12-04',
    locale: 'ko-KR',
    profile: { displayName: '이승현', level: 12, className: '탐험가', streakDays: 7 },
    stillOverseas: SEND_OK,
    ...extra,
  };
}

const STORY = {
  structure: { want: '버스를 타고 싶었다', effort: '힘껏 뛰었다', outcome: '아슬아슬하게 탔다' },
  scene: '떠나는 주전자 기차에 뛰어오름',
  title: '뚜껑 닫히기 직전',
  narrative: [
    '주전자 기차에 올라서자 등 뒤로 뚜껑이 닫혔어요.',
    '휘파람이 들리자마자 이끼 정류장까지 전속력으로 뛰어온 참이었어요.',
  ],
  subtitle: '놓칠까 봐 있는 힘껏 달린 날이에요.',
  titleSlot: 'workout',
  shareCardText: '주전자 기차 뚜껑이 닫히기 직전에 올라탔어요.',
  loot: ['workout'],
  heroTheme: 'dawn',
};

interface FakeReply {
  status?: number;
  body?: unknown;
  /** 응답을 영영 주지 않는다 (시간 초과) */
  hang?: boolean;
}

/** 요청을 받아 적고 정해 둔 답을 돌려주는 가짜 fetch */
function fakeFetch(reply: FakeReply | ((body: Record<string, unknown>) => FakeReply)) {
  const calls: Record<string, unknown>[] = [];
  const impl = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    calls.push(body);
    const r = typeof reply === 'function' ? reply(body) : reply;
    if (r.hang) return new Promise<Response>(() => {});
    return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), { status: r.status ?? 200 });
  }) as unknown as typeof fetch;
  return { impl, calls };
}

function completed(text: string, extra: Record<string, unknown> = {}) {
  return {
    status: 'completed',
    model: 'gpt-6.2-sol-2026-11-20',
    output: [{ type: 'message', content: [{ type: 'output_text', text, ...extra }] }],
    usage: { input_tokens: 2500, input_tokens_details: { cached_tokens: 2000 }, output_tokens: 300 },
  };
}

const storyReply = (story: unknown = STORY): FakeReply => ({ body: completed(JSON.stringify(story)) });
const errorReply = (status: number, code: string | null): FakeReply => ({
  status,
  body: { error: { message: 'nope', type: 'error', code } },
});

function client(fetchImpl: typeof fetch, extra: { now?: () => number } = {}) {
  const logs: string[] = [];
  const c = new OpenAiResponsesClient({ apiKey: 'sk-test', fetchImpl, log: (m) => logs.push(m), ...extra });
  return { c, logs };
}

function translator(fetchImpl: typeof fetch, model = 'gpt-6.2-sol', random: () => number = Math.random) {
  const { c, logs } = client(fetchImpl);
  return { p: new OpenAiAdventureProvider({ client: c, model, random, log: () => {} }), logs, client: c };
}

// ── 번역 ─────────────────────────────────────────────────────

describe('OpenAI 판타지 번역', () => {
  it('정상: 이야기는 OpenAI, 경험치·별가루·능력치는 키워드 엔진 값', async () => {
    const f = fakeFetch(storyReply());
    const { p } = translator(f.impl);
    const record = input('버스를 타기 위해 열심히 뛰었다');
    const [out, base] = await Promise.all([p.generate(record), new MockAdventureProvider().generate(record)]);
    expect(out.title).toBe('뚜껑 닫히기 직전');
    expect(out.narrative).toEqual(STORY.narrative);
    // 칸만 고른다 — 이름은 그 기록의 테마에서 채운다
    expect(out.loot).toEqual([{ key: 'workout', quantity: 1 }]);
    expect(out.titleSlot).toBe('workout');
    expect(out.xpGained).toBe(base.xpGained);
    expect(out.currencyGained).toBe(base.currencyGained);
    expect(out.statDeltas).toEqual(base.statDeltas);
  });

  it('요청: 구조화 출력(strict), 전리품·칭호는 칸 enum, 원문 보관 안 함, 이름은 보내지 않음', async () => {
    const f = fakeFetch(storyReply());
    const { p } = translator(f.impl);
    await p.generate(input('출근함', { theme: 'normal', recentStories: [{ title: '구름배 막판 승선', narrative: ['뱃고동이 울렸어요.'] }] }));
    const body = f.calls[0] as {
      model: string;
      store: boolean;
      instructions: string;
      input: string;
      reasoning: { effort: string };
      temperature?: number;
      text: {
        format: {
          type: string;
          strict: boolean;
          schema: { properties: { loot: { items: { enum: string[] } }; titleSlot: { enum: string[] } } };
        };
      };
    };
    expect(body.store).toBe(false);
    expect(body.text.format).toMatchObject({ type: 'json_schema', strict: true });
    expect(body.text.format.schema.properties.loot.items.enum).toEqual([...LOOT_SLOTS]);
    expect(body.text.format.schema.properties.titleSlot.enum).toEqual([...TITLE_SLOTS]);
    expect(body.instructions).toContain('아늑한 판타지');
    expect(body.input).toContain('<user_log>\n출근함\n</user_log>');
    expect(body.input).toContain('「구름배 막판 승선」 뱃고동이 울렸어요.');
    expect(JSON.stringify(body)).not.toContain('이승현');
    // gpt-6.2-sol은 effort none을 받지 않고 temperature를 보내면 400이다
    expect(body.reasoning.effort).toBe('low');
    expect(body.temperature).toBeUndefined();
  });

  it('추론 없이 부를 수 있는 모델은 effort none과 temperature로 부른다', async () => {
    const f = fakeFetch(storyReply());
    await translator(f.impl, 'gpt-6.1-terra').p.generate(input('출근함'));
    expect(f.calls[0]).toMatchObject({ reasoning: { effort: 'none' }, temperature: 1 });
  });

  it('같은 기록을 두 번 넣어도 장면 여는 방식·재료가 달라 다른 요청이 된다', async () => {
    const f = fakeFetch(storyReply());
    let n = 0;
    const seq = [0.05, 0.1, 0.2, 0.95, 0.6, 0.7];
    const { p } = translator(f.impl, 'gpt-6.2-sol', () => seq[n++ % seq.length]);
    await p.generate(input('출근함'));
    await p.generate(input('출근함'));
    const [a, b] = f.calls.map((c) => String(c.input));
    expect(a).not.toBe(b);
    expect(a.match(/장면 여는 방식: (.+)/)?.[1]).not.toBe(b.match(/장면 여는 방식: (.+)/)?.[1]);
  });

  it('HTTP 오류·시간 초과·검증 실패는 던지고, FallbackProvider가 mock으로 넘긴다', async () => {
    const cases: { reply: FakeReply; kind: string; timeoutMs?: number }[] = [
      { reply: errorReply(500, 'server_error'), kind: 'http' },
      { reply: { hang: true }, kind: 'timeout', timeoutMs: 30 },
      { reply: { body: completed('JSON 아님') }, kind: 'invalid' },
      { reply: storyReply({ ...STORY, title: '아주아주아주아주아주아주 긴 제목이라서 화면을 넘어요' }), kind: 'invalid' },
      { reply: storyReply({ ...STORY, narrative: ['한 문장뿐이에요.'] }), kind: 'invalid' },
      { reply: { body: { ...completed(''), status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } } }, kind: 'invalid' },
      { reply: { body: { status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: '안 돼요' }] }] } }, kind: 'refused' },
    ];
    const record = input('버스를 타기 위해 열심히 뛰었다');
    const mock = await new MockAdventureProvider().generate(record);
    for (const { reply, kind, timeoutMs } of cases) {
      const f = fakeFetch(reply);
      const { c } = client(f.impl);
      const p = new OpenAiAdventureProvider({ client: c, model: 'gpt-6.2-sol', timeoutMs, log: () => {} });
      const err = await p.generate(record).catch((e: unknown) => e);
      expect(err, kind).toBeInstanceOf(OpenAiCallError);
      expect((err as OpenAiCallError).kind).toBe(kind);
      const safe = new FallbackProvider(p, new MockAdventureProvider());
      expect((await safe.generate(record)).title).toBe(mock.title);
      // 폴백했으면 결과를 만든 쪽은 mock이다 (generatedBy 기록·응답)
      expect((await safe.generateWithSource(record)).generatedBy).toBe('mock');
    }
  });

  it('공유 문구에 원문의 이름·회사가 그대로 들어가면 버리고 mock으로 넘긴다', async () => {
    const record = input('김철수 과장님이랑 카카오 사옥에서 미팅했다');
    const leaky = storyReply({ ...STORY, narrative: ['김철수 과장과 원탁에 앉았어요.', '이야기가 술술 풀렸어요.'] });
    const { p } = translator(fakeFetch(leaky).impl);
    await expect(p.generate(record)).rejects.toBeInstanceOf(TranslationRejectedError);

    expect(leakedPrivacyKinds(record.rawText, ['카카오 성채의 회의'])).toEqual(['organization']);
    // 판타지 말이 감지기 모양과 닮아도 원문에 없으면 버리지 않는다
    expect(leakedPrivacyKinds('보드게임 하고 토스트 먹었다', ['정령님이 주사위를 굴렸어요'])).toEqual([]);
    // 감지기가 "오후에 팀장"을 이름으로 읽어도, "오후에"가 들어간 번역은 버리지 않는다 (평가 r17에서 나온 오탐)
    expect(leakedPrivacyKinds('오후에 팀장님이랑 면담했다', ['오후에 원탁의 주인과 마주 앉았어요'])).toEqual([]);
    expect(leakedPrivacyKinds('김철수 과장님이랑 미팅', ['김철수와 원탁에 앉았어요'])).toEqual(['name']);
  });

  it('전리품을 비워 오면 키워드 엔진의 전리품을 쓴다', async () => {
    const record = input('퇴근하고 헬스장 갔다');
    const { p } = translator(fakeFetch(storyReply({ ...STORY, loot: [] })).impl);
    const [out, base] = await Promise.all([p.generate(record), new MockAdventureProvider().generate(record)]);
    expect(out.loot).toEqual(base.loot);
  });
});

// ── 키·크레딧 문제 ───────────────────────────────────────────

describe('OpenAI 키·크레딧 문제 (401, 429 insufficient_quota)', () => {
  it('크레딧이 끝나면 경고를 한 번 크게 남기고, 쉬는 동안은 부르지 않고 바로 넘긴다', async () => {
    let now = 1_000;
    const f = fakeFetch(errorReply(429, 'insufficient_quota'));
    const { c, logs } = client(f.impl, { now: () => now });
    const body = { model: 'gpt-6-luna' };
    await expect(c.create(body, 1000, SEND_OK)).rejects.toMatchObject({ kind: 'quota', status: 429 });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('insufficient_quota');
    expect(logs[0]).toContain('월 한도');

    await expect(c.create(body, 1000, SEND_OK)).rejects.toMatchObject({ kind: 'blocked' });
    expect(f.calls).toHaveLength(1);

    now += BLOCK_MS + 1;
    await expect(c.create(body, 1000, SEND_OK)).rejects.toMatchObject({ kind: 'quota' });
    expect(f.calls).toHaveLength(2);
    expect(logs).toHaveLength(1); // 경고는 한 번만
  });

  it('401은 키 문제로 경고하고 쉰다. 잠깐 몰린 429는 쉬지 않는다', async () => {
    const auth = client(fakeFetch(errorReply(401, 'invalid_api_key')).impl);
    await expect(auth.c.create({}, 1000, SEND_OK)).rejects.toMatchObject({ kind: 'auth' });
    expect(auth.logs[0]).toContain('키가 거절');
    await expect(auth.c.create({}, 1000, SEND_OK)).rejects.toMatchObject({ kind: 'blocked' });

    const busy = fakeFetch(errorReply(429, 'rate_limit_exceeded'));
    const rate = client(busy.impl);
    await expect(rate.c.create({}, 1000, SEND_OK)).rejects.toMatchObject({ kind: 'rate_limit' });
    await expect(rate.c.create({}, 1000, SEND_OK)).rejects.toMatchObject({ kind: 'rate_limit' });
    expect(busy.calls).toHaveLength(2);
    expect(rate.logs).toHaveLength(0);
  });

  it('크레딧이 끝나도 기록 생성은 201로 끝나고 mock·키워드 엔진 값으로 저장된다', async () => {
    const f = fakeFetch(errorReply(429, 'insufficient_quota'));
    const { c } = client(f.impl);
    const provider = new FallbackProvider(
      new OpenAiAdventureProvider({ client: c, model: 'gpt-6.2-sol', log: () => {} }),
      new MockAdventureProvider(),
    );
    const decider = new OpenAiStatDecider({ client: c, model: 'gpt-6-luna', log: () => {} });
    const { body, row, stored } = await generateVia(provider, decider, '출근함');
    expect(body.generatedBy).toBe('mock');
    expect(row.generatedBy).toBe('mock');
    expect(body.statsDecidedBy).toBe('fallback');
    expect(stored).toMatchObject({ decidedBy: 'fallback', fallbackReason: 'call_failed', route: 'openai' });
    expect(stored.error).toMatch(/quota|blocked/);
    expect(f.calls.length).toBeLessThanOrEqual(2);
  });
});

// ── 능력치 ───────────────────────────────────────────────────

type Dist = number[];

/**
 * 능력치 답 JSON과, 단계 숫자마다 토큰 하나·상위 후보 확률을 단 logprobs.
 * selfConfidence를 주면 logprobs 없는 모델의 모양({"stage", "confidence"})으로 만든다
 */
function statAnswer(dists: Record<string, Dist>, selfConfidence?: number) {
  const keys = ['health', 'intellect', 'emotion', 'social', 'will', 'recovery', 'luck', 'fatigue'];
  const tokens: { token: string; logprob: number; top_logprobs?: { token: string; logprob: number }[] }[] = [];
  const push = (t: string) => tokens.push({ token: t, logprob: 0 });
  push('{');
  keys.forEach((k, i) => {
    const p = dists[k] ?? [1, 0, 0, 0, 0, 0];
    const stage = p.indexOf(Math.max(...p));
    push(`${i ? ',' : ''}"${k}":${selfConfidence === undefined ? '' : '{"stage":'}`);
    tokens.push({
      token: String(stage),
      logprob: Math.log(p[stage]),
      top_logprobs: p.flatMap((x, s) => (x > 0 ? [{ token: String(s), logprob: Math.log(x) }] : [])),
    });
    if (selfConfidence !== undefined) push(`,"confidence":${selfConfidence}}`);
  });
  push('}');
  return { text: tokens.map((t) => t.token).join(''), logprobs: tokens };
}

function statReply(dists: Record<string, Dist>, withLogprobs = true): FakeReply {
  const { text, logprobs } = statAnswer(dists, withLogprobs ? undefined : 0.9);
  return { body: completed(text, withLogprobs ? { logprobs } : {}) };
}

const ONE = (stage: number): Dist => [0, 1, 2, 3, 4, 5].map((s) => (s === stage ? 1 : 0));

describe('OpenAI 능력치 결정', () => {
  it('Jev 질문을 그대로 쓰고 temperature 0·logprobs로 부른다', async () => {
    const f = fakeFetch(statReply({ health: ONE(4), will: ONE(3), fatigue: ONE(4) }));
    const d = new OpenAiStatDecider({ client: client(f.impl).c, model: 'gpt-6-luna', log: () => {} });
    await d.decide(input('퇴근하고 한강에서 5km 뛰었다'));
    const body = f.calls[0] as { instructions: string; input: string; temperature: number; include: string[] };
    expect(body.instructions).toContain('an intense physical challenge is the center of the day');
    expect(body.input).toContain('<user_log>\n퇴근하고 한강에서 5km 뛰었다\n</user_log>');
    expect(body.temperature).toBe(0);
    expect(body.include).toEqual(['message.output_text.logprobs']);
    const schema = (body as unknown as { text: { format: { schema: unknown } } }).text.format.schema;
    expect(schema).toEqual(statJsonSchema(true));
    // logprobs를 받는 모델은 단계 숫자만 받는다 — 사이에 낀 확신도 숫자가 뒤 능력치를 흔들지 않게
    expect(JSON.stringify(schema)).not.toContain('confidence');
    // 능력치 8칸 뒤 맨 끝에 기록 종류 (능력치 답이 종류 답보다 먼저 나온다)
    expect(Object.keys(statJsonSchema(true).properties)).toHaveLength(9);
    expect(Object.keys(statJsonSchema(true).properties).at(-1)).toBe('kind');
    expect(body.instructions).toContain('### kind');
  });

  it('logprobs로 단계 확률 기대값을 점수로 쓰고 Jev 규칙으로 반영한다', async () => {
    const f = fakeFetch(
      statReply({ health: [0, 0, 0, 0.1, 0.8, 0.1], emotion: [0.1, 0.3, 0.6, 0, 0, 0], will: ONE(3), fatigue: [0, 0, 0, 0.5, 0.5, 0] }),
    );
    const d = new OpenAiStatDecider({ client: client(f.impl).c, model: 'gpt-6-luna', log: () => {} });
    const { statDeltas, record } = await d.decide(input('퇴근하고 한강에서 5km 뛰었다'));
    expect(record).toMatchObject({ decidedBy: 'openai', route: 'openai', scoring: 'logprobs' });
    expect(record.scores!.health.score).toBe(4);
    expect(record.scores!.emotion.score).toBe(1.5);
    expect(record.scores!.fatigue.score).toBe(3.5);
    expect(record.costMicro).toBe(costMicro('gpt-6.2-sol', { input_tokens: 2500, input_tokens_details: { cached_tokens: 2000 }, output_tokens: 300 }));
    expect(statDeltas!.map((s) => `${NORMAL_THEME.stats[s.key]}+${s.delta}`).join(' ')).toBe('체력+4 감성+2 의지+3 피로도+4');
    expect(statDeltas!.find((s) => s.key === 'fatigue')!.tone).toBe('fatigue');
  });

  it('logprobs가 없는 모델은 고른 단계와 스스로 말한 확신도를 쓴다', async () => {
    const f = fakeFetch(statReply({ recovery: ONE(5) }, false));
    const d = new OpenAiStatDecider({ client: client(f.impl).c, model: 'gpt-6.2-sol', log: () => {} });
    const { statDeltas, record } = await d.decide(input('주말이라 12시간 잤다'));
    expect(f.calls[0].temperature).toBeUndefined();
    expect(f.calls[0].include).toBeUndefined();
    expect(JSON.stringify(f.calls[0].text)).toContain('confidence');
    expect(record.scoring).toBe('self_report');
    expect(statDeltas!.map((s) => `${NORMAL_THEME.stats[s.key]}+${s.delta}`)).toEqual(['회복+5']);
  });

  it('올릴 능력치의 확신도가 0.4 미만이면 넘긴다', async () => {
    const f = fakeFetch(statReply({ will: [0.3, 0.05, 0.3, 0.05, 0.3, 0] }));
    const d = new OpenAiStatDecider({ client: client(f.impl).c, model: 'gpt-6-luna', log: () => {} });
    const { statDeltas, record } = await d.decide(input('버텼다.'));
    expect(statDeltas).toBeNull();
    expect(record).toMatchObject({ decidedBy: 'fallback', fallbackReason: 'low_confidence', lowConfidence: ['will'] });
  });

  it('실패 종류별 넘김 이유를 남기고 던지지 않는다', async () => {
    const cases: [FakeReply, string, number?][] = [
      [errorReply(429, 'insufficient_quota'), 'call_failed'],
      [errorReply(401, 'invalid_api_key'), 'call_failed'],
      [{ hang: true }, 'timeout', 30],
      [{ body: completed('{"health":9}') }, 'invalid_response'],
      [{ body: completed('JSON 아님') }, 'invalid_response'],
    ];
    for (const [reply, reason, timeoutMs] of cases) {
      const d = new OpenAiStatDecider({ client: client(fakeFetch(reply).impl).c, model: 'gpt-6-luna', timeoutMs, log: () => {} });
      const { statDeltas, record } = await d.decide(input('출근함'));
      expect(statDeltas).toBeNull();
      expect(record.fallbackReason, reason).toBe(reason);
    }
  });

  it('확신도 공식은 Jev 실험 응답의 확신도와 가깝다', () => {
    const diffs: number[] = [];
    for (let i = 1; i <= 20; i++) {
      const file = JSON.parse(readFileSync(path.join(JEV_DIR, `r${String(i).padStart(2, '0')}.json`), 'utf8')) as {
        response: { answers: Record<string, { confidence: number; probabilities: Record<string, number> }> };
      };
      for (const a of Object.values(file.response.answers)) {
        const p = [0, 1, 2, 3, 4, 5].map((s) => a.probabilities[String(s)] ?? 0);
        const total = p.reduce((x, y) => x + y, 0);
        diffs.push(Math.abs(confidenceFromProbabilities(p.map((x) => x / total)) - a.confidence));
      }
    }
    expect(diffs.reduce((x, y) => x + y, 0) / diffs.length).toBeLessThan(0.06);
  });

  it('단계 숫자가 토큰 하나가 아니면 그 능력치는 logprobs로 세지 않는다', () => {
    const { text, logprobs } = statAnswer({ health: ONE(2) });
    expect(Object.keys(stageProbabilities(text, logprobs))).toHaveLength(8);

    // health의 단계 숫자 "2"가 뒤 토큰과 붙어 나온 경우: 나머지 일곱 능력치만 센다
    const at = logprobs.findIndex((t) => t.token === '2');
    const merged = [
      ...logprobs.slice(0, at),
      { token: `2${logprobs[at + 1].token}`, logprob: 0 },
      ...logprobs.slice(at + 2),
    ];
    expect(Object.keys(stageProbabilities(text, merged))).not.toContain('health');
    expect(Object.keys(stageProbabilities(text, merged))).toHaveLength(7);

    // 토큰을 이어 붙여도 본문이 안 되면 위치를 믿지 않는다
    expect(stageProbabilities(`${text} `, logprobs)).toEqual({});
  });
});

// ── 결정 경로 ────────────────────────────────────────────────

const jevR01 = JSON.parse(readFileSync(path.join(JEV_DIR, 'r01.json'), 'utf8')) as { response: unknown };

function jevDecider(status = 200): JevStatDecider {
  const fake: JevClient = {
    route: 'treg',
    recipients: REAL_RECIPIENTS.jev,
    async call() {
      return { status, text: JSON.stringify(jevR01.response), costMicro: 73 };
    },
  };
  return new JevStatDecider({ client: fake, model: DEFAULT_JEV_MODEL, log: () => {} });
}

describe('능력치 결정 경로 (STAT_DECIDER)', () => {
  it('OpenAI가 넘기면 Jev가 정하고, 앞의 기록은 previous에 남는다', async () => {
    const openai = new OpenAiStatDecider({ client: client(fakeFetch(errorReply(500, null)).impl).c, model: 'gpt-6-luna', log: () => {} });
    const { statDeltas, record } = await new StatDeciderChain([openai, jevDecider()]).decide(input('퇴근하고 5km 뛰었다'));
    expect(record.decidedBy).toBe('jev');
    expect(statDeltas).not.toBeNull();
    expect(record.previous).toHaveLength(1);
    expect(record.previous![0]).toMatchObject({ decidedBy: 'fallback', route: 'openai', fallbackReason: 'call_failed' });
  });

  it('기다리는 사이 만 14세 미만을 고르면 다음 결정기에 원문을 보내지 않는다', async () => {
    const { impl, calls } = fakeFetch(errorReply(500, null));
    const openai = new OpenAiStatDecider({ client: client(impl).c, model: 'gpt-6-luna', log: () => {} });
    const chain = new StatDeciderChain([jevDecider(503), openai]);
    const { statDeltas } = await chain.decide({ ...input('학교 끝나고 놀았다'), stillOverseas: () => false });
    expect([statDeltas, calls.length]).toEqual([null, 0]);
    await chain.decide({ ...input('학교 끝나고 놀았다'), stillOverseas: () => true });
    expect(calls.length).toBeGreaterThan(0);
  });

  it('둘 다 넘기면 마지막 넘김 기록과 previous를 남기고 프로바이더 값으로 간다', async () => {
    const openai = new OpenAiStatDecider({ client: client(fakeFetch(errorReply(500, null)).impl).c, model: 'gpt-6-luna', log: () => {} });
    const { statDeltas, record } = await new StatDeciderChain([openai, jevDecider(503)]).decide(input('출근함'));
    expect(statDeltas).toBeNull();
    expect(record).toMatchObject({ decidedBy: 'fallback', route: 'treg', fallbackReason: 'call_failed' });
    expect(record.previous![0].route).toBe('openai');
  });

  it('설정: 키가 있으면 기본 openai, 없으면 keyword. Jev는 기본 꺼짐', () => {
    const openAiClient = client(fakeFetch(storyReply()).impl).c;
    const jevOff = { provider: 'off' as const };
    const jevOn = { provider: 'treg' as const, tregToken: 't' };
    const pick = (setting: 'openai' | 'jev' | 'keyword' | undefined, withKey: boolean, jev: typeof jevOff | typeof jevOn) =>
      selectStatDecider({ setting, openAiClient: withKey ? openAiClient : null, openAiModel: 'gpt-6-luna', jev });

    expect(pick(undefined, true, jevOff).decider).toBeInstanceOf(OpenAiStatDecider);
    expect(pick(undefined, false, jevOff).summary).toContain('STAT_DECIDER=keyword');
    expect(pick('openai', true, jevOn).decider).toBeInstanceOf(StatDeciderChain);
    expect(pick('openai', true, jevOn).summary).toContain('Jev');
    expect(pick('openai', false, jevOn).decider).toBeInstanceOf(JevStatDecider);
    expect(pick('jev', true, jevOff).summary).toContain('꺼짐');
    expect(pick('jev', true, jevOn).decider).toBeInstanceOf(StatDeciderChain);
    expect(pick('jev', true, jevOn).summary).toMatch(/^Jev .* → 넘기면 OpenAI gpt-6-luna → /);
    expect(pick('jev', false, jevOn).decider).toBeInstanceOf(JevStatDecider);
    expect(pick('keyword', true, jevOn).summary).toContain('keyword');

    expect(envSchema.parse({}).JEV_PROVIDER).toBe('off');
    expect(envSchema.parse({}).STAT_DECIDER).toBeUndefined();
    expect(envSchema.parse({ STAT_DECIDER: '' }).STAT_DECIDER).toBeUndefined();
    expect(envSchema.parse({ STAT_DECIDER: 'jev', LLM_PROVIDER: 'openai' })).toMatchObject({ STAT_DECIDER: 'jev', LLM_PROVIDER: 'openai' });
    expect(() => envSchema.parse({ STAT_DECIDER: 'claude' })).toThrow();
  });
});

describe('STAT_DECIDER=jev — 운영 순서 Jev → OpenAI → 키워드 엔진 (2026-12-10)', () => {
  /** Treg가 이 상태로 답한다 (200이면 실험 응답 r01) */
  const treg = (status: number) => {
    const calls: string[] = [];
    const fetchImpl = (async (url: string) => {
      calls.push(String(url));
      return new Response(status === 200 ? JSON.stringify(jevR01.response) : 'nope', { status });
    }) as unknown as typeof fetch;
    return { fetchImpl, calls };
  };
  const select = (tregStatus: number, openAiReply: FakeReply) => {
    const t = treg(tregStatus);
    const o = fakeFetch(openAiReply);
    const selected = selectStatDecider({
      setting: 'jev',
      openAiClient: client(o.impl).c,
      openAiModel: 'gpt-6.1-terra',
      jev: { provider: 'treg', tregToken: 't', fetchImpl: t.fetchImpl, log: () => {} },
      log: () => {},
    });
    return { ...selected, tregCalls: t.calls, openAiCalls: o.calls };
  };
  const ok = statReply({ health: ONE(4), will: ONE(3), fatigue: ONE(4) });

  it('Jev가 정하면 OpenAI를 부르지 않는다', async () => {
    const s = select(200, ok);
    const { statDeltas, record } = await s.decider.decide(input('퇴근하고 5km 뛰었다'));
    expect(record.decidedBy).toBe('jev');
    expect(statDeltas).not.toBeNull();
    expect(s.tregCalls).toHaveLength(1);
    expect(s.openAiCalls).toHaveLength(0);
  });

  it('Jev가 실패하면 OpenAI가 정하고, Jev 기록은 previous에 남는다', async () => {
    const s = select(503, ok);
    const { statDeltas, record } = await s.decider.decide(input('퇴근하고 5km 뛰었다'));
    expect(record).toMatchObject({ decidedBy: 'openai' });
    expect(statDeltas).not.toBeNull();
    expect(record.previous).toHaveLength(1);
    expect(record.previous![0]).toMatchObject({ decidedBy: 'fallback', route: 'treg', fallbackReason: 'call_failed' });
    expect(s.openAiCalls).toHaveLength(1);
  });

  it('둘 다 실패하면 키워드 엔진(프로바이더 statDeltas) — 넘긴 순서가 기록에 남는다', async () => {
    const s = select(503, errorReply(500, null));
    const { statDeltas, record } = await s.decider.decide(input('출근함'));
    expect(statDeltas).toBeNull();
    expect(record).toMatchObject({ decidedBy: 'fallback', route: 'openai', fallbackReason: 'call_failed' });
    expect(record.previous!.map((r) => r.route)).toEqual(['treg']);
  });

  it('OpenAI 하루 상한에 걸린 기록은 Jev만 묻고, Jev가 실패해도 OpenAI를 부르지 않는다', async () => {
    const good = select(200, ok);
    expect((await good.withoutOpenAi.decide(input('퇴근하고 5km 뛰었다'))).record.decidedBy).toBe('jev');
    const bad = select(503, ok);
    const { statDeltas, record } = await bad.withoutOpenAi.decide(input('출근함'));
    expect(statDeltas).toBeNull();
    expect(record).toMatchObject({ decidedBy: 'fallback', fallbackReason: 'budget' });
    expect(record.previous![0]).toMatchObject({ route: 'treg', fallbackReason: 'call_failed' });
    expect(bad.openAiCalls).toHaveLength(0);
    expect(good.openAiCalls).toHaveLength(0);
  });
});

// ── API ──────────────────────────────────────────────────────

async function generateVia(
  provider: ConstructorParameters<typeof FallbackProvider>[0] | MockAdventureProvider,
  statDecider: StatDecider | undefined,
  ...rawTexts: string[]
) {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const app = createApp({ db, jwtSecret: 'test-secret-1234', corsOrigin: '*', provider, statDecider, quiet: true, rateLimits: false });
  const auth = await app.request('/auth/anonymous', { method: 'POST' });
  const { token, user } = (await auth.json()) as { token: string; user: { id: string } };
  agreeToAi(db, user.id);
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  let last: Response | null = null;
  for (const rawText of rawTexts) {
    last = await app.request('/adventures/generate', { method: 'POST', headers, body: JSON.stringify({ rawText, date: '2026-12-04', consent: AGREED }) });
    expect(last.status).toBe(201);
  }
  const body = (await last!.json()) as {
    adventure: { id: string; title: string; loot: { id: string }[]; statDeltas: { label: string; delta: number }[] };
    generatedBy: string;
    statsDecidedBy: string;
  };
  const row = db.select().from(adventures).all().find((r) => r.id === body.adventure.id)!;
  const save = await app.request(`/adventures/${body.adventure.id}/save`, { method: 'POST', headers });
  return { body, row, db, save, stored: JSON.parse(row.statDecisionJson ?? 'null') };
}

describe('POST /adventures/generate + OpenAI', () => {
  /** 번역 요청과 능력치 요청을 구조화 출력 이름으로 나눠 답하는 가짜 OpenAI */
  function fakeOpenAi(story: unknown = STORY) {
    return fakeFetch((body) => {
      const name = (body.text as { format: { name: string } }).format.name;
      return name === 'haru_stats' ? statReply({ health: ONE(4), will: ONE(3), fatigue: ONE(4) }) : storyReply(story);
    });
  }

  it('번역과 능력치를 OpenAI가 정하고, 결정 기록과 함께 저장된다', async () => {
    const f = fakeOpenAi();
    const { c } = client(f.impl);
    const provider = new FallbackProvider(
      new OpenAiAdventureProvider({ client: c, model: 'gpt-6.2-sol', log: () => {} }),
      new MockAdventureProvider(),
    );
    const decider = new OpenAiStatDecider({ client: c, model: 'gpt-6-luna', log: () => {} });
    const { body, row, stored, save } = await generateVia(provider, decider, '버스를 타기 위해 열심히 뛰었다', '버스를 타기 위해 열심히 뛰었다');
    expect(body.generatedBy).toBe('openai');
    expect(body.statsDecidedBy).toBe('openai');
    expect(body.adventure.title).toBe('뚜껑 닫히기 직전');
    expect(body.adventure.statDeltas.map((s) => `${s.label}+${s.delta}`).join(' ')).toBe('체력+4 의지+3 피로도+4');
    expect(row.generatedBy).toBe('openai');
    expect(stored).toMatchObject({ decidedBy: 'openai', route: 'openai', scoring: 'logprobs' });
    expect(save.status).toBe(200);

    // 두 번째 생성의 번역 요청에는 첫 이야기가 "최근 이야기"로 들어간다
    const translations = f.calls.filter((b) => (b.text as { format: { name: string } }).format.name === 'haru_translation');
    expect(String(translations[0].input)).toContain('(아직 없음)');
    expect(String(translations[1].input)).toContain('「뚜껑 닫히기 직전」');
  });

  it('칸 밖 전리품 key가 와도 그것만 버리고 저장까지 된다 (PR #5 문지기, 이제 칸 enum)', async () => {
    const f = fakeOpenAi({ ...STORY, loot: ['dragonEgg', 'workout'] });
    const { c } = client(f.impl);
    const provider = new OpenAiAdventureProvider({ client: c, model: 'gpt-6.2-sol', log: () => {} });
    const { body, db, save } = await generateVia(provider, undefined, '퇴근하고 헬스장 갔다');
    const ids = lootSlotsOf(body.adventure.loot);
    expect(ids).toEqual(['workout']);
    expect(save.status).toBe(200);
    expect(db.select().from(userInventory).all().length).toBeGreaterThan(0);
  });
});

// ── early: 보상 먼저, 능력치·번역은 뒤이어 ───────────────────────

describe('POST /adventures/generate early + GET /adventures/:id/wait', () => {
  /** 번역·능력치 응답을 우리가 풀어 줄 때까지 붙잡아 두는 가짜 OpenAI */
  function gatedOpenAi(story: FakeReply = storyReply()) {
    const gates: Record<string, () => void> = {};
    const opened: Record<string, Promise<void>> = {
      haru_translation: new Promise((r) => (gates.haru_translation = r)),
      haru_stats: new Promise((r) => (gates.haru_stats = r)),
    };
    const impl = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { text: { format: { name: string } } };
      const name = body.text.format.name;
      await opened[name];
      const r = name === 'haru_stats' ? statReply({ health: ONE(4), will: ONE(3), fatigue: ONE(4) }) : story;
      return new Response(JSON.stringify(r.body), { status: r.status ?? 200 });
    }) as unknown as typeof fetch;
    return { impl, release: (name: 'haru_translation' | 'haru_stats') => gates[name]() };
  }

  async function setup(provider: ConstructorParameters<typeof FallbackProvider>[0], statDecider?: StatDecider) {
    const { db } = createDb(':memory:');
    runMigrations(db);
    await ensureCatalog(db);
    const app = createApp({ db, jwtSecret: 'test-secret-1234', corsOrigin: '*', provider, statDecider, quiet: true, rateLimits: false });
    const auth = await app.request('/auth/anonymous', { method: 'POST', body: JSON.stringify({ ageBand: 'adult' }) });
    const { token, user } = (await auth.json()) as { token: string; user: { id: string } };
    agreeToAi(db, user.id);
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
    const generate = async (rawText: string, early = true) => {
      const res = await app.request('/adventures/generate', {
        method: 'POST',
        headers,
        body: JSON.stringify({ rawText, date: '2026-12-04', early, consent: AGREED }),
      });
      expect(res.status).toBe(201);
      return (await res.json()) as any;
    };
    const wait = async (id: string, pending = 'stats,story', timeoutMs = 2000) =>
      (await (await app.request(`/adventures/${id}/wait?pending=${pending}&timeoutMs=${timeoutMs}`, { headers })).json()) as any;
    return { db, app, headers, generate, wait };
  }

  function openAiPair(impl: typeof fetch) {
    const { c } = client(impl);
    return {
      provider: new FallbackProvider(
        new OpenAiAdventureProvider({ client: c, model: 'gpt-6.2-sol', log: () => {} }),
        new MockAdventureProvider(),
      ),
      decider: new OpenAiStatDecider({ client: c, model: 'gpt-6.1-terra', log: () => {} }),
    };
  }

  it('mock이면 기다릴 것이 없어 한 번에 다 채워 응답한다 (early를 안 쓴 것과 같은 값)', async () => {
    const { generate } = await setup(new MockAdventureProvider());
    const early = await generate('퇴근하고 한강에서 5km 뛰었다');
    const plain = await generate('퇴근하고 한강에서 5km 뛰었다', false);
    expect(early.adventure.pending).toBeUndefined();
    expect(early.generatedBy).toBe('mock');
    expect(early.statsDecidedBy).toBe('fallback');
    for (const key of ['title', 'narrative', 'xpGained', 'currencyGained', 'statDeltas', 'titleBadge'] as const) {
      expect(early.adventure[key]).toEqual(plain.adventure[key]);
    }
    // 같은 날 둘째 기록이라 변형은 다시 굴린다 — 칸은 같다
    expect(lootSlotsOf(early.adventure.loot)).toEqual(lootSlotsOf(plain.adventure.loot));
  });

  it('OpenAI가 느리면 경험치부터 응답하고, 능력치·번역은 끝나는 대로 wait로 받는다', async () => {
    const gate = gatedOpenAi();
    const { provider, decider } = openAiPair(gate.impl);
    const { db, generate, wait } = await setup(provider, decider);

    const first = await generate('버스를 타기 위해 열심히 뛰었다');
    const id = first.adventure.id as string;
    expect(first.adventure.pending).toEqual(['stats', 'story']);
    expect(first.adventure.xpGained).toBeGreaterThan(0);
    expect(first.generatedBy).toBeNull();
    expect(first.inventoryDelta).toEqual([]);

    // 아무것도 안 끝났으면 timeoutMs 뒤 그대로 준다
    expect((await wait(id, 'stats,story', 30)).adventure.pending).toEqual(['stats', 'story']);

    gate.release('haru_stats');
    const afterStats = (await wait(id)).adventure;
    expect(afterStats.pending).toEqual(['story']);
    expect(afterStats.statDeltas.map((s: any) => `${s.label}+${s.delta}`).join(' ')).toBe('체력+4 의지+3 피로도+4');
    expect(afterStats.xpGained).toBe(first.adventure.xpGained);

    gate.release('haru_translation');
    const done = (await wait(id, 'story')).adventure;
    expect(done.pending).toBeUndefined();
    expect(done.title).toBe('뚜껑 닫히기 직전');
    expect(lootSlotsOf(done.loot)).toEqual(['workout']);
    expect(done.xpGained).toBe(first.adventure.xpGained);
    const row = db.select().from(adventures).all().find((r) => r.id === id)!;
    expect(row.generatedBy).toBe('openai');
    expect(JSON.parse(row.statDecisionJson!)).toMatchObject({ decidedBy: 'openai' });
  });

  it('앱이 기다린다고 아는 부분이 이미 끝났으면 wait가 바로 돌아온다', async () => {
    const gate = gatedOpenAi();
    const { provider, decider } = openAiPair(gate.impl);
    const { generate, wait } = await setup(provider, decider);
    const id = (await generate('버스를 타기 위해 열심히 뛰었다')).adventure.id;
    gate.release('haru_stats');
    await wait(id); // stats가 끝날 때까지
    const started = Date.now();
    const again = (await wait(id, 'stats,story', 5000)).adventure;
    expect(Date.now() - started).toBeLessThan(1000);
    expect(again.pending).toEqual(['story']);
    gate.release('haru_translation');
    await wait(id, 'story');
  });

  it('번역 중에 저장하면 번역이 끝난 뒤의 전리품으로 보상한다', async () => {
    // 키워드 엔진은 workout을 고르는 기록에 번역은 study를 고른다 — 저장된 쪽이 어느 것인지 가려진다
    const gate = gatedOpenAi(storyReply({ ...STORY, loot: ['study'] }));
    const { provider, decider } = openAiPair(gate.impl);
    const { db, app, headers, generate } = await setup(provider, decider);
    const id = (await generate('버스를 타기 위해 열심히 뛰었다')).adventure.id;

    const saving = app.request(`/adventures/${id}/save`, { method: 'POST', headers });
    gate.release('haru_stats');
    gate.release('haru_translation');
    const saved = (await (await saving).json()) as any;
    expect(saved.adventure.title).toBe('뚜껑 닫히기 직전');
    expect(saved.adventure.pending).toBeUndefined();
    expect(lootSlotsOf(saved.adventure.loot)).toEqual(['study']);
    const owned = db.select().from(userInventory).all();
    expect(owned.find((r) => r.itemId === saved.adventure.loot[0].id)?.quantity).toBe(1);
    expect(lootSlotsOf(owned.map((r) => ({ id: r.itemId })))).not.toContain('workout'); // 키워드 엔진이 고른 칸은 들어가지 않는다
  });

  it('번역 중에 공유해도 광장 카드는 번역된 이야기로 만든다', async () => {
    const gate = gatedOpenAi();
    const { provider, decider } = openAiPair(gate.impl);
    const { db, app, headers, generate } = await setup(provider, decider);
    const id = (await generate('버스를 타기 위해 열심히 뛰었다')).adventure.id;

    const sharing = app.request(`/adventures/${id}/share`, { method: 'POST', headers });
    gate.release('haru_stats');
    gate.release('haru_translation');
    const shared = (await (await sharing).json()) as any;
    expect(shared.post.adventureTitle).toBe('뚜껑 닫히기 직전');
    const post = db.select().from(feedPosts).all().find((p) => p.adventureId === id)!;
    expect(post.adventureTitle).toBe('뚜껑 닫히기 직전');
    expect(post.summaryJson).not.toContain('버스');
  });

  it('번역이 실패하면 키워드 엔진 이야기로 끝내고 generatedBy는 mock이다', async () => {
    const gate = gatedOpenAi(errorReply(500, null));
    const { provider, decider } = openAiPair(gate.impl);
    const { db, generate, wait } = await setup(provider, decider);
    const first = await generate('퇴근하고 헬스장 갔다');
    gate.release('haru_stats');
    gate.release('haru_translation');
    let latest = first.adventure;
    while (latest.pending) latest = (await wait(latest.id, latest.pending.join(','))).adventure;
    expect(latest.title).toBe(first.adventure.title); // 자리값(키워드 엔진)이 그대로 남는다
    const row = db.select().from(adventures).all().find((r) => r.id === latest.id)!;
    expect(row.generatedBy).toBe('mock');
  });

  it('채우던 서버가 다시 시작돼 뒤 작업을 잃으면 키워드 엔진 값으로 끝낸다', async () => {
    const gate = gatedOpenAi();
    const { provider, decider } = openAiPair(gate.impl);
    const { db, headers, generate } = await setup(provider, decider);
    const first = await generate('버스를 타기 위해 열심히 뛰었다');
    // 같은 DB를 새 프로세스(새 앱)가 연다
    const restarted = createApp({ db, jwtSecret: 'test-secret-1234', corsOrigin: '*', provider, statDecider: decider, quiet: true, rateLimits: false });
    const res = await restarted.request(`/adventures/${first.adventure.id}`, { headers });
    const body = (await res.json()) as any;
    expect(body.adventure.pending).toBeUndefined();
    expect(body.adventure.title).toBe(first.adventure.title);
    const save = await restarted.request(`/adventures/${first.adventure.id}/save`, { method: 'POST', headers });
    expect(save.status).toBe(200);
    gate.release('haru_stats');
    gate.release('haru_translation');
  });

  it('보상까지 LLM이 정하는 프로바이더(claude·local)는 early여도 한 번에 응답한다', async () => {
    const mock = new MockAdventureProvider();
    const legacy = { name: 'local' as const, recipients: [], generate: (i: AdventureGenerationInput) => mock.generate(i) };
    const { generate } = await setup(legacy);
    const body = await generate('퇴근하고 헬스장 갔다');
    expect(body.adventure.pending).toBeUndefined();
    expect(body.generatedBy).toBe('local');
  });
});

describe('번역 규칙 다듬기 (2026-12-04 평가의 남은 일 3·4)', () => {
  it('숫자가 둘 이상이면 하나만 그 세계의 단위로 바꾸라고 지시한다', () => {
    const instructions = buildTranslationInstructions();
    expect(instructions).toContain('그 세계의 단위로 바꾸는 숫자는 한 장면에 하나뿐이에요');
  });

  it('흔한 칸(해낸 일·하루 조각)은 다른 전리품이 있으면 빼고, 그것뿐이면 하나만 남긴다', () => {
    expect(pickStoryLoot(['workout', 'done'])).toEqual(['workout']);
    expect(pickStoryLoot(['day', 'care'])).toEqual(['care']);
    expect(pickStoryLoot(['done', 'done'])).toEqual(['done']);
    expect(pickStoryLoot(['day', 'done'])).toEqual(['done']);
    expect(pickStoryLoot(['day'])).toEqual(['day']);
    expect(pickStoryLoot(['meeting', 'meeting', 'meal'])).toEqual(['meeting', 'meal']);
    // 옛 key(번역 라이브러리 묶음 등)도 칸으로 읽고, 칸 밖 값은 버린다
    expect(pickStoryLoot(['strengthEmber', 'victoryFlag', 'dragonEgg'])).toEqual(['workout']);
    expect(buildTranslationInstructions()).toContain('day는 어느 것도 가깝지 않을 때만');
  });

  it('번역 결과의 전리품에서도 깃발이 빠진다', async () => {
    const f = fakeFetch(storyReply({ ...STORY, loot: ['done', 'workout'] }));
    const { p } = translator(f.impl);
    const out = await p.generate(input('퇴근하고 한강에서 5km 뛰었다. 끝까지 완주!'));
    expect(out.loot.map((l) => l.key)).toEqual(['workout']);
  });
});
