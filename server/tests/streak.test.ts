import { describe, expect, it } from 'vitest';

import { streakDays } from '../../packages/shared/src/index.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';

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
    today: () => TODAY,
  });
  const auth = await app.request('/auth/anonymous', { method: 'POST' });
  const { token } = (await auth.json()) as { token: string };
  const call = async (path: string, body?: unknown): Promise<Json> => {
    const res = await app.request(path, {
      method: body === undefined ? 'GET' : 'POST',
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    });
    return res.json();
  };
  const write = async (rawText: string, date: string, save = true) => {
    const { adventure } = await call('/adventures/generate', { rawText, date });
    if (save) await call(`/adventures/${adventure.id}/save`, {});
    return adventure as Json;
  };
  const streak = async (): Promise<number> => (await call('/me')).profile.streakDays;
  return { write, streak };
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

  it('연속 기록이 늘어도 경험치는 그대로다 — 보너스는 켜지 않았다', async () => {
    const me = await setup();
    const first = await me.write('퇴근하고 한강 5km 뛰었다', '2026-12-05');
    for (const date of ['2026-12-06', '2026-12-07', '2026-12-08']) await me.write('퇴근하고 한강 5km 뛰었다', date);
    expect(await me.streak()).toBe(4);
    const later = await me.write('퇴근하고 한강 5km 뛰었다', TODAY);
    expect(later.xpGained).toBe(first.xpGained);
  });
});
