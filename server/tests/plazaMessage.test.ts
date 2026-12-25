import { describe, expect, it } from 'vitest';

import { THEME_TEXTS, type ThemeText } from '../../packages/shared/src/index.js';
import { NetworkError } from '../../src/api/http.js';
import { ApiError } from '../../src/api/session.js';
import { isTooFast, plazaErrorMessage } from '../../src/components/plaza/plazaMessage.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';

/**
 * 광장 분당 제한 안내 (2026-12-10 오너 결정) — 광장에서 너무 빨리 누르면 기록 쓰기의 "모험이 너무 빨라요!" 대신
 * 테마의 광장 말(ThemeText.plaza.tooFast). 말투는 퀘스트처럼 세계 안의 짧은 말이다.
 */

const packs = Object.entries(THEME_TEXTS) as [string, ThemeText][];
const normal = THEME_TEXTS.normal!;

/** 풀어쓰는 안내 말투 — quests.test.ts의 CHATTY와 같다 */
const CHATTY = /있어요|해 봐요|봐요|바뀌어요|끝나요|돼요|예요|이에요|에요|주세요|세요|해요/;

describe('광장 말: 테마 글', () => {
  it.each(packs)('%s: 짧고(20자 이하), 풀어쓰기와 "모험"이 없다', (_id, theme) => {
    const line = theme.plaza.tooFast;
    expect(line.trim()).not.toBe('');
    expect(line.length, line).toBeLessThanOrEqual(20);
    expect(line, line).not.toMatch(CHATTY);
    expect(line, line).not.toMatch(/모험/);
  });

  it('테마마다 고를 수 있다 (셋이 같은 말이 아니다)', () => {
    expect(new Set(packs.map(([, t]) => t.plaza.tooFast)).size).toBe(packs.length);
  });
});

describe('광장 말: 앱이 고르는 안내', () => {
  const tooFast = new ApiError('rate_limited', '모험이 너무 빨라요! 잠시 숨을 고르고 다시 시도해 주세요 🌙', 429);

  it('분당 제한이면 지금 테마의 광장 말', () => {
    expect(isTooFast(tooFast)).toBe(true);
    for (const [, theme] of packs) expect(plazaErrorMessage(tooFast, '올리지 못했어요.', theme)).toBe(theme.plaza.tooFast);
  });

  it('다른 실패는 전과 같다 — 서버 안내(4xx), 연결 안내, 그 밖은 기본 말', () => {
    const bad = new ApiError('validation_error', '제목을 적어 주세요.', 400);
    expect(isTooFast(bad)).toBe(false);
    expect(plazaErrorMessage(bad, '올리지 못했어요.', normal)).toBe('제목을 적어 주세요.');
    expect(plazaErrorMessage(new NetworkError('offline'), '올리지 못했어요.', normal)).toBe(new NetworkError('offline').message);
    expect(plazaErrorMessage(new ApiError('server_error', 'boom', 500), '올리지 못했어요.', normal)).toBe('올리지 못했어요.');
    expect(plazaErrorMessage(new Error('x'), '올리지 못했어요.', normal)).toBe('올리지 못했어요.');
  });
});

describe('광장 말: 서버 429', () => {
  async function setup() {
    const { db } = createDb(':memory:');
    runMigrations(db);
    await ensureCatalog(db);
    const app = createApp({
      db,
      jwtSecret: 'test-secret-plaza-limit',
      corsOrigin: '*',
      provider: new MockAdventureProvider(),
      quiet: true,
      rateLimits: { generate: { windowMs: 60_000, max: 1 } },
    });
    const res = await app.request('/auth/anonymous', { method: 'POST', body: JSON.stringify({ ageBand: 'teen' }), headers: { 'Content-Type': 'application/json' } });
    const token = ((await res.json()) as any).token as string;
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
    return { app, headers };
  }

  it('광장 연락하기를 분당 30번 넘게 누르면 광장 말, 기록 쓰기는 전과 같은 말', async () => {
    const { app, headers } = await setup();
    let last: Response | null = null;
    for (let i = 0; i < 31; i++) last = await app.request('/plaza/posts/no-such-post/contact', { method: 'POST', headers });
    expect(last!.status).toBe(429);
    const body = (await last!.json()) as any;
    expect(body.error).toEqual({ code: 'rate_limited', message: normal.plaza.tooFast });

    const generate = () =>
      app.request('/adventures/generate', { method: 'POST', headers, body: JSON.stringify({ rawText: '산책했다', date: '2026-12-01' }) });
    expect((await generate()).status).toBe(201);
    const blocked = (await (await generate()).json()) as any;
    expect(blocked.error.code).toBe('rate_limited');
    expect(blocked.error.message).toMatch(/^모험이 너무 빨라요!/);
  });
});
