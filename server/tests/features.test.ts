import { sql } from 'drizzle-orm';
import { expect, it } from 'vitest';
import { readFeatures } from '../../packages/shared/src/features.js';
import { NEW_TERMS_DAY } from '../../packages/shared/src/newTerms.js';
import { FEATURE_POLL_MS, FEATURES_LOADING, settleFeatures } from '../../src/state/featureFlags.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { friendships } from '../src/db/schema.js';
import { featuresFromEnv } from '../src/features.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';

const newTerms = { day: NEW_TERMS_DAY, inForce: false };
const deps = { clock: () => 0,  db: createDb(':memory:').db, provider: new MockAdventureProvider(), jwtSecret: 'feature-test', corsOrigin: '*', quiet: true };

it('기본은 모두 닫고 초대 링크와 기능별 API는 같은 오류를 돌려준다', async () => {
  const app = createApp(deps);
  const res = await app.request('/features');
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(await res.json()).toEqual({ social: false, party: false, guardian: false, newTerms });
  for (const path of ['/invites', '/invites/code', '/invites/code/accept', '/friends', '/social', '/party', '/parties/1', '/guardian']) {
    const response = await app.request(path, { method: path.endsWith('accept') || path === '/invites' ? 'POST' : 'GET' });
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ error: { code: 'feature_disabled' } });
  }
});

it('앱은 명시적인 true만 받고 파티만 열어도 친구와 보호자는 닫힌다', async () => {
  const app = createApp({ ...deps, features: { party: true } });
  expect(await (await app.request('/features')).json()).toEqual({ social: false, party: true, guardian: false, newTerms });
  expect(readFeatures({ social: 'true', party: true, guardian: 1 })).toEqual({ social: false, party: true, guardian: false });
  expect(readFeatures(null)).toEqual({ social: false, party: false, guardian: false });
});

it('환경변수는 on만 켠다 — 다른 말은 끈 채로 알린다', () => {
  const warnings: string[] = [];
  const read = (value?: string) => featuresFromEnv({ FEATURE_SOCIAL: value }, (m) => warnings.push(m)).social;
  expect([undefined, '', 'off', 'on', ' ON '].map(read)).toEqual([false, false, false, true, true]);
  expect(warnings).toEqual([]);
  expect(['true', '1', 'yes'].map(read)).toEqual([false, false, false]);
  expect(warnings).toHaveLength(3);
  expect(warnings.join()).not.toContain('yes');
});

it('앱: 첫 답을 한 번 놓치면 더 물어보고, 그래도 못 받으면 닫힌 채 못 닿은 것으로 본다', () => {
  const missed = settleFeatures(FEATURES_LOADING, null, 0);
  expect(missed).toMatchObject({ status: 'loading', features: { social: false } });
  expect(settleFeatures(missed, { social: true }, FEATURE_POLL_MS.loading)).toMatchObject({ status: 'known', features: { social: true } });
  const again = settleFeatures(missed, null, FEATURE_POLL_MS.loading);
  expect(settleFeatures(again, null, 3 * FEATURE_POLL_MS.loading)).toMatchObject({ status: 'unreachable', features: { social: false } });
});

it('앱: 열어 둔 화면은 확인을 잠깐 놓쳐도 닫히지 않고, 1분을 못 받거나 서버가 끄면 닫힌다', () => {
  const on = settleFeatures(FEATURES_LOADING, { social: true }, 0);
  expect(on).toMatchObject({ status: 'known', features: { social: true, party: false } });
  const missed = settleFeatures(settleFeatures(on, null, 1_000), null, 4_000); // 다른 앱에 다녀오며 두 번 내리
  expect(missed).toMatchObject({ status: 'known', features: { social: true } });
  expect(settleFeatures(missed, null, 1_000 + FEATURE_POLL_MS.known)).toMatchObject({ status: 'unreachable', features: { social: false } });
  const back = settleFeatures(missed, { social: true }, 30_000);
  expect(settleFeatures(back, null, 90_000).features.social, '받으면 다시 센다').toBe(true);
  expect(settleFeatures(on, { social: false }, 5_000)).toMatchObject({ status: 'known', features: { social: false } });
});

it('열린 친구·파티 길은 라우트가 없어도 로그인부터 묻는다', async () => {
  const app = createApp({ ...deps, features: { social: true, party: true, guardian: true } });
  for (const path of ['/friends', '/friends/abc', '/social/x', '/party', '/party/x', '/parties/x']) {
    expect((await app.request(path)).status, path).toBe(401);
  }
});

it('켰다 끄고 다시 켜도 친구는 그대로고, 끈 동안 기록·일지·계획·캐릭터는 된다', async () => {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const at = (social: boolean) => {
    const app = createApp({ ...deps, db, rateLimits: false, features: { social } });
    return async (method: string, path: string, token?: string, body?: unknown) => {
      const res = await app.request(path, {
        method,
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: res.status, json: (await res.json()) as Record<string, unknown> };
    };
  };
  const on = at(true);
  const signUp = async () => (await on('POST', '/auth/anonymous', undefined, { ageBand: 'adult' })).json as { token: string; user: { id: string } };
  const [a, b] = [await signUp(), await signUp()];
  const [low, high] = [a.user.id, b.user.id].sort();
  db.insert(friendships).values({ userA: low, userB: high, source: 'invite', createdAt: new Date().toISOString() }).run();
  const friends = async () => (await on('GET', '/friends', a.token)).json.friends as unknown[];
  const rows = () => JSON.stringify(db.all(sql`select * from friendships`));
  const before = rows();
  expect(await friends()).toHaveLength(1);

  const off = at(false);
  expect(await off('GET', '/friends', a.token)).toMatchObject({ status: 404, json: { error: { code: 'feature_disabled' } } });
  const made = await off('POST', '/adventures/generate', a.token, { rawText: '저녁에 한강 5km 뛰었다' });
  expect(made.status).toBe(201);
  const { id } = made.json.adventure as { id: string };
  expect((await off('POST', `/adventures/${id}/save`, a.token)).status).toBe(200);
  for (const path of ['/adventures', '/entries', '/me/plans?from=2026-12-01&to=2026-12-31', '/character', '/me', '/feed']) {
    expect((await off('GET', path, a.token)).status, path).toBe(200);
  }
  expect(rows()).toBe(before);
  expect(await friends()).toHaveLength(1);
});
