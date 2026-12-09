import { getConnInfo } from '@hono/node-server/conninfo';
import type { Context, MiddlewareHandler } from 'hono';

import { errorResponse } from '../errors.js';

/**
 * 인메모리 고정 윈도우(fixed-window) 레이트 리미터.
 * - 외부 의존성 없음 (Redis 등 불필요) — 단일 프로세스 셀프호스팅 전제.
 * - 서버 재시작 시 카운터는 초기화된다 (허용 가능한 트레이드오프).
 */

export interface RateLimitRule {
  windowMs: number;
  max: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

const MAX_MAP_SIZE_BEFORE_SWEEP = 1000;

/** bucket 이름별로 별도의 카운터 맵을 둔다 (auth/generate/reaction/comment 등). */
const stores = new Map<string, Map<string, Bucket>>();

function getStore(bucket: string): Map<string, Bucket> {
  let store = stores.get(bucket);
  if (!store) {
    store = new Map();
    stores.set(bucket, store);
  }
  return store;
}

/** 만료된 항목을 지연 정리한다 — 별도 타이머 없이 접근 시점에만 청소한다. */
function sweepExpired(store: Map<string, Bucket>, now: number) {
  if (store.size <= MAX_MAP_SIZE_BEFORE_SWEEP) return;
  for (const [key, bucket] of store) {
    if (bucket.resetAt <= now) store.delete(key);
  }
}

/**
 * 요청 IP를 최대한 안전하게 뽑아낸다. app.request()로 도는 테스트 환경에서는 'local'로 폴백.
 *
 * trustProxy=true일 때만 프록시가 심어주는 헤더(cf-connecting-ip, x-forwarded-for)를 신뢰한다.
 * TRUST_PROXY는 리버스 프록시(Cloudflare Tunnel 등) 뒤에서만 켤 것 — 포트가 직접 노출된
 * 환경에서 켜면 클라이언트가 헤더를 위조해 rate limit을 우회할 수 있다.
 */
function resolveClientIp(c: Context, trustProxy: boolean): string {
  if (trustProxy) {
    const cfIp = c.req.header('cf-connecting-ip');
    if (cfIp) return cfIp.trim();

    const forwardedFor = c.req.header('x-forwarded-for');
    if (forwardedFor) {
      const first = forwardedFor.split(',')[0]?.trim();
      if (first) return first;
    }
  }

  try {
    const info = getConnInfo(c);
    return info.remote.address ?? 'local';
  } catch {
    return 'local';
  }
}

/** userId가 있으면 그 값으로, 없으면 클라이언트 IP로 키를 만든다. */
export function keyByUserOrIp(trustProxy: boolean): (c: Context) => string {
  return (c) => {
    const userId = c.get('userId') as string | undefined;
    if (userId) return `user:${userId}`;
    return `ip:${resolveClientIp(c, trustProxy)}`;
  };
}

export function keyByIp(trustProxy: boolean): (c: Context) => string {
  return (c) => `ip:${resolveClientIp(c, trustProxy)}`;
}

/** 기록 쓰기·로그인 같은 기본 안내. 광장은 광장 말을 따로 넘긴다 (plaza/routes.ts) */
export const RATE_LIMITED_MESSAGE = '모험이 너무 빨라요! 잠시 숨을 고르고 다시 시도해 주세요 🌙';

/**
 * 고정 윈도우 레이트 리밋 미들웨어 팩토리.
 * bucket은 규칙별 독립된 카운터 저장소를 구분하기 위한 이름표다 (예: 'auth', 'generate').
 * message는 429 응답의 안내 — 앱은 광장 요청이면 테마의 광장 말로 바꿔 보인다 (code는 늘 rate_limited).
 */
export function rateLimit(
  bucket: string,
  rule: RateLimitRule,
  keyFn: (c: Context) => string,
  message: string = RATE_LIMITED_MESSAGE,
): MiddlewareHandler {
  const store = getStore(bucket);
  return async (c, next) => {
    const now = Date.now();
    sweepExpired(store, now);

    const key = keyFn(c);
    let entry = store.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + rule.windowMs };
      store.set(key, entry);
    }
    entry.count += 1;

    if (entry.count > rule.max) {
      return errorResponse(c, 429, 'rate_limited', message);
    }

    await next();
  };
}
