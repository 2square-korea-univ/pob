import { Hono, type MiddlewareHandler } from 'hono';
import crypto from 'node:crypto';

import { errorResponse } from '../errors.js';
import type { Operations } from './operations.js';

/** 운영자 토큰 문 — 토큰이 없는 서버면 경로가 없는 것처럼 404, 틀리면 401 */
export function requireAdmin(adminToken: string | undefined): MiddlewareHandler {
  return async (c, next) => {
    if (!adminToken) return errorResponse(c, 404, 'not_found', '요청한 경로를 찾을 수 없어요.');
    const given = Buffer.from(c.req.header('Authorization')?.replace(/^Bearer /, '') ?? '');
    const wanted = Buffer.from(adminToken);
    if (given.length !== wanted.length || !crypto.timingSafeEqual(given, wanted)) {
      return errorResponse(c, 401, 'unauthorized', '운영자 토큰이 필요해요.');
    }
    await next();
  };
}

/**
 * GET /status — 공개. 손볼 것이 있는지만 (있으면 503). 무엇인지는 말하지 않는다.
 * GET /admin/status — 운영자 토큰. 자세한 상태. 터널을 거친 요청은 web.ts가 404로 막는다. 읽을 수 있게 늘 200이다.
 * 살아 있는지만 보는 GET /health는 따로다: 배포의 상태 확인이 쓰므로 비용 상한 같은 일로 실패하면 안 된다.
 */
export function createOpsRoutes(ops: Operations, adminToken: string | undefined) {
  const app = new Hono();
  app.get('/status', (c) => {
    const { ok, checkedAt } = ops.check();
    c.header('Cache-Control', 'no-store');
    return c.json({ ok, checkedAt }, ok ? 200 : 503);
  });
  app.get('/admin/status', requireAdmin(adminToken), (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json(ops.detail());
  });
  return app;
}
