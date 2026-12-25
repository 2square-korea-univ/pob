import crypto from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  classNameFor,
  getThemeText,
  NORMAL_THEME,
  THEME_TEXTS,
  type ThemeId,
  type ThemeText,
  titleText,
  TUTORIAL_STEPS,
} from '../../packages/shared/src/index.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { themeEntitlements } from '../src/db/schema.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { lootSlotsOf } from './helpers/loot.js';

/**
 * 옷장 — PUT /me/theme과 테마 왕복. 바꾸면 이름·그림만 바뀌고 숫자는 그대로, 지난 기록·광장 카드는 쓴 때 테마.
 * 상태창·하루강호 묶음이 아직 등록되지 않은 판이면 노말을 이름만 바꾼 시험용 테마를 그 자리에 잠깐 넣는다.
 */

function standIn(id: ThemeId): ThemeText {
  const rename = <K extends string, V>(record: Record<K, V>, f: (value: V) => V) =>
    Object.fromEntries(Object.entries(record).map(([k, v]) => [k, f(v as V)])) as Record<K, V>;
  return {
    ...NORMAL_THEME,
    id,
    name: `시험 ${id}`,
    stats: rename(NORMAL_THEME.stats, (s) => `${s}*`),
    loot: rename(NORMAL_THEME.loot, (l) => ({ ...l, name: `${id} ${l.name}`.slice(0, 11) })),
    titles: rename(NORMAL_THEME.titles, (t) => `${id} ${t}`.slice(0, 12)),
    words: { ...NORMAL_THEME.words, className: [{ fromLevel: 1, name: `${id} 직업` }] },
  };
}

const registry = THEME_TEXTS as Partial<Record<ThemeId, ThemeText>>;
const OTHERS = ['hunter', 'murim'] as const;
for (const id of OTHERS) registry[id] ??= standIn(id);

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

function setup() {
  const { db } = createDb(':memory:');
  runMigrations(db);
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
  });
  return { db, app };
}

describe('옷장 (PUT /me/theme)', () => {
  let ctx: ReturnType<typeof setup>;
  let token: string;
  let userId: string;

  const call = async (path: string, init: RequestInit = {}): Promise<{ status: number; body: Json }> => {
    const res = await ctx.app.request(path, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
    });
    return { status: res.status, body: await res.json() };
  };
  const putTheme = (themeId: string) => call('/me/theme', { method: 'PUT', body: JSON.stringify({ themeId }) });
  const me = async () => (await call('/me')).body.profile;
  const record = async (rawText: string, how: 'save' | 'share' = 'save') => {
    const gen = await call('/adventures/generate', {
      method: 'POST',
      body: JSON.stringify({ rawText, date: '2026-12-07' }),
    });
    expect(gen.status).toBe(201);
    await call(`/adventures/${gen.body.adventure.id}/${how}`, { method: 'POST' });
    return gen.body.adventure;
  };
  /** 테마를 바꿔도 같아야 하는 것: 숫자와 칸 */
  const numbers = (p: Json) => ({
    level: p.level,
    xp: p.xp,
    nextLevelXp: p.nextLevelXp,
    streakDays: p.streakDays,
    stardust: p.stardust,
    memoryStones: p.memoryStones,
    stats: p.stats.map((s: Json) => [s.key, s.value]),
    bag: p.inventory.map((i: Json) => [i.id, i.quantity]),
    titleKeys: p.titleKeys,
  });
  /** 그 테마 이름으로 그려졌는지 */
  const expectNamedIn = (p: Json, themeId: ThemeId) => {
    const theme = getThemeText(themeId);
    expect(p.themeId).toBe(themeId);
    expect(p.className).toBe(classNameFor(theme, p.level));
    for (const item of p.inventory) expect(item.name).toBe(theme.loot[item.id as keyof ThemeText['loot']].name);
    for (const stat of p.stats) expect(stat.label).toBe(theme.stats[stat.key as keyof ThemeText['stats']]);
    expect(p.titles).toEqual(p.titleKeys.map((k: string) => titleText(k, theme)));
  };
  const grantTutorialThemes = () =>
    ctx.db
      .insert(themeEntitlements)
      .values(
        OTHERS.map((themeId) => ({
          id: crypto.randomUUID(),
          userId,
          themeId,
          source: 'tutorial',
          createdAt: new Date().toISOString(),
        })),
      )
      .run();

  beforeAll(async () => {
    ctx = setup();
    await ensureCatalog(ctx.db);
    const res = await ctx.app.request('/auth/anonymous', { method: 'POST', body: JSON.stringify({ ageBand: 'adult' }) });
    const body = (await res.json()) as { token: string; user: { id: string } };
    token = body.token;
    userId = body.user.id;
  });

  it('시험 테마의 이름은 노말과 다르다 (그래야 왕복이 이름이 바뀌는 걸 본다)', () => {
    for (const id of OTHERS) expect(getThemeText(id).loot.rain.name).not.toBe(NORMAL_THEME.loot.rain.name);
  });

  it('새 계정은 노말만 가졌고, 잠긴 테마는 403, 없는 테마는 404', async () => {
    expect((await me()).ownedThemeIds).toEqual(['normal']);
    const locked = await putTheme('hunter');
    expect(locked.status).toBe(403);
    expect(locked.body.error.code).toBe('theme_locked');
    expect(locked.body.error.message).toBe('튜토리얼을 마치면 열려요.');
    expect((await putTheme('cozy')).status).toBe(404);
    expect((await putTheme('')).status).toBe(404);
    expect((await me()).themeId).toBe('normal');
    expect((await putTheme('normal')).status).toBe(200);
  });

  it('권리 표에 들어오면 고를 수 있다 (튜토리얼을 마칠 때 서버가 넣는다)', async () => {
    grantTutorialThemes();
    expect((await me()).ownedThemeIds).toEqual(['normal', 'hunter', 'murim']);
  });

  it('노말 → 상태창 → 하루강호 → 노말: 숫자·칸은 그대로, 이름은 지금 테마, 기록은 쓴 때 테마', async () => {
    const normalAdventure = await record('비 맞으면서 출근하고 회의 3개, 저녁엔 헬스장 갔어요');
    await record('친구랑 저녁 먹고 카페 갔어요', 'share');
    const before = await me();
    expectNamedIn(before, 'normal');
    expect(before.inventory.length).toBeGreaterThan(0);

    const toHunter = await putTheme('hunter');
    expect(toHunter.status).toBe(200);
    expect(numbers(toHunter.body.profile)).toEqual(numbers(before));
    expectNamedIn(toHunter.body.profile, 'hunter');

    // 상태창으로 쓴 기록은 상태창 이름, 노말로 쓴 기록은 노말 이름 그대로
    const hunterAdventure = await record('야근하고 편의점 들렀다가 집에 옴');
    expect(hunterAdventure.themeId).toBe('hunter');
    const hunterText = getThemeText('hunter');
    for (const loot of hunterAdventure.loot) expect(loot.name).toBe(hunterText.loot[loot.id as keyof ThemeText['loot']].name);
    const afterHunterRecord = await me();

    const toMurim = await putTheme('murim');
    expect(toMurim.status).toBe(200);
    expect(numbers(toMurim.body.profile)).toEqual(numbers(afterHunterRecord));
    expectNamedIn(toMurim.body.profile, 'murim');

    const list = (await call('/adventures')).body.adventures as Json[];
    const byId = new Map(list.map((a) => [a.id, a]));
    expect(byId.get(normalAdventure.id).themeId).toBe('normal');
    for (const loot of byId.get(normalAdventure.id).loot) {
      expect(loot.name).toBe(NORMAL_THEME.loot[loot.id as keyof ThemeText['loot']].name);
    }
    expect(byId.get(hunterAdventure.id).themeId).toBe('hunter');
    expect(byId.get(hunterAdventure.id).loot).toEqual(hunterAdventure.loot);

    // 광장 카드도 올린 때 테마 그대로
    const mine = ((await call('/feed')).body.posts as Json[]).filter((p) => p.isMine);
    expect(mine.length).toBeGreaterThan(0);
    for (const post of mine) {
      expect(post.themeId).toBe('normal');
      for (const tag of post.lootTags) expect(tag.label).toBe(NORMAL_THEME.loot[tag.slot as keyof ThemeText['loot']].name);
    }

    const back = await putTheme('normal');
    expect(numbers(back.body.profile)).toEqual(numbers(afterHunterRecord));
    expectNamedIn(back.body.profile, 'normal');
    // 언제든 다시 바꿀 수 있다
    expect((await putTheme('hunter')).status).toBe(200);
    expect((await putTheme('hunter')).status).toBe(200);
    expect((await me()).themeId).toBe('hunter');
  });

  it('같은 기록은 어느 테마로 써도 보상(경험치·별가루·능력치·전리품 칸·칭호 칸)이 같다', async () => {
    const rawText = '아침에 한강 5km 뛰고 점심엔 김밥 먹음';
    const rewards = [];
    for (const themeId of ['normal', ...OTHERS] as const) {
      await putTheme(themeId);
      const gen = await call('/adventures/generate', { method: 'POST', body: JSON.stringify({ rawText, date: '2026-12-06' }) });
      const a = gen.body.adventure;
      expect(a.themeId).toBe(themeId);
      rewards.push({
        xp: a.xpGained,
        currency: a.currencyGained,
        stats: a.statDeltas.map((d: Json) => [d.key, d.delta]),
        // 같은 날 셋째 기록까지라 변형은 저마다 굴러 나온다 — 칸이 같으면 된다
        loot: lootSlotsOf(a.loot),
        titleSlot: a.titleSlot,
      });
    }
    expect(rewards[1]).toEqual(rewards[0]);
    expect(rewards[2]).toEqual(rewards[0]);
  });

  it('튜토리얼 여섯 단계를 끝내면(POST /me/tutorial) 상태창·하루강호를 고를 수 있다', async () => {
    const res = await ctx.app.request('/auth/anonymous', { method: 'POST' });
    const fresh = (await res.json()) as { token: string };
    const as = (path: string, init: RequestInit) =>
      ctx.app.request(path, {
        ...init,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fresh.token}` },
      });
    const wear = () => as('/me/theme', { method: 'PUT', body: JSON.stringify({ themeId: 'hunter' }) });

    for (const step of TUTORIAL_STEPS.slice(0, -1)) {
      await as('/me/tutorial', { method: 'POST', body: JSON.stringify({ step }) });
    }
    expect((await wear()).status).toBe(403); // 다섯 단계로는 아직
    await as('/me/tutorial', { method: 'POST', body: JSON.stringify({ step: TUTORIAL_STEPS.at(-1) }) });
    const worn = await wear();
    expect(worn.status).toBe(200);
    const profile = ((await worn.json()) as { profile: { themeId: string; ownedThemeIds: string[] } }).profile;
    expect(profile.themeId).toBe('hunter');
    expect(profile.ownedThemeIds).toEqual(['normal', 'hunter', 'murim']);
  });

  it('다른 계정의 권리 표는 내 옷장을 열지 않는다', async () => {
    const res = await ctx.app.request('/auth/anonymous', { method: 'POST' });
    const other = (await res.json()) as { token: string; profile: { ownedThemeIds: string[] } };
    const put = await ctx.app.request('/me/theme', {
      method: 'PUT',
      body: JSON.stringify({ themeId: 'murim' }),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${other.token}` },
    });
    expect(put.status).toBe(403);
    expect(other.profile.ownedThemeIds).toEqual(['normal']);
  });
});
