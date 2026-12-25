import type { Context, Hono, MiddlewareHandler } from 'hono';
import { z } from 'zod';

import { type AuthProviderId, AUTH_PROVIDERS, type IdentityVerifier } from '../accounts/identity.js';
import type { KakaoExchange } from '../accounts/kakao.js';
import type { NonceIssuer } from '../accounts/nonce.js';
import { identityOwner, linkIdentity, linkedProviders } from '../accounts/link.js';
import { currentUserId, issueToken, requireNickname, tokenOwner } from '../auth.js';
import type { DB } from '../db/index.js';
import { errorResponse, parseBody } from '../errors.js';
import {
  claimXpBoostFor,
  type FirstRewardError,
  openFirstRewardFor,
  wearCoatFor,
} from '../game/firstReward.js';
import { acceptInvite, ensureInvite, type InviteError, listFriends, normalizeInviteCode, previewInvite } from '../social/invites.js';
import { passNickname } from '../social/nicknames.js';
import type { UserProfile } from '../../../packages/shared/src/index.js';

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
  /** 카카오 웹 로그인의 코드 → id_token. 없으면 POST /auth/kakao/token이 꺼진다 */
  kakaoExchange: KakaoExchange | null;
  /** 인증 미들웨어 (/auth/link·/invites·/friends에 건다) */
  auth: MiddlewareHandler;
  /** 레이트리밋 — 꺼져 있으면 null */
  limit: { link: MiddlewareHandler; invite: MiddlewareHandler } | null;
  loadProfile: (userId: string) => Promise<UserProfile | null>;
  clock: () => number;
  /** 초대 링크 앞부분 (운영 웹 주소). 없으면 앱이 자기 주소로 만든다 */
  publicWebUrl?: string;
  /** 겨울 코트가 들어왔거나 입었을 때 (내 캐릭터의 코트 차림 그리기, avatar/routes.ts) */
  onCoat?: (userId: string) => void;
}

/** nonce는 개발용(dev) 말고는 꼭 있어야 한다 — 없으면 401 (verified) */
const tokenBody = z.object({
  provider: z.enum(AUTH_PROVIDERS),
  idToken: z.string().min(1).max(8192),
  nonce: z.string().max(200).optional(),
});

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
  const { db, identity, auth, limit } = deps;

  // ── 로그인 (계정 지키기) ──────────────────────────────────

  /** 켜진 로그인 단추 — 키가 없는 제공자는 나오지 않는다. 웹 로그인은 webClientIds로 제공자 화면을 연다 */
  app.get('/auth/providers', (c) => c.json({ providers: identity.providers(), webClientIds: identity.webClientIds() }));

  if (limit) {
    for (const path of ['/auth/link', '/auth/signin', '/auth/nonce', '/auth/kakao/token']) app.use(path, limit.link);
  }
  app.use('/auth/link', auth);

  /** 로그인 nonce — 제공자 로그인 요청에 싣고, 받은 id_token과 함께 /auth/link·/auth/signin에 낸다 (10분, 한 번) */
  app.post('/auth/nonce', (c) => c.json(deps.nonces.issue()));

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

  /** 지금 계정에 제공자 계정을 잇는다. 이은 계정은 기기를 잃어도 그 로그인으로 되찾는다 */
  app.post('/auth/link', async (c) => {
    const parsed = await parseBody(c, tokenBody);
    if (!parsed.ok) return parsed.response;
    const subject = await verified(c, parsed.data);
    if (typeof subject !== 'string') return subject;
    const userId = currentUserId(c);
    const result = linkIdentity(db, userId, parsed.data.provider, subject);
    if (!result.ok) {
      return result.code === 'identity_taken'
        ? errorResponse(c, 409, 'identity_taken', '이미 다른 기록에 이어진 계정이에요.')
        : errorResponse(c, 409, 'provider_taken', '이미 같은 곳의 다른 계정을 이었어요.');
    }
    return c.json({ linked: linkedProviders(db, userId), already: result.already, profile: await deps.loadProfile(userId) });
  });

  /**
   * 이은 계정으로 들어가기 (새 기기) — 그 계정의 새 토큰. 이은 적 없는 계정이면 404.
   * leaving은 이 기기가 지금까지 쓴 계정의 토큰 — 빈 익명 계정이면 고른 닉네임을 놓고 간다. 받을 수 없는 토큰이면 그냥 들어간다
   */
  app.post('/auth/signin', async (c) => {
    const parsed = await parseBody(c, tokenBody.extend({ deviceName: z.string().max(100).optional(), leaving: z.string().max(2048).optional() }));
    if (!parsed.ok) return parsed.response;
    const subject = await verified(c, parsed.data);
    if (typeof subject !== 'string') return subject;
    const userId = identityOwner(db, parsed.data.provider, subject);
    if (!userId) return errorResponse(c, 404, 'not_linked', '이 계정으로 이어 둔 기록이 없어요.');
    const token = await issueToken(db, deps.jwtSecret, userId, parsed.data.deviceName);
    const leavingId = parsed.data.leaving && (await tokenOwner(db, deps.jwtSecret, parsed.data.leaving));
    if (leavingId) passNickname(db, leavingId, userId, deps.clock(), deps.jwtSecret);
    return c.json({ token, userId, profile: await deps.loadProfile(userId) });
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

  for (const path of ['/invites', '/invites/*', '/friends']) app.use(path, auth, requireNickname(db));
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

  const linkFor = (code: string) => (deps.publicWebUrl ? `${deps.publicWebUrl.replace(/\/$/, '')}/i/${code}` : null);

  /** 내 초대 링크·코드 — 쓸 수 있는 것이 있으면 그것을 준다 */
  app.post('/invites', (c) => {
    const invite = ensureInvite(db, currentUserId(c));
    return c.json({ ...invite, url: linkFor(invite.code) });
  });

  /** 초대 미리보기 — 초대한 사람 이름만 */
  app.get('/invites/:code', (c) => {
    const code = normalizeInviteCode(c.req.param('code'));
    if (!code) return inviteError(c, 'not_found');
    const result = previewInvite(db, currentUserId(c), code);
    return typeof result === 'string' ? inviteError(c, result) : c.json(result);
  });

  /** 초대 받기 — 서로 친구 */
  app.post('/invites/:code/accept', (c) => {
    const code = normalizeInviteCode(c.req.param('code'));
    if (!code) return inviteError(c, 'not_found');
    const result = acceptInvite(db, currentUserId(c), code);
    return typeof result === 'string' ? inviteError(c, result) : c.json(result);
  });

  /** 내 친구 이름 */
  app.get('/friends', (c) => c.json({ friends: listFriends(db, currentUserId(c)) }));
}
