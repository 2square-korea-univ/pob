import { beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { seedDemoFeed } from '../src/db/seed.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { STARTER_RECORD_TAG, computeHeroMood } from '../../packages/shared/src/index.js';

/**
 * API 통합 테스트 — 인메모리 SQLite + mock 프로바이더.
 * 라이브 LLM 호출 없음. ANTHROPIC_API_KEY 불필요.
 */

const RAW_SECRET_TEXT = '비 맞으면서 출근하고 회의 3개, 저녁엔 헬스장 갔어요';

function makeApp() {
  const { db } = createDb(':memory:');
  runMigrations(db);
  return { db, app: createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
  }) };
}

async function json(res: Response) {
  return res.json() as Promise<any>;
}

describe('하루던전 API', () => {
  let app: ReturnType<typeof makeApp>['app'];
  let tokenA: string;
  let tokenB: string;

  beforeAll(async () => {
    const made = makeApp();
    app = made.app;
    await ensureCatalog(made.db);
    await seedDemoFeed(made.db);

    const resA = await app.request('/auth/anonymous', {
      method: 'POST',
      body: JSON.stringify({ deviceName: 'test-device-A', ageBand: 'adult' }),
      headers: { 'Content-Type': 'application/json' },
    });
    tokenA = (await json(resA)).token;
    const resB = await app.request('/auth/anonymous', {
      method: 'POST',
      body: JSON.stringify({ ageBand: 'teen' }),
      headers: { 'Content-Type': 'application/json' },
    });
    tokenB = (await json(resB)).token;
  });

  const authed = (token: string, path: string, init: RequestInit = {}) =>
    app.request(path, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        ...(init.headers ?? {}),
      },
    });

  it('GET /health', async () => {
    const res = await app.request('/health');
    expect(res.status).toBe(200);
    expect(await json(res)).toMatchObject({ ok: true, service: 'haru-dungeon-api' });
  });

  it('POST /auth/anonymous는 body 없이도 201과 토큰을 반환한다', async () => {
    const res = await app.request('/auth/anonymous', { method: 'POST' });
    expect(res.status).toBe(201);
    const body = await json(res);
    expect(typeof body.token).toBe('string');
    expect(body.token.length).toBeGreaterThan(0);
  });

  it('익명 인증이 Lv 1 새 프로필을 만든다 — 빈 가방, 모은 칭호 없음, 튜토리얼 처음부터', async () => {
    const res = await authed(tokenA, '/me');
    expect(res.status).toBe(200);
    const body = await json(res);
    expect(body.profile.level).toBe(1);
    expect(body.profile.xp).toBe(0);
    expect(body.profile.stats).toHaveLength(7);
    expect(body.profile.inventory).toEqual([]);
    expect(body.profile.titleKeys).toEqual([]);
    expect(body.profile.tutorial).toEqual({ steps: {}, completedAt: null, unlockSeenAt: null });
  });

  it('스타터 팩 예시 기록에는 starter 태그가 붙어, 새 계정의 첫 모습은 푹 쉬는 중이다', async () => {
    const resNew = await app.request('/auth/anonymous', {
      method: 'POST',
      body: JSON.stringify({}),
      headers: { 'Content-Type': 'application/json' },
    });
    const token = (await json(resNew)).token;
    const { entries } = await json(await authed(token, '/entries'));
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.every((e: any) => e.activityTags.includes(STARTER_RECORD_TAG))).toBe(true);
    const records = entries.map((e: any) => ({
      id: e.id,
      date: e.date,
      rawText: e.rawText,
      tags: [...e.moodTags, ...e.activityTags],
    }));
    const today = entries[0].date;
    expect(computeHeroMood({ records, today })).toMatchObject({ mood: 'rest', rule: 'no-records' });
  });

  it('토큰 없이는 보호 엔드포인트에 접근할 수 없다', async () => {
    const res = await app.request('/me');
    expect(res.status).toBe(401);
    const body = await json(res);
    expect(body.error.code).toBe('unauthorized');
  });

  it('요청 검증 실패는 표준 에러 형태로 응답한다', async () => {
    const res = await authed(tokenA, '/entries', { method: 'POST', body: JSON.stringify({}) });
    expect(res.status).toBe(400);
    const body = await json(res);
    expect(body.error.code).toBe('validation_error');
    expect(body.error.details).toBeDefined();
  });

  it('원본 기록(rawText)은 소유자만 읽을 수 있다', async () => {
    const create = await authed(tokenA, '/entries', {
      method: 'POST',
      body: JSON.stringify({ rawText: RAW_SECRET_TEXT, date: '2026-07-05' }),
    });
    expect(create.status).toBe(201);
    const entryId = (await json(create)).entry.id;

    const own = await authed(tokenA, `/entries/${entryId}`);
    expect(own.status).toBe(200);

    // 타인은 404 — 존재 여부조차 숨긴다
    const other = await authed(tokenB, `/entries/${entryId}`);
    expect(other.status).toBe(404);
  });

  it('모험 생성이 mock으로 동작하고 대표 예시를 재현한다', async () => {
    const res = await authed(tokenA, '/adventures/generate', {
      method: 'POST',
      body: JSON.stringify({ rawText: RAW_SECRET_TEXT, moodTags: ['workout'], date: '2026-07-05' }),
    });
    expect(res.status).toBe(201);
    const body = await json(res);
    expect(body.generatedBy).toBe('mock');
    expect(body.adventure.title).toBe('비의 성채를 통과한 견습 기사');
    expect(body.adventure.titleBadge).toBe('비를 뚫고 출근한 자');
    expect(body.adventure.loot).toHaveLength(4); // 비·회의·운동·출근 ("저녁엔 헬스장"은 식사가 아니다)
  });

  it('민감정보가 있으면 부드러운 프라이버시 경고를 함께 준다', async () => {
    const res = await authed(tokenA, '/adventures/generate', {
      method: 'POST',
      body: JSON.stringify({ rawText: '연세대학교 앞에서 010-1234-5678로 전화했다', date: '2026-07-05' }),
    });
    const body = await json(res);
    expect(body.privacyWarnings.length).toBeGreaterThanOrEqual(2);
  });

  it('타인의 모험은 조회/저장할 수 없다', async () => {
    const gen = await authed(tokenA, '/adventures/generate', {
      method: 'POST',
      body: JSON.stringify({ rawText: '오늘은 청소했어요', date: '2026-07-05' }),
    });
    const adventureId = (await json(gen)).adventure.id;
    expect((await authed(tokenB, `/adventures/${adventureId}`)).status).toBe(404);
    expect((await authed(tokenB, `/adventures/${adventureId}/save`, { method: 'POST' })).status).toBe(404);
  });

  it('저장 시 보상이 1회만 적용된다', async () => {
    const before = await json(await authed(tokenA, '/me'));
    const gen = await json(
      await authed(tokenA, '/adventures/generate', {
        method: 'POST',
        body: JSON.stringify({ rawText: '친구랑 카페에서 수다 떨었어요', date: '2026-07-05' }),
      }),
    );
    const save1 = await json(
      await authed(tokenA, `/adventures/${gen.adventure.id}/save`, { method: 'POST' }),
    );
    expect(save1.profileDelta.xpGained).toBe(gen.adventure.xpGained);

    const save2 = await json(
      await authed(tokenA, `/adventures/${gen.adventure.id}/save`, { method: 'POST' }),
    );
    expect(save2.profileDelta).toBeNull(); // 중복 적용 방지

    const after = await json(await authed(tokenA, '/me'));
    expect(after.profile.stardust).toBe(before.profile.stardust + gen.adventure.currencyGained);
  });

  it('공유하면 피드에 sanitize된 포스트가 생기고 rawText는 절대 노출되지 않는다', async () => {
    const gen = await json(
      await authed(tokenA, '/adventures/generate', {
        method: 'POST',
        body: JSON.stringify({ rawText: RAW_SECRET_TEXT, moodTags: ['workout'], date: '2026-07-04' }),
      }),
    );
    const share = await authed(tokenA, `/adventures/${gen.adventure.id}/share`, { method: 'POST' });
    expect(share.status).toBe(200);
    const shared = await json(share);
    expect(shared.post.adventureTitle).toBe(gen.adventure.title);

    // 피드 전체 응답 어디에도 원본 기록이 없어야 한다 (다른 유저 시점)
    const feed = await authed(tokenB, '/feed');
    const feedText = JSON.stringify(await json(feed));
    expect(feedText).not.toContain(RAW_SECRET_TEXT);
    expect(feedText).not.toContain('헬스장');
    expect(feedText).toContain('비의 성채');
  });

  it('피드 리액션은 멱등 추가/삭제된다', async () => {
    const feed = await json(await authed(tokenB, '/feed'));
    const post = feed.posts.find((p: any) => p.id === 'post-minji-subway');
    const base = post.reactions.find((r: any) => r.type === 'blessing').count;

    const add = await json(
      await authed(tokenB, `/feed/${post.id}/reactions`, {
        method: 'POST',
        body: JSON.stringify({ type: 'blessing' }),
      }),
    );
    expect(add.post.reactions.find((r: any) => r.type === 'blessing').count).toBe(base + 1);

    // 같은 유저의 중복 리액션은 증가하지 않는다
    const addAgain = await json(
      await authed(tokenB, `/feed/${post.id}/reactions`, {
        method: 'POST',
        body: JSON.stringify({ type: 'blessing' }),
      }),
    );
    expect(addAgain.post.reactions.find((r: any) => r.type === 'blessing').count).toBe(base + 1);

    const del = await json(
      await authed(tokenB, `/feed/${post.id}/reactions/blessing`, { method: 'DELETE' }),
    );
    expect(del.post.reactions.find((r: any) => r.type === 'blessing').count).toBe(base);
  });

  it('동시 저장/공유 요청에도 보상은 1회, 피드 포스트도 1개만 생긴다', async () => {
    const gen = await json(
      await authed(tokenA, '/adventures/generate', {
        method: 'POST',
        body: JSON.stringify({ rawText: '야근하고 늦게 잤어요', date: '2026-07-03' }),
      }),
    );
    const id = gen.adventure.id;
    const before = await json(await authed(tokenA, '/me'));

    // 더블탭 시뮬레이션 — save 2개 + share 2개 동시 발사
    const responses = await Promise.all([
      authed(tokenA, `/adventures/${id}/save`, { method: 'POST' }),
      authed(tokenA, `/adventures/${id}/save`, { method: 'POST' }),
      authed(tokenA, `/adventures/${id}/share`, { method: 'POST' }),
      authed(tokenA, `/adventures/${id}/share`, { method: 'POST' }),
    ]);
    const results = await Promise.all(responses.map((r) => json(r)));
    const rewarded = results.filter((r: any) => r.profileDelta !== null);
    expect(rewarded).toHaveLength(1);

    const after = await json(await authed(tokenA, '/me'));
    expect(after.profile.stardust).toBe(before.profile.stardust + gen.adventure.currencyGained);

    // 피드에는 이 모험의 포스트가 정확히 1개
    const feed = await json(await authed(tokenB, '/feed'));
    const mine = feed.posts.filter((p: any) => p.adventureTitle === gen.adventure.title);
    expect(mine).toHaveLength(1);
  });

  it('캐릭터/인벤토리/월드 응답이 화면 계약을 만족한다', async () => {
    const character = await json(await authed(tokenA, '/character'));
    expect(character.recentUnlocks[0]).toHaveProperty('effect');
    expect(character.inventoryPreview.length).toBeLessThanOrEqual(4);
    expect(character.worldProgress.length).toBeGreaterThanOrEqual(4);

    const inventory = await json(await authed(tokenA, '/inventory'));
    expect(inventory.currency).toHaveProperty('stardust');
    const first = inventory.items[0];
    const detail = await json(await authed(tokenA, `/inventory/${first.id}`));
    expect(detail.item.flavorText).toBeTruthy();
  });
});
