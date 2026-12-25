import { eq } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import { sign, verify } from 'hono/jwt';
import { JwtTokenExpired } from 'hono/utils/jwt/types';
import crypto from 'node:crypto';

import type { AgeBand } from '../../packages/shared/src/age.js';
import { NICKNAME_FALLBACK } from '../../packages/shared/src/nickname.js';
import type { DB } from './db/index.js';
import { sessions, users } from './db/schema.js';
import { errorResponse } from './errors.js';
import type { Tx } from './game/rewards.js';
import { AGE_DENIAL_MESSAGE, ageDenial } from './middleware/ageGate.js';

/**
 * MVP 인증: 기기 익명 계정 + JWT.
 *
 * 보안 원칙:
 * - userId는 절대 클라이언트 body에서 받지 않는다. 검증된 JWT의 sub에서만 온다.
 * - 토큰 해시를 sessions에 저장하고 요청마다 맞춰 본다 — 갱신으로 자리를 넘긴 토큰·거둔 토큰을 받지 않으려고.
 *
 * AuthProvider 인터페이스로 추상화해 두어 미래에 Apple/Kakao OAuth를
 * 새 프로바이더로 추가할 수 있다 (docs/API_SPEC.md의 Future Auth 참고).
 */

const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 30; // 30일
/**
 * 갱신으로 자리를 넘긴 토큰도 이만큼은 API에 받는다 — 갱신과 겹쳐 이미 날아간 요청이 401로 떨어지지 않게.
 * 그 뒤로는 새 토큰만 받는다 (옛 토큰이 새어 나가도 오래 쓰이지 않게).
 */
export const ROTATION_GRACE_MS = 60_000;

export interface AuthProvider {
  readonly kind: string;
  /** 인증을 수행하고 userId를 반환한다 (없으면 계정 생성). */
  authenticate(db: DB, input: { deviceName?: string; ageBand?: Exclude<AgeBand, 'under14'> }): Promise<{ userId: string; isNew: boolean }>;
}

/** 익명 프로바이더 — 호출할 때마다 새 익명 계정을 만든다 (토큰이 곧 계정 열쇠). */
export class AnonymousAuthProvider implements AuthProvider {
  readonly kind = 'anonymous';

  /** nickname은 새 계정의 임시 닉네임 칸 (social/nicknames.ts). 닉네임이 켜지기 전에는 비운다 */
  constructor(private readonly nickname: (tx: Tx) => Partial<typeof users.$inferInsert> = () => ({})) {}

  async authenticate(db: DB, input: { deviceName?: string; ageBand?: Exclude<AgeBand, 'under14'> }) {
    const now = new Date().toISOString();
    const userId = crypto.randomUUID();
    // 켜졌는지 보고, 비어 있는 임시 닉네임을 찾아 넣기까지 한 번에
    db.transaction(
      (tx) =>
        tx
          .insert(users)
          .values({
            id: userId,
            displayName: NICKNAME_FALLBACK,
            ...this.nickname(tx),
            avatarKey: '🧑‍🎓',
            authProvider: this.kind,
            ageBand: input.ageBand,
            ageBandSetAt: input.ageBand ? now : null,
            createdAt: now,
            updatedAt: now,
          })
          .run(),
      { behavior: 'immediate' },
    );
    void input;
    return { userId, isNew: true };
  }
}

// FutureOAuthProvider(Apple/Kakao)는 AuthProvider 구현체로 추가한다.
// 문서: docs/API_SPEC.md의 "인증 확장 계획" 섹션.

function sha256(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

/** 새 세션의 토큰을 서명한다. 세션 줄은 부르는 쪽이 넣는다 (갱신은 확인과 넣기를 한 트랜잭션에서 한다) */
async function signSession(jwtSecret: string, userId: string) {
  const now = Math.floor(Date.now() / 1000);
  const sessionId = crypto.randomUUID();
  const token = await sign({ sub: userId, sid: sessionId, iat: now, exp: now + TOKEN_TTL_SECONDS }, jwtSecret);
  return { sessionId, token, expiresAt: new Date((now + TOKEN_TTL_SECONDS) * 1000).toISOString() };
}

export async function issueToken(
  db: DB,
  jwtSecret: string,
  userId: string,
  deviceName?: string,
): Promise<string> {
  const { sessionId, token, expiresAt } = await signSession(jwtSecret, userId);
  await db.insert(sessions).values({
    id: sessionId,
    userId,
    tokenHash: sha256(token),
    deviceName: deviceName ?? null,
    createdAt: new Date().toISOString(),
    expiresAt,
  });
  return token;
}

type TokenClaims = { sub: string; sid: string };

/**
 * 서명을 확인하고 sub·sid를 꺼낸다. 끝난 때(exp)는 allowExpired면 보지 않는다 — 갱신만 끝난 토큰을 받는다.
 * 받은 때(iat)는 보지 않는다: 서버 시계가 뒤로 가면(시계 맞추기 등) 방금 준 토큰이 "아직 받지 않은 토큰"이 되어
 * API도 갱신도 거절하고, 앱은 그 계정을 잃는다. 우리가 준 토큰인지는 서명과 세션 줄의 해시가 본다.
 * 서명이 틀리거나 모양이 다르면 null, 끝났으면 'expired'.
 */
async function readToken(token: string, jwtSecret: string, allowExpired: boolean): Promise<TokenClaims | 'expired' | null> {
  let payload: { sub?: unknown; sid?: unknown };
  try {
    payload = (await verify(token, jwtSecret, { alg: 'HS256', exp: !allowExpired, iat: false })) as typeof payload;
  } catch (error) {
    return error instanceof JwtTokenExpired ? 'expired' : null;
  }
  if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') return null;
  return { sub: payload.sub, sid: payload.sid };
}

type SessionRow = typeof sessions.$inferSelect;

/** 이 토큰이 그 세션에 준 바로 그 토큰이고 거두지 않았는지 */
function isIssuedSession(session: SessionRow | undefined, claims: TokenClaims, token: string): session is SessionRow {
  return !!session && session.userId === claims.sub && session.tokenHash === sha256(token) && !session.revokedAt;
}

/** 본문에 실려 온 토큰의 계정 — 지금 쓰는 토큰만. 끝났거나 자리를 넘겼거나 거둔 토큰이면 null */
export async function tokenOwner(db: DB, jwtSecret: string, token: string): Promise<string | null> {
  const claims = await readToken(token, jwtSecret, false);
  if (!claims || claims === 'expired') return null;
  const session = db.select().from(sessions).where(eq(sessions.id, claims.sid)).get();
  return isIssuedSession(session, claims, token) && !session.replacedBy ? claims.sub : null;
}

export type RefreshResult =
  | { ok: true; token: string; userId: string }
  | { ok: false; code: 'invalid_token' | 'token_replaced'; message: string };

/**
 * 같은 계정으로 새 토큰을 준다 (POST /auth/refresh). 익명 계정은 토큰이 곧 열쇠라서, 끝난 토큰도 그 세션에 준
 * 마지막 토큰이면 받는다 — 한 달 넘게 앱을 열지 않았어도 기록이 그대로 남게.
 *
 * 안전: 서명 + 세션 줄의 토큰 해시가 맞아야 하고, 갱신하면 옛 세션은 다음 세션에 자리를 넘긴다(rotatedAt·replacedBy).
 * 자리를 넘긴 토큰은 다시 갱신하지 못한다 — 새어 나간 옛 토큰으로 계정을 가져가지 못하게. 단 다음 토큰이 아직
 * 한 번도 쓰이지 않았으면(갱신 응답이 앱에 닿지 못하고 끊겼거나, 받아 적기 전에 앱이 꺼졌다) 그 토큰을 거두고 다시 준다.
 * 다음 토큰이 이미 쓰였으면 token_replaced — 그 토큰을 가진 기기가 계정을 이어 가고 있다.
 *
 * 끝난 토큰에 기한을 두지 않는다(1년 뒤에도 같은 계정) — 계정 연결이 생길 때까지의 결정과 까닭은 docs/API_SPEC.md
 * "끝난 토큰의 기한". 새어 나간 옛 토큰은 기한이 아니라 서명·세션 해시·자리 넘기기가 막는다.
 */
export async function refreshSession(db: DB, jwtSecret: string, token: string): Promise<RefreshResult> {
  const claims = await readToken(token, jwtSecret, true);
  if (!claims || claims === 'expired') return refused('invalid_token');
  // 서명은 비동기라 먼저 해 두고, 확인과 넘기기는 한 트랜잭션에서 한다 — 같은 토큰으로 겹친 갱신이 둘 다 넘기지 않게
  const next = await signSession(jwtSecret, claims.sub);
  const now = new Date().toISOString();
  return db.transaction((tx): RefreshResult => {
    const session = tx.select().from(sessions).where(eq(sessions.id, claims.sid)).get();
    if (!isIssuedSession(session, claims, token)) return refused('invalid_token');
    if (!tx.select({ id: users.id }).from(users).where(eq(users.id, claims.sub)).get()) return refused('invalid_token');
    if (session.replacedBy) {
      const successor = tx.select().from(sessions).where(eq(sessions.id, session.replacedBy)).get();
      if (successor?.usedAt) return refused('token_replaced');
      if (successor) tx.update(sessions).set({ revokedAt: now }).where(eq(sessions.id, successor.id)).run();
    }
    tx.insert(sessions)
      .values({
        id: next.sessionId,
        userId: claims.sub,
        tokenHash: sha256(next.token),
        deviceName: session.deviceName,
        createdAt: now,
        expiresAt: next.expiresAt,
      })
      .run();
    tx.update(sessions)
      .set({ usedAt: session.usedAt ?? now, rotatedAt: session.rotatedAt ?? now, replacedBy: next.sessionId })
      .where(eq(sessions.id, session.id))
      .run();
    return { ok: true, token: next.token, userId: claims.sub };
  });
}

function refused(code: 'invalid_token' | 'token_replaced'): RefreshResult {
  return {
    ok: false,
    code,
    message: code === 'token_replaced' ? '다른 기기가 이 계정을 이어 쓰고 있어요.' : '세션이 올바르지 않아요.',
  };
}

export interface AuthContext {
  userId: string;
}

/** 보호자가 동의한 만 14세 미만 계정인지. 동의 절차가 생기기 전까지는 아무도 아니다 */
export type GuardianConsentCheck = (userId: string) => boolean;

export interface AgeRules {
  /** 나이 구간을 묻는 때인지 (바뀐 약관이 시행됐는지) */
  asksAge?: () => boolean;
  hasGuardianConsent?: GuardianConsentCheck;
}

/**
 * Bearer 토큰 검증 미들웨어.
 * 성공 시 c.set('userId', ...) — 이후 모든 소유권 검사는 이 값 기준. 나이 구간으로 막는 길도 여기서 본다 (middleware/ageGate.ts).
 */
export function requireUser(
  db: DB,
  jwtSecret: string,
  { asksAge = () => true, hasGuardianConsent = () => false }: AgeRules = {},
): MiddlewareHandler {
  return async (c, next) => {
    const header = c.req.header('Authorization');
    if (!header?.startsWith('Bearer ')) {
      return errorResponse(c, 401, 'unauthorized', '로그인이 필요해요.');
    }
    const token = header.slice('Bearer '.length);
    const claims = await readToken(token, jwtSecret, false);
    if (claims === 'expired') {
      // 앱은 이 응답을 받으면 POST /auth/refresh로 같은 계정의 새 토큰을 받아 다시 보낸다
      return errorResponse(c, 401, 'token_expired', '세션이 끝났어요. 다시 접속해 주세요.');
    }
    if (!claims) {
      return errorResponse(c, 401, 'invalid_token', '세션이 올바르지 않아요.');
    }
    const session = await db.select().from(sessions).where(eq(sessions.id, claims.sid)).get();
    if (!isIssuedSession(session, claims, token)) {
      return errorResponse(c, 401, 'invalid_token', '세션이 올바르지 않아요.');
    }
    if (session.rotatedAt && Date.now() - Date.parse(session.rotatedAt) > ROTATION_GRACE_MS) {
      return errorResponse(c, 401, 'token_rotated', '새 토큰으로 다시 접속해 주세요.');
    }
    const user = await db.select({ id: users.id, ageBand: users.ageBand }).from(users).where(eq(users.id, claims.sub)).get();
    if (!user) {
      return errorResponse(c, 401, 'invalid_token', '계정을 찾을 수 없어요.');
    }
    if (!session.usedAt) {
      await db.update(sessions).set({ usedAt: new Date().toISOString() }).where(eq(sessions.id, session.id));
    }
    const denial = ageDenial({
      method: c.req.method,
      path: c.req.path,
      band: user.ageBand,
      asking: asksAge(),
      consented: hasGuardianConsent(claims.sub),
    });
    if (denial) return errorResponse(c, 403, denial, AGE_DENIAL_MESSAGE[denial]);
    c.set('userId', claims.sub);
    await next();
  };
}

/** 라우트 핸들러에서 검증된 userId를 꺼낸다. */
export function currentUserId(c: Context): string {
  return c.get('userId') as string;
}

/** 친구·초대·파티 앞에 건다(requireUser 다음) — 닉네임이 켜졌는데 고르기 전이면 409 nickname_required. 기록은 막지 않는다 */
export function requireNickname(db: DB, on: () => boolean): MiddlewareHandler {
  return async (c, next) => {
    if (on()) {
      const user = db.select({ pick: users.nicknamePick, key: users.nicknameKey }).from(users).where(eq(users.id, currentUserId(c))).get();
      if (!user?.key || user.pick) return errorResponse(c, 409, 'nickname_required', '먼저 닉네임을 골라 주세요');
    }
    await next();
  };
}
