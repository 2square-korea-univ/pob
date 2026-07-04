import { eq } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import { sign, verify } from 'hono/jwt';
import crypto from 'node:crypto';

import type { DB } from './db/index.js';
import { sessions, users } from './db/schema.js';
import { errorResponse } from './errors.js';

/**
 * MVP 인증: 기기 익명 계정 + JWT.
 *
 * 보안 원칙:
 * - userId는 절대 클라이언트 body에서 받지 않는다. 검증된 JWT의 sub에서만 온다.
 * - 토큰 해시를 sessions에 저장해 향후 무효화(revocation)가 가능하게 한다.
 *
 * AuthProvider 인터페이스로 추상화해 두어 미래에 Apple/Kakao OAuth를
 * 새 프로바이더로 추가할 수 있다 (docs/API_SPEC.md의 Future Auth 참고).
 */

const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30; // 30일

export interface AuthProvider {
  readonly kind: string;
  /** 인증을 수행하고 userId를 반환한다 (없으면 계정 생성). */
  authenticate(db: DB, input: { deviceName?: string }): Promise<{ userId: string; isNew: boolean }>;
}

/** 익명 프로바이더 — 호출할 때마다 새 익명 계정을 만든다 (토큰이 곧 계정 열쇠). */
export class AnonymousAuthProvider implements AuthProvider {
  readonly kind = 'anonymous';

  async authenticate(db: DB, input: { deviceName?: string }) {
    const now = new Date().toISOString();
    const userId = crypto.randomUUID();
    await db.insert(users).values({
      id: userId,
      displayName: '모험가',
      avatarKey: '🧑‍🎓',
      authProvider: this.kind,
      createdAt: now,
      updatedAt: now,
    });
    void input;
    return { userId, isNew: true };
  }
}

// FutureOAuthProvider(Apple/Kakao)는 AuthProvider 구현체로 추가한다.
// 문서: docs/API_SPEC.md의 "인증 확장 계획" 섹션.

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

export async function issueToken(
  db: DB,
  jwtSecret: string,
  userId: string,
  deviceName?: string,
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const sessionId = crypto.randomUUID();
  const token = await sign(
    { sub: userId, sid: sessionId, iat: now, exp: now + TOKEN_TTL_SECONDS },
    jwtSecret,
  );
  await db.insert(sessions).values({
    id: sessionId,
    userId,
    tokenHash: sha256(token),
    deviceName: deviceName ?? null,
    createdAt: new Date().toISOString(),
    expiresAt: new Date((now + TOKEN_TTL_SECONDS) * 1000).toISOString(),
  });
  return token;
}

export interface AuthContext {
  userId: string;
}

/**
 * Bearer 토큰 검증 미들웨어.
 * 성공 시 c.set('userId', ...) — 이후 모든 소유권 검사는 이 값 기준.
 */
export function requireUser(db: DB, jwtSecret: string): MiddlewareHandler {
  return async (c, next) => {
    const header = c.req.header('Authorization');
    if (!header?.startsWith('Bearer ')) {
      return errorResponse(c, 401, 'unauthorized', '로그인이 필요해요.');
    }
    const token = header.slice('Bearer '.length);
    let payload: { sub?: unknown; sid?: unknown };
    try {
      payload = (await verify(token, jwtSecret, 'HS256')) as { sub?: unknown; sid?: unknown };
    } catch {
      return errorResponse(c, 401, 'invalid_token', '세션이 만료되었어요. 다시 접속해 주세요.');
    }
    if (typeof payload.sub !== 'string') {
      return errorResponse(c, 401, 'invalid_token', '세션이 올바르지 않아요.');
    }
    const user = await db.select().from(users).where(eq(users.id, payload.sub)).get();
    if (!user) {
      return errorResponse(c, 401, 'invalid_token', '계정을 찾을 수 없어요.');
    }
    c.set('userId', payload.sub);
    await next();
  };
}

/** 라우트 핸들러에서 검증된 userId를 꺼낸다. */
export function currentUserId(c: Context): string {
  return c.get('userId') as string;
}
