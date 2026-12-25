import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  classifyRecord,
  computeHeroMoodChange,
  type DailyEntry,
  ENTRY_KINDS,
  type EntryKind,
  entryKindByRules,
  fatigueEffect,
  generateAdventureFromEntry,
  getThemeText,
  hobbiesOfRecord,
  RECORD_XP_RULES,
  recordIntent,
  skillGainsFor,
  THEME_IDS,
} from '../../packages/shared/src/index.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { adventures, entries } from '../src/db/schema.js';
import { ENTRY_KIND_RULE, settleEntryKind } from '../src/game/entryKind.js';
import { ensureCatalog } from '../src/game/starter.js';
import type { JevClient } from '../src/llm/jev/client.js';
import {
  type EntryKindAnswer,
  JevStatDecider,
  parseKindAnswer,
  type StatDecider,
  type StatDecision,
} from '../src/llm/jev/decider.js';
import { JEV_KIND_KEY } from '../src/llm/jev/questions.js';
import { loadTranslationLibrary } from '../src/llm/library/library.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { OpenAiResponsesClient } from '../src/llm/openai/client.js';
import { kindProbabilities, OpenAiStatDecider } from '../src/llm/openai/statDecider.js';
import type { AdventureGenerationInput } from '../src/llm/provider.js';
import { AGREED, agreeToAi, REAL_RECIPIENTS, SEND_OK } from './aiConsentHelper.js';

/**
 * 기록 종류 (docs/GAME_SYSTEM.md 23절, packages/shared/src/undone.ts, server/src/game/entryKind.ts).
 *
 * 2026-12-10 오너 점검: "스쿼시 치러 갑니다"(가는 중)가 칭호 "단련의 산맥을 오른 자", 지쳐 있음 → 활기, 라켓 운동 새 취미를 받았다.
 * 결정기(Jev·OpenAI 능력치 결정기)가 같은 요청의 선택 질문으로 종류를 정하고, 확신이 낮거나 못 정하면 원문 규칙으로 간다.
 */

const DAY = '2026-12-10';

function entry(rawText: string, kind?: EntryKind): DailyEntry {
  return {
    id: 'e1',
    date: DAY,
    rawText,
    moodTags: [],
    activityTags: [],
    attachments: [],
    visibility: 'private',
    createdAt: `${DAY}T07:40:00.000Z`,
    ...(kind ? { kind } : {}),
  };
}

// ── 원문 규칙 ────────────────────────────────────────────────

describe('기록 종류 — 원문 규칙', () => {
  const CASES: [string, EntryKind][] = [
    ['스쿼시 치러 갑니다', 'plan'],
    ['스쿼시 치러 갑니당', 'plan'],
    ['헬스장 가는 중ㅋㅋ', 'plan'],
    ['이따 저녁에 러닝할 거야', 'plan'],
    ['낼 수영 갈꺼임', 'plan'],
    ['지금 요가 하러 출발합니다', 'plan'],
    ['내일 아침에 등산 갈 예정', 'plan'],
    ['여행 가고 싶다', 'plan'],
    ['운동 하려다가 말았다', 'reluctant'],
    ['공부해야 되는데 진짜 하기 싫다', 'reluctant'],
    ['숙제 해야대는데 하기시러', 'reluctant'],
    ['보고서 손도 안 댐', 'reluctant'],
    ['스쿼시 치고 왔습니다', 'done'],
    ['헬스 하러 가서 하체 운동했다', 'done'],
    ['놀러 갔다', 'done'],
    ['할 거 다 했다', 'done'],
    ['가기 싫었는데 결국 헬스 갔다', 'done'],
    ['새벽 6시에 등산 출발. 정상에서 먹은 김밥이 꿀맛이었다.', 'done'],
    ['빨래 개기 끝.', 'done'],
    ['내일 계획 세움.', 'done'],
    ['보고 싶던 시리즈 정주행 완료!', 'done'],
    ['컬러가 예쁘다', 'done'],
    ['아침에 러닝했고 저녁엔 수영 갈 거야', 'mixed'],
    ['청소는 했는데 빨래는 내일 할래', 'mixed'],
    ['마감은 끝냈는데 운동은 귀찮아서 안 감', 'mixed'],
  ];

  it('가는 중·할 거야는 plan, 하기 싫음·미룸은 reluctant, 다녀왔다는 done, 섞이면 mixed', () => {
    for (const [text, want] of CASES) expect(entryKindByRules(text), text).toBe(want);
  });

  it('가는 마디는 지우고 한 일만 남긴다 — 활동·취미도 그 글로 찾는다', () => {
    expect(recordIntent('스쿼시 치러 갑니다')).toMatchObject({ planned: true, reluctant: false, saidDone: false });
    expect(recordIntent('운동 다녀왔고 내일은 수영 갈 거야').doneText).not.toContain('수영');
    expect(hobbiesOfRecord('스쿼시 치러 갑니다')).toEqual([]);
    expect(hobbiesOfRecord('스쿼시 치고 왔습니다')).toEqual(['racket']);
  });

  it('계획 탭에서 "그대로 했어"로 남긴 기록은 결정기 답과 상관없이 한 일이다', () => {
    const plan: EntryKindAnswer = { value: 'plan', confidence: 0.99, probabilities: oneHot('plan') };
    expect(settleEntryKind(plan, '헬스 갈 거', ['plan', 'plan:workout'])).toEqual({ value: 'done', by: 'plan_check' });
  });
});

// ── 결정기가 정한 종류로 보상 ──────────────────────────────────

function oneHot(kind: EntryKind): Record<EntryKind, number> {
  return Object.fromEntries(ENTRY_KINDS.map((k) => [k, k === kind ? 1 : 0])) as Record<EntryKind, number>;
}

describe('기록 종류 — 결정기 답과 문턱', () => {
  it(`확신 ${ENTRY_KIND_RULE.minConfidence} 이상이면 결정기 답, 아니면 원문 규칙`, () => {
    const sure: EntryKindAnswer = { value: 'plan', confidence: 0.99, probabilities: oneHot('plan') };
    const unsure: EntryKindAnswer = { value: 'plan', confidence: 0.4, probabilities: oneHot('plan') };
    // 규칙은 "가눈중"(오타)을 못 잡는다 — 헬스 운동으로 본다
    expect(entryKindByRules('헬스장 가눈중')).toBe('done');
    expect(settleEntryKind(sure, '헬스장 가눈중', [])).toEqual({ value: 'plan', by: 'decider' });
    expect(settleEntryKind(unsure, '헬스장 가눈중', [])).toEqual({ value: 'done', by: 'rules' });
    expect(settleEntryKind(null, '스쿼시 치러 갑니다', [])).toEqual({ value: 'plan', by: 'rules' });
  });

  it('결정기가 할 일로 본 기록은 칭호·해낸 일 전리품·숙련도가 없고 경험치는 RECORD_XP_RULES.undone', () => {
    for (const themeId of THEME_IDS) {
      const theme = getThemeText(themeId);
      const asRules = generateAdventureFromEntry(entry('헬스장 가눈중'), { streakDays: 0 }, theme);
      expect(asRules.titleSlot).toBe('workout');
      const r = generateAdventureFromEntry(entry('헬스장 가눈중', 'plan'), { streakDays: 0 }, theme);
      expect(r.titleSlot, themeId).toBeNull();
      expect(r.titleBadge, themeId).toBe('');
      expect(r.loot, themeId).toEqual([]);
      expect(r.xpGained, themeId).toBe(RECORD_XP_RULES.undone);
      expect(r.statDeltas.map((d) => d.key), themeId).not.toContain('health');
      // 다녀온 일로 쓰지 않는다 — 나서기 전의 한 줄
      expect(r.narrative[0], themeId).toBe(theme.engine.planDay);
      expect(r.subtitle, themeId).toBe('길을 나서기 전의 한 줄이에요. 다녀오면 또 적어 줘요.');
    }
    expect(hobbiesOfRecord('헬스장 가눈중')).toEqual(['fitness']);
    expect(hobbiesOfRecord('헬스장 가눈중', [], 'plan')).toEqual([]);
    expect(skillGainsFor({ rawText: '헬스장 가눈중', date: DAY, kind: 'plan' }, [])).toEqual([]);
  });

  it('생각만 쓴 기록(결정기만 정한다)은 생각의 한 줄로 쓴다', () => {
    const theme = getThemeText('normal');
    const r = generateAdventureFromEntry(entry('이직할까 계속 고민 중', 'thought'), { streakDays: 0 }, theme);
    expect(r.narrative[0]).toBe(theme.engine.thoughtDay);
    expect(r.titleSlot).toBeNull();
  });

  it('섞인 기록은 한 일 부분만 — 안 한 마디의 활동·취미는 세지 않는다', () => {
    const r = generateAdventureFromEntry(entry('헬스 다녀왔고 내일은 수영 갈 거야', 'mixed'), { streakDays: 0 }, getThemeText('normal'));
    expect(r.titleSlot).toBe('workout');
    expect(hobbiesOfRecord('헬스 다녀왔고 내일은 수영 갈 거야', [], 'mixed')).toEqual(['fitness']);
  });

  it('가는 중·생각만 쓴 기록은 모습을 움직이지 않는다 — 지쳐 있음이 활기로 뛰지 않는다', () => {
    const now = new Date(`${DAY}T16:40:00+09:00`);
    const tiredByWork = [
      { id: 'a', date: '2026-12-09', createdAt: '2026-12-09T13:00:00Z', rawText: '야근 3시간 했다' },
      { id: 'b', date: DAY, createdAt: `${DAY}T03:00:00Z`, rawText: '오늘도 야근함' },
    ];
    const add = (rawText: string, kind?: EntryKind) =>
      computeHeroMoodChange(
        { records: tiredByWork, today: DAY, now },
        { id: 'n', date: DAY, createdAt: `${DAY}T07:40:00Z`, rawText, ...(kind ? { kind } : {}) },
      );
    expect(add('스쿼시 치러 갑니다')).toMatchObject({ from: { mood: 'tired' }, to: { mood: 'tired' }, changed: false });
    // 규칙은 운동으로 봐서 개운한 회복 — 결정기가 할 일로 정하면 그대로 지쳐 있음
    expect(add('헬스장 가눈중').to.mood).toBe('recover');
    expect(add('헬스장 가눈중', 'plan').to.mood).toBe('tired');
    expect(add('이직할까 고민 중', 'thought').changed).toBe(false);

    // 오너 점검 그대로: 오늘 하기 싫은 마음을 쓴 뒤 "스쿼시 치러 갑니다" — 지쳐 있음 그대로 (활기 아님)
    const reluctantToday = [{ id: 'r', date: DAY, createdAt: `${DAY}T05:00:00Z`, rawText: '일 해야 되는데 너무 귀찮다' }];
    const owner = computeHeroMoodChange(
      { records: reluctantToday, today: DAY, now },
      { id: 'n', date: DAY, createdAt: `${DAY}T07:41:00Z`, rawText: '스쿼시 치러 갑니다' },
    );
    expect(owner.from.mood).toBe('tired');
    expect(owner.to.mood).toBe('tired');

    expect(classifyRecord({ id: 'x', date: DAY, rawText: '헬스장 가눈중', kind: 'reluctant' })).toEqual({
      kinds: [],
      hearty: false,
      reluctant: true,
    });
    expect(fatigueEffect({ id: 'x', date: DAY, rawText: '헬스장 가눈중', kind: 'plan' })).toMatchObject({ load: 0 });
  });
});

// ── 결정기 응답 ──────────────────────────────────────────────

const STAT_KEYS = ['health', 'intellect', 'emotion', 'social', 'will', 'recovery', 'luck', 'fatigue'] as const;

function jevBody(kindAnswer: unknown) {
  const score = (s: number) => ({ type: 'score', score: s, confidence: 0.9, probabilities: { [String(Math.round(s))]: 1 } });
  return {
    model: 'typesafe/jev-1.14-20261014',
    answers: {
      ...Object.fromEntries(STAT_KEYS.map((k) => [k, score(k === 'health' ? 3 : k === 'will' ? 2 : 0)])),
      ...(kindAnswer === undefined ? {} : { [JEV_KIND_KEY]: kindAnswer }),
    },
    usage: { cost: 0.00007 },
  };
}

function jevClient(body: unknown): JevClient & { calls: unknown[] } {
  const calls: unknown[] = [];
  return {
    route: 'treg',
    recipients: REAL_RECIPIENTS.jev,
    calls,
    async call(req) {
      calls.push(req);
      return { status: 200, text: JSON.stringify(body), costMicro: 70 };
    },
  };
}

function genInput(rawText: string): AdventureGenerationInput {
  return {
    rawText,
    moodTags: [],
    activityTags: [],
    date: DAY,
    locale: 'ko-KR',
    profile: { displayName: '모험가', level: 1, className: '견습 모험가', streakDays: 0 },
    stillOverseas: SEND_OK,
  };
}

describe('기록 종류 — Jev 선택 질문', () => {
  it('능력치와 같은 요청 한 번에 종류를 묻고, 답의 확신·보기 확률을 남긴다', async () => {
    const client = jevClient(
      jevBody({ type: 'choice', choice: 'plan', confidence: 0.97, probabilities: { plan: 0.97, done: 0.02, mixed: 0.01 } }),
    );
    const d = new JevStatDecider({ client, model: 'typesafe/jev-1.14', log: () => {} });
    const decision = await d.decide(genInput('스쿼시 치러 갑니다'));
    expect(client.calls).toHaveLength(1);
    expect(decision.kind).toEqual({
      value: 'plan',
      confidence: 0.97,
      probabilities: { done: 0.02, plan: 0.97, reluctant: 0, thought: 0, mixed: 0.01 },
    });
    expect(decision.record.kind).toEqual(decision.kind);
    expect(decision.statDeltas).not.toBeNull();
  });

  it('거절·모르는 보기·빠진 답이면 종류는 없고(원문 규칙) 능력치는 그대로 쓴다', async () => {
    for (const bad of [{ type: 'refusal' }, { type: 'choice', choice: 'later', confidence: 0.9 }, undefined]) {
      const d = new JevStatDecider({ client: jevClient(jevBody(bad)), model: 'typesafe/jev-1.14', log: () => {} });
      const decision = await d.decide(genInput('스쿼시 치러 갑니다'));
      expect(decision.kind).toBeNull();
      expect(decision.record.decidedBy).toBe('jev');
    }
    expect(parseKindAnswer({ type: 'choice', choice: 'done', probabilities: { done: 0.8, plan: 0.2 } })).toMatchObject({
      value: 'done',
      confidence: 0.8,
    });
    expect(parseKindAnswer({ type: 'choice', choice: 'done' })).toBeNull();
  });
});

describe('기록 종류 — OpenAI 능력치 결정기', () => {
  /** 능력치 8칸 + 종류 칸. 종류 값 첫 토큰에 보기 후보 확률을 단다 */
  function reply(kind: Partial<Record<EntryKind, number>>) {
    const tokens: { token: string; logprob: number; top_logprobs?: { token: string; logprob: number }[] }[] = [];
    const push = (t: string) => tokens.push({ token: t, logprob: 0 });
    push('{');
    STAT_KEYS.forEach((k, i) => {
      push(`${i ? ',' : ''}"${k}":`);
      const stage = k === 'health' ? 3 : k === 'will' ? 2 : 0;
      tokens.push({ token: String(stage), logprob: 0, top_logprobs: [{ token: String(stage), logprob: 0 }] });
    });
    const best = (Object.entries(kind) as [EntryKind, number][]).sort((a, b) => b[1] - a[1])[0][0];
    push(',"kind":"');
    tokens.push({
      token: best,
      logprob: Math.log(kind[best]!),
      top_logprobs: (Object.entries(kind) as [EntryKind, number][]).map(([k, p]) => ({ token: k.slice(0, 3), logprob: Math.log(p) })),
    });
    push('"}');
    const text = tokens.map((t) => t.token).join('');
    return { text, logprobs: tokens };
  }

  function decider(kind: Partial<Record<EntryKind, number>>) {
    const { text, logprobs } = reply(kind);
    const calls: string[] = [];
    const impl = (async (_url: string, init: RequestInit) => {
      calls.push((JSON.parse(String(init.body)) as { text: { format: { name: string } } }).text.format.name);
      const out = {
        status: 'completed',
        model: 'gpt-6.1-terra',
        output: [{ type: 'message', content: [{ type: 'output_text', text, logprobs }] }],
        usage: { input_tokens: 900, output_tokens: 60 },
      };
      return new Response(JSON.stringify(out), { status: 200 });
    }) as unknown as typeof fetch;
    const client = new OpenAiResponsesClient({ apiKey: 'sk-test', fetchImpl: impl, log: () => {} });
    return { d: new OpenAiStatDecider({ client, model: 'gpt-6.1-terra', log: () => {} }), calls };
  }

  it('보기 첫 토큰의 logprobs로 확률을 센다 (같은 요청 한 번)', async () => {
    const { d, calls } = decider({ plan: 0.9, done: 0.08, mixed: 0.02 });
    const decision = await d.decide(genInput('스쿼시 치러 갑니다'));
    expect(calls).toEqual(['haru_stats']);
    expect(decision.kind).toMatchObject({ value: 'plan', confidence: 0.9 });
    expect(decision.kind!.probabilities).toMatchObject({ plan: 0.9, done: 0.08, mixed: 0.02 });
    expect(decision.statDeltas).not.toBeNull();
  });

  it('종류 칸이 없거나 첫 토큰이 보기가 아니면 확률을 못 읽는다 — 스스로 말한 확신(없으면 0)으로', () => {
    expect(kindProbabilities('{"health":3}', [{ token: '{"health":3}', logprob: 0 }])).toBeNull();
    expect(kindProbabilities('{"kind":"later"}', [{ token: '{"kind":"later"}', logprob: 0 }])).toBeNull();
    expect(kindProbabilities('{"kind":"plan"}', [{ token: '{"kind":"plan"}', logprob: 0 }])).toMatchObject({ plan: 1 });
  });
});

// ── API ──────────────────────────────────────────────────────

/** 능력치는 체력 +3·의지 +2로 정하고 종류는 주어진 답을 내는 결정기 */
function fixedDecider(kind: EntryKindAnswer | null, delayMs = 0): StatDecider & { calls: number } {
  const d = {
    recipients: REAL_RECIPIENTS.jev,
    calls: 0,
    async decide(): Promise<StatDecision> {
      d.calls += 1;
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      return {
        statDeltas: [
          { key: 'health', delta: 3, tone: 'positive' },
          { key: 'will', delta: 2, tone: 'positive' },
        ],
        record: { decidedBy: 'jev', route: 'treg', ...(kind ? { kind } : {}) },
        kind,
      };
    },
  };
  return d;
}

async function generate(rawText: string, decider: StatDecider | undefined, early = false) {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    statDecider: decider,
    quiet: true,
    rateLimits: false,
  });
  const auth = await app.request('/auth/anonymous', { method: 'POST' });
  const { token, user } = (await auth.json()) as { token: string; user: { id: string } };
  agreeToAi(db, user.id);
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  const res = await app.request('/adventures/generate', {
    method: 'POST',
    headers,
    body: JSON.stringify({ rawText, date: DAY, early, consent: AGREED }),
  });
  expect(res.status).toBe(201);
  const body = (await res.json()) as any;
  let adventure = body.adventure;
  if (adventure.pending) {
    adventure = ((await (await app.request(`/adventures/${adventure.id}/wait?pending=stats,story&timeoutMs=2000`, { headers })).json()) as any)
      .adventure;
  }
  const row = db.select().from(adventures).all().find((r) => r.id === adventure.id)!;
  const entryRow = db.select().from(entries).all().find((r) => r.id === adventure.entryId)!;
  const listed = ((await (await app.request('/entries', { headers })).json()) as any).entries.find(
    (e: { id: string }) => e.id === adventure.entryId,
  );
  const saved = (await (await app.request(`/adventures/${adventure.id}/save`, { method: 'POST', headers })).json()) as any;
  const me = (await (await app.request('/me', { headers })).json()) as any;
  return { body, adventure, stored: JSON.parse(row.statDecisionJson ?? 'null'), entryRow, listed, saved, me };
}

describe('POST /adventures/generate — 기록 종류', () => {
  const PLAN: EntryKindAnswer = { value: 'plan', confidence: 0.98, probabilities: oneHot('plan') };

  it('"스쿼시 치러 갑니다" — 결정기가 꺼져 있어도 원문 규칙이 할 일로 본다: 칭호·숙련도 없음, 경험치 undone', async () => {
    const { adventure, stored, saved, me, entryRow } = await generate('스쿼시 치러 갑니다', undefined);
    expect(adventure.titleSlot).toBeNull();
    expect(adventure.titleBadge).toBe('');
    expect(adventure.skillGains).toEqual([]);
    expect(adventure.xpGained).toBe(RECORD_XP_RULES.undone);
    expect(adventure.entryKind).toBeUndefined();
    expect(stored).toMatchObject({ fallbackReason: 'disabled', entryKind: { value: 'plan', by: 'rules' } });
    expect(entryRow.kind).toBeNull();
    expect(saved.profileDelta.newTitle ?? null).toBeNull();
    expect(me.profile.skills ?? []).toEqual([]);
  });

  it('규칙이 못 잡은 기록("헬스장 가눈중")을 결정기가 할 일로 정하면 그 값으로 — 결정기 능력치는 쓰지 않는다', async () => {
    const decider = fixedDecider(PLAN);
    const { adventure, stored, entryRow, listed } = await generate('헬스장 가눈중', decider);
    expect(decider.calls).toBe(1);
    expect(adventure.titleSlot).toBeNull();
    expect(adventure.loot.map((l: { id: string }) => l.id)).not.toContain('workout');
    expect(adventure.skillGains).toEqual([]);
    expect(adventure.xpGained).toBe(RECORD_XP_RULES.undone);
    expect(adventure.statDeltas.map((d: { key: string }) => d.key)).not.toContain('health');
    expect(adventure.entryKind).toBe('plan');
    expect(stored).toMatchObject({
      decidedBy: 'fallback',
      fallbackReason: 'undone',
      entryKind: { value: 'plan', by: 'decider' },
      previous: [{ decidedBy: 'jev', kind: PLAN }],
    });
    expect(entryRow.kind).toBe('plan');
    expect(listed.kind).toBe('plan');
  });

  it('early 경로: 먼저 보낸 값(규칙 = 운동)을 결정기 답이 오면 경험치·숙련도·칭호까지 고친다', async () => {
    // 결정기가 응답 전 기다림(50ms)보다 늦게 와야 먼저 보낸 값이 생긴다
    const { body, adventure } = await generate('헬스장 가눈중', fixedDecider(PLAN, 150), true);
    expect(body.adventure.pending).toEqual(['stats', 'story']);
    expect(body.adventure.skillGains.map((g: { hobbyId: string }) => g.hobbyId)).toEqual(['fitness']);
    expect(adventure.pending ?? []).toEqual([]);
    expect(adventure.skillGains).toEqual([]);
    expect(adventure.xpGained).toBe(RECORD_XP_RULES.undone);
    expect(adventure.titleSlot).toBeNull();
    expect(adventure.entryKind).toBe('plan');
  });

  it('확신이 낮은 답은 쓰지 않는다 — 원문 규칙(한 일)대로 결정기 능력치를 쓴다', async () => {
    const unsure: EntryKindAnswer = { value: 'plan', confidence: 0.3, probabilities: oneHot('plan') };
    const { adventure, stored, entryRow } = await generate('헬스장 가눈중', fixedDecider(unsure));
    expect(adventure.titleSlot).toBe('workout');
    expect(adventure.skillGains.map((g: { hobbyId: string }) => g.hobbyId)).toEqual(['fitness']);
    expect(adventure.statDeltas.map((d: { key: string; delta: number }) => `${d.key}+${d.delta}`)).toEqual(['health+3', 'will+2']);
    expect(stored).toMatchObject({ decidedBy: 'jev', entryKind: { value: 'done', by: 'rules' } });
    expect(entryRow.kind).toBeNull();
  });

  it('결정기가 다녀온 일로 정하면 규칙이 할 일로 본 기록도 한 일로 센다', async () => {
    const done: EntryKindAnswer = { value: 'done', confidence: 0.95, probabilities: oneHot('done') };
    const { adventure, stored } = await generate('스쿼시 치러 갑니다', fixedDecider(done));
    expect(stored).toMatchObject({ decidedBy: 'jev', entryKind: { value: 'done', by: 'decider' } });
    expect(adventure.statDeltas.map((d: { key: string }) => d.key)).toEqual(['health', 'will']);
    // 가는 마디는 원문 규칙으로 지운 글이라 취미·활동은 여전히 없다 (한 일 쪽으로는 결정기만으로 늘리지 않는다)
    expect(adventure.skillGains).toEqual([]);
  });
});

// ── 번역 묶음 ─────────────────────────────────────────────────

describe('기록 종류 — 번역 묶음', () => {
  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const library = loadTranslationLibrary(path.resolve(HERE, '../translations'), 'normal')!;

  it('할 일 기록에는 할 일 씨앗만, 생각만 쓴 기록은 맞는 씨앗이 없어 키워드 엔진으로', () => {
    for (let i = 0; i < 5; i += 1) {
      const pick = library.pick({ rawText: '스쿼시 치러 갑니다', kind: 'plan' }, () => i / 5);
      if (pick) expect(entryKindByRules(pick.entry.seed), pick.entry.seed).toBe('plan');
      const thought = library.pick({ rawText: '이직할까 계속 고민 중', kind: 'thought' }, () => i / 5);
      expect(thought).toBeNull();
    }
    // 규칙은 운동으로 보는 글도, 결정기가 할 일로 정했으면 운동 씨앗을 받지 않는다
    for (let i = 0; i < 5; i += 1) {
      const pick = library.pick({ rawText: '헬스장 가눈중', kind: 'plan' }, () => i / 5);
      if (pick) expect(entryKindByRules(pick.entry.seed), pick.entry.seed).toBe('plan');
    }
  });
});
