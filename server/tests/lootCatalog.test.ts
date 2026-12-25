import { eq } from 'drizzle-orm';
import { beforeAll, describe, expect, it } from 'vitest';

import { getThemeText, LOOT_IDS, LOOT_SLOTS, type LootId, TITLE_SLOTS } from '../../packages/shared/src/index.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { adventures, userInventory } from '../src/db/schema.js';
import { ensureCatalog } from '../src/game/starter.js';
import { LOCAL_JSON_FORMAT_INSTRUCTIONS, normalizeLocalOutput } from '../src/llm/localProvider.js';
import {
  ADVENTURE_COMMON_PROMPT,
  buildAdventureSystemPrompt,
} from '../src/llm/prompts/adventureGenerationPrompt.js';
import { getThemePrompt, THEME_PROMPTS } from '../src/llm/prompts/themes/index.js';
import {
  AdventureGenerationOutput,
  AdventureGenerationProvider,
  adventureGenerationOutputSchema,
} from '../src/llm/provider.js';
import { lootSlotsOf } from './helpers/loot.js';

/**
 * 지어낸 전리품 저장 실패(0단계, PR #5 응급 처치)의 근본 해결: AI는 전리품 칸 id(enum)만 고를 수 있다.
 * - claude: 구조화 출력 스키마가 칸 enum이라 지어낼 수 없다
 * - local: normalizeLocalOutput이 옛 key·id를 칸으로 고치고 지어낸 것은 그 한 줄만 버린다
 * - openai: strict JSON 스키마 enum (openai.test.ts)
 * 가방(user_inventory.item_id)은 외래키로 칸 행(inventory_items)만 가리킨다.
 * 라이브 LLM 호출 없음 — 가짜 응답만 쓴다.
 */

const RAINY_RECORD = {
  rawText: '비 맞으면서 출근하고 회의 3개 했어요',
  moodTags: [],
  activityTags: [],
};

function output(loot: AdventureGenerationOutput['loot']): AdventureGenerationOutput {
  return {
    title: '빗속의 원탁을 지나온 기사',
    subtitle: '오늘 기록에서는 단단한 기운이 느껴져요.',
    narrative: ['무지개 우산을 펼치고 성채로 향했어요.', '내일의 모험도 당신과 함께할게요.'],
    statDeltas: [{ key: 'will', delta: 2, tone: 'positive' }],
    xpGained: 120,
    currencyGained: 100,
    loot,
    titleSlot: 'rain-commute',
    privacyWarnings: [],
    shareCardText: '빗속의 원탁을 지나온 기사',
    heroTheme: 'rain',
  };
}

/** 정해진 출력을 그대로 돌려주는 가짜 claude 프로바이더 */
class FixedProvider implements AdventureGenerationProvider {
  readonly name = 'claude' as const;
  /** 정해 둔 값만 돌려주고 밖으로 보내지 않는다 (진짜 claude는 동의 글에 없는 곳이라 서버가 부르지 않는다) */
  readonly recipients = [];
  constructor(private readonly fixed: AdventureGenerationOutput) {}
  async generate(): Promise<AdventureGenerationOutput> {
    return this.fixed;
  }
}

describe('AI 출력은 칸만 고른다', () => {
  it('지어낸 전리품 key는 출력 스키마에서 걸린다 (claude 구조화 출력)', () => {
    const bad = { ...output([]), loot: [{ key: 'rainbowUmbrella', quantity: 1 }] };
    expect(adventureGenerationOutputSchema.safeParse(bad).success).toBe(false);
    const oldKey = { ...output([]), loot: [{ key: 'wetCloak', quantity: 1 }] };
    expect(adventureGenerationOutputSchema.safeParse(oldKey).success).toBe(false);
    expect(adventureGenerationOutputSchema.safeParse(output([{ key: 'rain', quantity: 1 }])).success).toBe(true);
  });

  it('로컬 모델의 옛 key·id는 칸으로 고치고, 지어낸 것은 그 한 줄만 버린다', () => {
    const raw = {
      ...output([]),
      loot: [
        { key: 'wetCloak', quantity: 1 },
        { key: 'tidy-charm', quantity: '2' },
        { key: 'rainbowUmbrella', quantity: 1, name: '무지개 우산' },
        { key: 'meeting', quantity: 1 },
      ],
      titleSlot: '무지개를 든 자',
    };
    const parsed = adventureGenerationOutputSchema.parse(normalizeLocalOutput(raw));
    expect(parsed.loot).toEqual([
      { key: 'rain', quantity: 1 },
      { key: 'tidy', quantity: 2 },
      { key: 'meeting', quantity: 1 },
    ]);
    // 지어낸 칭호 문장은 '오늘을 기록한' 칸으로
    expect(parsed.titleSlot).toBe('recorded');
  });
});

describe('가방은 이름표의 변형 행만 가리킨다', () => {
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
      provider: new FixedProvider(
        output([
          { key: 'rain', quantity: 1 },
          { key: 'meeting', quantity: 1 },
        ]),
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

  it('외래키는 실제로 켜져 있다 — 칸 밖 id·옛 id를 가방에 그대로 넣으면 깨진다', () => {
    const now = new Date().toISOString();
    for (const itemId of ['rainbowUmbrella', 'wet-cloak']) {
      expect(() =>
        db
          .insert(userInventory)
          .values({ id: `raw-${itemId}`, userId, itemId, quantity: 1, firstAcquiredAt: now, updatedAt: now })
          .run(),
      ).toThrow(/FOREIGN KEY/);
    }
  });

  it('칸이 생기기 전에 만들어진 미저장 기록(옛 id·지어낸 id)도 저장된다 — 옛 id는 칸으로, 지어낸 것은 건너뛴다', async () => {
    const genRes = await authed('/adventures/generate', {
      method: 'POST',
      body: JSON.stringify({ rawText: '그냥 그런 하루였다', moodTags: [], activityTags: [], date: '2026-12-03' }),
    });
    const { adventure } = (await genRes.json()) as { adventure: { id: string } };
    const legacyLoot = [
      { id: 'rainbowUmbrella', name: '무지개 우산', icon: '🌈', quantity: 1, rarity: 4 },
      { id: 'tidy-charm', name: '정돈의 부적', icon: '🧹', quantity: 1, rarity: 1 },
    ];
    db.update(adventures)
      .set({ lootJson: JSON.stringify(legacyLoot), titleSlot: null, titleBadge: '무지개를 든 자' })
      .where(eq(adventures.id, adventure.id))
      .run();

    const saveRes = await authed(`/adventures/${adventure.id}/save`, { method: 'POST' });
    expect(saveRes.status).toBe(200);
    const saved = (await saveRes.json()) as {
      adventure: { loot: { id: string; name: string }[]; titleBadge: string; titleSlot: string | null };
      profileDelta: { xpGained: number; newTitle: string | null };
      inventoryDelta: { itemId: string }[];
    };
    expect(saved.profileDelta.xpGained).toBeGreaterThan(0);
    expect(saved.inventoryDelta.map((d) => d.itemId)).toEqual(['tidy']);
    // 칸을 못 찾는 옛 항목은 저장된 이름 그대로 보인다
    expect(saved.adventure.loot.map((l) => [l.id, l.name])).toEqual([
      ['rainbowUmbrella', '무지개 우산'],
      ['tidy', '정돈의 부적'],
    ]);
    // 칸 없는 옛 칭호는 문장 그대로 모은다
    expect(saved.adventure).toMatchObject({ titleSlot: null, titleBadge: '무지개를 든 자' });
    expect(saved.profileDelta.newTitle).toBe('무지개를 든 자');
  });

  it('API: 생성 → 저장이 성공하고 가방에는 이름표의 변형만 들어간다', async () => {
    const genRes = await authed('/adventures/generate', {
      method: 'POST',
      body: JSON.stringify({ rawText: RAINY_RECORD.rawText, moodTags: [], activityTags: [], date: '2026-12-04' }),
    });
    expect(genRes.status).toBe(201);
    const gen = (await genRes.json()) as { adventure: { id: string; loot: { id: string; name: string }[] } };
    expect(lootSlotsOf(gen.adventure.loot)).toEqual(['rain', 'meeting']);
    for (const l of gen.adventure.loot) expect(l.name).toBe(getThemeText('normal').loot[l.id as LootId].name);

    const saveRes = await authed(`/adventures/${gen.adventure.id}/save`, { method: 'POST' });
    expect(saveRes.status).toBe(200);
    const saved = (await saveRes.json()) as { inventoryDelta: { itemId: string; name: string }[] };
    const dropped = gen.adventure.loot.map((l) => l.id);
    expect(saved.inventoryDelta.map((d) => d.itemId)).toEqual(dropped);

    const invRes = await authed('/inventory');
    const inv = (await invRes.json()) as { items: { id: string }[] };
    for (const item of inv.items) expect(LOOT_IDS).toContain(item.id);
    expect(inv.items.map((i) => i.id)).toEqual(expect.arrayContaining(dropped));
  });
});

describe('전리품·칭호 프롬프트', () => {
  const themeIds = Object.keys(THEME_PROMPTS) as (keyof typeof THEME_PROMPTS)[];

  it('시스템 프롬프트에는 그 기록의 테마 이름으로 칸 id가 모두 들어 있고, 로컬 형식 지시에도 칸 id가 있다', () => {
    for (const id of themeIds) {
      const prompt = buildAdventureSystemPrompt(id);
      const text = getThemeText(id);
      for (const slot of LOOT_SLOTS) expect(prompt).toContain(`${slot}: ${text.loot[slot].name}`);
      for (const slot of TITLE_SLOTS) expect(prompt).toContain(`${slot}: ${text.titles[slot]}`);
    }
    for (const slot of [...LOOT_SLOTS, ...TITLE_SLOTS]) expect(LOCAL_JSON_FORMAT_INSTRUCTIONS).toContain(slot);
  });

  it('세계 묘사는 테마를 따르고, 공통 규칙에는 어느 한 세계의 낱말이 없다', () => {
    for (const id of themeIds) {
      expect(buildAdventureSystemPrompt(id)).toContain(`## 세계 (${getThemePrompt(id).label})`);
      expect(buildAdventureSystemPrompt(id).startsWith(ADVENTURE_COMMON_PROMPT)).toBe(true);
    }
    expect(buildAdventureSystemPrompt(undefined)).toBe(buildAdventureSystemPrompt('normal'));
    for (const word of ['판타지', '기사', '성채', '마나', '길드']) expect(ADVENTURE_COMMON_PROMPT).not.toContain(word);
  });

  it('옛 카탈로그 key나 칭호를 지어내라는 지시가 없다', () => {
    for (const id of themeIds) {
      const prompt = buildAdventureSystemPrompt(id);
      expect(prompt).not.toContain('wetCloak');
      expect(prompt).not.toContain('titleBadge');
      expect(prompt).not.toContain('새로운 key');
    }
    expect(LOCAL_JSON_FORMAT_INSTRUCTIONS).not.toContain('titleBadge');
  });
});
