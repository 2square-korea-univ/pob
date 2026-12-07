import { eq } from 'drizzle-orm';
import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';

import { QUEST_BONUS, questPlanOf, TUTORIAL_STEPS, type Quest, type QuestBoard } from '../../packages/shared/src/index.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { quests } from '../src/db/schema.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';

/**
 * 퀘스트를 계획에 넣기 (docs/GAME_SYSTEM.md 19절 "계획에 넣기") — questId가 붙은 계획, "그대로 했어"로 달성, 보상은 한 번,
 * 퀘스트가 지나가도 계획은 남는다. mock 프로바이더만 쓴다 (과금 없음).
 */

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const DAY = '2026-12-08';

async function setup() {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
    today: () => DAY,
  });
  const signIn = async () => {
    const auth = await app.request('/auth/anonymous', { method: 'POST' });
    const { token } = (await auth.json()) as { token: string };
    const call = async (path: string, init: RequestInit = {}): Promise<{ status: number; body: Json }> => {
      const res = await app.request(path, {
        ...init,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
      });
      return { status: res.status, body: await res.json() };
    };
    const post = (path: string, body?: unknown) =>
      call(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
    for (const step of TUTORIAL_STEPS) expect((await post('/me/tutorial', { step })).status).toBe(200);
    const board = async (): Promise<QuestBoard> => (await call('/me/quests')).body;
    const profile = async () => (await call('/me')).body.profile as { xp: number; stardust: number; level: number };
    /** 퀘스트를 계획에 넣는다 (퀘스트 시트가 보내는 것과 같다) */
    const planQuest = async (quest: Quest, over: Record<string, unknown> = {}) => {
      const plan = questPlanOf(quest.slot)!;
      const res = await post('/me/plans', {
        id: crypto.randomUUID(),
        date: DAY,
        startMin: 19 * 60,
        endMin: 19 * 60 + plan.minutes,
        act: plan.act,
        title: plan.title,
        questId: quest.id,
        ...over,
      });
      expect(res.status).toBe(201);
      return res.body.plan as Json;
    };
    return { call, post, board, profile, planQuest };
  };
  return { db, signIn };
}

const care = (board: QuestBoard) => board.quests.find((q) => q.kind === 'care')!;

describe('퀘스트를 계획에 넣기', () => {
  it('questId가 붙은 계획이 저장된다 — 남의 퀘스트나 없는 퀘스트는 받지 않는다', async () => {
    const { signIn } = await setup();
    const a = await signIn();
    const b = await signIn();
    const quest = care(await a.board());
    const plan = await a.planQuest(quest);
    expect(plan).toMatchObject({ questId: quest.id, status: 'planned', title: questPlanOf(quest.slot)!.title });
    expect((await a.call(`/me/plans?from=${DAY}&to=${DAY}`)).body.plans[0].questId).toBe(quest.id);

    await b.board();
    const stolen = await b.post('/me/plans', { date: DAY, part: 'evening', act: 'walk', title: '걷기', questId: quest.id });
    expect(stolen.status).toBe(400);
    expect(stolen.body.error.code).toBe('quest_not_found');
    expect((await a.post('/me/plans', { date: DAY, part: 'evening', act: 'walk', title: '걷기', questId: 'nope' })).status).toBe(400);
  });

  it('"그대로 했어"로 남긴 기록이 보통 기록 흐름으로 그 퀘스트를 달성한다 — 계획 이름이 신호에 안 걸려도', async () => {
    const { signIn } = await setup();
    const t = await signIn();
    const quest = care(await t.board());
    // 사용자가 이름을 고쳐 신호가 없는 한 줄이 되어도, 계획대로 했다고 답했으니 그 퀘스트는 맞는 기록이다
    const plan = await t.planQuest(quest, { act: 'other', title: '그냥 해 보기' });
    const before = await t.profile();

    const res = await t.post(`/me/plans/${plan.id}/check`, { result: 'kept' });
    expect(res.status).toBe(201);
    const touches = res.body.generated.adventure.quests as Json[];
    expect(touches.find((q) => q.questId === quest.id)).toMatchObject({ completed: true, bonus: QUEST_BONUS });

    // 저장 때 한 번: 기록 보상 + 이 기록이 끝낸 퀘스트 보너스 (첫걸음 한 줄도 같이 끝났다)
    const adventure = res.body.generated.adventure;
    const saved = await t.post(`/adventures/${adventure.id}/save`);
    const bonus = touches.filter((q) => q.completed).length;
    expect(saved.body.profileDelta.questBonus).toEqual({ xp: QUEST_BONUS.xp * bonus, stardust: QUEST_BONUS.stardust * bonus });
    const after = await t.profile();
    expect(after.stardust).toBe(before.stardust + adventure.currencyGained + QUEST_BONUS.stardust * bonus);

    // 대기열이 같은 답을 다시 보내도, 다시 저장해도 더 나가지 않는다
    expect((await t.post(`/me/plans/${plan.id}/check`, { result: 'kept' })).body.alreadyChecked).toBe(true);
    expect((await t.post(`/adventures/${adventure.id}/save`)).body.profileDelta).toBeNull();
    expect((await t.profile()).stardust).toBe(after.stardust);
    expect((await t.board()).quests.find((q) => q.id === quest.id)?.status).toBe('completed');
  });

  it('같은 날 같은 활동 기록이 이미 있으면 그 기록에 잇고 그 퀘스트만 센다 — 이미 저장한 기록이면 보너스를 바로 한 번', async () => {
    const { db, signIn } = await setup();
    const t = await signIn();
    const quest = care(await t.board());
    // 판의 돌보기를 "같이 걷기"(움직임 + 함께)로 바꿔 둔다 — 혼자 산책한 기록으로는 끝나지 않는 퀘스트
    db.update(quests).set({ slot: 'move-together', kind: 'widen' }).where(eq(quests.id, quest.id)).run();
    const together = { ...quest, slot: 'move-together' as const, kind: 'widen' as const };

    const walk = await t.post('/adventures/generate', { rawText: '퇴근길에 혼자 산책했다', date: DAY });
    expect((walk.body.adventure.quests as Json[]).some((q) => q.questId === quest.id)).toBe(false);
    await t.post(`/adventures/${walk.body.adventure.id}/save`);
    const before = await t.profile();

    const plan = await t.planQuest(together);
    const res = await t.post(`/me/plans/${plan.id}/check`, { result: 'kept' });
    expect(res.body.linked).toBe(true);
    expect(res.body.quests).toEqual([expect.objectContaining({ questId: quest.id, completed: true, bonus: QUEST_BONUS })]);
    const after = await t.profile();
    expect(after.stardust).toBe(before.stardust + QUEST_BONUS.stardust);
    expect(after.xp + after.level * 10_000).toBeGreaterThan(before.xp + before.level * 10_000);

    // 다시 보내도 한 번
    expect((await t.post(`/me/plans/${plan.id}/check`, { result: 'kept' })).body.alreadyChecked).toBe(true);
    expect((await t.profile()).stardust).toBe(after.stardust);
    // 이은 기록의 결과 칩에도 남는다
    const linked = await t.call(`/adventures/${walk.body.adventure.id}`);
    expect((linked.body.adventure.quests as Json[]).find((q) => q.questId === quest.id)).toMatchObject({ completed: true });
  });

  it('퀘스트를 숨기거나 바꾸거나 기간이 지나도 계획은 남는다 — 그대로 했어도 그 퀘스트는 더 세지 않는다', async () => {
    const { signIn } = await setup();
    const t = await signIn();
    const quest = care(await t.board());
    const plan = await t.planQuest(quest);
    expect((await t.post(`/me/quests/${quest.id}/hide`)).status).toBe(200);

    const plans = (await t.call(`/me/plans?from=${DAY}&to=${DAY}`)).body.plans as Json[];
    expect(plans).toEqual([expect.objectContaining({ id: plan.id, questId: quest.id, status: 'planned' })]);

    const res = await t.post(`/me/plans/${plan.id}/check`, { result: 'kept' });
    expect(res.status).toBe(201);
    expect(((res.body.generated.adventure.quests ?? []) as Json[]).some((q) => q.questId === quest.id)).toBe(false);
  });

  it('"바꿔서 했어"는 원문이 맞을 때만 그 퀘스트를 센다 (다른 일을 했으니)', async () => {
    const { signIn } = await setup();
    const t = await signIn();
    const quest = care(await t.board());
    const plan = await t.planQuest(quest);
    const res = await t.post(`/me/plans/${plan.id}/check`, { result: 'changed', text: '회의 자료를 정리했다' });
    expect(res.status).toBe(201);
    expect(((res.body.generated.adventure.quests ?? []) as Json[]).some((q) => q.questId === quest.id)).toBe(false);
  });

  it('첫걸음은 계획에 넣지 않는다 — 어떤 기록이든 끝나서', () => {
    expect(questPlanOf('one-line')).toBeNull();
    expect(questPlanOf('two-days')).toBeNull();
    expect(questPlanOf('short-walk')).toMatchObject({ act: 'walk' });
  });
});
