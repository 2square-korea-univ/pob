import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { getThemeText, LOOT_IDS, type LootId, lootRarity, MOMENT_LOOT, TUTORIAL_STEPS } from '../../packages/shared/src/index.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { adventures, entries, inventoryItems, profiles, userInventory } from '../src/db/schema.js';
import { minuteOfEntry } from '../src/game/loot.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { lootSlotsOf } from './helpers/loot.js';

/** 전리품 굴림이 API에서 — 저장된 가방 유지, 다시 쓰기, 늦게 오는 이야기, ★3 신호 (굴림 규칙 자체는 lootRoll.test.ts) */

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
    recoveryRoll: () => 0.99,
  });
  const auth = (await (await app.request('/auth/anonymous', { method: 'POST', body: JSON.stringify({ ageBand: 'adult' }) })).json()) as any;
  const headers = { Authorization: `Bearer ${auth.token}`, 'Content-Type': 'application/json' };
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await app.request(url, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, body: (await res.json()) as any };
  };
  for (const step of TUTORIAL_STEPS) await call('POST', '/me/tutorial', { step });
  const write = async (rawText: string, date = '2026-12-25', extra: object = {}) =>
    (await call('POST', '/adventures/generate', { rawText, date, localMin: 21 * 60, ...extra })).body.adventure;
  const bag = async () =>
    Object.fromEntries((await call('GET', '/inventory')).body.items.map((i: any) => [i.id, i.quantity])) as Record<string, number>;
  return { db, call, write, bag, userId: auth.user.id as string };
}

const ids = (adventure: { loot: { id: string }[] }) => adventure.loot.map((l) => l.id);

describe('기존 가방 유지', () => {
  it('변형이 생기기 전 가방(칸 id)은 그대로 있고, 같은 칸의 새 변형은 옆에 따로 들어간다', async () => {
    const s = await setup();
    // 옛 카탈로그(칸 10개)만 있던 서버에서 모은 가방
    const old = { rain: 2, meal: 7, cafe: 3, done: 1 };
    const at = '2026-12-01T00:00:00Z';
    for (const [itemId, quantity] of Object.entries(old)) {
      s.db.insert(userInventory).values({ id: itemId, userId: s.userId, itemId, quantity, firstAcquiredAt: at, updatedAt: at }).run();
    }
    expect(await s.bag()).toEqual(old);

    const gained: Record<string, number> = {};
    for (let day = 1; day <= 20; day++) {
      const adventure = await s.write('점심에 국밥 먹었다', `2026-12-${String(day).padStart(2, '0')}`);
      expect((await s.call('POST', `/adventures/${adventure.id}/save`)).status).toBe(200);
      for (const id of ids(adventure)) gained[id] = (gained[id] ?? 0) + 1;
    }
    expect(Object.keys(gained).length).toBeGreaterThan(2);
    const after = await s.bag();
    for (const id of new Set([...Object.keys(old), ...Object.keys(gained)])) {
      expect(after[id], id).toBe((old[id as keyof typeof old] ?? 0) + (gained[id] ?? 0));
    }
  });

  it('카탈로그에는 변형 51개가 있고, 다시 켜도 늘지 않는다', async () => {
    const s = await setup();
    await ensureCatalog(s.db);
    expect(s.db.select({ id: inventoryItems.id }).from(inventoryItems).all().map((r) => r.id).sort()).toEqual([...LOOT_IDS].sort());
  });

  it('테마를 바꾸면 같은 변형 id가 그 테마의 이름으로 보인다', async () => {
    const s = await setup();
    const adventure = await s.write('점심에 국밥 먹었다');
    await s.call('POST', `/adventures/${adventure.id}/save`);
    const [id] = ids(adventure) as LootId[];
    for (const themeId of ['normal', 'hunter', 'murim'] as const) {
      s.db.update(profiles).set({ themeId }).where(eq(profiles.userId, s.userId)).run();
      const item = (await s.call('GET', '/inventory')).body.items.find((i: any) => i.id === id);
      expect(item).toMatchObject({ name: getThemeText(themeId).loot[id].name, rarity: lootRarity(id) });
      expect((await s.call('GET', `/inventory/${id}`)).body.item.name).toBe(getThemeText(themeId).loot[id].name);
    }
  });
});

describe('다시 써도 같은 그림', () => {
  it('지우고 다시 쓰면 글이 달라도 같은 변형이고, 저장·지우기로 가방이 어긋나지 않는다', async () => {
    const s = await setup();
    await s.write('카페에서 라떼 마셨다', '2026-12-24');
    const first = await s.write('점심에 국밥 먹었다');
    await s.call('POST', `/adventures/${first.id}/save`);
    for (const text of ['점심은 김밥 먹었어요', '저녁 먹었다', '점심에 국밥 먹었다']) {
      expect((await s.call('DELETE', `/entries/${(await s.call('GET', '/entries')).body.entries.find((e: any) => e.date === '2026-12-25').id}`)).status).toBe(200);
      expect(await s.bag()).toEqual({});
      const again = await s.write(text);
      expect(ids(again), text).toEqual(ids(first));
      await s.call('POST', `/adventures/${again.id}/save`);
    }
  });

  it('같은 날 두 기록 중 첫째를 지우고 다시 써도 첫째와 같다', async () => {
    const s = await setup();
    await s.write('카페에서 라떼 마셨다', '2026-12-24');
    const first = await s.write('점심에 국밥 먹었다');
    const second = await s.write('저녁에 김밥 먹었다');
    expect((await s.call('DELETE', `/entries/${first.entryId}`)).status).toBe(200);
    expect(ids(await s.write('점심 먹었다'))).toEqual(ids(first));
    // 셋째를 써도 앞의 둘은 그대로다
    await s.write('야식 먹었다');
    expect(ids((await s.call('GET', `/adventures/${second.id}`)).body.adventure)).toEqual(ids(second));
  });

  it('같은 기록으로 다시 만들어도, 이야기가 뒤이어 와도 전리품이 같다', async () => {
    const s = await setup();
    const now = await s.write('기타 연습하고 점심에 국밥 먹었다');
    const again = (await s.call('POST', '/adventures/generate', { entryId: now.entryId, localMin: 9 * 60 })).body.adventure;
    expect(ids(again)).toEqual(ids(now));

    const early = await s.write('러닝 5km 뛰었다', '2026-12-25', { early: true });
    await s.call('POST', `/adventures/${early.id}/save`);
    const waited = (await s.call('GET', `/adventures/${early.id}/wait?pending=stats,story&timeoutMs=2000`)).body.adventure;
    expect(waited.pending ?? []).toEqual([]);
    expect(ids(waited)).toEqual(ids(early));
    expect(ids(waited)).toEqual(['workout.feather']); // 러닝 첫 기록
  });

  it('예시 기록은 몇 번째인지·쉬다 돌아왔는지에 세지 않는다', async () => {
    const s = await setup();
    const adventure = await s.write('점심에 국밥 먹었다', '2027-01-20');
    expect(ids(adventure)).not.toContain(MOMENT_LOOT.returned);
    expect(lootSlotsOf(adventure.loot)).toEqual(['meal']);
  });
});

describe('빈손과 하루 조각', () => {
  it('한 일이 있는 기록은 하루 조각, 할 일·하기 싫음만 적은 기록은 없음', async () => {
    const s = await setup();
    expect(lootSlotsOf((await s.write('오늘은 그냥 그랬다')).loot)).toEqual(['day']);
    expect((await s.write('일 해야 되는데 너무 귀찮다')).loot).toEqual([]);
    expect((await s.write('스쿼시 치러 갑니다')).loot).toEqual([]);
    // 원문 규칙이 한 일로 보는 글도 안 한 일만 적었으면 채우지 않는다
    for (const text of ['청소해야겠다', '수영 못 감', '강아지 산책 못 시킴']) expect((await s.write(text)).loot, text).toEqual([]);
  });

  it('하루 조각의 ★1은 쓴 때를 따른다', async () => {
    const s = await setup();
    const seen = new Set<string>();
    for (let day = 1; day <= 24; day++) {
      const [hour, piece] = ([[8, 'day'], [13, 'day.noon'], [22, 'day.night']] as const)[day % 3];
      const adventure = await s.write('오늘은 그냥 그랬다', `2026-12-${String(day).padStart(2, '0')}`, { localMin: hour * 60 });
      const [id] = ids(adventure) as LootId[];
      if (lootRarity(id) === 1) expect(id).toBe(piece);
      seen.add(id);
    }
    expect([...seen]).toEqual(expect.arrayContaining(['day', 'day.noon', 'day.night']));
  });

  it('쓴 때: 앱이 보낸 시각, 없으면 서버가 받은 때의 한국 시각', () => {
    expect(minuteOfEntry('2026-12-25T00:30:00Z', 61)).toBe(61);
    expect(minuteOfEntry('2026-12-25T00:30:00Z', 0)).toBe(0);
    expect(minuteOfEntry('2026-12-25T00:30:00Z')).toBe(9 * 60 + 30);
    expect(minuteOfEntry('2026-12-25T18:05:00Z')).toBe(3 * 60 + 5);
  });
});

describe('★3 신호', () => {
  it('며칠 쉬다 돌아온 첫 기록에 다시 켠 등불 — 그날 둘째 기록에는 없다', async () => {
    const s = await setup();
    await s.write('카페에서 라떼 마셨다', '2026-12-20');
    expect(ids(await s.write('점심에 국밥 먹었다'))[0]).toBe(MOMENT_LOOT.returned);
    expect(ids(await s.write('방 청소했다'))).not.toContain(MOMENT_LOOT.returned);
  });

  it('지쳐 있다가 푹 쉰 기록에 회복의 ★3', async () => {
    const s = await setup();
    const today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
    for (const text of ['야근했다', '또 야근', '오늘도 야근하고 회의']) await s.write(text, today);
    const rested = await s.write('푹 잤다', today);
    expect(ids(rested)[0]).toBe(MOMENT_LOOT.recovered);
    // 둘째 기록이 물약을 또 받지 않고, 지우고 다시 써도 하나뿐이다
    expect(ids(await s.write('또 낮잠 잤다', today))).not.toContain(MOMENT_LOOT.recovered);
  });

  it('광장 카드 태그는 떨어진 변형을 그 카드 테마의 이름으로 싣는다', async () => {
    const s = await setup();
    const adventure = await s.write('기타 연습했다');
    expect(ids(adventure)).toEqual(['make.frame']); // 취미 첫 기록
    const shared = await s.call('POST', `/adventures/${adventure.id}/share`);
    expect(shared.status).toBeLessThan(300);
    const post = (await s.call('GET', '/feed')).body.posts.find((p: any) => p.isMine);
    expect(post.lootTags).toEqual([expect.objectContaining({ slot: 'make.frame', label: getThemeText('normal').loot['make.frame'].name })]);
  });
});

describe('옛 기록', () => {
  it('저장된 loot_json의 칸 id·칸이 생기기 전 id는 그 칸의 첫 변형으로 읽힌다', async () => {
    const s = await setup();
    const adventure = await s.write('점심에 국밥 먹었다');
    s.db.update(adventures).set({ lootJson: JSON.stringify([{ id: 'meal', quantity: 1 }, { id: 'wet-cloak', quantity: 1 }]) }).where(eq(adventures.id, adventure.id)).run();
    const read = (await s.call('GET', `/adventures/${adventure.id}`)).body.adventure;
    expect(ids(read)).toEqual(['meal', 'rain']);
    expect(s.db.select().from(entries).where(eq(entries.id, adventure.entryId)).all()).toHaveLength(1);
  });
});
