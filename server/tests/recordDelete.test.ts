import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { QUEST_BONUS, TUTORIAL_STEPS } from '../../packages/shared/src/index.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { comments, profiles } from '../src/db/schema.js';
import { levelXpOf, loseXp } from '../src/game/rewards.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';

/**
 * 광장에서 내리기·기록 지우기 (docs/GAME_SYSTEM.md 22절).
 * 내리기는 카드만, 지우기는 "그 기록은 처음부터 없던 것" — 보상·의뢰·칭호·숙련도·연속 기록·광장 카드·계획 답까지.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const DAY = '2026-12-09';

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
    const auth = await app.request('/auth/anonymous', { method: 'POST', body: JSON.stringify({ ageBand: 'adult' }) });
    const { token, user } = (await auth.json()) as { token: string; user: { id: string } };
    const call = async (method: string, path: string, body?: unknown): Promise<{ status: number; body: Json }> => {
      const res = await app.request(path, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      return { status: res.status, body: await res.json() };
    };
    const get = (path: string) => call('GET', path);
    const post = (path: string, body: unknown = {}) => call('POST', path, body);
    const del = (path: string) => call('DELETE', path);
    const record = async (rawText: string, extra: Record<string, unknown> = {}) => {
      const res = await post('/adventures/generate', { rawText, date: DAY, ...extra });
      expect(res.status).toBe(201);
      return res.body.adventure as Json;
    };
    const profile = async () => (await get('/me')).body.profile as Json;
    const finishTutorial = async () => {
      for (const step of TUTORIAL_STEPS) expect((await post('/me/tutorial', { step })).status).toBe(200);
    };
    return { userId: user.id, get, post, del, record, profile, finishTutorial };
  };
  return { db, signIn };
}

/** 지우기가 되돌려야 하는 것 — 피로도는 지금 시각으로 세서 뺀다 */
function snapshot(p: Json) {
  return {
    level: p.level,
    xp: p.xp,
    nextLevelXp: p.nextLevelXp,
    stardust: p.stardust,
    stats: p.stats.map((s: Json) => [s.key, s.value]),
    inventory: p.inventory.map((i: Json) => [i.id, i.quantity]).sort(),
    titleKeys: p.titleKeys,
    skills: p.skills,
    streakDays: p.streakDays,
    world: p.worldAreas.map((a: Json) => [a.id, a.progress]),
  };
}

const uuid = () => crypto.randomUUID();

describe('광장에서 내리기 (DELETE /adventures/:id/share)', () => {
  it('광장 카드만 내리고 기록은 일지에 나만 보기로 남는다 — 보상은 그대로', async () => {
    const { db, signIn } = await setup();
    const me = await signIn();
    const other = await signIn();
    const adventure = await me.record('퇴근하고 한강 5km 뛰었다');
    const shared = await me.post(`/adventures/${adventure.id}/share`);
    expect(shared.status).toBe(200);
    const postId = shared.body.post.id;
    expect((await other.post(`/feed/${postId}/reactions`, { type: 'cheer' })).status).toBeLessThan(300);
    // 댓글 쓰기 API는 닫았지만(POB-50) 전에 쓴 줄이 있어도 내려가야 한다
    db.insert(comments).values({ id: crypto.randomUUID(), postId, userId: other.userId, body: '멋져요', createdAt: new Date().toISOString() }).run();
    // 남의 광장에는 기록 id가 실리지 않는다
    const seen = (await other.get('/feed')).body.posts.find((p: Json) => p.id === postId);
    expect(seen).toBeTruthy();
    expect(seen.adventureId).toBeUndefined();
    const before = snapshot(await me.profile());

    const res = await me.del(`/adventures/${adventure.id}/share`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ removed: true, adventure: { id: adventure.id, visibility: 'private' } });
    expect((await other.get('/feed')).body.posts.map((p: Json) => p.id)).not.toContain(postId);
    const mine = (await me.get('/adventures')).body.adventures.find((a: Json) => a.id === adventure.id);
    expect(mine).toMatchObject({ visibility: 'private' });
    // 내 카드에만 기록 id가 실린다
    expect(shared.body.post.adventureId).toBe(adventure.id);
    expect(snapshot(await me.profile())).toEqual(before);
    // 두 번 내려도 같다
    expect((await me.del(`/adventures/${adventure.id}/share`)).body.removed).toBe(false);
  });

  it('내린 기록은 다시 올릴 수 있다 — 새 카드, 보상은 다시 나가지 않는다', async () => {
    const { signIn } = await setup();
    const me = await signIn();
    const adventure = await me.record('저녁에 통기타 연습 30분');
    const first = await me.post(`/adventures/${adventure.id}/share`);
    await me.del(`/adventures/${adventure.id}/share`);
    const xp = (await me.profile()).xp;
    const again = await me.post(`/adventures/${adventure.id}/share`);
    expect(again.status).toBe(200);
    expect(again.body.post.id).not.toBe(first.body.post.id);
    expect(again.body.profileDelta).toBeNull();
    expect((await me.profile()).xp).toBe(xp);
    expect((await me.get('/feed')).body.posts.filter((p: Json) => p.isMine)).toHaveLength(1);
  });

  it('남의 기록은 내리지 못한다', async () => {
    const { signIn } = await setup();
    const me = await signIn();
    const other = await signIn();
    const adventure = await me.record('산책 20분');
    await me.post(`/adventures/${adventure.id}/share`);
    expect((await other.del(`/adventures/${adventure.id}/share`)).status).toBe(404);
    expect((await me.get('/feed')).body.posts.filter((p: Json) => p.isMine)).toHaveLength(1);
  });
});

describe('기록 지우기 (DELETE /entries/:id) — 처음부터 없던 것', () => {
  it('경험치·별가루·능력치·전리품·칭호·숙련도·연속 기록·광장 카드가 기록 전으로 돌아간다', async () => {
    const { signIn } = await setup();
    const me = await signIn();
    const before = snapshot(await me.profile());
    const feedBefore = (await me.get('/feed')).body.posts.length;

    const adventure = await me.record('저녁에 통기타 연습 30분 하고 한강 5km 뛰었다');
    expect((await me.post(`/adventures/${adventure.id}/share`)).status).toBe(200);
    const during = snapshot(await me.profile());
    expect(during.xp).toBeGreaterThan(before.xp);
    expect(during.skills.length).toBeGreaterThan(0);
    expect(during.streakDays).toBe(1);
    expect(during.titleKeys.length).toBeGreaterThan(0);
    expect(during.inventory.length).toBeGreaterThan(0);

    const res = await me.del(`/entries/${adventure.entryId}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ deleted: true, already: false });
    expect(res.body.revoked.xpLost).toBe(adventure.xpGained);

    expect(snapshot(await me.profile())).toEqual(before);
    expect((await me.get('/feed')).body.posts).toHaveLength(feedBefore);
    expect((await me.get('/adventures')).body.adventures.map((a: Json) => a.id)).not.toContain(adventure.id);
    expect((await me.get('/entries')).body.entries.map((e: Json) => e.id)).not.toContain(adventure.entryId);
    expect((await me.get(`/entries/${adventure.entryId}`)).status).toBe(404);
    expect((await me.get(`/adventures/${adventure.id}`)).status).toBe(404);
    // 다시 지우라고 해도 같다 (재시도)
    expect((await me.del(`/entries/${adventure.entryId}`)).body).toMatchObject({ deleted: true, already: true, revoked: null });
  });

  it('지운 기록을 대기열이 같은 id로 다시 보내도 되살아나지 않는다 (410)', async () => {
    const { signIn } = await setup();
    const me = await signIn();
    const id = uuid();
    const first = await me.post('/adventures/generate', { id, rawText: '산책 20분', date: DAY });
    expect(first.status).toBe(201);
    await me.post(`/adventures/${first.body.adventure.id}/save`);
    const xp = (await me.profile()).xp;
    expect((await me.del(`/entries/${id}`)).status).toBe(200);

    const again = await me.post('/adventures/generate', { id, rawText: '산책 20분', date: DAY });
    expect(again.status).toBe(410);
    expect(again.body.error.code).toBe('entry_deleted');
    expect((await me.get('/entries')).body.entries.map((e: Json) => e.id)).not.toContain(id);
    expect((await me.profile()).xp).toBe(xp - first.body.adventure.xpGained);
    // 지운 뒤 늦게 온 저장도 보상을 다시 주지 않는다
    expect((await me.post(`/adventures/${first.body.adventure.id}/save`)).status).toBe(404);
  });

  it('남의 기록은 지우지 못한다 — 없는 것처럼 404, 그 기록·보상은 그대로', async () => {
    const { signIn } = await setup();
    const me = await signIn();
    const other = await signIn();
    const adventure = await me.record('산책 20분');
    await me.post(`/adventures/${adventure.id}/save`);
    const before = snapshot(await me.profile());
    expect((await other.del(`/entries/${adventure.entryId}`)).status).toBe(404);
    expect((await me.get('/entries')).body.entries.map((e: Json) => e.id)).toContain(adventure.entryId);
    expect(snapshot(await me.profile())).toEqual(before);
    // 서버에 아직 없는 id(보내는 중인 대기열)를 지우면 지운 표시를 먼저 남긴다 — 늦게 온 생성은 410
    const queued = uuid();
    expect((await me.del(`/entries/${queued}`)).body).toMatchObject({ deleted: true, revoked: null });
    expect((await me.post('/adventures/generate', { id: queued, rawText: '독서', date: DAY })).status).toBe(410);
    expect((await me.del('/entries/not-a-uuid')).status).toBe(404);
    // 남이 지운 id를 내가 쓰려 해도 그 사람 것이다 (409)
    const id = uuid();
    expect((await other.post('/adventures/generate', { id, rawText: '독서', date: DAY })).status).toBe(201);
    expect((await other.del(`/entries/${id}`)).status).toBe(200);
    expect((await me.post('/adventures/generate', { id, rawText: '독서', date: DAY })).status).toBe(409);
  });

  it('그 기록이 끝낸 의뢰는 끝나지 않은 것으로 돌아가고 보수도 빠진다', async () => {
    const { signIn } = await setup();
    const me = await signIn();
    await me.finishTutorial();
    const board = (await me.get('/me/quests')).body;
    const before = snapshot(await me.profile());

    const adventure = await me.record('그냥 하루를 보냈다');
    const oneLine = adventure.quests.find((q: Json) => q.slot === 'one-line');
    expect(oneLine).toMatchObject({ completed: true, bonus: QUEST_BONUS });
    const saved = await me.post(`/adventures/${adventure.id}/save`);
    expect(saved.body.profileDelta.questBonus).toEqual(QUEST_BONUS);

    const res = await me.del(`/entries/${adventure.entryId}`);
    expect(res.body.revoked.xpLost).toBe(adventure.xpGained + QUEST_BONUS.xp);
    expect(snapshot(await me.profile())).toEqual(before);
    const after = (await me.get('/me/quests')).body;
    expect(after.quests.map((q: Json) => q.id)).toEqual(board.quests.map((q: Json) => q.id));
    for (const q of after.quests) expect(q).toMatchObject({ status: 'active', progress: 0 });
  });

  it('레벨이 오른 기록을 지우면 레벨도 내려간다 — 그 기록 전 경험치 그대로', async () => {
    const { db, signIn } = await setup();
    const me = await signIn();
    db.update(profiles).set({ xp: 280 }).where(eq(profiles.userId, me.userId)).run();
    const adventure = await me.record('퇴근하고 한강 5km 뛰었다');
    const saved = await me.post(`/adventures/${adventure.id}/save`);
    expect(saved.body.profileDelta).toMatchObject({ leveledUp: true, level: 2 });
    const res = await me.del(`/entries/${adventure.entryId}`);
    expect(res.body.revoked).toMatchObject({ leveledDown: true, level: 1 });
    expect(await me.profile()).toMatchObject({ level: 1, xp: 280, nextLevelXp: 300 });
  });

  it('그 기록으로 답한 계획은 답하기 전으로 돌아간다', async () => {
    const { signIn } = await setup();
    const me = await signIn();
    const made = await me.post('/me/plans', { date: DAY, startMin: 21 * 60, endMin: 21 * 60 + 30, act: 'guitar', title: '기타 연습' });
    expect(made.status).toBe(201);
    const checked = await me.post(`/me/plans/${made.body.plan.id}/check`, { result: 'kept', autoSave: true });
    expect(checked.status).toBe(201);
    const entryId = checked.body.plan.entryId;
    expect(entryId).toBeTruthy();
    expect((await me.del(`/entries/${entryId}`)).status).toBe(200);
    const plan = (await me.get(`/me/plans?from=${DAY}&to=${DAY}`)).body.plans.find((p: Json) => p.id === made.body.plan.id);
    expect(plan).toMatchObject({ status: 'planned', entryId: null, checkedAt: null });
  });

  it('예시 기록은 지워도 보상이 그대로다 (가방에 들어간 적이 없다)', async () => {
    const { signIn } = await setup();
    const me = await signIn();
    const before = snapshot(await me.profile());
    const starter = (await me.get('/entries')).body.entries.find((e: Json) => e.activityTags.includes('starter'));
    expect(starter).toBeTruthy();
    const res = await me.del(`/entries/${starter.id}`);
    expect(res.body).toMatchObject({ deleted: true, revoked: null });
    expect(snapshot(await me.profile())).toEqual(before);
  });

  it('같은 칭호를 준 기록이 남아 있으면 칭호는 남는다', async () => {
    const { signIn } = await setup();
    const me = await signIn();
    const a = await me.record('퇴근하고 한강 5km 뛰었다');
    const b = await me.record('아침에 한강 3km 뛰었다');
    expect(a.titleSlot).toBe(b.titleSlot);
    await me.post(`/adventures/${a.id}/save`);
    await me.post(`/adventures/${b.id}/save`);
    await me.del(`/entries/${a.entryId}`);
    expect((await me.profile()).titleKeys).toContain(b.titleSlot);
    await me.del(`/entries/${b.entryId}`);
    expect((await me.profile()).titleKeys).not.toContain(b.titleSlot);
  });
});

describe('경험치 빼기 (loseXp)', () => {
  it('더한 만큼 빼면 그 전으로 — 여러 레벨을 건너도', () => {
    expect(levelXpOf(1)).toBe(300);
    expect(levelXpOf(2)).toBe(345);
    expect(levelXpOf(3)).toBe(397);
    // Lv 3, 10 XP에서 300+345+10-50 = 605만큼 빼면 Lv 1, 50 XP
    expect(loseXp({ level: 3, xp: 10, nextLevelXp: 397 }, 605)).toEqual({ level: 1, xp: 50, nextLevelXp: 300, leveledDown: true });
    expect(loseXp({ level: 2, xp: 100, nextLevelXp: 345 }, 40)).toEqual({ level: 2, xp: 60, nextLevelXp: 345, leveledDown: false });
  });

  it('Lv 1 아래로는 가지 않고 0에서 멈춘다', () => {
    expect(loseXp({ level: 1, xp: 20, nextLevelXp: 300 }, 100)).toEqual({ level: 1, xp: 0, nextLevelXp: 300, leveledDown: false });
  });
});
