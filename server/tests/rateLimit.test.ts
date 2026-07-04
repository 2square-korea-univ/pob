import { beforeAll, describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';

/**
 * 레이트리밋 미들웨어 전용 테스트 — 아주 작은 상한을 줘서 3번째 요청이
 * 429/rate_limited로 막히는지 확인한다. 라이브 LLM 호출 없음 (mock 프로바이더).
 */

async function json(res: Response) {
  return res.json() as Promise<any>;
}

describe('레이트리밋', () => {
  let app: ReturnType<typeof createApp>;
  let token: string;

  beforeAll(async () => {
    const { db } = createDb(':memory:');
    runMigrations(db);
    await ensureCatalog(db);
    app = createApp({
      db,
      jwtSecret: 'test-secret-ratelimit',
      corsOrigin: '*',
      provider: new MockAdventureProvider(),
      quiet: true,
      rateLimits: {
        generate: { windowMs: 60_000, max: 2 },
      },
    });

    const res = await app.request('/auth/anonymous', {
      method: 'POST',
      body: JSON.stringify({}),
      headers: { 'Content-Type': 'application/json' },
    });
    token = (await json(res)).token;
  });

  const generate = () =>
    app.request('/adventures/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ rawText: '오늘은 산책했어요', date: '2026-07-05' }),
    });

  it('허용치를 넘으면 429/rate_limited로 응답한다', async () => {
    const first = await generate();
    expect(first.status).toBe(201);
    const second = await generate();
    expect(second.status).toBe(201);
    const third = await generate();
    expect(third.status).toBe(429);
    const body = await json(third);
    expect(body.error.code).toBe('rate_limited');
  });
});

describe('레이트리밋 — trustProxy(신뢰 프록시) 헤더 처리', () => {
  /**
   * Cloudflare Tunnel 등 뒤에서는 실제 요청이 전부 127.0.0.1(getConnInfo)로 보이므로,
   * trustProxy:true일 때 cf-connecting-ip 헤더별로 독립된 버킷이 만들어져야 한다.
   * trustProxy:false(기본)일 때는 헤더를 무시하고 기존처럼 getConnInfo 기반 IP를 써야 한다
   * (그렇지 않으면 프록시 없는 환경에서 헤더 스푸핑으로 rate limit이 우회된다).
   */

  async function buildApp(trustProxy: boolean) {
    const { db } = createDb(':memory:');
    runMigrations(db);
    await ensureCatalog(db);
    return createApp({
      db,
      jwtSecret: 'test-secret-ratelimit-proxy',
      corsOrigin: '*',
      provider: new MockAdventureProvider(),
      quiet: true,
      trustProxy,
      rateLimits: {
        auth: { windowMs: 60_000, max: 2 },
      },
    });
  }

  const authRequest = (app: ReturnType<typeof createApp>, cfConnectingIp: string) =>
    app.request('/auth/anonymous', {
      method: 'POST',
      body: JSON.stringify({}),
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': cfConnectingIp },
    });

  it('trustProxy:true면 cf-connecting-ip별로 독립된 버킷을 쓴다', async () => {
    const app = await buildApp(true);

    const first = await authRequest(app, '203.0.113.1');
    expect(first.status).toBe(201);
    const second = await authRequest(app, '203.0.113.1');
    expect(second.status).toBe(201);
    // 같은 IP의 3번째 요청은 막힌다
    const third = await authRequest(app, '203.0.113.1');
    expect(third.status).toBe(429);

    // 새 IP는 독립된 버킷이라 통과한다
    const fourth = await authRequest(app, '203.0.113.2');
    expect(fourth.status).toBe(201);
  });

  it('trustProxy:false(기본)면 cf-connecting-ip 헤더를 무시한다', async () => {
    // 주의: 레이트리밋 카운터는 bucket 이름('auth') 기준 전역 저장소를 공유한다
    // (server/src/middleware/rateLimit.ts의 stores). 이 앱의 getConnInfo 기반 키('ip:local')는
    // 다른 describe의 beforeAll에서 이미 몇 차례 소모됐을 수 있으므로, 남은 여유분과 무관하게
    // "서로 다른 cf-connecting-ip를 줘도 같은 버킷을 공유해 결국 함께 막힌다"는 사실만 확인한다.
    const app = await buildApp(false);

    const results: number[] = [];
    for (const ip of ['203.0.113.1', '203.0.113.2', '203.0.113.3', '203.0.113.4']) {
      const res = await authRequest(app, ip);
      results.push(res.status);
    }
    // 헤더가 서로 달라도 무시되어 같은 버킷을 공유하므로, 최소 한 번은 429가 나와야 한다
    // (max:2로 설정했으므로 4번째 요청까지 가면 반드시 소진된다).
    expect(results).toContain(429);
  });
});
