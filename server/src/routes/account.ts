import { and, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { Context, Hono, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';

import { type AuthProviderId, AUTH_PROVIDERS, type IdentityVerifier } from '../accounts/identity.js';
import type { KakaoExchange } from '../accounts/kakao.js';
import { readKakaoEvent } from '../accounts/kakaoEvents.js';
import { createNativeLogins, type NativeLogins } from '../accounts/nativeLogin.js';
import type { NonceIssuer } from '../accounts/nonce.js';
import { enterIdentity, isRecoverable, linkIdentity, linkedProviders, unlinkIdentity } from '../accounts/link.js';
import { currentUserId, type GuardianConsentCheck, issueToken, requireNickname } from '../auth.js';
import type { DB } from '../db/index.js';
import { friendships, users } from '../db/schema.js';
import { errorResponse, parseBody } from '../errors.js';
import {
  claimXpBoostFor,
  type FirstRewardError,
  openFirstRewardFor,
  wearCoatFor,
} from '../game/firstReward.js';
import { ageUnasked, canBeJoined } from '../middleware/ageGate.js';
import { acceptInvite, ensureInvite, type InviteError, type InviterCheck, listFriends, normalizeInviteCode, previewInvite } from '../social/invites.js';
import { AGE_BANDS, authorizeUrl, canSetAge, LOGIN_CALLBACK_PATH, type UserProfile, type WebLoginProvider } from '../../../packages/shared/src/index.js';

/**
 * 계정 지키기(로그인)·첫 레벨업 선물·친구 초대 (docs/API_SPEC.md). 보상(경험치·능력치·별가루·가방)은 이 길에서 바뀌지 않는다 —
 * 버프권은 그 뒤에 쓰는 기록의 경험치에만 붙는다.
 */

export interface AccountRouteDeps {
  db: DB;
  jwtSecret: string;
  identity: IdentityVerifier;
  /** 로그인 nonce (되풀이 막기, accounts/nonce.ts) */
  nonces: NonceIssuer;
  /** 네이티브 로그인의 기다리는 state와 표 (accounts/nativeLogin.ts). 시험이 시계와 상한을 바꿔 끼운다 */
  nativeLogins?: NativeLogins;
  /** 카카오 웹 로그인의 코드 → id_token. 없으면 POST /auth/kakao/token이 꺼진다 */
  kakaoExchange: KakaoExchange | null;
  /** 인증 미들웨어 (/auth/link·/invites·/friends에 건다) */
  auth: MiddlewareHandler;
  /** 레이트리밋 — 꺼져 있으면 null */
  limit: { link: MiddlewareHandler; native: MiddlewareHandler; invite: MiddlewareHandler; webhook: MiddlewareHandler } | null;
  loadProfile: (userId: string) => Promise<UserProfile | null>;
  /** 바뀐 약관이 시행됐는지 — 그 전에는 나이 구간·로그인 확인 시각·카카오 알림을 받지도 저장하지도 않고, 닉네임도 없다 */
  termsOn: () => boolean;
  /** 만 14세 미만의 보호자가 동의했는지 (auth.ts) */
  hasGuardianConsent?: GuardianConsentCheck;
  /** 운영 웹 주소 — 초대 링크 앞부분(없으면 앱이 자기 주소로)이자 네이티브 로그인이 돌아오는 곳 */
  publicWebUrl?: string;
  /** 네이티브 앱의 로그인을 켤지. publicWebUrl만으로는 켜지지 않는다 — 켜기 전에 볼 것은 docs/API_SPEC.md "남는 위험" */
  nativeLogin?: boolean;
  /** DELETE가 아닌 요청이 무엇인가 지웠을 때 — 카카오 연결 해제 (AppDeps.onDeleted) */
  onDeleted: () => void;
  /** 겨울 코트가 들어왔거나 입었을 때 (내 캐릭터의 코트 차림 그리기, avatar/routes.ts) */
  onCoat?: (userId: string) => void;
}

/** nonce는 개발용(dev) 말고는 꼭 있어야 한다 — 없으면 401 (verified) */
const tokenBody = z.object({
  provider: z.enum(AUTH_PROVIDERS),
  idToken: z.string().min(1).max(8192),
  nonce: z.string().max(200).optional(),
});

/** 네이티브 로그인의 표와 그 로그인을 시작한 앱의 secret */
const ticketBody = z.object({ ticket: z.string().min(1).max(200), secret: z.string().min(1).max(200) });
const deviceName = z.string().max(100).optional();

/** 웹 로그인이 돌아오는 주소 — https(개발은 localhost의 http)이고 길이 /auth/callback. 카카오가 등록된 주소와도 맞춰 본다 */
const callbackUri = z
  .string()
  .max(300)
  .url()
  .refine((value) => {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      return false;
    }
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    return (url.protocol === 'https:' || (local && url.protocol === 'http:')) && url.pathname === '/auth/callback' && !url.search && !url.hash;
  }, '돌아오는 주소가 올바르지 않아요.');

export function registerAccountRoutes(app: Hono<{ Variables: { userId: string } }>, deps: AccountRouteDeps) {
  const { db, identity, auth, limit, termsOn, nativeLogins = createNativeLogins(deps.jwtSecret) } = deps;
  const webUrl = deps.publicWebUrl?.replace(/\/$/, '');
  const bandOf = (userId: string) => db.select({ band: users.ageBand }).from(users).where(eq(users.id, userId)).get()?.band ?? null;
  /** 로그인을 확인한 때 (accounts/link.ts verifiedAt) */
  const seenAt = () => (termsOn() ? new Date().toISOString() : null);

  // ── 로그인 (계정 지키기) ──────────────────────────────────

  /** 켜진 로그인 단추 — 키가 없는 제공자는 나오지 않는다. 웹 로그인은 webClientIds로 제공자 화면을 연다 */
  app.get('/auth/providers', (c) =>
    c.json({ providers: identity.providers(), webClientIds: identity.webClientIds(), native: nativeProviders() }),
  );

  /** 네이티브 앱에서 되는 로그인 — 스위치를 켜야 하고, 웹 주소로 돌아와야 하고, 카카오는 코드를 바꿀 수 있어야 한다 */
  const nativeProviders = (): WebLoginProvider[] =>
    deps.nativeLogin && webUrl
      ? identity.providers().filter((p): p is WebLoginProvider => p !== 'dev' && (p !== 'kakao' || !!deps.kakaoExchange))
      : [];

  if (limit) {
    for (const path of ['/auth/link', '/auth/signin', '/auth/nonce', '/auth/kakao/token']) app.use(path, limit.link);
    for (const path of ['/auth/native/start', '/auth/native/finish']) app.use(path, limit.native);
    // 사람이 보는 길이라 짧은 글로 답한다
    app.use('/auth/native/go', async (c, next) => {
      const limited = await limit.native(c, next);
      return limited ? c.text('잠시 뒤에 앱에서 다시 눌러 주세요.', 429) : undefined;
    });
  }
  app.use('/auth/link', auth);

  /** 로그인 nonce — 제공자 로그인 요청에 싣고, 받은 id_token과 함께 /auth/link·/auth/signin에 낸다 (10분, 한 번) */
  app.post('/auth/nonce', (c) => c.json(deps.nonces.issue()));

  /**
   * 나이 구간 고르기·올리기. 내리기는 지원 문의 (packages/shared/src/age.ts). 같은 값이면 고른 때를 그대로 둔다.
   * 바뀐 약관이 시행되기 전에는 처음 고르기를 받지 않는다 — 없는 길처럼 404
   */
  app.put('/me/age', async (c) => {
    if (ageUnasked(bandOf(currentUserId(c)), termsOn())) return c.notFound();
    const parsed = await parseBody(c, z.object({ ageBand: z.enum(AGE_BANDS) }));
    if (!parsed.ok) return parsed.response;
    const userId = currentUserId(c);
    const { ageBand } = parsed.data;
    const result = db.transaction((tx) => {
      const row = tx.select().from(users).where(eq(users.id, userId)).get();
      if (!row || !canSetAge(row.ageBand, ageBand)) return null;
      if (row.ageBand === ageBand) return { ageBand, ageBandSetAt: row.ageBandSetAt };
      const ageBandSetAt = new Date().toISOString();
      tx.update(users).set({ ageBand, ageBandSetAt, updatedAt: ageBandSetAt }).where(eq(users.id, userId)).run();
      return { ageBand, ageBandSetAt };
    });
    return result ? c.json(result) : errorResponse(c, 403, 'age_downgrade', '나이 구간은 위로만 바꿔요. 낮추려면 문의해 주세요.');
  });

  /** 계정 지키기 카드를 지금 띄울지 — 친구가 생겼고 이은 로그인이 없을 때 계정마다 한 번만 true (다시 조르지 않는다) */
  app.post('/me/recovery-card', (c) => {
    const userId = currentUserId(c);
    if (!termsOn() || isRecoverable(db, userId)) return c.json({ show: false });
    // 로그인이 끊겼다는 알림이 먼저다 — 둘 다 로그인을 권하는 카드라 겹치지 않게
    const lost = db.select({ provider: users.loginLostProvider }).from(users).where(eq(users.id, userId)).get()?.provider;
    if (lost && identity.providers().some((p) => p === lost)) return c.json({ show: false });
    const friend = db.select({ since: friendships.createdAt }).from(friendships)
      .where(or(eq(friendships.userA, userId), eq(friendships.userB, userId))).get();
    if (!friend) return c.json({ show: false });
    const result = db.update(users).set({ recoveryCardSeenAt: new Date().toISOString() })
      .where(and(eq(users.id, userId), isNull(users.recoveryCardSeenAt))).run();
    return c.json({ show: result.changes === 1 });
  });

  const offResponse = (c: Context) => errorResponse(c, 404, 'provider_off', '지금은 쓸 수 없는 로그인이에요.');
  const invalidResponse = (c: Context) => errorResponse(c, 401, 'invalid_identity', '로그인을 확인하지 못했어요. 다시 해 주세요.');

  /** 카카오 웹 로그인 — 돌아온 인가 코드를 id_token으로 바꾼다 (accounts/kakao.ts) */
  app.post('/auth/kakao/token', async (c) => {
    const parsed = await parseBody(c, z.object({ code: z.string().min(1).max(2048), redirectUri: callbackUri }));
    if (!parsed.ok) return parsed.response;
    if (!deps.kakaoExchange || !identity.providers().includes('kakao')) return offResponse(c);
    const idToken = await deps.kakaoExchange(parsed.data.code, parsed.data.redirectUri);
    return idToken ? c.json({ idToken }) : invalidResponse(c);
  });

  /** 토큰을 확인하고 제공자 안의 사용자 id를 준다. 개발용이 아니면 nonce가 서버가 준 것이고 처음 쓰는 것이어야 한다 */
  const verified = async (c: Context, body: z.infer<typeof tokenBody>) => {
    const result = await identity.verify(body.provider, body.idToken);
    if (!result.ok) return result.reason === 'provider_off' ? offResponse(c) : invalidResponse(c);
    if (body.provider !== 'dev' && !(body.nonce && deps.nonces.consume(body.nonce, result.nonce))) return invalidResponse(c);
    return result.subject;
  };

  // ── 네이티브 앱의 로그인 (accounts/nativeLogin.ts) ──

  const nativeRedirectUri = `${webUrl}${LOGIN_CALLBACK_PATH}`;

  /** state가 가리키는 로그인 — 그 사이 꺼진 제공자면 없는 것과 같다 */
  const nativeLogin = (state: string) => {
    const login = nativeLogins.read(state);
    return login && nativeProviders().includes(login.provider) ? login : null;
  };

  /** 앱이 로그인을 시작한다 — state는 브라우저로, secret은 앱만 */
  app.post('/auth/native/start', async (c) => {
    const parsed = await parseBody(c, z.object({ provider: z.enum(AUTH_PROVIDERS) }));
    if (!parsed.ok) return parsed.response;
    const provider = nativeProviders().find((p) => p === parsed.data.provider);
    if (!provider) return offResponse(c);
    return c.json(nativeLogins.start(provider, deps.nonces.issue().nonce));
  });

  /** 앱이 연 브라우저를 제공자 로그인 화면으로 보낸다. 사람이 보는 길이라 끝난 로그인은 짧은 글로 답한다 */
  app.get('/auth/native/go', (c) => {
    c.header('Cache-Control', 'no-store');
    c.header('Referrer-Policy', 'no-referrer');
    const state = c.req.query('state') ?? '';
    const login = nativeLogin(state);
    const clientId = login && identity.webClientIds()[login.provider];
    if (!clientId) return c.text('로그인 시간이 지났어요. 앱으로 돌아가 다시 눌러 주세요.', 400);
    return c.redirect(
      authorizeUrl(login.provider, { clientId, redirectUri: nativeRedirectUri, nonce: login.nonce, state, askAgain: true }),
      302,
    );
  });

  /** 제공자에서 돌아온 웹 페이지가 마친다 — 앱에 넘길 표를 준다. 한 번만 (nonce) */
  app.post('/auth/native/finish', async (c) => {
    const parsed = await parseBody(
      c,
      z.object({ state: z.string().min(1).max(1024), idToken: z.string().max(8192).optional(), code: z.string().max(2048).optional() }),
    );
    if (!parsed.ok) return parsed.response;
    const { state, code } = parsed.data;
    const login = nativeLogin(state);
    if (!login) return invalidResponse(c);
    const idToken =
      login.provider === 'kakao' ? code && (await deps.kakaoExchange?.(code, nativeRedirectUri)) : parsed.data.idToken;
    if (!idToken) return invalidResponse(c);
    const subject = await verified(c, { provider: login.provider, idToken, nonce: login.nonce });
    if (typeof subject !== 'string') return subject;
    return c.json({ ticket: nativeLogins.issueTicket(login, subject) });
  });

  /** 잇기·들어가기에 낸 것(제공자 토큰, 또는 네이티브 앱의 표)이 가리키는 제공자 계정. 아니면 오류 응답 */
  const identified = async (
    c: Context,
    body: z.infer<typeof tokenBody> | z.infer<typeof ticketBody>,
  ): Promise<{ provider: AuthProviderId; subject: string } | Response> => {
    if ('ticket' in body) return nativeLogins.redeem(body.ticket, body.secret) ?? invalidResponse(c);
    const subject = await verified(c, body);
    return typeof subject === 'string' ? { provider: body.provider, subject } : subject;
  };

  /** 지금 계정에 제공자 계정을 잇는다. 이은 계정은 기기를 잃어도 그 로그인으로 되찾는다 */
  app.post('/auth/link', async (c) => {
    const parsed = await parseBody(c, z.union([ticketBody, tokenBody]));
    if (!parsed.ok) return parsed.response;
    const account = await identified(c, parsed.data);
    if (!('subject' in account)) return account;
    const userId = currentUserId(c);
    const result = linkIdentity(db, userId, account.provider, account.subject, seenAt());
    if (!result.ok) {
      return result.code === 'identity_taken'
        ? errorResponse(c, 409, 'identity_taken', '이미 다른 기록에 이어진 계정이에요.')
        : errorResponse(c, 409, 'provider_taken', '이미 같은 곳의 다른 계정을 이었어요.');
    }
    return c.json({ linked: linkedProviders(db, userId), already: result.already, profile: await deps.loadProfile(userId) });
  });

  /** 이은 계정으로 들어가기 (새 기기) — 그 계정의 새 토큰. 이은 적 없는 계정이면 404 */
  app.post('/auth/signin', async (c) => {
    const parsed = await parseBody(c, z.union([ticketBody.extend({ deviceName }), tokenBody.extend({ deviceName })]));
    if (!parsed.ok) return parsed.response;
    const account = await identified(c, parsed.data);
    if (!('subject' in account)) return account;
    const userId = enterIdentity(db, account.provider, account.subject, seenAt());
    if (!userId) return errorResponse(c, 404, 'not_linked', '이 계정으로 이어 둔 기록이 없어요.');
    const token = await issueToken(db, deps.jwtSecret, userId, parsed.data.deviceName);
    return c.json({ token, userId, profile: await deps.loadProfile(userId) });
  });

  if (limit) app.use('/auth/kakao/events', limit.webhook);

  /**
   * 카카오가 부르는 알림 — 사용자가 카카오에서 연결을 끊었다 (accounts/kakaoEvents.ts). 그 회원번호의 연결만 지운다.
   * 카카오 규격: 처리했으면 빈 202, 토큰이 틀리면 400 { err, description }. 그 밖의 답은 카카오가 다시 보낸다.
   * 공개 키를 못 받은 때는 429다 — 5xx면 바깥에서 엉터리 kid를 보내 운영 상태(ops)를 실패로 만들 수 있다.
   * 회원번호와 토큰은 로그에 남기지 않는다.
   */
  app.post(
    '/auth/kakao/events',
    bodyLimit({ maxSize: 16 * 1024, onError: (c) => c.json({ err: 'invalid_request', description: 'The token is too large.' }, 400) }),
    async (c) => {
      if (!termsOn()) return c.notFound();
      if (!identity.providers().includes('kakao')) return offResponse(c);
      const event = await readKakaoEvent(await c.req.text(), identity);
      if (!event.ok) {
        console.warn(`[kakao] 연결 알림 거절: ${event.reason}`);
        return event.reason === 'keys_unavailable'
          ? errorResponse(c, 429, 'keys_unavailable', '잠시 뒤 다시 보내 주세요.')
          : c.json({ err: event.reason, description: 'The security event token was not accepted.' }, 400);
      }
      if (event.unlinked) {
        const result = unlinkIdentity(db, 'kakao', event.unlinked.subject, event.unlinked.occurredAt);
        if (result === 'removed') deps.onDeleted();
        console.log(`[kakao] 연결 해제: ${result}`);
      }
      return c.body(null, 202);
    },
  );

  /** 로그인이 끊겼다는 알림을 닫았다 — 다시 띄우지 않는다. 방금 로그인을 권한 것이라 계정 지키기 카드도 본 것으로 친다 */
  app.post('/me/login-lost/seen', (c) => {
    db.update(users)
      .set({ loginLostProvider: null, recoveryCardSeenAt: sql`coalesce(${users.recoveryCardSeenAt}, ${new Date().toISOString()})` })
      .where(and(eq(users.id, currentUserId(c)), isNotNull(users.loginLostProvider)))
      .run();
    return c.json({ loginLost: null });
  });

  // ── 첫 레벨업 선물 (GAME_SYSTEM 24절) ─────────────────────

  const rewardError = (c: Context, error: FirstRewardError) => {
    switch (error) {
      case 'not_found':
        return errorResponse(c, 404, 'not_found', '모험가를 찾을 수 없어요.');
      case 'not_yet':
        return errorResponse(c, 409, 'not_yet', '첫 레벨업 뒤에 열려요.');
      case 'not_opened':
        return errorResponse(c, 409, 'not_opened', '선물을 먼저 열어 주세요.');
      case 'login_required':
        return errorResponse(c, 403, 'login_required', '로그인하면 받아요.');
    }
  };

  /** 선물 열기 — 주머니·코트가 들어오고, 버프권은 로그인 전이면 보관 */
  app.post('/me/first-reward/open', async (c) => {
    const userId = currentUserId(c);
    const result = openFirstRewardFor(db, userId);
    if (typeof result === 'string') return rewardError(c, result);
    deps.onCoat?.(userId);
    return c.json({ firstReward: result, profile: await deps.loadProfile(userId) });
  });

  /** 보관한 버프권 받기 — 로그인한 계정만 (아니면 403 login_required) */
  app.post('/me/first-reward/boost', async (c) => {
    const userId = currentUserId(c);
    const result = claimXpBoostFor(db, userId);
    if (typeof result === 'string') return rewardError(c, result);
    return c.json({ firstReward: result, profile: await deps.loadProfile(userId) });
  });

  /** 코트 입기·벗기 */
  app.put('/me/first-reward/coat', async (c) => {
    const parsed = await parseBody(c, z.object({ worn: z.boolean() }));
    if (!parsed.ok) return parsed.response;
    const userId = currentUserId(c);
    const result = wearCoatFor(db, userId, parsed.data.worn);
    if (typeof result === 'string') return rewardError(c, result);
    if (parsed.data.worn) deps.onCoat?.(userId);
    return c.json({ firstReward: result });
  });

  // ── 친구 초대 (링크·코드) ─────────────────────────────────

  for (const path of ['/invites', '/invites/*', '/friends']) app.use(path, auth, requireNickname(db, termsOn));
  if (limit) {
    app.get('/invites/:code', limit.invite);
    app.post('/invites/:code/accept', limit.invite);
  }

  const inviteError = (c: Context, error: InviteError) => {
    switch (error) {
      case 'not_found':
        return errorResponse(c, 404, 'not_found', '없는 코드예요.');
      case 'expired':
        return errorResponse(c, 410, 'invite_expired', '기한이 지난 초대예요.');
      case 'full':
        return errorResponse(c, 409, 'invite_full', '자리가 다 찬 초대예요.');
      case 'own_invite':
        return errorResponse(c, 409, 'own_invite', '내 초대 코드예요.');
    }
  };

  const joinable: InviterCheck = (inviterId, band) =>
    ageUnasked(band, termsOn()) || canBeJoined(band, !!deps.hasGuardianConsent?.(inviterId));

  const linkFor = (code: string) => (webUrl ? `${webUrl}/i/${code}` : null);

  /** 내 초대 링크·코드 — 쓸 수 있는 것이 있으면 그것을 준다 */
  app.post('/invites', (c) => {
    const invite = ensureInvite(db, currentUserId(c));
    return c.json({ ...invite, url: linkFor(invite.code) });
  });

  /** 초대 미리보기 — 초대한 사람 이름만 */
  app.get('/invites/:code', (c) => {
    const code = normalizeInviteCode(c.req.param('code'));
    if (!code) return inviteError(c, 'not_found');
    const result = previewInvite(db, currentUserId(c), code, joinable, termsOn());
    return typeof result === 'string' ? inviteError(c, result) : c.json(result);
  });

  /** 초대 받기 — 서로 친구 */
  app.post('/invites/:code/accept', (c) => {
    const code = normalizeInviteCode(c.req.param('code'));
    if (!code) return inviteError(c, 'not_found');
    const result = acceptInvite(db, currentUserId(c), code, joinable, termsOn());
    return typeof result === 'string' ? inviteError(c, result) : c.json(result);
  });

  /** 내 친구 이름 */
  app.get('/friends', (c) => c.json({ friends: listFriends(db, currentUserId(c), termsOn()) }));
}
