import { eq, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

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
import { adventures, entries, plans, users } from '../src/db/schema.js';
import { openPlansFor, planDoneBy } from '../src/game/planLink.js';
import { ensureCatalog } from '../src/game/starter.js';
import type { ChoiceAnswer, StatDecider, StatDecision } from '../src/llm/jev/decider.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { Operations } from '../src/ops/operations.js';

/**
 * 계획 완수 보너스 (docs/GAME_SYSTEM.md 20절, server/src/game/planLink.ts).
 * 할 일 기록("스쿼시 치러 갑니다")은 +10과 계획 한 칸이 되고, 나중에 한 일 기록이 열린 계획을 끝내면 평소 보상에
 * 완수 보너스를 더한다. 어떤 계획을 끝냈는지는 서버가 계획 이름을 기록과 견줘 정한다(맞는 계획이 하나뿐일 때만).
 * 계획이 외부 AI로 나가지 않는지는 sentOutside.test.ts가 본다.
 */

const DAY = '2026-12-10';
const BONUS = PLAN_BONUS_RULES.xp;

function oneHot<K extends string>(keys: readonly K[], value: K): Record<K, number> {
  return Object.fromEntries(keys.map((k) => [k, k === value ? 1 : 0])) as Record<K, number>;
}

/** 능력치는 체력 +3·의지 +2, 종류는 answers.kind로 답하는 결정기 (answers는 흐름 중간에 바꾼다) */
function answeringDecider(): StatDecider & { answers: { kind?: EntryKind } } {
  const d = {
    answers: {} as { kind?: EntryKind },
    async decide(): Promise<StatDecision> {
      const k = d.answers.kind;
      const kind: ChoiceAnswer<EntryKind> | null = k ? { value: k, confidence: 0.97, probabilities: oneHot(ENTRY_KINDS, k) } : null;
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

function pauseDecision(decider: StatDecider) {
  let start = () => {};
  let resume = () => {};
  const started = new Promise<void>((resolve) => (start = resolve));
  const gate = new Promise<void>((resolve) => (resume = resolve));
  const decide = decider.decide;
  decider.decide = async (input) => {
    start();
    await gate;
    return decide(input);
  };
  return { started, resume };
}

async function setup(decider?: StatDecider, db = createDb(':memory:').db) {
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
    d.answers = { kind: 'done' };
    const done = await s.record('스쿼시 치고 왔다');
    // 평소 보상 = 새 계정의 같은 글 + 이어 쓴 날 보너스 (둘째 기록부터)
    const usual = (await plainXp('스쿼시 치고 왔다')) + (done.adventure.streakBonusXp ?? 0);
    expect(done.adventure.xpGained).toBe(usual + BONUS);
    expect(done.adventure.plan).toEqual({ done: { id: made.id, title: '스쿼시', bonusXp: BONUS } });
    expect(done.stored.planLink).toEqual({ planId: made.id, by: 'rules', bonusXp: BONUS });
    expect(s.planRow(made.id)).toMatchObject({ status: 'kept', entryId: done.adventure.entryId, bonusXp: BONUS });
    // 저장하면 보너스까지 프로필에 (레벨 1에서 넘지 않는 크기)
    const after = await s.xp();
    expect(after.level).toBe(before.level);
    expect(after.xp - before.xp).toBe(10 + usual + BONUS);

    // 같은 계획은 한 번만 끝난다
    const again = await s.record('스쿼시 치고 왔다');
    expect(again.adventure.plan).toBeUndefined();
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

  it('결정기가 꺼져 있어도 잇는다', async () => {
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
    d.answers = { kind: 'done' };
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
    const s = await setup();
    const plan = await s.addPlan('운동');
    s.backdate(plan.id);
    // 이름이 겹치지 않아 기록을 쓸 때는 잇지 않았다 — 사용자가 계획 탭에서 답한다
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

    // 그 기록까지 지우면 이름 없는 계획이 다시 열린다 — "계획했다"는 글이 그 계획을 끝낸 것은 아니다
    await s.remove(done.adventure.entryId);
    expect(s.planRow(made.adventure.plan.made.id)).toMatchObject({ status: 'planned', title: '계획' });
    expect((await s.record('계획했다')).adventure.plan).toBeUndefined();
  });

  it.each([false, true])('계획을 끝내는 기록 생성 중 원본을 지워도 비운 이름을 다시 쓰지 않는다 (early=%s)', async (early) => {
    const decider = answeringDecider();
    const s = await setup(decider);
    const source = await s.record('내일 요가 갈 거야');
    const { id, title } = source.adventure.plan.made;
    s.backdate(id);
    const other = await s.addPlan(title);
    const before = s.planRow(other.id);
    const decide = decider.decide;
    let started = () => {};
    const pending = new Promise<void>((resolve) => (started = resolve));
    let resume = () => {};
    const gate = new Promise<void>((resolve) => (resume = resolve));
    decider.decide = async (input) => {
      started();
      await gate;
      return decide(input);
    };
    const check = s.call(`/me/plans/${id}/check`, { method: 'POST', body: { result: 'kept', early } });
    await pending;
    if (early) expect((await check).body.generated.adventure.pending).toContain('stats');
    expect((await s.remove(source.adventure.entryId)).status).toBe(200);
    expect(s.planRow(id)).toMatchObject({ sourceEntryId: null, title: '계획', status: 'kept', bonusXp: BONUS });
    resume();
    const result = await check;
    expect(result.status).toBe(201);
    await s.ops.drain(5000);
    const { adventure } = result.body.generated;
    const actual = (await s.call(`/adventures/${adventure.id}`)).body.adventure;
    const expected = { done: { id, title: '계획', bonusXp: BONUS } };
    expect(actual.plan).toEqual(expected);
    if (!early) expect(adventure.plan).toEqual(expected);
    expect(actual.xpGained).toBe(adventure.xpGained);
    expect(s.planRow(other.id)).toEqual(before);
  });

  it.each(['before', 'after'])('계획을 끝내기 전후에 직접 고친 이름을 보존하고 복사한 원래 이름만 비운다 (%s)', async (when) => {
    const s = await setup();
    const source = await s.record('내일 요가 갈 거야');
    const { id } = source.adventure.plan.made;
    const title = '오후 개인 연습';
    const rename = () => s.call(`/me/plans/${id}`, { method: 'PATCH', body: { title } });
    if (when === 'before') expect((await rename()).status).toBe(200);
    const check = await s.call(`/me/plans/${id}/check`, { method: 'POST', body: { result: 'changed', text: '공원을 걸었다' } });
    expect(check.status).toBe(201);
    if (when === 'after') expect((await rename()).status).toBe(200);
    expect((await s.remove(source.adventure.entryId)).status).toBe(200);
    expect(s.planRow(id)).toMatchObject({ sourceEntryId: null, title, status: 'changed' });
    const saved = await s.call(`/adventures/${check.body.generated.adventure.id}`);
    expect(saved.body.adventure.plan.done).toEqual({ id, title: when === 'before' ? title : '계획', bonusXp: 0 });
  });

  describe.each([false, true])('완료 생성 중 삭제 (early=%s)', (early) => {
    it.each([
      ['계획', false], ['원본', false], ['계획→원본', false], ['원본→계획', false],
      ['계획', true], ['원본', true], ['계획→원본', true], ['원본→계획', true],
      ['계획', '생성 중'], ['원본', '생성 중'], ['계획→원본', '생성 중'], ['원본→계획', '생성 중'],
    ] as const)('%s · 개명=%s · 삭제한 이름은 되살리지 않고 기록은 한 번만 저장한다', async (order, renamed) => {
      const decider = answeringDecider();
      const s = await setup(decider);
      const source = (await s.record('내일 요가 갈 거야')).adventure;
      const { id } = source.plan.made;
      const path = `/me/plans/${id}`;
      const edited = '개인 연습';
      const rename = () => s.call(path, { method: 'PATCH', body: { title: edited } });
      if (renamed === true) expect((await rename()).status).toBe(200);
      const { started, resume } = pauseDecision(decider);
      const text = '공원을 걸었다';
      const check = () => s.call(path + '/check', { method: 'POST', body: { result: 'changed', text, early } });
      const job = check();
      await started;
      const entryId = s.planRow(id)!.entryId!;
      expect((await check()).body.alreadyChecked).toBe(true);
      const first = early ? (await job).body.generated.adventure : null;
      if (first) expect(first.pending).toContain('stats');
      if (renamed === '생성 중') expect((await rename()).status).toBe(200);
      for (const item of order.split('→')) {
        const deleted = item === '원본' ? await s.remove(source.entryId) : await s.call(path, { method: 'DELETE' });
        expect(deleted.status).toBe(200);
      }
      const save = (aid: string) => s.call(`/adventures/${aid}/save`, { method: 'POST' });
      const saving = first && save(first.id);
      resume();
      const reply = await job;
      expect(reply.status).toBe(201);
      const { adventure } = reply.body.generated;
      const expected = { id, title: renamed ? edited : '계획', bonusXp: 0 };
      if (!early) {
        expect(adventure.plan.done).toEqual(expected);
        if (order === '원본') expect(reply.body.plan.title).toBe(expected.title);
        else expect(reply.body.plan).toBeNull();
      }
      const saved = await (saving ?? save(adventure.id));
      expect(saved.status).toBe(200);
      expect(saved.body.adventure.plan.done).toEqual(expected);
      const profile = await s.xp();
      expect((await check()).status).toBe(order === '원본' ? 200 : 404);
      expect((await save(adventure.id)).body.profileDelta).toBeNull();
      expect(await s.xp()).toEqual(profile);
      const rows = s.db.select().from(adventures).where(eq(adventures.entryId, entryId)).all();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ id: adventure.id, isSaved: true, xpGained: saved.body.adventure.xpGained });
      expect(JSON.parse(rows[0].planJson!).done).toEqual(expected);
      expect(s.db.select().from(entries).where(eq(entries.rawText, text)).all().map((e) => e.id)).toEqual([entryId]);
      for (const suffix of ['', '/wait?pending=stats,story&timeoutMs=2000']) {
        const result = (await s.call(`/adventures/${adventure.id}${suffix}`)).body.adventure;
        expect(result.plan.done).toEqual(expected);
        expect(result.xpGained).toBe(rows[0].xpGained);
      }
    });
  });

  it('완료 생성 중 삭제 · 대기열 자동 저장과 재전송은 완수 보너스를 한 번만 준다', async () => {
    const decider = answeringDecider();
    const s = await setup(decider);
    const source = (await s.record('내일 요가 갈 거야')).adventure;
    const { id } = source.plan.made;
    s.backdate(id);
    const path = `/me/plans/${id}`;
    const { started, resume } = pauseDecision(decider);
    const check = () => s.call(path + '/check', { method: 'POST', body: { result: 'kept', autoSave: true } });
    const job = check();
    await started;
    expect((await s.call(path, { method: 'DELETE' })).status).toBe(200);
    resume();
    const reply = await job;
    expect(reply.status).toBe(201);
    expect(reply.body.plan).toBeNull();
    const { adventure, profileDelta } = reply.body.saved;
    expect(profileDelta).not.toBeNull();
    expect(adventure.plan.done).toEqual({ id, title: '계획', bonusXp: BONUS });
    expect(reply.body.generated.adventure.plan).toEqual(adventure.plan);
    const xp = await s.xp();
    expect((await check()).status).toBe(404);
    expect((await s.call(`/adventures/${adventure.id}/save`, { method: 'POST' })).body.profileDelta).toBeNull();
    expect(await s.xp()).toEqual(xp);
  });

  describe.each(['일반', '조기 응답 전', '조기 응답 후', '자동 저장'])('계획 삭제 직전 개명 · %s', (mode) => {
    it.each(['원본 삭제 → 개명 → 계획 삭제', '두 번째 개명 → 계획 삭제 → 원본 삭제'])('%s', async (order) => {
      const decider = answeringDecider();
      const s = await setup(decider);
      const source = (await s.record('내일 요가 갈 거야')).adventure;
      const { id, title } = source.plan.made;
      const sibling = await s.addPlan(title);
      const before = s.planRow(sibling.id);
      const path = `/me/plans/${id}`;
      const rename = (name: string) => s.call(path, { method: 'PATCH', body: { title: name } });
      const twice = order.startsWith('두 번째');
      if (twice) expect((await rename('첫 수정')).status).toBe(200);
      s.backdate(id);
      const early = mode.startsWith('조기');
      const autoSave = mode === '자동 저장';
      const body = autoSave ? { result: 'kept', autoSave } : { result: 'changed', text: '공원을 걸었다', early };
      const check = () => s.call(path + '/check', { method: 'POST', body });
      const { started, resume } = pauseDecision(decider);
      const job = check();
      await started;
      const entryId = s.planRow(id)!.entryId!;
      const rows = () => s.db.select().from(adventures).where(eq(adventures.entryId, entryId)).all();
      if (mode === '조기 응답 후') expect((await job).body.generated.adventure.pending).toContain('stats');
      expect((await check()).body.alreadyChecked).toBe(true);
      if (!twice) expect((await s.remove(source.entryId)).status).toBe(200);
      const expected = { id, title: '개인 연습', bonusXp: autoSave ? BONUS : 0 };
      expect((await rename(expected.title)).status).toBe(200);
      expect((await s.call(path, { method: 'DELETE' })).status).toBe(200);
      if (twice) expect((await s.remove(source.entryId)).status).toBe(200);
      const draft = early ? rows()[0] : undefined;
      const save = (aid: string) => s.call(`/adventures/${aid}/save`, { method: 'POST' });
      const wait = (aid: string) => s.call(`/adventures/${aid}/wait?pending=stats,story&timeoutMs=2000`);
      const initial = early ? await job : undefined;
      const saving = draft && save(draft.id);
      const waiting = draft && wait(draft.id);
      resume();
      const reply = initial ?? await job;
      expect(reply.status).toBe(201);
      const generated = reply.body.generated.adventure;
      if (mode !== '조기 응답 후') {
        expect(reply.body.plan).toBeNull();
        expect(generated.plan.done).toEqual(expected);
      }
      if (early) {
        expect(draft?.statsPending).toBe(true);
        expect(JSON.parse(draft!.planJson!).done).toEqual(expected);
      }
      const saved = autoSave ? reply.body.saved : (await (saving ?? save(generated.id))).body;
      expect(saved.profileDelta).not.toBeNull();
      const xp = await s.xp();
      expect((await check()).status).toBe(404);
      const again = await save(generated.id);
      expect(again.body.profileDelta).toBeNull();
      expect(await s.xp()).toEqual(xp);
      const get = await s.call(`/adventures/${generated.id}`);
      const settled = await (waiting ?? wait(generated.id));
      for (const result of [saved, again.body, get.body, settled.body]) {
        expect(result.adventure.plan.done).toEqual(expected);
        expect(result.adventure.xpGained).toBe(saved.adventure.xpGained);
      }
      expect(rows()).toMatchObject([{ id: generated.id, isSaved: true, statsPending: false, xpGained: saved.adventure.xpGained }]);
      expect(JSON.parse(rows()[0].planJson!).done).toEqual(expected);
      const raw = s.db.select().from(entries).where(eq(entries.id, entryId)).get()?.rawText;
      expect(raw).toBe(autoSave ? (twice ? '첫 수정' : title) : '공원을 걸었다');
      expect(s.planRow(sibling.id)).toEqual(before);
    });
  });

  it('계획 삭제 직전 개명은 이미 저장한 완료 기록의 수정 이름을 바꾸지 않는다', async () => {
    const s = await setup();
    const source = (await s.record('내일 요가 갈 거야')).adventure;
    const path = `/me/plans/${source.plan.made.id}`;
    const rename = (title: string) => s.call(path, { method: 'PATCH', body: { title } });
    expect((await rename('첫 수정')).status).toBe(200);
    const body = { result: 'changed', text: '공원을 걸었다', autoSave: true };
    const saved = (await s.call(path + '/check', { method: 'POST', body })).body.saved.adventure;
    expect(saved.plan.done.title).toBe('첫 수정');
    expect((await s.remove(source.entryId)).status).toBe(200);
    expect((await rename('나중 수정')).status).toBe(200);
    expect((await s.call(path, { method: 'DELETE' })).status).toBe(200);
    const read = (await s.call(`/adventures/${saved.id}`)).body.adventure;
    expect(read.plan.done).toEqual(saved.plan.done);
    expect(read.xpGained).toBe(saved.xpGained);
  });

  describe.each([false, true])('원본과 계획 삭제 순서 (early=%s)', (early) => {
    it.each([
      ['완료 후 개명', false, false, false],
      ['완료 전 개명', true, false, false],
      ['완료 전 개명, 역순 조회', true, false, true],
      ['완료 후 개명, 역순 조회', false, false, true],
      ['계획 먼저 삭제', false, true, false],
      ['개명 후 완료, 계획 먼저 삭제', true, true, true],
    ] as const)('%s · 원본을 재생성해도 실제 출처의 이름만 비운다', async (_, editFirst, deletePlan, reverse) => {
      const s = await setup();
      const source = (await s.record('내일 요가 갈 거야')).adventure;
      const { id, title } = source.plan.made;
      const path = `/me/plans/${id}`;
      const edited = '수정 연습';
      const renameAndRepeat = async () => {
        expect((await s.call(path, { method: 'PATCH', body: { title: edited } })).status).toBe(200);
        const replay = await s.call('/adventures/generate', { method: 'POST', body: { entryId: source.entryId, early } });
        expect(replay.status).toBe(201);
        await s.ops.drain(5000);
        const copy = await s.call(`/adventures/${replay.body.adventure.id}/save`, { method: 'POST' });
        expect(copy.body.adventure.plan.made).toMatchObject({ id, title: edited });
      };
      if (editFirst) await renameAndRepeat();
      const result = await s.call(`${path}/check`, { method: 'POST', body: { result: 'changed', text: '공원을 걸었다', early } });
      expect(result.status).toBe(201);
      const route = `/adventures/${result.body.generated.adventure.id}`;
      const saved = (await s.call(`${route}/save`, { method: 'POST' })).body.adventure;
      expect(saved.plan.done.title).toBe(editFirst ? edited : title);
      if (!editFirst) await renameAndRepeat();
      const other = await s.addPlan(title);
      const otherBefore = s.planRow(other.id);
      if (deletePlan) expect((await s.call(path, { method: 'DELETE' })).status).toBe(200);
      if (reverse) s.db.run(sql`PRAGMA reverse_unordered_selects = ON`);
      expect((await s.remove(source.entryId)).status).toBe(200);
      if (deletePlan) expect(s.planRow(id)).toBeUndefined();
      else expect(s.planRow(id)).toMatchObject({ title: edited, sourceEntryId: null });
      const expected = { id, title: editFirst ? edited : '계획', bonusXp: 0 };
      const row = s.db.select().from(adventures).where(eq(adventures.id, saved.id)).get()!;
      expect(JSON.parse(row.planJson!).done).toEqual(expected);
      expect(row.xpGained).toBe(saved.xpGained);
      expect(s.db.select().from(entries).where(eq(entries.id, saved.entryId)).get()?.rawText).toBe('공원을 걸었다');
      for (const url of [route, route + '/wait?pending=stats,story&timeoutMs=2000']) {
        const read = (await s.call(url)).body.adventure;
        expect(read.plan.done).toEqual(expected);
        expect(read.xpGained).toBe(saved.xpGained);
      }
      expect(s.planRow(other.id)).toEqual(otherBefore);
    });
  });

  it('같은 계획을 가리킨 별도 원본과 다른 계정의 삭제 요청은 완료 기록에 영향을 주지 않는다', async () => {
    const s = await setup();
    const other = await setup(undefined, s.db);
    const first = (await s.record('내일 요가 갈 거야')).adventure;
    const alias = (await s.record('내일 요가 갈 거야')).adventure;
    const { id, title } = first.plan.made;
    expect(alias.plan.made.id).toBe(id);
    const foreign = (await other.record('내일 요가 갈 거야')).adventure;
    const foreignId = foreign.plan.made.id;
    s.backdate(id);
    const path = `/me/plans/${id}`;
    const done = (await s.call(`${path}/check`, { method: 'POST', body: { result: 'kept' } })).body.generated.adventure;
    const route = `/adventures/${done.id}`;
    expect((await other.call(path, { method: 'DELETE' })).status).toBe(404);
    expect((await other.remove(first.entryId)).status).toBe(404);
    expect((await s.remove(alias.entryId)).status).toBe(200);
    expect((await s.call(route)).body.adventure.plan.done).toEqual({ id, title, bonusXp: BONUS });
    expect((await s.call(path, { method: 'DELETE' })).status).toBe(200);
    expect((await s.remove(first.entryId)).status).toBe(200);
    const after = (await s.call(route)).body.adventure;
    expect(after.plan.done).toEqual({ id, title: '계획', bonusXp: BONUS });
    expect(after.xpGained).toBe(done.xpGained);
    expect(s.planRow(foreignId)).toMatchObject({ title, sourceEntryId: foreign.entryId });
  });

  it('이야기를 채우는 동안 할 일 기록을 지우면 그 계획이 다시 생기지 않는다', async () => {
    const decider = answeringDecider();
    decider.answers = { kind: 'plan' };
    const decide = vi.fn(decider.decide);
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    decider.decide = (input) => gate.then(() => decide(input));
    const s = await setup(decider);
    const made = await s.call('/adventures/generate', { method: 'POST', body: { rawText: '스쿼시 치러 갑니다', date: DAY, early: true } });
    expect(made.body.adventure.pending).toContain('stats');
    expect((await s.remove(made.body.adventure.entryId)).status).toBe(200);
    release();
    await s.ops.drain(5000);
    expect(decide).toHaveBeenCalledTimes(1);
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

  it('할 일·하기 싫음 기록은 계획을 끝내지 않는다', async () => {
    const d = answeringDecider();
    const s = await setup(d);
    const plan = await s.addPlan('러닝');
    s.backdate(plan.id);
    d.answers = { kind: 'reluctant' };
    await s.record('러닝 하기 싫다');
    expect(s.planRow(plan.id)).toMatchObject({ status: 'planned' });
  });

  it('두 계획이 맞으면 어느 것인지 몰라 잇지 않는다', async () => {
    const s = await setup();
    s.backdate((await s.addPlan('러닝', 7 * 60)).id);
    s.backdate((await s.addPlan('러닝', 19 * 60)).id);
    const r = await s.record('러닝 5km 했다');
    expect(r.adventure.plan).toBeUndefined();
  });
});

// ── 어떤 계획을 끝냈나 ─────────────────────────────────────────

/** 종류를 한 일로 두고(결정기가 done으로 답한 것과 같다) 이름만 견준다. 계획은 저녁 7시 */
const linked = (title: string, rawText: string, startMin = 19 * 60, localMin?: number) => {
  const plan = { title, date: DAY, startMin, endMin: startMin + 60 } as typeof plans.$inferSelect;
  return planDoneBy([plan], { rawText, date: DAY }, 'mixed', localMin) === plan;
};

describe('계획 이름과 기록 견주기 (planDoneBy)', () => {
  it.each([
    ['방 청소', '퇴근하고 방청소했다'],
    ['방 청소하기', '방 청소했다'],
    ['방 청소할 거야', '방 청소 끝!'],
    ['병원', '병원 다녀왔다'],
    ['치과 가기', '치과 갔다 옴'],
    ['영화 보기', '친구랑 영화 봤다'],
    ['공부하기', '공부 2시간 했다'],
    ['책 읽기', '책 읽었어요'],
    ['장보기', '장 봤다'],
    ['친구 만나기', '친구 만났다ㅎㅎ'],
    ['엄마한테 전화할 예정', '엄마한테 전화했어'],
    ['스쿼시 치러 갑니다', '스쿼시 치고 왔다'],
    ['스쿼시', '스쿼시 치고 왔다'],
    ['저녁 러닝', '러닝했는데 힘들었다'],
    ['러닝', '한강에서 러닝 5km 했다. 뿌듯하다'],
    ['러닝 5km', '러닝 5km'],
    ['헬스', '헬스장 갔다'],
    ['시험', '드디어 시험 봤다'],
    ['숙제', '숙제 다 했다'],
    ['보고서 쓰기', '보고서 다 썼다'],
    ['러닝', '러닝 5km 뛰었다'],
    ['러닝', '5km 러닝했다'],
    ['공부', '1시간 공부했다'],
    ['저녁 약속', '저녁 약속 다녀왔다'],
    ['헬스', '피곤했다. 헬스장 갔다!'],
    ['병원', '병원 다녀왔다. 약 받았다'],
    ['회의', '회의 끝났다'],
  ])('잇는다: 계획 "%s" ← 기록 "%s"', (title, rawText) => {
    expect(linked(title, rawText)).toBe(true);
  });

  it.each([
    // 낱말 사이에 걸친 글자
    ['은행', '오늘은 행복한 하루였다. 친구랑 밥 먹었다'],
    ['이사', '친구들이 사줬다'],
    ['고기', '영화 보고 기뻤다'],
    ['전시', '오전 시간에 푹 쉬었다'],
    ['과제', '사과 제일 맛있었다'],
    ['시장', '다시 장을 봤다'],
    ['일', '일요일이라 늦잠 잤다'],
    // 준비만 했거나 못 했다
    ['면접', '면접 준비했다'],
    ['병원', '병원 예약했다'],
    ['병원', '병원 문 닫아서 그냥 왔다'],
    ['치과 예약', '치과 예약이 내일로 밀렸다'],
    ['영화', '영화 예매했다'],
    ['영화', '영화 보고서 썼다'],
    ['시험', '시험 공부했다'],
    ['회의', '회의 자료 만들었다'],
    ['저녁 러닝', '러닝화 샀다'],
    ['러닝', '러닝은 비 와서 취소하고 집에서 잤다'],
    ['러닝', '러닝 했어야 했는데 잤다'],
    ['러닝', '러닝하고 싶었다'],
    ['러닝', '러닝 했다 말았다'],
    ['러닝', '목표는 러닝 5km. 일단 신발부터 샀다'],
    ['스쿼시', '스쿼시 라켓 샀다'],
    // 옮긴 말·물음·가정
    ['러닝', '친구가 러닝했다고 자랑했다'],
    ['청소', '엄마가 청소했냐고 물어봤다'],
    ['청소', '청소했냐고 물어봤다'],
    ['청소', '청소했어? 라고 들었다'],
    ['공부', '공부했더라면 붙었을 텐데'],
    // 남이 했거나 나에게 왔다
    ['방 청소', '동생이 방 청소했다'],
    ['전화하기', '회사에서 전화 왔다'],
    ['택배', '택배 왔다'],
    ['친구', '친구하고 통화했다'],
    // 다른 일
    ['요가 매트 사기', '요가 했다'],
    ['옷 사기', '옷 봤다'],
    ['러닝 후 요가', '요가 했다'],
    ['테니스', '탁구 쳤다'],
    ['회의 자료', '야근했다'],
    ['운동', '러닝 5km 했다'],
    ['방 청소', '방 청소해야 하는데 귀찮다'],
    // 다른 날·다른 때
    ['러닝', '어제 러닝했더니 다리가 아프다'],
    ['러닝', '어제 일을 적는다. 러닝했다.'],
    ['치과', '지난주에 치과 다녀왔는데 아직도 아프다'],
    ['저녁 러닝', '아침에 러닝했다'],
    ['저녁 산책', '점심시간에 산책했다'],
    ['저녁 식사', '점심 식사했다'],
    ['저녁 러닝', '아침에 러닝했다. 저녁에는 푹 쉬었다'],
    ['저녁 산책', '점심에 산책했다. 저녁은 집에서 먹었다'],
    // 싫은 마음을 적은 마디에만 날과 때가 있다
    ['러닝', '어제 너무 귀찮았는데 러닝했다'],
    ['청소', '어제 진짜 하기 싫었는데 청소했다'],
    ['저녁 러닝', '아침에 귀찮았지만 러닝했다'],
    // 갔지만 못 했다
    ['러닝', '러닝 갔는데 비 와서 못 했다'],
    ['헬스', '헬스장 갔는데 문 닫아서 그냥 왔다'],
    ['헬스', '헬스장 갔는데 문 닫았다'],
    ['스쿼시', '스쿼시 갔는데 코트 없어서 못 쳤다'],
    ['병원', '병원 갔다. 사람이 많아서 그냥 왔다'],
    ['헬스', '헬스장 갔다. 문 닫았다'],
    ['러닝', '러닝 갔다. 비 와서 못 함'],
    ['은행', '은행 갔다\n문 닫혀 있었다'],
    ['세차', '세차장 갔다. 줄이 길어서 돌아왔다'],
    ['헬스', '헬스장 갔다. 문 닫은 거 실화?'],
    ['전시 보기', '전시 끝났다'],
    ['예매하기', '예매 끝났네'],
    ['설거지', '남편이 귀찮다더니 설거지했다'],
    ['러닝', '토욜. 러닝했다'],
    // "했다"에서 끝나지 않는다
    ['운동', '운동했다 치고 치킨 먹었다'],
    ['운동', '운동했다 거짓말했다'],
    // 이름은 같지만 다른 행동
    ['축구', '저녁에 축구 봤다'],
    ['책', '책 샀다'],
    ['저녁 약속', '친구랑 약속했다'],
  ])('잇지 않는다: 계획 "%s" ← 기록 "%s"', (title, rawText) => {
    expect(linked(title, rawText)).toBe(false);
  });

  it('오후 회의는 "오전 회의 끝냈다"로 끝나지 않는다', () => {
    expect(linked('오후 회의', '오전 회의 끝냈다', 15 * 60)).toBe(false);
    expect(linked('오후 회의', '오전 회의 끝냈다. 점심은 김치찌개', 15 * 60)).toBe(false);
    expect(linked('오후 회의', '오후 회의 끝냈다', 15 * 60)).toBe(true);
  });

  it('어제 계획은 새벽에 쓴 기록만 끝낸다', async () => {
    const { db } = createDb(':memory:');
    runMigrations(db);
    const at = '2026-12-09T00:00:00.000Z';
    db.insert(users).values({ id: 'u', displayName: '모험가', createdAt: at, updatedAt: at }).run();
    db.insert(plans)
      .values({ id: 'p', userId: 'u', date: '2026-12-09', startMin: 22 * 60, endMin: 23 * 60, title: '러닝', act: 'run', status: 'planned', createdAt: at, updatedAt: at })
      .run();
    const entry = { id: 'e', date: DAY, createdAt: '2026-12-10T00:00:00.000Z' };
    expect(openPlansFor(db, 'u', entry, 18 * 60)).toEqual([]);
    expect(openPlansFor(db, 'u', entry)).toEqual([]);
    expect(openPlansFor(db, 'u', entry, 30).map((p) => p.id)).toEqual(['p']);
  });

  it('시작까지 두 시간 넘게 남은 계획은 끝내지 않는다', () => {
    expect(linked('회의', '회의했다', 15 * 60, 11 * 60)).toBe(false);
    expect(linked('러닝', '러닝했다', 19 * 60, 18 * 60)).toBe(true);
    expect(linked('러닝', '러닝했다', 19 * 60)).toBe(true);
  });

  it('긴 기록과 많은 계획에도 서버가 멈추지 않는다', () => {
    const open = Array.from({ length: 1000 }, (_, i) => ({ title: `러닝 ${i}`, startMin: 600, endMin: 660 }) as typeof plans.$inferSelect);
    for (const long of [`러닝 1분${' '.repeat(1990)}`, `러닝${' \n'.repeat(990)}`, `러닝 ${'1분 '.repeat(600)}`, '랑'.repeat(2000), '가랑 '.repeat(600), `러닝 1분${','.repeat(1990)}가`, '1분'.repeat(1000)]) {
      const started = performance.now();
      planDoneBy(open, { rawText: long, date: DAY }, 'done');
      expect(performance.now() - started, JSON.stringify(long.slice(0, 12))).toBeLessThan(500);
    }
  });

  it('같은 이름이 둘이어도 적은 때로 하나가 남으면 잇는다', async () => {
    const s = await setup();
    const morning = await s.addPlan('러닝', 7 * 60);
    const evening = await s.addPlan('러닝', 19 * 60);
    for (const p of [morning, evening]) s.backdate(p.id);
    const r = await s.record('아침에 러닝 5km 했다');
    expect(r.adventure.plan.done.id).toBe(morning.id);
    expect(s.planRow(evening.id)).toMatchObject({ status: 'planned' });
  });
});
