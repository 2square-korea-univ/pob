import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { adventures, userInventory } from '../src/db/schema.js';
import { applyAdventureRewards } from '../src/game/rewards.js';
import { ensureCatalog } from '../src/game/starter.js';
import { LOCAL_JSON_FORMAT_INSTRUCTIONS } from '../src/llm/localProvider.js';
import { ADVENTURE_SYSTEM_PROMPT } from '../src/llm/prompts/adventureGenerationPrompt.js';
import {
  AdventureGenerationOutput,
  AdventureGenerationProvider,
  outputToAdventureResult,
} from '../src/llm/provider.js';
import { LOOT_LIBRARY } from '../../packages/shared/src/index.js';

/**
 * claude·local 프로바이더가 카탈로그 밖 전리품(예: rainbowUmbrella)을 지어내도
 * 기록이 저장되는지 본다. 지어낸 id가 그대로 user_inventory.item_id에 들어가면
 * 외래키(inventory_items.id)에 걸려 저장이 통째로 실패했다.
 * 라이브 LLM 호출 없음 — 가짜 응답만 쓴다.
 */

const CATALOG_IDS: string[] = Object.values(LOOT_LIBRARY).map((item) => item.id);

const RAINY_RECORD = {
  rawText: '비 맞으면서 출근하고 회의 3개 했어요',
  moodTags: [],
  activityTags: [],
};

function invented(key: string, name: string): AdventureGenerationOutput['loot'][number] {
  return { key, name, description: '지어낸 전리품', rarity: 'legendary', quantity: 1, flavorText: '지어낸 이야기' };
}

function outputWithLoot(loot: AdventureGenerationOutput['loot']): AdventureGenerationOutput {
  return {
    title: '빗속의 원탁을 지나온 기사',
    subtitle: '오늘 기록에서는 단단한 기운이 느껴져요.',
    narrative: ['무지개 우산을 펼치고 성채로 향했어요.', '내일의 모험도 당신과 함께할게요.'],
    statDeltas: [{ key: 'will', label: '의지', delta: 2, tone: 'positive' }],
    xpGained: 120,
    currencyGained: 100,
    loot,
    titleBadge: '무지개를 든 자',
    privacyWarnings: [],
    shareCardText: '빗속의 원탁을 지나온 기사',
    heroTheme: 'rain',
  };
}

/** 정해진 출력을 그대로 돌려주는 가짜 claude 프로바이더 */
class InventingProvider implements AdventureGenerationProvider {
  readonly name = 'claude' as const;
  constructor(private readonly output: AdventureGenerationOutput) {}
  async generate(): Promise<AdventureGenerationOutput> {
    return this.output;
  }
}

function convert(loot: AdventureGenerationOutput['loot'], record = RAINY_RECORD) {
  return outputToAdventureResult({
    output: outputWithLoot(loot),
    record,
    id: 'adv-invented',
    entryId: 'entry-invented',
    date: '2026-12-04',
  });
}

describe('카탈로그 밖 전리품 변환', () => {
  it('지어낸 key는 그 기록의 활동에 맞는 카탈로그 아이템으로 바꾼다', () => {
    const result = convert([
      { ...invented('meetingRune', '회의의 룬 조각'), rarity: 'rare' },
      invented('rainbowUmbrella', '무지개 우산'),
    ]);
    // 비 → 젖은 망토, 회의의 룬은 이미 있으니 겹치지 않는 비 쪽으로 채운다
    expect(result.loot.map((l) => l.id)).toEqual(['meeting-rune', 'wet-cloak']);
    expect(result.loot[1].name).toBe('젖은 망토');
    expect(result.loot[1].icon).toBe('🧥');
  });

  it('활동이 안 잡히는 기록이어도 지어낸 전리품 자리가 비지 않는다', () => {
    const result = convert(
      [invented('rainbowUmbrella', '무지개 우산'), invented('starPebble', '별 조약돌')],
      { rawText: '그냥 그런 하루였다', moodTags: [], activityTags: [] },
    );
    expect(result.loot.length).toBeGreaterThan(0);
    for (const item of result.loot) expect(CATALOG_IDS).toContain(item.id);
    expect(new Set(result.loot.map((l) => l.id)).size).toBe(result.loot.length);
  });

  it('카탈로그 id(케밥)로 답해도 같은 아이템으로 받는다', () => {
    const result = convert([invented('tidy-charm', '정돈의 부적')]);
    expect(result.loot.map((l) => l.id)).toEqual(['tidy-charm']);
  });

  it('같은 카탈로그 key를 두 번 줘도 한 줄로만 남긴다', () => {
    const result = convert([invented('wetCloak', '젖은 망토'), invented('wetCloak', '젖은 망토')]);
    expect(result.loot.map((l) => l.id)).toEqual(['wet-cloak']);
  });
});

describe('카탈로그 밖 전리품 저장', () => {
  let db: ReturnType<typeof createDb>['db'];
  let app: ReturnType<typeof createApp>;
  let token: string;
  let userId: string;

  beforeAll(async () => {
    db = createDb(':memory:').db;
    runMigrations(db);
    await ensureCatalog(db);
    app = createApp({
      db,
      jwtSecret: 'test-secret-1234',
      corsOrigin: '*',
      provider: new InventingProvider(
        outputWithLoot([invented('rainbowUmbrella', '무지개 우산'), invented('meetingRune', '회의의 룬 조각')]),
      ),
      quiet: true,
      rateLimits: false,
    });
    const res = await app.request('/auth/anonymous', { method: 'POST' });
    const body = (await res.json()) as { token: string; user: { id: string } };
    token = body.token;
    userId = body.user.id;
  });

  const authed = (path: string, init: RequestInit = {}) =>
    app.request(path, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    });

  it('외래키는 실제로 켜져 있다 — 지어낸 id를 가방에 그대로 넣으면 깨진다', () => {
    const now = new Date().toISOString();
    expect(() =>
      db
        .insert(userInventory)
        .values({ id: 'raw', userId, itemId: 'rainbowUmbrella', quantity: 1, firstAcquiredAt: now, updatedAt: now })
        .run(),
    ).toThrow(/FOREIGN KEY/);
  });

  it('applyAdventureRewards가 지어낸 전리품이 섞인 결과를 가방에 넣는다', () => {
    const result = convert([invented('rainbowUmbrella', '무지개 우산')]);
    const { inventoryDelta } = applyAdventureRewards(db, userId, result);
    expect(inventoryDelta.map((d) => d.itemId)).toEqual(['wet-cloak']);
  });

  it('고치기 전에 만들어진 미저장 기록(지어낸 id 그대로)도 저장된다', async () => {
    const genRes = await authed('/adventures/generate', {
      method: 'POST',
      body: JSON.stringify({ rawText: '그냥 그런 하루였다', moodTags: [], activityTags: [], date: '2026-12-03' }),
    });
    const { adventure } = (await genRes.json()) as { adventure: { id: string; loot: object[] } };
    const legacyLoot = [{ ...LOOT_LIBRARY.wetCloak, id: 'rainbowUmbrella', name: '무지개 우산' }, LOOT_LIBRARY.tidyCharm];
    db.update(adventures).set({ lootJson: JSON.stringify(legacyLoot) }).where(eq(adventures.id, adventure.id)).run();

    const saveRes = await authed(`/adventures/${adventure.id}/save`, { method: 'POST' });
    expect(saveRes.status).toBe(200);
    const saved = (await saveRes.json()) as { profileDelta: { xpGained: number }; inventoryDelta: { itemId: string }[] };
    expect(saved.profileDelta.xpGained).toBeGreaterThan(0);
    expect(saved.inventoryDelta.map((d) => d.itemId)).toEqual(['tidy-charm']);
  });

  it('API: 생성 → 저장이 성공하고 가방에는 카탈로그 아이템만 들어간다', async () => {
    const genRes = await authed('/adventures/generate', {
      method: 'POST',
      body: JSON.stringify({ rawText: RAINY_RECORD.rawText, moodTags: [], activityTags: [], date: '2026-12-04' }),
    });
    expect(genRes.status).toBe(201);
    const gen = (await genRes.json()) as { adventure: { id: string; loot: { id: string }[] } };
    expect(gen.adventure.loot.map((l) => l.id)).toEqual(['wet-cloak', 'meeting-rune']);

    const saveRes = await authed(`/adventures/${gen.adventure.id}/save`, { method: 'POST' });
    expect(saveRes.status).toBe(200);
    const saved = (await saveRes.json()) as { inventoryDelta: { itemId: string }[] };
    expect(saved.inventoryDelta.map((d) => d.itemId)).toEqual(['wet-cloak', 'meeting-rune']);

    const invRes = await authed('/inventory');
    const inv = (await invRes.json()) as { items: { id: string }[] };
    for (const item of inv.items) expect(CATALOG_IDS).toContain(item.id);
    expect(inv.items.map((i) => i.id)).toEqual(expect.arrayContaining(['wet-cloak', 'meeting-rune']));
  });
});

describe('전리품 프롬프트', () => {
  it('시스템 프롬프트와 로컬 형식 지시에 허용 key가 모두 들어 있다', () => {
    for (const key of Object.keys(LOOT_LIBRARY)) {
      expect(ADVENTURE_SYSTEM_PROMPT).toContain(key);
      expect(LOCAL_JSON_FORMAT_INSTRUCTIONS).toContain(key);
    }
  });

  it('새 key를 지어내라는 지시가 없다', () => {
    expect(ADVENTURE_SYSTEM_PROMPT).not.toContain('새로운 key');
    expect(LOCAL_JSON_FORMAT_INSTRUCTIONS).not.toContain('영문 camelCase');
  });
});
