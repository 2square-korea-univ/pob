import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  ENTRY_KINDS,
  type EntryKind,
  MOMENT_LOOT,
  PLAN_BONUS_RULES,
  planFromRecordText,
  RECORD_XP_RULES,
} from '../../packages/shared/src/index.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { adventures, plans } from '../src/db/schema.js';
import { PLAN_LINK_RULE } from '../src/game/planLink.js';
import { ensureCatalog } from '../src/game/starter.js';
import { type ChoiceAnswer, parseJevResponse, type StatDecider, type StatDecision } from '../src/llm/jev/decider.js';
import { buildJevRequest, JEV_PLAN_KEY, JEV_STAT_KEYS, PLAN_NONE } from '../src/llm/jev/questions.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { statJsonSchema } from '../src/llm/openai/statDecider.js';
import type { AdventureGenerationInput } from '../src/llm/provider.js';
import { Operations } from '../src/ops/operations.js';

/**
 * 계획 완수 보너스 (docs/GAME_SYSTEM.md 20절, server/src/game/planLink.ts).
 * 할 일 기록("스쿼시 치러 갑니다")은 +10과 계획 한 칸이 되고, 나중에 한 일 기록이 열린 계획을 끝내면 평소 보상에
 * 완수 보너스를 더한다. 어떤 계획을 끝냈는지는 결정기의 선택 질문이 정하고(확신 0.7 미만이면 잇지 않는다),
 * 결정기가 답하지 못하면 원문 규칙(취미·활동이 맞는 계획이 하나뿐일 때만).
 */

const DAY = '2026-12-10';
const BONUS = PLAN_BONUS_RULES.xp;

function oneHot<K extends string>(keys: readonly K[], value: K): Record<K, number> {
  return Object.fromEntries(keys.map((k) => [k, k === value ? 1 : 0])) as Record<K, number>;
}

interface Answers {
  kind?: EntryKind;
  /** 열린 계획 보기를 받으면 고를 답 (없으면 답하지 않는다) */
  plan?: (input: AdventureGenerationInput) => { value: string; confidence: number };
}

/** 능력치는 체력 +3·의지 +2, 종류와 끝낸 계획은 answers대로 답하는 결정기 (answers는 흐름 중간에 바꾼다) */
function answeringDecider(): StatDecider & { answers: Answers; inputs: AdventureGenerationInput[] } {
  const d = {
    answers: {} as Answers,
    inputs: [] as AdventureGenerationInput[],
    async decide(input: AdventureGenerationInput): Promise<StatDecision> {
      d.inputs.push(input);
      const { kind: k, plan: choose } = d.answers;
      const kind: ChoiceAnswer<EntryKind> | null = k ? { value: k, confidence: 0.97, probabilities: oneHot(ENTRY_KINDS, k) } : null;
      const options = input.openPlans?.length ? [PLAN_NONE, ...input.openPlans.map((p) => p.key)] : [];
      const picked = options.length && choose ? choose(input) : null;
      const plan: ChoiceAnswer | null = picked ? { ...picked, probabilities: oneHot(options, picked.value) } : null;
      return {
        statDeltas: [
          { key: 'health', delta: 3, tone: 'positive' },
          { key: 'will', delta: 2, tone: 'positive' },
        ],
        record: { decidedBy: 'jev', route: 'treg', ...(kind ? { kind } : {}), ...(plan ? { plan } : {}) },
        kind,
        plan,
      };
    },
  };
  return d;
}

/** 열린 계획 보기 중 이름이 title인 것을 고른다 */
const pick = (title: string, confidence = 0.92) => (input: AdventureGenerationInput) => ({
  value: input.openPlans?.find((p) => p.title === title)?.key ?? PLAN_NONE,
  confidence,
});

async function setup(decider?: StatDecider) {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const ops = new Operations({ db, log: () => {} });
  const app = createApp({
    db,
    ops,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    statDecider: decider,
    quiet: true,
    rateLimits: false,
  });
  const auth = await app.request('/auth/anonymous', { method: 'POST' });
  const { token } = (await auth.json()) as { token: string };
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  const call = async (path: string, init: { method?: string; body?: unknown } = {}) => {
    const res = await app.request(path, {
      method: init.method ?? 'GET',
      headers,
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    return { status: res.status, body: (await res.json()) as any };
  };
  const stored = (adventureId: string) =>
    JSON.parse(db.select().from(adventures).where(eq(adventures.id, adventureId)).get()!.statDecisionJson ?? 'null');
  /** 기록 한 줄 → 모험 (early면 기다려 받는다) → 나만 보기로 저장 */
  const record = async (rawText: string, opts: { localMin?: number; early?: boolean } = {}) => {
    const res = await call('/adventures/generate', {
      method: 'POST',
      body: { rawText, date: DAY, early: opts.early ?? false, ...(opts.localMin !== undefined ? { localMin: opts.localMin } : {}) },
    });
    expect(res.status).toBe(201);
    let adventure = res.body.adventure;
    if (adventure.pending) {
      adventure = (await call(`/adventures/${adventure.id}/wait?pending=stats,story&timeoutMs=2000`)).body.adventure;
    }
    await call(`/adventures/${adventure.id}/save`, { method: 'POST' });
    return { adventure, stored: stored(adventure.id) };
  };
  const listPlans = async () => (await call(`/me/plans?from=2026-12-08&to=2026-12-12`)).body.plans as any[];
  const planRow = (id: string) => db.select().from(plans).where(eq(plans.id, id)).get();
  /** 계획을 세운 때를 앞으로 당긴다 (30분 규칙) */
  const backdate = (id: string, hours = 2) =>
    db.update(plans).set({ createdAt: new Date(Date.now() - hours * 3_600_000).toISOString() }).where(eq(plans.id, id)).run();
  const xp = async () => {
    const p = (await call('/me')).body.profile;
    return { level: p.level as number, xp: p.xp as number };
  };
  const addPlan = async (title: string, startMin = 19 * 60, act = 'run') =>
    (await call('/me/plans', { method: 'POST', body: { date: DAY, startMin, endMin: startMin + 60, act, title } })).body
      .plan;
  const remove = (entryId: string) => call(`/entries/${entryId}`, { method: 'DELETE' });
  return { db, ops, call, stored, record, listPlans, planRow, backdate, xp, addPlan, remove };
}

/** 같은 글의 평소 경험치 (계획이 없는 새 계정) */
async function plainXp(rawText: string) {
  const s = await setup();
  return (await s.record(rawText)).adventure.xpGained as number;
}

// ── 할 일 기록 → 계획 한 칸 ────────────────────────────────────

describe('할 일 기록 → 계획 한 칸 (planFromRecordText)', () => {
  it('이름은 취미·활동 낱말, 시각이 없으면 쓴 때 다음 10분부터 한 시간', () => {
    expect(planFromRecordText('스쿼시 치러 갑니다', DAY, 14 * 60 + 23)).toEqual({
      title: '스쿼시',
      act: 'run',
      date: DAY,
      part: null,
      startMin: 14 * 60 + 30,
      endMin: 15 * 60 + 30,
    });
  });

  it('"내일"·"7시"는 그날 그 시각, 저녁·아침은 그 칸, 쓴 때를 모르면 저녁 칸', () => {
    expect(planFromRecordText('내일 저녁 7시에 러닝할 거야', DAY, 600)).toMatchObject({
      date: '2026-12-11',
      startMin: 19 * 60,
      endMin: 20 * 60,
    });
    expect(planFromRecordText('이따 저녁에 수영', DAY, 600)).toMatchObject({ title: '수영', part: 'evening' });
    expect(planFromRecordText('헬스장 가는 중', DAY)).toMatchObject({ title: '헬스', part: 'evening' });
  });
});

// ── 흐름 ─────────────────────────────────────────────────────

describe('스쿼시 — 할 일 기록이 계획이 되고, 한 일 기록이 그 계획을 끝낸다', () => {
  it('"스쿼시 치러 갑니다" → +10, 계획 한 칸 (끝내면 +20) / "스쿼시 치고 왔다" → 평소 보상 + 20', { timeout: 20_000 }, async () => {
    const d = answeringDecider();
    const s = await setup(d);
    const before = await s.xp();
    d.answers = { kind: 'plan' };
    const first = await s.record('스쿼시 치러 갑니다', { localMin: 18 * 60 + 5 });
    expect(RECORD_XP_RULES.undone).toBe(10);
    expect(first.adventure.xpGained).toBe(10);
    const made = first.adventure.plan.made;
    expect(made).toMatchObject({ title: '스쿼시', date: DAY, startMin: 18 * 60 + 10, endMin: 19 * 60 + 10, bonusXp: BONUS });
    expect(first.stored.planLink).toEqual({ planId: made.id, by: 'made', bonusXp: 0 });
    expect(await s.listPlans()).toEqual([
      expect.objectContaining({ id: made.id, status: 'planned', sourceEntryId: first.adventure.entryId, bonusXp: 0 }),
    ]);

    s.backdate(made.id);
    d.answers = { kind: 'done', plan: pick('스쿼시') };
    const done = await s.record('스쿼시 치고 왔다');
    // 결정기에 열린 계획을 보기로 물었다
    expect(d.inputs.at(-1)!.openPlans).toEqual([{ key: '1', title: '스쿼시', when: `${DAY} 18:10` }]);
    // 평소 보상 = 새 계정의 같은 글 + 이어 쓴 날 보너스 (둘째 기록부터)
    const usual = (await plainXp('스쿼시 치고 왔다')) + (done.adventure.streakBonusXp ?? 0);
    expect(done.adventure.xpGained).toBe(usual + BONUS);
    expect(done.adventure.plan).toEqual({ done: { id: made.id, title: '스쿼시', bonusXp: BONUS } });
    expect(done.stored.planLink).toEqual({ planId: made.id, by: 'decider', bonusXp: BONUS });
    expect(s.planRow(made.id)).toMatchObject({ status: 'kept', entryId: done.adventure.entryId, bonusXp: BONUS });
    // 저장하면 보너스까지 프로필에 (레벨 1에서 넘지 않는 크기)
    const after = await s.xp();
    expect(after.level).toBe(before.level);
    expect(after.xp - before.xp).toBe(10 + usual + BONUS);

    // 같은 계획은 한 번만 끝난다 — 다시 써도 열린 계획이 없어 묻지 않는다
    const again = await s.record('스쿼시 치고 왔다');
    expect(again.adventure.plan).toBeUndefined();
    expect(d.inputs.at(-1)!.openPlans).toBeUndefined();
  });

  it('early 경로도 같다 — 결정기 답과 함께 계획이 생긴다', async () => {
    const d = answeringDecider();
    d.answers = { kind: 'plan' };
    const s = await setup(d);
    const r = await s.record('스쿼시 치러 갑니다', { early: true, localMin: 600 });
    expect(r.adventure.xpGained).toBe(10);
    expect(r.adventure.plan.made).toMatchObject({ title: '스쿼시', startMin: 610 });
    expect(await s.listPlans()).toHaveLength(1);
  });

  it('결정기가 꺼져 있으면 원문 규칙 — 취미가 같은 열린 계획이 하나뿐이면 잇는다', async () => {
    const s = await setup();
    const first = await s.record('스쿼시 치러 갑니다');
    expect(first.adventure.plan.made).toMatchObject({ part: 'evening' });
    s.backdate(first.adventure.plan.made.id);
    const done = await s.record('스쿼시 치고 왔다');
    expect(done.adventure.plan.done).toMatchObject({ id: first.adventure.plan.made.id, bonusXp: BONUS });
    expect(done.stored.planLink).toMatchObject({ by: 'rules' });
    // 보너스를 받은 기록에는 황금 인장이 맨 앞에, 그날 한 번만 (5절 ★3 신호)
    expect(done.adventure.loot[0].id).toBe(MOMENT_LOOT.planKept);
    expect((await s.record('방 청소했다')).adventure.loot.map((l: any) => l.id)).not.toContain(MOMENT_LOOT.planKept);
  });

  it('할 일 기록을 같은 이름으로 또 써도 계획은 하나', async () => {
    const s = await setup();
    await s.record('스쿼시 치러 갑니다');
    await s.record('스쿼시 치러 가는 중');
    expect(await s.listPlans()).toHaveLength(1);
  });
});

describe('계획 탭에서 만든 계획도 같은 보너스', () => {
  it.each(['스쿼시 치러 갑니다', '방 청소할 거야', '엄마한테 전화할 예정'])('할 일 말투의 계획도 "그대로 했어"면 황금 인장: %s', async (title) => {
    const s = await setup();
    const plan = await s.addPlan(title, 19 * 60, 'other');
    s.backdate(plan.id);
    const res = await s.call(`/me/plans/${plan.id}/check`, { method: 'POST', body: { result: 'kept', autoSave: true } });
    expect(s.planRow(plan.id)).toMatchObject({ status: 'kept', bonusXp: BONUS });
    const [saved] = s.db.select().from(adventures).all().filter((a) => a.date === DAY);
    expect(res.status).toBeLessThan(300);
    expect(JSON.parse(saved.lootJson)[0].id).toBe(MOMENT_LOOT.planKept);
  });

  it('한 일 기록이 끝내면 평소 보상 + 20', async () => {
    const d = answeringDecider();
    const s = await setup(d);
    const plan = await s.addPlan('저녁 러닝');
    expect(plan).toMatchObject({ sourceEntryId: null, bonusXp: 0 });
    s.backdate(plan.id);
    d.answers = { kind: 'done', plan: pick('저녁 러닝') };
    const done = await s.record('러닝 5km 했다');
    expect(done.adventure.xpGained).toBe((await plainXp('러닝 5km 했다')) + BONUS);
    expect(s.planRow(plan.id)).toMatchObject({ status: 'kept', bonusXp: BONUS });
  });

  it('"그대로 했어"로 남긴 기록도 보너스 — 바꿔서 했어는 없다', async () => {
    const s = await setup();
    const kept = await s.addPlan('러닝');
    const changed = await s.addPlan('독서', 21 * 60);
    s.backdate(kept.id);
    s.backdate(changed.id);
    const k = await s.call(`/me/plans/${kept.id}/check`, { method: 'POST', body: { result: 'kept' } });
    expect(k.status).toBe(201);
    expect(k.body.plan.bonusXp).toBe(BONUS);
    expect(k.body.generated.adventure.plan.done).toEqual({ id: kept.id, title: '러닝', bonusXp: BONUS });
    expect(s.stored(k.body.generated.adventure.id).planLink).toEqual({ planId: kept.id, by: 'plan_check', bonusXp: BONUS });

    const c = await s.call(`/me/plans/${changed.id}/check`, { method: 'POST', body: { result: 'changed', text: '산책했다' } });
    expect(c.body.plan.bonusXp).toBe(0);
    expect(c.body.generated.adventure.plan.done.bonusXp).toBe(0);
    expect(s.stored(c.body.generated.adventure.id).planLink).toMatchObject({ noBonus: 'changed' });
  });

  it('"그대로 했어"가 이미 남긴 기록에 이으면 그 기록에 보너스를 더한다', async () => {
    const d = answeringDecider();
    const s = await setup(d);
    const plan = await s.addPlan('러닝');
    s.backdate(plan.id);
    // 결정기가 "없음"이라 기록을 쓸 때는 잇지 않았다
    d.answers = { kind: 'done', plan: () => ({ value: PLAN_NONE, confidence: 0.95 }) };
    const r = await s.record('러닝 5km 했다');
    expect(r.adventure.plan).toBeUndefined();
    const before = await s.xp();
    const res = await s.call(`/me/plans/${plan.id}/check`, { method: 'POST', body: { result: 'kept' } });
    expect(res.body).toMatchObject({ linked: true, plan: { status: 'kept', bonusXp: BONUS } });
    const row = s.db.select().from(adventures).where(eq(adventures.id, r.adventure.id)).get()!;
    expect(row.xpGained).toBe(r.adventure.xpGained + BONUS);
    expect((await s.xp()).xp - before.xp).toBe(BONUS);
  });
});

// ── 지우기 ───────────────────────────────────────────────────

describe('기록 지우기와 계획', () => {
  it('완수 기록을 지우면 보너스도 빠지고 계획은 다시 열린다', async () => {
    const s = await setup();
    const plan = await s.addPlan('러닝');
    s.backdate(plan.id);
    const before = await s.xp();
    const done = await s.record('러닝 5km 했다');
    expect(done.adventure.plan.done.bonusXp).toBe(BONUS);
    expect((await s.xp()).xp - before.xp).toBe(done.adventure.xpGained);
    const res = await s.remove(done.adventure.entryId);
    expect(res.status).toBe(200);
    expect(res.body.revoked.xpLost).toBe(done.adventure.xpGained);
    expect((await s.xp()).xp).toBe(before.xp);
    expect(s.planRow(plan.id)).toMatchObject({ status: 'planned', entryId: null, bonusXp: 0 });
  });

  it('할 일 기록을 지우면 그 기록이 넣은 계획도 지운다 — 이미 끝낸 계획이면 남긴다', async () => {
    const s = await setup();
    const a = await s.record('스쿼시 치러 갑니다');
    const b = await s.record('내일 요가 갈 거야');
    const madeA = a.adventure.plan.made.id;
    const madeB = b.adventure.plan.made.id;
    // B의 계획은 "그대로 했어"로 끝낸다
    s.backdate(madeB);
    await s.call(`/me/plans/${madeB}/check`, { method: 'POST', body: { result: 'kept' } });

    await s.remove(a.adventure.entryId);
    expect(s.planRow(madeA)).toBeUndefined();
    await s.remove(b.adventure.entryId);
    // 남긴 계획에는 지운 기록에서 나온 이름이 없다
    expect(s.planRow(madeB)).toMatchObject({ status: 'kept', sourceEntryId: null, title: '계획' });
  });

  it('할 일 기록을 지우면 그 계획을 끝낸 다른 기록에 베껴 둔 이름도 지운다 — 보너스와 남의 계획 이름은 그대로', async () => {
    const s = await setup();
    const own = await s.addPlan('러닝');
    s.backdate(own.id);
    const run = await s.record('러닝 5km 했다');
    const made = await s.record('스쿼시 치러 갑니다');
    s.backdate(made.adventure.plan.made.id);
    const done = await s.record('스쿼시 치고 왔다');
    expect(done.adventure.plan.done).toMatchObject({ title: '스쿼시', bonusXp: BONUS });

    await s.remove(made.adventure.entryId);
    const planOf = async (id: string) => (await s.call(`/adventures/${id}`)).body.adventure.plan;
    expect(await planOf(done.adventure.id)).toEqual({ done: { ...done.adventure.plan.done, title: '계획' } });
    expect(await planOf(run.adventure.id)).toEqual(run.adventure.plan);
  });

  it('이야기를 채우는 동안 할 일 기록을 지우면 그 계획이 다시 생기지 않는다', async () => {
    const decider = answeringDecider();
    decider.answers = { kind: 'plan' };
    const decide = decider.decide;
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    decider.decide = (input) => gate.then(() => decide(input));
    const s = await setup(decider);
    const made = await s.call('/adventures/generate', { method: 'POST', body: { rawText: '스쿼시 치러 갑니다', date: DAY, early: true } });
    expect(made.body.adventure.pending).toContain('stats');
    expect((await s.remove(made.body.adventure.entryId)).status).toBe(200);
    release();
    await s.ops.drain(5000);
    expect(decider.inputs).toHaveLength(1);
    expect(await s.listPlans()).toEqual([]);
  });
});

// ── 악용 막기 ─────────────────────────────────────────────────

describe('완수 보너스 악용 막기', () => {
  it(`계획을 넣고 ${PLAN_BONUS_RULES.minLeadMinutes}분이 안 돼 끝낸 기록은 계획만 끝내고 보너스는 없다`, async () => {
    const s = await setup();
    const first = await s.record('스쿼시 치러 갑니다');
    const done = await s.record('스쿼시 치고 왔다');
    expect(done.adventure.plan.done).toMatchObject({ id: first.adventure.plan.made.id, bonusXp: 0 });
    expect(done.adventure.xpGained).toBe((await plainXp('스쿼시 치고 왔다')) + (done.adventure.streakBonusXp ?? 0));
    expect(done.stored.planLink).toMatchObject({ bonusXp: 0, noBonus: 'too_soon' });
    expect(s.planRow(first.adventure.plan.made.id)).toMatchObject({ status: 'kept', bonusXp: 0 });
  });

  it(`보너스는 하루 ${PLAN_BONUS_RULES.perDay}번까지`, async () => {
    const s = await setup();
    const titles = ['러닝', '수영', '요가'];
    for (const [i, t] of titles.entries()) s.backdate((await s.addPlan(t, (8 + i * 2) * 60)).id);
    const got = [];
    for (const text of ['러닝 5km 했다', '수영 1시간 했다', '요가 30분 했다']) {
      const r = await s.record(text);
      got.push([r.adventure.plan?.done?.bonusXp, r.stored.planLink?.noBonus]);
    }
    expect(got).toEqual([
      [BONUS, undefined],
      [BONUS, undefined],
      [0, 'daily_cap'],
    ]);
  });

  it(`결정기 확신이 ${PLAN_LINK_RULE.minConfidence} 미만이면 잇지 않는다 (규칙이 이을 수 있어도)`, async () => {
    const d = answeringDecider();
    const s = await setup(d);
    const plan = await s.addPlan('러닝');
    s.backdate(plan.id);
    d.answers = { kind: 'done', plan: pick('러닝', 0.6) };
    const r = await s.record('러닝 5km 했다');
    expect(r.adventure.plan).toBeUndefined();
    expect(r.stored.planLink).toBeUndefined();
    expect(s.planRow(plan.id)).toMatchObject({ status: 'planned' });
  });

  it('할 일·하기 싫음 기록은 계획을 끝내지 않는다', async () => {
    const d = answeringDecider();
    const s = await setup(d);
    const plan = await s.addPlan('러닝');
    s.backdate(plan.id);
    d.answers = { kind: 'reluctant', plan: pick('러닝', 0.99) };
    await s.record('러닝 하기 싫다');
    expect(s.planRow(plan.id)).toMatchObject({ status: 'planned' });
  });

  it('두 계획이 맞으면 원문 규칙은 어느 것인지 몰라 잇지 않는다', async () => {
    const s = await setup();
    s.backdate((await s.addPlan('러닝', 7 * 60)).id);
    s.backdate((await s.addPlan('러닝', 19 * 60)).id);
    const r = await s.record('러닝 5km 했다');
    expect(r.adventure.plan).toBeUndefined();
  });
});

// ── 결정기 질문 ───────────────────────────────────────────────

describe('끝낸 계획 질문 — 결정기 요청', () => {
  const openPlans = [
    { key: '1', title: '스쿼시 "저녁"', when: `${DAY} 19:00` },
    { key: '2', title: '러닝', when: `${DAY} 07:00` },
  ];
  const input = { rawText: '스쿼시 치고 왔다', moodTags: [], activityTags: [] };

  it('Jev: 열린 계획이 있을 때만 선택 질문을 하나 더 — 보기는 none과 계획 번호', () => {
    expect(buildJevRequest(input, 'jev-test').questions[JEV_PLAN_KEY]).toBeUndefined();
    const q = buildJevRequest({ ...input, openPlans }, 'jev-test').questions[JEV_PLAN_KEY] as { criteria: Record<string, string> };
    // 숫자 키는 JS 객체에서 앞에 온다 — 보기 차례가 늘 같으면 된다 (멱등 키가 본문 해시)
    expect(Object.keys(q.criteria)).toEqual(['1', '2', PLAN_NONE]);
    expect(q.criteria['1']).toContain('스쿼시');
    expect(q.criteria['1']).not.toContain('"저녁"');
  });

  it('Jev 답: 보기 안의 답만 받는다', () => {
    const answers = Object.fromEntries(JEV_STAT_KEYS.map((k) => [k, { type: 'score', score: 1, confidence: 0.9 }]));
    const raw = (plan: unknown) => ({ model: 'typesafe/jev-1', answers: { ...answers, [JEV_PLAN_KEY]: plan } });
    const options = [PLAN_NONE, '1', '2'];
    expect(parseJevResponse(raw({ type: 'choice', choice: '1', confidence: 0.9 }), options).plan).toMatchObject({ value: '1', confidence: 0.9 });
    expect(parseJevResponse(raw({ type: 'choice', choice: '7', confidence: 0.9 }), options).plan).toBeNull();
    expect(parseJevResponse(raw({ type: 'choice', choice: '1', confidence: 0.9 })).plan).toBeNull();
  });

  it('OpenAI 결정기: 계획 칸은 보기 enum이고 반드시 답한다', () => {
    const schema = statJsonSchema(false, [PLAN_NONE, '1', '2']) as any;
    expect(schema.properties.plan.properties.choice).toMatchObject({ enum: [PLAN_NONE, '1', '2'] });
    expect((statJsonSchema(true, [PLAN_NONE, '1']) as any).properties.plan).toMatchObject({ enum: [PLAN_NONE, '1'] });
    expect(schema.required).toContain('plan');
    expect((statJsonSchema(false) as any).properties.plan).toBeUndefined();
  });
});
