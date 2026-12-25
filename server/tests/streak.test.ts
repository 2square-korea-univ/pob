import { describe, expect, it } from 'vitest';

import { recordXpOf, streakBonusXp, streakDays } from '../../packages/shared/src/index.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { levelXpOf } from '../src/game/rewards.js';
import { ensureCatalog } from '../src/game/starter.js';
import type { AdventureGenerationProvider } from '../src/llm/provider.js';
import { FallbackProvider } from '../src/llm/index.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { OpenAiAdventureProvider, OpenAiResponsesClient } from '../src/llm/openai/index.js';
import { AGREED, agreeToAi } from './aiConsentHelper.js';

/**
 * 연속 기록 (docs/GAME_SYSTEM.md 3절) — 저장한 기록 날짜로 센다. 예시 기록은 빼고, 오늘 기록이 아직 없으면 어제까지로.
 * mock 프로바이더만 쓴다 (과금 없음).
 */

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const TODAY = '2026-12-09';

describe('streakDays', () => {
  it('오늘부터 거꾸로 이어진 날을 센다', () => {
    expect(streakDays([], TODAY)).toBe(0);
    expect(streakDays([TODAY], TODAY)).toBe(1);
    expect(streakDays([TODAY, TODAY, '2026-12-08', '2026-12-07'], TODAY)).toBe(3);
    expect(streakDays([TODAY, '2026-12-07'], TODAY)).toBe(1);
  });

  it('오늘 기록이 아직 없으면 어제까지 이어진 수 — 이틀 비면 0', () => {
    expect(streakDays(['2026-12-08', '2026-12-07'], TODAY)).toBe(2);
    expect(streakDays(['2026-12-07', '2026-12-06'], TODAY)).toBe(0);
  });

  it('달과 해가 바뀌어도 잇는다', () => {
    expect(streakDays(['2027-01-01', '2026-12-31', '2026-11-30', '2026-12-01'], '2027-01-01')).toBe(2);
    expect(streakDays(['2026-12-01', '2026-11-30'], '2026-12-01')).toBe(2);
  });
});

async function setup(provider: AdventureGenerationProvider = new MockAdventureProvider(), early = false) {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider,
    quiet: true,
    rateLimits: false,
    today: () => TODAY,
  });
  const auth = await app.request('/auth/anonymous', { method: 'POST' });
  const { token, user } = (await auth.json()) as { token: string; user: { id: string } };
  agreeToAi(db, user.id);
  const call = async (path: string, body?: unknown, method?: string): Promise<Json> => {
    const res = await app.request(path, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    });
    return res.json();
  };
  const write = async (rawText: string, date: string, save = true) => {
    const { adventure } = await call('/adventures/generate', { rawText, date, early, consent: AGREED });
    if (save) await call(`/adventures/${adventure.id}/save`, {});
    return adventure as Json;
  };
  const streak = async (): Promise<number> => (await call('/me')).profile.streakDays;
  /** 지금까지 오른 경험치 전부 — 지난 레벨들의 칸 + 지금 레벨 안의 경험치 */
  const totalXp = async (): Promise<number> => {
    const { profile } = await call('/me');
    let sum = profile.xp;
    for (let level = 1; level < profile.level; level += 1) sum += levelXpOf(level);
    return sum;
  };
  /** 저장한 내 기록 — 예시 기록(보상이 들어간 적 없다)은 뺀다 */
  const saved = async (): Promise<Json[]> => {
    const starters = new Set(
      ((await call('/entries')).entries as Json[]).filter((e) => e.activityTags.includes('starter')).map((e) => e.id),
    );
    return ((await call('/adventures')).adventures as Json[]).filter((a) => !starters.has(a.entryId));
  };
  const remove = (entryId: string) => call(`/entries/${entryId}`, undefined, 'DELETE');
  return { write, streak, totalXp, saved, remove };
}

describe('연속 기록 API', () => {
  it('새 계정은 0 — 예시 기록 3개는 세지 않는다', async () => {
    const me = await setup();
    expect(await me.streak()).toBe(0);
  });

  it('저장한 기록 날짜로 늘고, 저장하지 않은 기록은 세지 않는다', async () => {
    const me = await setup();
    await me.write('러닝 5km', '2026-12-07');
    await me.write('야근', '2026-12-08');
    expect(await me.streak()).toBe(2); // 오늘은 아직 — 어제까지
    await me.write('푹 잤다', TODAY, false);
    expect(await me.streak()).toBe(2);
    await me.write('산책', TODAY);
    expect(await me.streak()).toBe(3);
  });
});

/** 번역만 정해 둔 가짜 OpenAI — 경험치·별가루는 키워드 엔진 값이다 (과금 없음) */
function fakeOpenAiProvider(): AdventureGenerationProvider {
  const story = {
    structure: { want: '달리고 싶었다', effort: '힘껏 뛰었다', outcome: '끝까지 달렸다' },
    scene: '강가 길을 끝까지 달림',
    title: '강가 끝까지',
    narrative: ['강가 길을 따라 끝까지 달렸어요.', '숨이 차도 발은 멈추지 않았어요.'],
    subtitle: '끝까지 달린 날이에요.',
    titleSlot: 'workout',
    shareCardText: '강가 길을 끝까지 달렸어요.',
    loot: ['workout'],
    heroTheme: 'dawn',
  };
  const fetchImpl = (async () =>
    new Response(
      JSON.stringify({
        status: 'completed',
        model: 'gpt-6.2-sol-2026-11-20',
        output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(story) }] }],
        usage: { input_tokens: 10, output_tokens: 10 },
      }),
    )) as unknown as typeof fetch;
  const client = new OpenAiResponsesClient({ apiKey: 'sk-test', fetchImpl, log: () => {} });
  return new FallbackProvider(
    new OpenAiAdventureProvider({ client, model: 'gpt-6.2-sol', log: () => {} }),
    new MockAdventureProvider(),
  );
}

const RUN = '퇴근하고 한강 5km 뛰었다';

describe('연속 기록 경험치 보너스 (GAME_SYSTEM 3절)', () => {
  it('이어 쓴 날 하루마다 +2, 10일(+20)까지', () => {
    expect([0, 1, 2, 9, 10, 11, 30].map(streakBonusXp)).toEqual([0, 2, 4, 18, 20, 20, 20]);
    expect(streakBonusXp(-1)).toBe(0);
  });

  it('그 기록 날까지 저장한 기록으로 센다 — 처음 날은 0, 이틀 비면 다시 0', async () => {
    const me = await setup();
    const days = ['2026-12-01', '2026-12-02', '2026-12-03'];
    const runs: Json[] = [];
    for (const date of days) runs.push(await me.write(RUN, date));
    expect(runs.map((a) => a.streakBonusXp ?? 0)).toEqual([0, 2, 4]);
    expect(runs.map((a) => a.xpGained - runs[0].xpGained)).toEqual([0, 2, 4]);
    const afterGap = await me.write(RUN, '2026-12-05');
    expect(afterGap.streakBonusXp).toBeUndefined();
    expect(afterGap.xpGained).toBe(runs[0].xpGained);
    // 저장하지 않은 기록은 세지 않는다 — 이어 쓴 날로 치지 않는다
    await me.write(RUN, '2026-12-06', false);
    expect((await me.write(RUN, '2026-12-07')).streakBonusXp).toBeUndefined();
  });

  it('열흘 넘게 이어 써도 +20', async () => {
    const me = await setup();
    const last: Json[] = [];
    for (let d = 1; d <= 12; d += 1) last.push(await me.write('산책 20분', `2026-11-${String(d + 10).padStart(2, '0')}`));
    expect(last.map((a) => a.streakBonusXp ?? 0)).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 20]);
  });

  it('키워드 엔진과 OpenAI 번역 경로가 같은 경험치·보너스 (early 포함)', async () => {
    const keyword = await setup(new MockAdventureProvider(), true);
    const openai = await setup(fakeOpenAiProvider(), true);
    const openaiLate = await setup(fakeOpenAiProvider(), false);
    const pick = (a: Json) => ({ xp: a.xpGained, bonus: a.streakBonusXp ?? 0, stardust: a.currencyGained });
    for (const date of ['2026-12-06', '2026-12-07', '2026-12-08', TODAY]) {
      const [k, o, l] = [await keyword.write(RUN, date), await openai.write(RUN, date), await openaiLate.write(RUN, date)];
      expect(pick(o)).toEqual(pick(k));
      expect(pick(l)).toEqual(pick(k));
    }
    expect((await openai.saved()).map((a) => a.title)).toContain('강가 끝까지');
    expect(await openai.totalXp()).toBe(await keyword.totalXp());
  });

  it('경험치를 LLM이 정하는 프로바이더(claude·local)에는 서버가 같은 보너스를 더한다', async () => {
    const mock = new MockAdventureProvider();
    const llm: AdventureGenerationProvider = {
      name: 'local',
      recipients: [],
      generate: async (input) => ({ ...(await mock.generate(input)), xpGained: 100 }),
    };
    const me = await setup(llm);
    const xs = [await me.write(RUN, '2026-12-08'), await me.write(RUN, TODAY)];
    expect(xs.map((a) => [a.xpGained, a.streakBonusXp ?? 0])).toEqual([
      [100, 0],
      [102, 2],
    ]);
  });

  it('기록 결과·일지·캐릭터의 경험치 합(recordXpOf)이 프로필이 오른 만큼과 같다', async () => {
    const me = await setup();
    const start = await me.totalXp();
    for (const date of ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', TODAY]) await me.write(RUN, date);
    await me.write('저녁에 산책', TODAY);
    const list = await me.saved();
    expect(list.some((a) => (a.streakBonusXp ?? 0) > 0)).toBe(true);
    expect(await me.totalXp()).toBe(start + list.reduce((sum, a) => sum + recordXpOf(a), 0));
  });

  it('지우면 그 기록이 받은 보너스도 빠지고 연속 기록을 다시 센다 — 다른 기록의 보너스는 그대로', async () => {
    const me = await setup();
    const a = await me.write(RUN, '2026-12-07');
    const b = await me.write(RUN, '2026-12-08');
    const c = await me.write(RUN, TODAY);
    expect([a, b, c].map((x) => x.streakBonusXp ?? 0)).toEqual([0, 2, 4]);
    expect(await me.streak()).toBe(3);
    const before = await me.totalXp();
    const res = await me.remove(b.entryId);
    expect(res.revoked.xpLost).toBe(recordXpOf(b));
    expect(await me.totalXp()).toBe(before - recordXpOf(b));
    expect(await me.streak()).toBe(1);
    const left = await me.saved();
    expect(left.find((x) => x.id === c.id)?.streakBonusXp).toBe(4);
    // 다음 기록은 다시 센 연속 기록으로 (오늘 기록이 있으니 1일)
    expect((await me.write('저녁에 산책', TODAY)).streakBonusXp).toBe(2);
  });
});
