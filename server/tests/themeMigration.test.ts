import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { LOOT_IDS, LOOT_SLOTS } from '../../packages/shared/src/index.js';
import { createApp } from '../src/app.js';
import { issueToken } from '../src/auth.js';
import { createDb, MIGRATIONS_FOLDER, runMigrations } from '../src/db/index.js';
import { seedDemoFeed } from '../src/db/seed.js';
import { backfillThemeKeys, type ThemeBackfillResult } from '../src/db/themeBackfill.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';

/**
 * 옛 데이터 옮기기 (마이그레이션 0004 + 서버 시작 때 채우기).
 *
 * 픽스처는 테마 1단계 전 코드(856115e)로 만든 것이다: 익명 계정 하나로 기록 4개를 만들어 셋은 저장(둘은 공유),
 * 하나는 저장하지 않고 둔 DB의 덤프(pre-theme-db.sql)와, 그때 API가 준 응답(pre-theme-api.json).
 * 0003까지 적용한 DB에 덤프를 넣고 → 새 코드로 서버를 켜듯 옮긴 뒤 → 같은 API가 같은 가방·칭호·기록을 주는지 본다.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, 'fixtures');
const SECRET = 'migration-test-secret';

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const before = JSON.parse(readFileSync(path.join(FIXTURES, 'pre-theme-api.json'), 'utf8')) as Json;

/** 0004 앞까지의 마이그레이션만 담은 임시 폴더 */
function migrationsUpTo0003(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'haru-pre-theme-'));
  const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, 'meta/_journal.json'), 'utf8'));
  journal.entries = journal.entries.filter((e: { idx: number }) => e.idx <= 3);
  mkdirSync(path.join(dir, 'meta'));
  writeFileSync(path.join(dir, 'meta/_journal.json'), JSON.stringify(journal));
  for (const e of journal.entries) cpSync(path.join(MIGRATIONS_FOLDER, `${e.tag}.sql`), path.join(dir, `${e.tag}.sql`));
  return dir;
}

let ctx: {
  db: ReturnType<typeof createDb>['db'];
  sqlite: ReturnType<typeof createDb>['sqlite'];
  oldItemIds: string[];
  backfilled: ThemeBackfillResult;
  get: (url: string) => Promise<Json>;
  post: (url: string) => Promise<Response>;
};
let tmp: string;

beforeAll(async () => {
  tmp = migrationsUpTo0003();
  const { db, sqlite } = createDb(':memory:');
  migrate(db, { migrationsFolder: tmp });
  sqlite.pragma('foreign_keys = OFF'); // 덤프는 테이블 이름 순이라 FK 순서가 아니다
  sqlite.exec(readFileSync(path.join(FIXTURES, 'pre-theme-db.sql'), 'utf8'));
  sqlite.pragma('foreign_keys = ON');
  const oldItemIds = (sqlite.prepare('SELECT DISTINCT item_id FROM user_inventory').all() as { item_id: string }[])
    .map((r) => r.item_id)
    .sort();

  // 서버 시작과 같은 순서 (src/index.ts)
  runMigrations(db);
  const backfilled = backfillThemeKeys(db);
  await ensureCatalog(db);
  await seedDemoFeed(db);

  const app = createApp({
    db,
    jwtSecret: SECRET,
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
  });
  const token = await issueToken(db, SECRET, before.userId);
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  ctx = {
    db,
    sqlite,
    oldItemIds,
    backfilled,
    get: async (url) => {
      const res = await app.request(url, { headers });
      expect(res.status, url).toBe(200);
      return res.json();
    },
    post: async (url) => app.request(url, { method: 'POST', headers }),
  };
});

afterAll(() => rmSync(tmp, { recursive: true, force: true }));

// ── 비교용 모양: id·얻는 법(source)·시간 표시처럼 일부러 바뀐 것은 뺀다 ──
// 희귀도도 뺀다 — 2026-12-25부터 별은 칸이 아니라 변형마다이고, 옛 전리품은 그 칸의 첫 ★1이다 (아래에서 따로 본다)

const lootView = (l: Json) => ({
  name: l.name,
  quantity: l.quantity,
  icon: l.icon,
  description: l.description,
  flavorText: l.flavorText,
  category: l.category,
  colorRole: l.colorRole,
});
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
const bag = (items: Json[]) => items.map(lootView).sort(byName);

const adventureView = (a: Json) => ({
  id: a.id,
  date: a.date,
  title: a.title,
  subtitle: a.subtitle,
  narrative: a.narrative,
  statDeltas: a.statDeltas,
  xpGained: a.xpGained,
  currencyGained: a.currencyGained,
  loot: a.loot.map(lootView),
  titleBadge: a.titleBadge,
  shareCardText: a.shareCardText,
  heroTheme: a.heroTheme,
  savedAt: a.savedAt,
});

const profileView = (p: Json) => ({
  level: p.level,
  className: p.className,
  xp: p.xp,
  nextLevelXp: p.nextLevelXp,
  stardust: p.stardust,
  memoryStones: p.memoryStones,
  stats: p.stats,
  titles: p.titles,
  inventory: bag(p.inventory),
  worldAreas: p.worldAreas,
});

describe('옛 데이터 옮기기 (0004 + 채우기)', () => {
  it('옮기기 전 가방에는 옛 id만 있었다 (칸 밖 id 없음 — framework 2.6의 사전 확인)', () => {
    expect(ctx.oldItemIds.length).toBeGreaterThan(0);
    expect(ctx.oldItemIds.every((id) => id.includes('-'))).toBe(true);
  });

  it('가방의 전리품 id가 모두 칸 id가 되고, 카탈로그는 변형 51개이며 FK가 온전하다', () => {
    const owned = ctx.sqlite.prepare('SELECT DISTINCT item_id FROM user_inventory').all() as { item_id: string }[];
    expect(owned.every((r) => (LOOT_SLOTS as readonly string[]).includes(r.item_id))).toBe(true);
    expect(owned.length).toBe(ctx.oldItemIds.length); // 옛 id와 칸은 1:1이라 합쳐지는 줄이 없다
    const catalog = (ctx.sqlite.prepare('SELECT id FROM inventory_items').all() as { id: string }[]).map((r) => r.id);
    expect(catalog.sort()).toEqual([...LOOT_IDS].sort());
    expect(ctx.sqlite.pragma('foreign_key_check')).toEqual([]);
  });

  it('채우기 결과: 프로필 칭호, 엔진 칭호가 붙은 기록, 옛 태그의 광장 카드를 옮겼다', () => {
    expect(ctx.backfilled.profiles).toBe(1);
    expect(ctx.backfilled.adventures).toBeGreaterThanOrEqual(5);
    expect(ctx.backfilled.feedPosts).toBe(5); // 내 카드 2 + 데모 카드 3
    const keys = JSON.parse(
      (ctx.sqlite.prepare('SELECT title_keys_json FROM profiles WHERE user_id = ?').get(before.userId) as Json)
        .title_keys_json,
    );
    // 노말 문구는 칸으로, 스타터 전용 '철벽의 수련자'는 문장 그대로 (화면이 바뀌지 않게)
    expect(keys).toEqual(['rest', '철벽의 수련자', 'rain-commute', 'friend']);
  });

  it('가방: 전리품마다 이름·개수·설명이 같고 재화도 같다 — 별은 그 칸의 첫 ★1', async () => {
    const after = await ctx.get('/inventory');
    expect(after.items.map((i: Json) => i.rarity)).toEqual(after.items.map(() => 1));
    expect(after.currency).toEqual(before.inventory.currency);
    expect(bag(after.items)).toEqual(bag(before.inventory.items));
    // 차례도 같다 — 가방 시트와 캐릭터 선반이 이 차례로 놓는다
    expect(after.items.map((i: Json) => i.name)).toEqual(before.inventory.items.map((i: Json) => i.name));
    expect(after.titles).toEqual(before.inventory.titles);
  });

  it('프로필·캐릭터: 칭호·직업·능력치·레벨이 같다', async () => {
    const me = await ctx.get('/me');
    expect(profileView(me.profile)).toEqual(profileView(before.me.profile));
    expect(me.profile.themeId).toBe('normal');

    const character = await ctx.get('/character');
    expect(profileView(character.profile)).toEqual(profileView(before.character.profile));
    expect(character.stats).toEqual(before.character.stats);
    expect(character.recentUnlocks).toEqual(before.character.recentUnlocks);
    expect(character.inventoryPreview.map(lootView)).toEqual(before.character.inventoryPreview.map(lootView));
  });

  it('일지·기록 결과: 지난 기록의 제목·서사·능력치·전리품·칭호가 같다', async () => {
    const list = await ctx.get('/adventures');
    expect(list.adventures.map(adventureView)).toEqual(before.adventures.adventures.map(adventureView));
    for (const detail of before.adventureDetails) {
      const after = await ctx.get(`/adventures/${detail.adventure.id}`);
      expect(adventureView(after.adventure)).toEqual(adventureView(detail.adventure));
      expect(after.adventure.themeId).toBe('normal');
    }
  });

  it('광장: 내 카드의 능력치·전리품 태그 글이 같고, 데모 카드의 능력치 밖 태그는 빠진다', async () => {
    const after = await ctx.get('/feed');
    const mine = (posts: Json[]) =>
      posts
        .filter((p) => p.isMine)
        .map((p) => ({
          adventureTitle: p.adventureTitle,
          summary: p.summary,
          statTags: p.statTags.map((t: Json) => ({ label: t.label, colorRole: t.colorRole })),
          lootTags: p.lootTags.map((t: Json) => ({ label: t.label, icon: t.icon })),
        }));
    expect(mine(after.posts)).toEqual(mine(before.feed.posts));

    const npc = after.posts.find((p: Json) => p.id === 'seed-post-1' || p.author.name === '민지');
    // '인내 +2'는 능력치가 아니라 맞출 수 없다 → 빠짐. '사교 +1'은 social로
    expect(npc.statTags.map((t: Json) => t.label)).toEqual(['사교 +1']);
    expect(npc.lootTags.map((t: Json) => t.label)).toEqual(['커피의 성배']);
  });

  it('옮기기 전에 저장하지 않은 기록도 저장되고, 칸으로 가방에 들어간다', async () => {
    const id = before.unsavedAdventureId as string;
    const pending = before.adventureDetails.find((d: Json) => d.adventure.id === id).adventure;
    const res = await ctx.post(`/adventures/${id}/save`);
    expect(res.status).toBe(200);
    const after = await ctx.get('/inventory');
    for (const item of pending.loot) {
      const old = before.inventory.items.find((i: Json) => i.name === item.name)?.quantity ?? 0;
      expect(after.items.find((i: Json) => i.name === item.name)?.quantity, item.name).toBe(old + item.quantity);
    }
    expect(after.titles[0]).toBe(pending.titleBadge);
  });

  it('여러 번 돌아도 안전하다 (다시 켜도 옮길 것 없음)', async () => {
    runMigrations(ctx.db);
    expect(backfillThemeKeys(ctx.db)).toEqual({ profiles: 0, adventures: 0, feedPosts: 0 });
    await ensureCatalog(ctx.db);
    const catalog = ctx.sqlite.prepare('SELECT COUNT(*) AS n FROM inventory_items').get() as { n: number };
    expect(catalog.n).toBe(LOOT_IDS.length);
  });
});
