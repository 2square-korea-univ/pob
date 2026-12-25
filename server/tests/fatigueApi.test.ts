import { beforeEach, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { HERO_MOOD_RULES, RECOVERY_LOOT_SLOT, TUTORIAL_STEPS } from '../../packages/shared/src/index.js';
import { lootSlotsOf } from './helpers/loot.js';

/**
 * 피로도 API — profile.fatigue(저장하지 않고 기록으로 계산)와, 생성 때 피로도가 높으면 얹는 회복 드랍.
 * mock 프로바이더만 쓴다 (과금 없음). 회복 드랍 주사위는 recoveryRoll로 바꿔 끼운다.
 */

let roll = 0.99;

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
    recoveryRoll: () => roll,
  });
  const auth = (await (await app.request('/auth/anonymous', { method: 'POST' })).json()) as any;
  const headers = { Authorization: `Bearer ${auth.token}`, 'Content-Type': 'application/json' };
  return { app, headers, profile: auth.profile };
}

type Ctx = Awaited<ReturnType<typeof setup>>;

async function generate({ app, headers }: Ctx, rawText: string, extra: Record<string, unknown> = {}) {
  const res = await app.request('/adventures/generate', {
    method: 'POST',
    headers,
    body: JSON.stringify({ rawText, ...extra }),
  });
  expect(res.status).toBe(201);
  return ((await res.json()) as any).adventure;
}

async function fatigueOf({ app, headers }: Ctx): Promise<number> {
  return ((await (await app.request('/me', { headers })).json()) as any).profile.fatigue;
}

/** 튜토리얼을 마친 계정 — 첫 기록 전리품 보장이 섞이지 않게 */
async function finishTutorial({ app, headers }: Ctx) {
  for (const step of TUTORIAL_STEPS) {
    await app.request('/me/tutorial', { method: 'POST', headers, body: JSON.stringify({ step }) });
  }
}

describe('profile.fatigue', () => {
  let ctx: Ctx;
  beforeEach(async () => {
    roll = 0.99;
    ctx = await setup();
  });

  it('새 계정은 0 — 스타터 예시 기록은 세지 않는다', async () => {
    expect(ctx.profile.fatigue).toBe(0);
    expect(await fatigueOf(ctx)).toBe(0);
    // 능력치는 일곱 개 그대로 (피로도는 저장하지 않는다)
    expect(ctx.profile.stats.map((s: any) => s.key)).not.toContain('fatigue');
  });

  it('야근 기록마다 오르고, 한 번으로는 지쳐 있음 문턱 아래', async () => {
    await generate(ctx, '오늘도 야근, 집에 오니 11시 반');
    const one = await fatigueOf(ctx);
    expect(one).toBeGreaterThan(30);
    expect(one).toBeLessThan(HERO_MOOD_RULES.tiredFatigue);
    await generate(ctx, '야근하고 편의점 김밥으로 저녁');
    expect(await fatigueOf(ctx)).toBeGreaterThan(one);
  });

  it('푹 잔 기록이면 내려간다', async () => {
    await generate(ctx, '야근');
    await generate(ctx, '또 야근');
    const before = await fatigueOf(ctx);
    await generate(ctx, '12시간 푹 잤다');
    expect(await fatigueOf(ctx)).toBeLessThan(before);
  });

  it('보상은 피로도 때문에 깎이지 않는다 — 저장해도 능력치에 피로도가 쌓이지 않는다', async () => {
    const adventure = await generate(ctx, '출근해서 회의 4개, 야근까지 하고 너무 지쳤다');
    const saved = (await (await ctx.app.request(`/adventures/${adventure.id}/save`, { method: 'POST', headers: ctx.headers })).json()) as any;
    expect(saved.profileDelta.xpGained).toBe(adventure.xpGained);
    const me = (await (await ctx.app.request('/me', { headers: ctx.headers })).json()) as any;
    expect(me.profile.stats.map((s: any) => s.key)).not.toContain('fatigue');
    expect(me.profile.fatigue).toBeGreaterThan(0);
  });
});

describe('회복 드랍 (POST /adventures/generate)', () => {
  let ctx: Ctx;
  beforeEach(async () => {
    roll = 0.99;
    ctx = await setup();
    await finishTutorial(ctx);
  });

  async function tireOut() {
    for (const text of ['야근', '또 야근', '오늘도 야근']) await generate(ctx, text);
    expect(await fatigueOf(ctx)).toBeGreaterThanOrEqual(HERO_MOOD_RULES.tiredFatigue);
  }

  it('피로도가 높고 주사위가 맞으면 회복 칸 전리품이 하나 더 떨어진다 — 경험치·별가루·능력치는 같다', async () => {
    await tireOut();
    roll = 0.99;
    const plain = await generate(ctx, '마감 끝내고 회의');
    roll = 0;
    const dropped = await generate(ctx, '마감 끝내고 회의');
    expect(lootSlotsOf(plain.loot)).not.toContain(RECOVERY_LOOT_SLOT);
    expect(lootSlotsOf(dropped.loot)).toEqual([...lootSlotsOf(plain.loot), RECOVERY_LOOT_SLOT]);
    expect(dropped.xpGained).toBe(plain.xpGained);
    expect(dropped.currencyGained).toBe(plain.currencyGained);
    expect(dropped.statDeltas).toEqual(plain.statDeltas);
    expect(dropped.titleSlot).toBe(plain.titleSlot); // 일한 기록의 칭호는 그대로
  });

  it('쉰 기록이면 칭호도 회복 칭호, 저장하면 가방에 들어간다 (칸 안의 것이라 외래키를 지난다)', async () => {
    await tireOut();
    roll = 0;
    const nap = await generate(ctx, '퇴근하고 소파에서 낮잠');
    expect(nap.titleSlot).toBe('rest');
    const saved = (await (await ctx.app.request(`/adventures/${nap.id}/save`, { method: 'POST', headers: ctx.headers })).json()) as any;
    expect(lootSlotsOf(saved.inventoryDelta.map((d: any) => ({ id: d.itemId })))).toContain(RECOVERY_LOOT_SLOT);
  });

  it('피로도가 낮으면 주사위가 맞아도 떨어지지 않는다', async () => {
    roll = 0;
    const calm = await generate(ctx, '마감 끝내고 회의');
    expect(lootSlotsOf(calm.loot)).not.toContain(RECOVERY_LOOT_SLOT);
  });

  it('early 생성: 늦게 오는 이야기의 전리품에도 같은 드랍이 남는다', async () => {
    await tireOut();
    roll = 0;
    const first = await generate(ctx, '마감 끝내고 회의', { early: true });
    const waited = (await (
      await ctx.app.request(`/adventures/${first.id}/wait?parts=story`, { headers: ctx.headers })
    ).json()) as any;
    expect(lootSlotsOf(waited.adventure.loot)).toContain(RECOVERY_LOOT_SLOT);
  });
});

describe('첫 기록 전리품 보장은 그대로', () => {
  it('튜토리얼 첫 기록은 빈손이면 하루 조각 하나 (피로도 0이라 회복 드랍 없음)', async () => {
    roll = 0;
    const ctx = await setup();
    const first = await generate(ctx, '오늘 한 줄');
    expect(lootSlotsOf(first.loot)).toEqual(['day']);
  });
});
