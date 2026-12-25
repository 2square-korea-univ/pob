import { and, desc, eq, getTableColumns, isNull, ne, notLike, or, type SQL, sql } from 'drizzle-orm';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { cors } from 'hono/cors';
import crypto from 'node:crypto';
import { z } from 'zod';

import type { AdventurePart, AdventureResult, RecordPlanLink, StatDelta } from '../../packages/shared/src/index.js';
import {
  AGE_BANDS,
  boostBonusXp,
  canReadPlaza,
  canWritePlaza,
  canUseOverseasAi,
  classNameFor,
  detectPrivacyWarnings,
  getThemeText,
  hasRecoveryDrop,
  isLootId,
  isThemeReady,
  isUndoneKind,
  lootKindOf,
  NICKNAME_FALLBACK,
  NICKNAME_MAX,
  questIdsOfTags,
  questSignalsOf,
  RECORD_XP_RULES,
  recoversFromTired,
  recoveryRoll,
  rollLoot,
  settleUndone,
  skillGainsFor,
  STARTER_RECORD_TAG,
  streakBonusXp,
  THEME_ACCESS,
  themedLoot,
  todayIso,
  TUTORIAL_STEPS,
  tutorialForClients,
  withFirstRecordLoot,
  withRecoveryDrop,
} from '../../packages/shared/src/index.js';
import {
  AnonymousAuthProvider,
  currentUserId,
  type GuardianConsentCheck,
  issueToken,
  refreshSession,
  requireUser,
  tokenOwner,
} from './auth.js';
import type { DB } from './db/index.js';
import {
  adventures,
  comments,
  entries,
  feedPosts,
  plans,
  profiles,
  reactions,
  userInventory,
  users,
} from './db/schema.js';
import { errorResponse, parseBody } from './errors.js';
import { readFeatures, type Features } from '../../packages/shared/src/features.js';
import { newTermsAt } from '../../packages/shared/src/newTerms.js';
import { requireFeature } from './features.js';
import { Operations } from './ops/operations.js';
import { createOpsRoutes } from './ops/routes.js';
import { errorKind, errorTrace, requestLog } from './ops/safeLog.js';
import {
  canUseNickname,
  changeNickname,
  ensureNicknames,
  releaseNickname,
  shownName,
  temporaryNickname,
} from './social/nicknames.js';
import {
  ReactionCounts,
  adventureRowToResult,
  feedPostRowToFeedPost,
  loadUserProfile,
  ownUser,
  storedThemeId,
} from './game/serialize.js';
import { lootTagsFor, lootToJson, statDeltasToJson, statTagsFor } from './game/store.js';
import { applyAdventureRewards } from './game/rewards.js';
import { ensureBoard, hideQuest, progressQuests, type QuestActionError, swapQuest, unhideQuest } from './game/quests.js';
import { entryToHeroRecord, loadFatigue } from './game/fatigue.js';
import { type Decided, type SettledKind, settleEntryKind, statsFor, storedEntryKind } from './game/entryKind.js';
import {
  claimPlanForEntry,
  madeLink,
  makePlanFromRecord,
  openPlansFor,
  planBonusFor,
  planDoneBy,
} from './game/planLink.js';
import { loadSkillRecords, skillGainsForEntry } from './game/skills.js';
import { loadStreakDays } from './game/streak.js';
import { loadLootHistory, loadMoodRecords, minuteOfEntry } from './game/loot.js';
import { deleteEntry, deletedEntryOwner, unshareAdventure } from './game/recordDelete.js';
import { deleteAccount } from './game/accountDelete.js';
import { recordTimeOf } from './game/recordTime.js';
import { createStarterData } from './game/starter.js';
import { isFirstTutorialRecord, recordTutorialMark } from './game/tutorial.js';
import { BudgetCappedStatDecider, type OpenAiBudget } from './llm/budget.js';
import { DisabledStatDecider, type StatDecider, type StatDecision, type StatDecisionRecord } from './llm/jev/index.js';
import type { AdventureGenerationInput, AdventureGenerationProvider } from './llm/provider.js';
import { MockAdventureProvider } from './llm/mockProvider.js';
import { generateAdventure, outputToAdventureResult, RECENT_STORY_LIMIT, RECENT_TITLE_LIMIT } from './llm/provider.js';
import { AGE_DENIAL_MESSAGE, ageUnasked } from './middleware/ageGate.js';
import type { RateLimitRule } from './middleware/rateLimit.js';
import { keyByIp, keyByUserOrIp, rateLimit } from './middleware/rateLimit.js';
import { registerPlanRoutes } from './routes/plans.js';
import { registerAccountRoutes } from './routes/account.js';
import { type IdentityVerifier, NO_IDENTITY } from './accounts/identity.js';
import type { KakaoExchange } from './accounts/kakao.js';
import { createNonceIssuer } from './accounts/nonce.js';
import { loadXpBoost } from './game/firstReward.js';
import { PLAZA_PHOTO_BODY_BYTES, PLAZA_PHOTO_DAILY_BYTES, createPlazaRoutes } from './plaza/routes.js';
import { removePhotoFiles as removePlazaPhotoFiles } from './plaza/sweep.js';
import { createAiConsent, isDisclosed, recipientsOf, staysHome, writtenConsent } from './ai/consent.js';
import { createAiReportRoutes } from './ai/reports.js';
import { registerAiConsentRoutes } from './ai/routes.js';
import type { AvatarImageGenerator } from './avatar/imageClient.js';
import { AVATAR_SELFIE_BODY_BYTES, createAvatarRoutes } from './avatar/routes.js';

const SERVICE_VERSION = '0.1.0';

/** 칭호 키(칸 또는 옛 칭호 문장) → 축복 효과 (GET /character "최근 해금") */
const TITLE_EFFECTS: Record<string, string> = {
  '철벽의 수련자': '방어력이 +5%',
  'rain-commute': '의지가 +3%',
  friend: '회복력이 +5%',
};

type AppEnv = { Variables: { userId: string } };

type RateLimitBucket =
  | 'auth'
  | 'refresh'
  | 'generate'
  | 'reaction'
  | 'comment'
  | 'link'
  | 'native'
  | 'invite'
  | 'webhook'
  | 'nicknameCheck'
  | 'nickname';

/** 기본 레이트리밋 규칙 — 셀프호스팅 규모에 맞춘 관대한 상한이다. */
const DEFAULT_RATE_LIMITS: Record<RateLimitBucket, RateLimitRule> = {
  auth: { windowMs: 5 * 60 * 1000, max: 10 }, // 5분당 IP 10회 — 익명 계정 남발 방지
  refresh: { windowMs: 5 * 60 * 1000, max: 60 }, // 5분당 IP 60회 — 기기마다 하루 한 번쯤이라 한 와이파이에 여럿이어도 넉넉하게
  generate: { windowMs: 60 * 1000, max: 8 }, // 1분당 유저 8회 — 모험 생성(LLM 호출) 남발 방지
  reaction: { windowMs: 60 * 1000, max: 60 }, // 1분당 유저 60회
  comment: { windowMs: 60 * 1000, max: 20 }, // 1분당 유저 20회
  link: { windowMs: 5 * 60 * 1000, max: 20 }, // 5분당 IP 20회 — 로그인 잇기·들어가기
  native: { windowMs: 5 * 60 * 1000, max: 60 }, // 5분당 IP 60회 — 앱 로그인 한 번이 세 번(시작·넘기기·마치기)이다
  invite: { windowMs: 10 * 60 * 1000, max: 20 }, // 10분당 유저 20회 — 초대 코드 보기·받기 (코드 맞혀 보기 막기)
  webhook: { windowMs: 60 * 1000, max: 300 }, // 1분당 IP 300회 — 카카오가 몇 안 되는 주소에서 모아 보낸다. 넘쳐도 카카오가 다시 보낸다
  nicknameCheck: { windowMs: 60 * 1000, max: 10 }, // 1분당 유저 10회 — 쓸 수 있는지 보기 (누가 있는지 떠보기 막기)
  nickname: { windowMs: 60 * 1000, max: 10 }, // 1분당 유저 10회 — 정하기·바꾸기 (거절 응답도 쓰는 사람이 있다는 뜻이라)
};

const MAX_BODY_BYTES = 64 * 1024; // 64KB

/** 닉네임 채우기가 안 되면(잠긴 DB, 꽉 찬 디스크) 이만큼 쉬고 다시 한다 — 잠긴 DB를 요청마다 5초씩 기다리지 않게 */
const NICKNAME_RETRY_MS = 10_000;

/**
 * early 생성에서 응답 전에 기다려 주는 시간. mock 번역·꺼진 결정기·막힌 키(401·429 뒤)처럼 바로 끝나는 부분은
 * 이 안에 끝나므로 한 번에 실어 보내고, 앱이 "옮기는 중"을 괜히 띄우지 않게 한다.
 */
const EARLY_GRACE_MS = 50;
/** GET /adventures/:id/wait가 한 번에 붙잡고 있는 최대 시간. 번역 시간 초과(25초)보다 조금 길다 */
const WAIT_MAX_MS = 30_000;
const WAIT_DEFAULT_MS = 20_000;

/** 외부로 보내는 데 동의하지 않은 기록의 능력치 — 묻지 않고 키워드 엔진 값을 쓴다 */
const NO_CONSENT_DECIDER = new DisabledStatDecider('no_consent');

type AdventureRow = typeof adventures.$inferSelect;
type LateWork = Partial<Record<AdventurePart, Promise<void>>>;

function delay(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

function pendingParts(row: AdventureRow): AdventurePart[] {
  return [...(row.statsPending ? (['stats'] as const) : []), ...(row.storyPending ? (['story'] as const) : [])];
}

export interface AppDeps {
  features?: Partial<Features>;
  /** 바뀐 약관의 시행일을 미룬 날 (YYYY-MM-DD). 생략하면 newTerms.ts의 날짜 */
  newTermsPostponedTo?: string;
  db: DB;
  jwtSecret: string;
  corsOrigin: string;
  provider: AdventureGenerationProvider;
  /** 능력치 결정기 (llm/stats.ts). 생략하면 꺼진 결정기 — 프로바이더가 쓴 statDeltas를 그대로 쓴다 */
  statDecider?: StatDecider;
  /** OpenAI 하루 상한에 걸린 기록의 능력치 결정기 (llm/stats.ts withoutOpenAi). 생략하면 결정기 없이 키워드 엔진(이유 budget) */
  cappedStatDecider?: StatDecider;
  /** 회복 드랍 주사위 (기록 id → 0~1). 생략하면 기록 id 해시(recoveryRoll) — 테스트가 바꿔 끼운다 */
  recoveryRoll?: (entryId: string) => number;
  quiet?: boolean;
  /** false로 넘기면 레이트리밋을 완전히 비활성화한다 (기본은 DEFAULT_RATE_LIMITS 사용). */
  rateLimits?: false | Partial<Record<RateLimitBucket, RateLimitRule>>;
  /**
   * true면 리버스 프록시(Cloudflare Tunnel 등)가 심어주는 클라이언트 IP 헤더를 신뢰한다.
   * 포트가 직접 노출된 환경에서 true로 설정하면 헤더 스푸핑으로 rate limit을 우회당할 수 있다.
   * 기본 false.
   */
  trustProxy?: boolean;
  /** 서버 날짜 (yyyy-mm-dd) — 퀘스트 판의 하루. 테스트가 날짜를 옮길 때만 넘긴다 */
  today?: () => string;
  /** 광장 운영자 검수 API(/admin/plaza) 토큰. 비우면 그 API가 꺼진다 */
  adminToken?: string;
  /** 광장 사진(메타데이터를 지운 것)을 두는 폴더 */
  plazaPhotoDir?: string;
  /** 광장 사진 사람당 하루 올리기 용량 (바이트, 한국 시간 하루). 생략하면 PLAZA_PHOTO_DAILY_BYTES */
  plazaPhotoDailyBytes?: number;
  /**
   * OpenAI 하루 상한 (llm/budget.ts). 주면 기록마다 먼저 묻고, 걸리면 그날 끝까지 cappedProvider와
   * 키워드 엔진 능력치로 만든다. 생략하면 상한이 없다 (OpenAI 키가 없는 환경·테스트)
   */
  openAiBudget?: OpenAiBudget;
  /** 상한에 걸린 기록의 프로바이더 — OpenAI를 부르지 않는다 (llm/index.ts getBudgetCappedProvider) */
  cappedProvider?: AdventureGenerationProvider;
  /**
   * 외부로 보내는 데 동의하지 않은 사람과 만 14세 미만의 프로바이더 — 서버 안에서만 돈다. 생략하면 키워드 엔진 (운영은 번역 묶음 → 키워드 엔진).
   * 능력치도 외부에 묻지 않고 키워드 엔진 값이다 (docs/PRIVACY_AND_SAFETY.md 11절)
   */
  domesticProvider?: AdventureGenerationProvider;
  /** 나이 말고도 동의와 상관없이 해외 AI로 보내지 않는 계정이면 false (시험). 나이는 이 앱이 스스로 본다 */
  ageAllowsOverseas?: (userId: string) => boolean;
  /** 만 14세 미만의 보호자가 동의했는지. 생략하면 아무도 동의하지 않은 것으로 본다 (기능 스위치 guardian과 따로) */
  hasGuardianConsent?: GuardianConsentCheck;
  /** 하루 사용량(사진 용량)을 세는 시계 (ms). 테스트가 자정을 넘길 때만 넘긴다 */
  clock?: () => number;
  /** 로그인(계정 지키기) 신원 확인 (accounts/identity.ts). 생략하면 아무 로그인도 켜지 않는다 */
  identity?: IdentityVerifier;
  /** 카카오 웹 로그인의 코드 → id_token (accounts/kakao.ts). 생략하면 카카오 웹 로그인이 코드를 바꾸지 못한다 */
  kakaoExchange?: KakaoExchange | null;
  /** 초대 링크 앞부분 (운영 웹 주소, 예: https://example.com). 생략하면 앱이 자기 주소로 만든다 */
  publicWebUrl?: string;
  /** 네이티브 앱의 로그인 (AUTH_NATIVE_LOGIN). publicWebUrl만으로는 켜지지 않는다 */
  nativeLogin?: boolean;
  /** 내 캐릭터 그림 폴더 (AVATAR_DIR) */
  avatarDir?: string;
  /** 내 캐릭터 꾸러미 폴더 (server/avatar-kit). 생략하면 작업 폴더의 avatar-kit */
  avatarKitDir?: string;
  /** 셀카 → 캐릭터 시트를 그리는 쪽 (avatar/imageClient.ts). 생략하면 셀카가 닫히고 고르기만 된다 */
  avatarGenerator?: AvatarImageGenerator | null;
  /** 셀카 캐릭터 하루 비용 상한 (µ$). 생략하면 셀카 몫이 따로 없다 (전체 상한 openAiBudget만) */
  avatarDailyMicroUsd?: number;
  /** 운영 상태 (ops/operations.ts). 생략하면 이 앱의 5xx·AI 호출만 세는 것을 새로 만든다 */
  ops?: Operations;
  /** 무엇인가 지운 요청(DELETE)이 끝나거나 운영자가 이야기를 내리거나 카카오 알림이 연결을 지웠을 때 — DB 파일에 남은 글자를 비우게 알린다 (db/residue.ts) */
  onDeleted?: () => void;
}

export function createApp({
  features: configuredFeatures,
  newTermsPostponedTo,
  db,
  jwtSecret,
  corsOrigin,
  provider: baseProvider,
  statDecider: baseStatDecider = new DisabledStatDecider(),
  cappedStatDecider = new BudgetCappedStatDecider(),
  recoveryRoll: rollRecovery = recoveryRoll,
  quiet,
  rateLimits,
  trustProxy = false,
  today = todayIso,
  adminToken,
  plazaPhotoDir = './data/plaza-photos',
  plazaPhotoDailyBytes = PLAZA_PHOTO_DAILY_BYTES,
  openAiBudget,
  cappedProvider = baseProvider,
  domesticProvider = new MockAdventureProvider(),
  ageAllowsOverseas = () => true,
  hasGuardianConsent,
  clock = Date.now,
  identity = NO_IDENTITY,
  kakaoExchange = null,
  publicWebUrl,
  nativeLogin = false,
  avatarDir = './data/avatars',
  avatarKitDir,
  avatarGenerator = null,
  avatarDailyMicroUsd,
  ops = new Operations({ db, budget: openAiBudget, clock, log: quiet ? () => {} : undefined }),
  onDeleted = () => {},
}: AppDeps) {
  const app = new Hono<AppEnv>();
  const features = readFeatures(configuredFeatures);
  /** early 생성의 보상 값(경험치·별가루)과 넘김 능력치·이야기 자리값 */
  const keywordEngine = new MockAdventureProvider();
  /**
   * 응답을 먼저 보낸 기록의 뒤 작업 (adventure id → 아직 안 끝난 부분). 약속은 DB를 고친 뒤 풀리고 거부되지 않는다.
   * 프로세스 메모리에만 있다 — 서버가 다시 시작되면 사라지고, 남은 칸은 ownedAdventure가 키워드 엔진 값으로 끝낸다.
   */
  const lateWork = new Map<string, LateWork>();

  if (!staysHome(domesticProvider)) throw new Error('domesticProvider는 서버 안에서만 도는 것이어야 한다');
  const recipients = {
    record: recipientsOf([baseProvider, baseStatDecider, cappedProvider, cappedStatDecider]),
    selfie: avatarGenerator ? avatarGenerator.recipients : [],
  } as const;
  /** 이 사람의 원문·그림을 해외 AI로 보내도 되는지. 그 사이 계정을 지웠으면 보내지 않는다 */
  const mayGoOverseas = (userId: string) => {
    const user = db.select({ band: users.ageBand }).from(users).where(eq(users.id, userId)).get();
    return !!user && canUseOverseasAi(user.band);
  };

  const aiConsent = createAiConsent({ db, clock, recipients, ageAllowsOverseas: (userId) => mayGoOverseas(userId) && ageAllowsOverseas(userId) });
  for (const scope of ['record', 'selfie'] as const) {
    if (!quiet && !isDisclosed(scope, recipients[scope])) {
      console.warn(`[ai] ${scope}: 동의 글에 없는 곳으로 보내는 설정이라 아무것도 보내지 않는다 (packages/shared/src/aiConsent.ts)`);
    }
  }

  const limits: Record<RateLimitBucket, RateLimitRule> | null =
    rateLimits === false
      ? null
      : { ...DEFAULT_RATE_LIMITS, ...(rateLimits ?? {}) };

  /** 바뀐 약관이 시행됐는지 — 그 전에는 나이 구간·로그인 확인 시각·카카오 알림을 받지도 저장하지도 않고, 닉네임도 없다 */
  const newTerms = () => newTermsAt(clock(), newTermsPostponedTo);
  const termsOn = () => newTerms().inForce;
  const profileOf = (userId: string) => loadUserProfile(db, userId, today(), termsOn(), clock());
  const anonymousAuth = new AnonymousAuthProvider((tx) => (termsOn() ? temporaryNickname(tx, 'first', clock(), jwtSecret) : {}));

  const bandOf = (userId: string) => db.select({ band: users.ageBand }).from(users).where(eq(users.id, userId)).get()?.band ?? null;

  const byIp = keyByIp(trustProxy);
  const byUserOrIp = keyByUserOrIp(trustProxy);

  app.use(requestLog((status) => ops.request(status), quiet ? null : console.log));
  app.use(
    cors({
      origin: corsOrigin === '*' ? '*' : corsOrigin.split(',').map((s) => s.trim()),
      allowHeaders: ['Content-Type', 'Authorization'],
    }),
  );

  // 본문 크기 가드 — Content-Length가 있는 요청만 여기서 조기 차단한다.
  // Content-Length가 없는 청크 전송은 각 라우트의 zod 필드 길이 제한(예: rawText.max(2000))이
  // 여전히 상한선 역할을 한다.
  app.use(async (c, next) => {
    const contentLength = c.req.header('Content-Length');
    // 광장 사진 올리기와 셀카 보내기만 사진 한 장(base64)만큼 더 받는다
    const maxBytes =
      c.req.method !== 'POST'
        ? MAX_BODY_BYTES
        : c.req.path === '/plaza/photos'
          ? PLAZA_PHOTO_BODY_BYTES
          : c.req.path === '/me/avatar/selfie'
            ? AVATAR_SELFIE_BODY_BYTES
            : MAX_BODY_BYTES;
    if (contentLength && Number(contentLength) > maxBytes) {
      return errorResponse(
        c,
        413,
        'payload_too_large',
        '요청이 너무 커요. 조금 줄여서 다시 보내 주세요.',
      );
    }
    await next();
  });

  app.use(async (c, next) => {
    await next();
    if (c.req.method === 'DELETE' && c.res.ok) onDeleted();
  });

  // 닉네임은 시행 뒤 첫 요청에서 만든다. 못 만들어도 요청은 계속한다 — 그동안 이름은 "모험가"로 보인다
  let nicknamesAt = 0;
  app.use(async (_c, next) => {
    if (termsOn() && clock() >= nicknamesAt) {
      try {
        const made = ensureNicknames(db, jwtSecret, clock());
        // 서버 둘이 겹치면 늦은 쪽은 옮길 사람이 없다 (0명)
        if (made?.users && !quiet) console.log(`[db] 닉네임 채움 — 사용자 ${made.users} (겹친 사람 ${made.shared}, 임시 닉네임 ${made.temporary})`);
      } catch (error) {
        nicknamesAt = clock() + NICKNAME_RETRY_MS;
        console.error(`[db] 닉네임을 못 채움: ${errorTrace(error)}`);
      }
    }
    await next();
  });

  app.onError((err, c) => {
    console.error(`[api] ${c.req.method} 처리 안 된 오류: ${errorTrace(err)}`);
    return errorResponse(c, 500, 'internal_error', '서버에서 문제가 발생했어요. 잠시 후 다시 시도해 주세요.');
  });
  app.notFound((c) => errorResponse(c, 404, 'not_found', '요청한 경로를 찾을 수 없어요.'));

  // ── 공개 엔드포인트 ─────────────────────────────────────────

  app.get('/health', (c) =>
    c.json({ ok: true, service: 'haru-dungeon-api', version: SERVICE_VERSION }),
  );
  app.route('/', createOpsRoutes(ops, adminToken));

  app.get('/features', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ ...features, newTerms: newTerms() });
  });
  for (const path of ['/invites/*', '/friends/*', '/social/*']) app.use(path, requireFeature(features, 'social'));
  for (const path of ['/party/*', '/parties/*']) app.use(path, requireFeature(features, 'party'));
  app.use('/guardian/*', requireFeature(features, 'guardian'));

  if (limits) app.use('/auth/anonymous', rateLimit('auth', limits.auth, byIp));

  app.post('/auth/anonymous', async (c) => {
    const parsed = await parseBody(c, z.object({ deviceName: z.string().max(100).optional(), ageBand: z.enum(AGE_BANDS).optional() }).default({}));
    if (!parsed.ok) return parsed.response;
    const { ageBand, deviceName } = parsed.data;
    // 만 14세 미만은 보호자 동의 전에 계정도 기록도 만들지 않는다. 구간이 없는 가입은 고르기 전 계정이 된다 (옛 웹 묶음)
    if (ageBand === 'under14') return errorResponse(c, 403, 'guardian_required', AGE_DENIAL_MESSAGE.guardian_required);
    const { userId } = await anonymousAuth.authenticate(db, { ageBand: termsOn() ? ageBand : undefined, deviceName });
    await createStarterData(db, userId);
    const token = await issueToken(db, jwtSecret, userId, deviceName);
    const user = await ownUser(db, userId);
    const profile = await profileOf(userId);
    return c.json({ token, user, profile }, 201);
  });

  if (limits) app.use('/auth/refresh', rateLimit('refresh', limits.refresh, byIp));

  /**
   * 같은 계정의 새 토큰 — 앱은 토큰이 하루 넘게 묵었거나 401을 받으면 부른다. 끝난 토큰도 그 세션의 마지막 토큰이면
   * 받는다(auth.ts refreshSession). 401이면 이 토큰은 다시 쓰일 수 없다 — 그때만 앱이 새 익명 계정을 만든다.
   */
  app.post('/auth/refresh', async (c) => {
    const header = c.req.header('Authorization');
    if (!header?.startsWith('Bearer ')) return errorResponse(c, 401, 'unauthorized', '로그인이 필요해요.');
    const result = await refreshSession(db, jwtSecret, header.slice('Bearer '.length));
    if (!result.ok) return errorResponse(c, 401, result.code, result.message);
    return c.json({ token: result.token, userId: result.userId });
  });

  // ── 이하 전부 인증 필요 ─────────────────────────────────────

  const auth = requireUser(db, jwtSecret, { asksAge: termsOn, hasGuardianConsent });
  for (const path of ['/me', '/me/*', '/entries', '/entries/*', '/adventures', '/adventures/*', '/feed', '/feed/*', '/character', '/inventory', '/inventory/*', '/world']) {
    app.use(path, auth);
  }
  // 친구·파티는 새 라우트가 로그인을 빠뜨려도 열리지 않게 앞에서 건다. 보호자는 로그인 없이 여는 화면이 있어 그 라우트가 정한다
  for (const path of ['/friends/*', '/social/*', '/party/*', '/parties/*']) app.use(path, auth);

  // 인증(userId 확정) 이후에만 유저 단위 레이트리밋을 걸 수 있다 — 라우트별로 메서드를 좁혀 등록한다.
  if (limits) {
    app.post('/adventures/generate', rateLimit('generate', limits.generate, byUserOrIp));
    // 계획 "그대로 했어·바꿔서 했어"도 기록을 만든다 — 같은 상한을 나눠 쓴다
    app.post('/me/plans/:id/check', rateLimit('generate', limits.generate, byUserOrIp));
    app.post('/feed/:postId/reactions', rateLimit('reaction', limits.reaction, byUserOrIp));
    app.post('/feed/:postId/comments', rateLimit('comment', limits.comment, byUserOrIp));
  }

  // 광장 사용자 글과 운영자 검수 — server/src/plaza/routes.ts
  const plaza = createPlazaRoutes({
    db,
    auth,
    rateLimited: limits !== null,
    byUserOrIp,
    adminToken,
    photoDir: plazaPhotoDir,
    photoDailyBytes: plazaPhotoDailyBytes,
    clock,
    termsOn,
  });
  app.route('/plaza', plaza.user);
  app.route('/admin/plaza', plaza.admin);

  // 내 캐릭터 (셀카·머리·옷 색 고르기) — server/src/avatar/routes.ts. 그림은 로그인 없이 /avatars/…
  const avatar = createAvatarRoutes({
    db,
    dir: avatarDir,
    kitDir: avatarKitDir,
    generator: avatarGenerator,
    budget: openAiBudget,
    dailyMicroUsd: avatarDailyMicroUsd,
    rateLimited: limits !== null,
    byUserOrIp,
    clock,
    log: quiet ? () => {} : undefined,
    onImageCall: (failure) => ops.aiCall('openai_image', failure),
    track: (work) => ops.track(work),
    allows: (userId) => aiConsent.allows(userId, 'selfie'),
    canAsk: (userId) => aiConsent.viewOf(userId).selfie.canTurnOn,
  });
  app.route('/me/avatar', avatar.user);
  app.route('/avatars', avatar.files);

  registerAiConsentRoutes(app, {
    consent: aiConsent,
    // 동의가 없어 미뤄 둔 코트 차림이 있으면 그리기 시작한다
    onGranted: (userId, scope) => {
      if (scope === 'selfie') avatar.coatFor(userId);
    },
  });

  // 이상한 AI 결과 알리기와 운영자 처리 — server/src/ai/reports.ts
  const aiReports = createAiReportRoutes({ db, clock, adminToken, avatar, loadAdventure, onDeleted });
  app.route('/me/ai-reports', aiReports.user);
  app.route('/admin/ai-reports', aiReports.admin);

  // 계정 지키기(로그인)·첫 레벨업 선물·친구 초대 — server/src/routes/account.ts
  registerAccountRoutes(app, {
    db,
    jwtSecret,
    identity,
    nonces: createNonceIssuer(jwtSecret, clock),
    kakaoExchange,
    auth,
    limit: limits
      ? {
          link: rateLimit('link', limits.link, byIp),
          native: rateLimit('native', limits.native, byIp),
          invite: rateLimit('invite', limits.invite, byUserOrIp),
          webhook: rateLimit('webhook', limits.webhook, byIp),
        }
      : null,
    loadProfile: profileOf,
    termsOn,
    hasGuardianConsent,
    publicWebUrl,
    nativeLogin,
    onDeleted,
    // 겨울 코트를 받았거나 입으면 — 내 캐릭터의 코트 차림이 없으면 그리기 시작한다
    onCoat: avatar.coatFor,
  });

  app.get('/me', async (c) => {
    const userId = currentUserId(c);
    const user = await ownUser(db, userId);
    const profile = await profileOf(userId);
    return c.json({ user, profile });
  });

  /**
   * 계정 전체 지우기 — 기록·사진·광장 글·공유 카드·토큰까지 (game/accountDelete.ts). 앱은 지운 뒤 이 기기의 계정 정보를
   * 비우고 처음 화면으로 돌아간다. 다시 불러도 같다: 이미 지운 계정의 토큰은 401이다.
   */
  app.delete('/me', (c) => {
    const userId = currentUserId(c);
    const avatarKeys = avatar.keysOf(userId);
    const { photos } = deleteAccount(db, userId, termsOn() ? { now: clock(), secret: jwtSecret } : null);
    try {
      removePlazaPhotoFiles(plazaPhotoDir, photos);
      // 내 캐릭터 줄은 계정과 함께 지워진다 (외래 키 cascade) — 그림 파일(지금 모습·코트 차림)만 남았다
      for (const key of avatarKeys) avatar.removeKey(key);
    } catch (error) {
      // 계정은 이미 지워졌다 — 남은 파일은 한 시간마다 도는 청소가 치운다 (plaza/sweep.ts, db/ownerless.ts)
      console.error(`[api] 지운 계정의 파일을 못 지움: ${errorTrace(error)}`);
    }
    return c.json({ deleted: true });
  });

  // ── 닉네임 (social/nicknames.ts) — 바뀐 약관이 시행되기 전에는 없는 길이다 ──

  const nicknamesOpen: MiddlewareHandler = async (c, next) => (termsOn() ? next() : c.notFound());
  for (const path of ['/nicknames/*', '/me/nickname', '/me/nickname/*']) app.use(path, nicknamesOpen);
  app.use('/nicknames/*', auth);
  if (limits) {
    const later = '잠시 뒤에 다시 해 주세요';
    app.get('/nicknames/:nickname/available', rateLimit('nicknameCheck', limits.nicknameCheck, byUserOrIp, later));
    const change = rateLimit('nickname', limits.nickname, byUserOrIp, later);
    app.put('/me/nickname', change);
    app.post('/me/nickname/release', change);
    app.put('/me/profile', async (c, next) => (termsOn() ? change(c, next) : next()));
  }

  app.get('/nicknames/:nickname/available', (c) => {
    c.header('Cache-Control', 'no-store');
    return c.json({ available: canUseNickname(db, currentUserId(c), c.req.param('nickname'), clock(), jwtSecret) });
  });

  /** 거절이면 그 응답, 됐으면 null */
  const rename = (c: Context, nickname: string, from?: string) => {
    const error = changeNickname(db, currentUserId(c), nickname, clock(), jwtSecret, from);
    if (error?.status === 503) c.header('Retry-After', String(NICKNAME_RETRY_MS / 1000));
    return error && errorResponse(c, error.status, error.code, error.message);
  };

  app.put('/me/nickname', async (c) => {
    // 자모로 풀린 한글(NFD)은 한 글자가 세 글자까지 늘어나서 넉넉히 받는다
    const name = z.string().max(NICKNAME_MAX * 4);
    const parsed = await parseBody(c, z.object({ nickname: name, from: name.optional() }));
    if (!parsed.ok) return parsed.response;
    const refused = rename(c, parsed.data.nickname, parsed.data.from);
    if (refused) return refused;
    return c.json({ profile: await profileOf(currentUserId(c)) });
  });

  /** 전 계정으로 들어온 뒤, 이 기기에 두고 온 계정(그 토큰)이 비었으면 거기서 고른 닉네임을 푼다. 지금 계정의 것은 풀지 않는다 */
  app.post('/me/nickname/release', async (c) => {
    const parsed = await parseBody(c, z.object({ token: z.string().max(2048) }));
    if (!parsed.ok) return parsed.response;
    const leftId = await tokenOwner(db, jwtSecret, parsed.data.token);
    return c.json({ released: !!leftId && leftId !== currentUserId(c) && releaseNickname(db, leftId, clock(), jwtSecret) });
  });

  app.put('/me/profile', async (c) => {
    const parsed = await parseBody(
      c,
      z.object({
        displayName: z.string().min(1).max(termsOn() ? NICKNAME_MAX * 4 : 30).optional(),
        avatarKey: z.string().max(20).optional(),
      }),
    );
    if (!parsed.ok) return parsed.response;
    const userId = currentUserId(c);
    // displayName은 닉네임이 생기기 전 이름 칸 — 닉네임이 켜지면 같은 규칙으로 바꾼다
    if (parsed.data.displayName !== undefined && termsOn()) {
      const refused = rename(c, parsed.data.displayName);
      if (refused) return refused;
      delete parsed.data.displayName;
    }
    await db
      .update(users)
      .set({ ...parsed.data, updatedAt: new Date().toISOString() })
      .where(eq(users.id, userId));
    const profile = await profileOf(userId);
    const user = await ownUser(db, userId);
    return c.json({ user, profile });
  });

  // 튜토리얼 "윤슬과 첫 하루" — 앱이 판정한 단계(또는 옷장 연출을 봄)를 적는다. 여러 번 보내도 같다.
  // 앱 판정을 그대로 믿는다: 속여서 얻는 건 무료 테마 고르기와 한 번뿐인 첫 하루 경험치다 (docs/GAME_SYSTEM.md 16절)
  app.post('/me/tutorial', async (c) => {
    const parsed = await parseBody(
      c,
      z.union([z.object({ step: z.enum(TUTORIAL_STEPS) }), z.object({ unlockSeen: z.literal(true) })]),
    );
    if (!parsed.ok) return parsed.response;
    const tutorial = recordTutorialMark(db, currentUserId(c), parsed.data);
    if (!tutorial) return errorResponse(c, 404, 'not_found', '모험가를 찾을 수 없어요.');
    return c.json({ tutorial: tutorialForClients(tutorial) });
  });

  /**
   * 테마 바꾸기 — 가진 테마(노말 + 권리 표)만. 레벨·경험치·능력치·가방 개수는 그대로이고 이름·그림만 바뀐다.
   * 다음 기록부터 이 테마로 쓰고, 지난 기록과 광장 카드는 쓴 때 테마로 남는다.
   */
  app.put('/me/theme', async (c) => {
    const parsed = await parseBody(c, z.object({ themeId: z.string().max(40) }));
    if (!parsed.ok) return parsed.response;
    const { themeId } = parsed.data;
    if (!isThemeReady(themeId)) return errorResponse(c, 404, 'theme_not_found', '아직 없는 테마예요.');
    const userId = currentUserId(c);
    const before = await profileOf(userId);
    if (!before?.ownedThemeIds.includes(themeId)) {
      return THEME_ACCESS[themeId] === 'paid'
        ? errorResponse(c, 403, 'theme_locked', '아직 준비 중인 테마예요.')
        : errorResponse(c, 403, 'theme_locked', '튜토리얼을 마치면 열려요.');
    }
    await db
      .update(profiles)
      .set({ themeId, updatedAt: new Date().toISOString() })
      .where(eq(profiles.userId, userId));
    const profile = await profileOf(userId);
    return c.json({ profile });
  });

  // ── 퀘스트 (GAME_SYSTEM 19절) — 판은 부를 때 채운다. 원문은 담지 않는다 ─────────

  const questError = (c: Context<AppEnv>, error: QuestActionError) => {
    switch (error) {
      case 'not_found':
        return errorResponse(c, 404, 'not_found', '퀘스트를 찾을 수 없어요.');
      case 'not_active':
        return errorResponse(c, 409, 'quest_closed', '이미 지나간 퀘스트예요.');
      case 'swap_used':
        return errorResponse(c, 409, 'swap_used', '오늘은 이미 하나 바꿨어요. 내일 또 바꿀 수 있어요.');
      case 'locked':
        return errorResponse(c, 403, 'quests_locked', '튜토리얼을 마치면 퀘스트가 열려요.');
      case 'not_hidden':
        return errorResponse(c, 409, 'quest_not_hidden', '지금은 되돌릴 수 없어요. 내일 새 퀘스트가 와요.');
    }
  };

  app.get('/me/quests', (c) => {
    const board = ensureBoard(db, currentUserId(c), today());
    if (!board) return errorResponse(c, 404, 'not_found', '모험가를 찾을 수 없어요.');
    return c.json(board);
  });

  app.post('/me/quests/:id/swap', (c) => {
    const result = swapQuest(db, currentUserId(c), c.req.param('id'), today());
    return typeof result === 'string' ? questError(c, result) : c.json(result);
  });

  app.post('/me/quests/:id/hide', (c) => {
    const result = hideQuest(db, currentUserId(c), c.req.param('id'), today());
    return typeof result === 'string' ? questError(c, result) : c.json(result);
  });

  app.post('/me/quests/:id/unhide', (c) => {
    const result = unhideQuest(db, currentUserId(c), c.req.param('id'), today());
    return typeof result === 'string' ? questError(c, result) : c.json(result);
  });

  // ── 기록 (entries) — rawText는 소유자 전용 ──────────────────

  const attachmentSchema = z.object({
    id: z.string().optional(),
    kind: z.enum(['photo', 'video']),
    label: z.string().max(100).default('오늘의 순간'),
  });

  const createEntrySchema = z.object({
    rawText: z.string().min(1).max(2000),
    moodTags: z.array(z.string().max(30)).max(10).default([]),
    activityTags: z.array(z.string().max(30)).max(10).default([]),
    attachmentMetadata: z.array(attachmentSchema).max(10).default([]),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    visibility: z.enum(['private', 'friends', 'public']).default('private'),
    /** 쓸 때의 외부 AI 동의 (aiConsent.ts answerId). 없으면 이 글은 외부로 가지 않는다 */
    consent: writtenConsent,
  });

  /**
   * id: 앱이 정한 새 기록 id (오프라인 대기열이 다시 보낼 때 같은 기록이 되게). 없으면 서버가 만든다.
   * writtenAt: 앱이 이 기기에서 쓴 때 — 지난 7일 안이고 미래가 아니면 기록 시각(createdAt)으로 쓴다 (recordTimeOf)
   */
  async function insertEntry(
    userId: string,
    data: z.infer<typeof createEntrySchema>,
    { id, writtenAt }: { id?: string; writtenAt?: string } = {},
  ) {
    const warnings = detectPrivacyWarnings(data.rawText);
    const now = new Date().toISOString();
    const createdAt = recordTimeOf(writtenAt);
    const entryId = id ?? crypto.randomUUID();
    await db.insert(entries).values({
      id: entryId,
      userId,
      date: data.date,
      rawText: data.rawText,
      moodTagsJson: JSON.stringify(data.moodTags),
      activityTagsJson: JSON.stringify(data.activityTags),
      attachmentMetadataJson: JSON.stringify(data.attachmentMetadata),
      visibility: data.visibility,
      privacyStatus: warnings.length > 0 ? 'warned' : 'clean',
      consentId: data.consent,
      createdAt,
      updatedAt: now,
    });
    const row = await db.select().from(entries).where(eq(entries.id, entryId)).get();
    return { row: row!, warnings };
  }

  function serializeEntry(row: typeof entries.$inferSelect) {
    return {
      id: row.id,
      date: row.date,
      rawText: row.rawText,
      moodTags: JSON.parse(row.moodTagsJson),
      activityTags: JSON.parse(row.activityTagsJson),
      attachments: JSON.parse(row.attachmentMetadataJson),
      visibility: row.visibility,
      privacyStatus: row.privacyStatus,
      createdAt: row.createdAt,
      ...(storedEntryKind(row.kind) ? { kind: row.kind } : {}),
    };
  }

  app.post('/entries', async (c) => {
    const parsed = await parseBody(c, createEntrySchema);
    if (!parsed.ok) return parsed.response;
    const { row, warnings } = await insertEntry(currentUserId(c), parsed.data);
    return c.json({ entry: serializeEntry(row), privacyWarnings: warnings }, 201);
  });

  app.get('/entries', async (c) => {
    const rows = await db
      .select()
      .from(entries)
      .where(eq(entries.userId, currentUserId(c)))
      .orderBy(desc(entries.date))
      .all();
    return c.json({ entries: rows.map(serializeEntry) });
  });

  app.get('/entries/:id', async (c) => {
    const row = await db.select().from(entries).where(eq(entries.id, c.req.param('id'))).get();
    if (!row || row.userId !== currentUserId(c)) {
      // 존재 여부를 숨긴다 — 원본 기록은 소유자 외 접근 불가
      return errorResponse(c, 404, 'not_found', '기록을 찾을 수 없어요.');
    }
    return c.json({ entry: serializeEntry(row) });
  });

  /**
   * 기록 지우기 — 원문·결과·광장 카드를 지우고 그 기록이 준 보상을 되돌린다 (docs/GAME_SYSTEM.md 22절).
   * 같은 id를 다시 지우라고 하면 200(already). 남의 기록은 없는 것처럼 404
   */
  app.delete('/entries/:id', (c) => {
    const result = deleteEntry(db, currentUserId(c), c.req.param('id'), today());
    if (result.kind === 'not_found') return errorResponse(c, 404, 'not_found', '기록을 찾을 수 없어요.');
    return c.json({ deleted: true, already: result.already, revoked: result.revoked });
  });

  // ── 모험 생성/조회/저장/공유 ────────────────────────────────

  const generateSchema = z
    .object({
      entryId: z.string().optional(),
      /**
       * 새로 만들 기록의 id를 앱이 정한다 (오프라인에서 쓴 기록을 다시 보낼 때). 같은 id로 다시 보내면 새로 만들지 않고
       * 그 기록의 결과를 200으로 준다 — 응답을 못 받고 다시 보내도 기록이 둘이 되지 않게. 다른 계정의 id면 409
       */
      id: z.string().uuid().optional(),
      /**
       * 앱이 이 기기에서 쓴 때 (오프라인에서 쓴 기록을 나중에 보낼 때). 지난 7일 안이고 미래가 아니면 기록 시각으로 쓰고,
       * 아니면 서버가 받은 때. 새로 만드는 기록에만 쓴다 (entryId·이미 만든 id로 다시 보내면 무시)
       */
      writtenAt: z.iso.datetime({ offset: true }).optional(),
      /** 쓴 때의 기기 시각 (그날 0시부터 분) — 할 일 기록이 넣는 계획의 시각에 쓴다 (docs/GAME_SYSTEM.md 20절) */
      localMin: z.number().int().min(0).max(24 * 60 - 1).optional(),
      rawText: z.string().min(1).max(2000).optional(),
      moodTags: z.array(z.string().max(30)).max(10).default([]),
      activityTags: z.array(z.string().max(30)).max(10).default([]),
      attachmentMetadata: z.array(attachmentSchema).max(10).default([]),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(() => todayIso()),
      locale: z.literal('ko-KR').default('ko-KR'),
      /** 쓸 때의 외부 AI 동의 (createEntrySchema와 같다). 이미 있던 기록을 다시 보내면 처음 것과 같을 때만 남는다 */
      consent: writtenConsent,
      /** true면 기록·경험치를 먼저 응답하고, 능력치·판타지 번역은 서버가 이어서 채운다 (GET /adventures/:id/wait) */
      early: z.boolean().default(false),
    })
    .refine((d) => d.entryId || d.rawText, { message: 'entryId 또는 rawText가 필요해요.' });

  /** 뒤 작업 한 부분을 끝내고 그 칸의 pending을 내린다. 실패하면 자리값(키워드 엔진 값)을 그대로 두고 끝낸다 */
  function finishPart(
    adventureId: string,
    part: AdventurePart,
    run: () => Promise<Partial<AdventureRow>>,
  ): Promise<void> {
    return run()
      .catch((error: unknown) => {
        ops.fault();
        console.error(`[late] ${part} 실패 → 키워드 엔진 값으로 끝냄: ${errorTrace(error)}`);
        return {};
      })
      .then((values) => {
        db.update(adventures)
          .set({
            ...values,
            ...(part === 'stats' ? { statsPending: false } : { storyPending: false }),
            updatedAt: new Date().toISOString(),
          })
          .where(eq(adventures.id, adventureId))
          .run();
      })
      .catch((error: unknown) => {
        ops.fault();
        console.error(`[late] ${part} 저장 실패: ${errorTrace(error)}`);
      });
  }

  function generateResponse(row: AdventureRow) {
    const adventure = adventureRowToResult(row);
    const decision = row.statDecisionJson ? (JSON.parse(row.statDecisionJson) as { decidedBy?: string }) : null;
    return {
      adventure,
      profileDelta: { xpGained: adventure.xpGained, currencyGained: adventure.currencyGained },
      // 이야기가 아직이면 전리품도 아직이다
      inventoryDelta: row.storyPending
        ? []
        : adventure.loot.map((l) => ({ itemId: l.id, name: l.name, quantityAdded: l.quantity })),
      privacyWarnings: adventure.privacyWarnings,
      generatedBy: row.storyPending ? null : row.generatedBy,
      statsDecidedBy: row.statsPending ? null : (decision?.decidedBy ?? 'fallback'),
    };
  }

  /** 내 한 줄로 기록 결과가 생겼다 — 튜토리얼 첫 단계. 예시 기록으로 만든 결과는 세지 않는다 */
  const markRecordStep = (userId: string, entryRow: typeof entries.$inferSelect) => {
    const tags = JSON.parse(entryRow.activityTagsJson) as string[];
    if (!tags.includes(STARTER_RECORD_TAG)) recordTutorialMark(db, userId, { step: 'record' });
  };

  /**
   * 이 기록으로 진행 중 퀘스트를 센다 (생성 때, 그리고 능력치가 뒤이어 온 때 한 번 더). 이 기록이 움직인 퀘스트를 돌려준다.
   * 예시 기록은 세지 않는다. 퀘스트가 잘못돼도 기록·능력치는 그대로 가도록 오류는 삼킨다
   */
  const countQuests = (
    userId: string,
    entryRow: typeof entries.$inferSelect,
    adventureId: string,
    statDeltas: readonly StatDelta[],
  ) => {
    const tags = [...(JSON.parse(entryRow.moodTagsJson) as string[]), ...(JSON.parse(entryRow.activityTagsJson) as string[])];
    if (tags.includes(STARTER_RECORD_TAG)) return [];
    try {
      const signals = questSignalsOf({ rawText: entryRow.rawText, tags, statDeltas });
      // 퀘스트를 넣은 계획을 그대로 했다고 답한 기록이면 그 퀘스트는 맞는 기록이다
      const planned = questIdsOfTags(tags);
      return progressQuests(db, userId, { adventureId, date: entryRow.date, signals, planned }, today());
    } catch (error) {
      console.error(`[quests] 세기 실패: ${errorTrace(error)}`);
      return [];
    }
  };

  type EntryRow = typeof entries.$inferSelect;
  type GenerateBody = ReturnType<typeof generateResponse>;

  /**
   * 기록 한 건으로 모험을 만든다 — 보통 기록 흐름 (POST /adventures/generate, 계획 "그대로 했어·바꿔서 했어").
   * 보상은 아직이다 (저장·공유 때). early면 키워드 엔진 값으로 먼저 저장·응답하고 능력치·이야기는 이어서 채운다.
   */
  async function generateForEntry(
    userId: string,
    entryRow: EntryRow,
    early: boolean,
    /** localMin: 앱이 보낸 쓴 때(그날 0시부터 분) — 할 일 기록이 넣는 계획의 시각에 쓴다 */
    { localMin }: { localMin?: number } = {},
  ): Promise<GenerateBody> {
    // 2) 생성 전 프라이버시 감지 (서버가 단일 진실 공급원)
    const privacyWarnings = detectPrivacyWarnings(entryRow.rawText);
    const user = db.select().from(users).where(eq(users.id, userId)).get();
    // 외부 AI로 보내도 된다고 한 사람만 외부로 보낸다. 아니면 서버 안에서 만든다 — 화면은 평소 모양이고 기록은 똑같이 남는다.
    // 부르는 쪽들은 이 함수를 요청 바로 앞에서 다시 묻는다: 결정기가 차례로 넘기는 사이 동의를 거두거나 이 기록을 지울 수 있다
    const stillOverseas = () => {
      const kept = db.select({ consentId: entries.consentId }).from(entries).where(eq(entries.id, entryRow.id)).get();
      return !!kept && aiConsent.covers(userId, kept.consentId);
    };
    const overseas = stillOverseas();
    // OpenAI 하루 상한 — 걸리면 이 기록은 OpenAI를 부르지 않는다 (번역 묶음·키워드 엔진, 화면은 평소 모양)
    const capped = overseas && openAiBudget ? !openAiBudget.admit(userId).allowed : false;
    const provider = overseas ? (capped ? cappedProvider : baseProvider) : staysHome(baseProvider) ? baseProvider : domesticProvider;
    const statDecider = overseas
      ? capped
        ? cappedStatDecider
        : baseStatDecider
      : staysHome(baseStatDecider)
        ? baseStatDecider
        : NO_CONSENT_DECIDER;

    // 3) 프로바이더(제목·서사·칭호·전리품)와 능력치 결정기를 함께 부른다.
    //    서로 기다리지 않게 동시에 돌리고, decide()는 던지지 않는다.
    const profile = await db.select().from(profiles).where(eq(profiles.userId, userId)).get();
    // 같은 사용자의 최근 이야기 — 번역이 같은 장면을 되풀이하지 않게 (판타지 필드만, 원문은 넣지 않는다).
    // 프롬프트에는 앞의 RECENT_STORY_LIMIT개만, 번역 묶음은 제목 RECENT_TITLE_LIMIT개로 최근에 준 변주를 가린다.
    // 스타터 팩 예시 기록은 사용자가 쓴 이야기가 아니라서 뺀다.
    const recentRows = db
      .select({ title: adventures.title, narrativeJson: adventures.narrativeJson, generatedBy: adventures.generatedBy })
      .from(adventures)
      .innerJoin(entries, eq(entries.id, adventures.entryId))
      .where(
        and(
          eq(adventures.userId, userId),
          notLike(entries.activityTagsJson, `%${JSON.stringify(STARTER_RECORD_TAG)}%`),
        ),
      )
      .orderBy(desc(adventures.createdAt))
      .limit(RECENT_TITLE_LIMIT)
      .all();
    // 서버 안에서 만든 이야기는 외부로 싣지 않는다 — 거절하고 쓴 날의 이야기가 나중에 동의한 기록에 실려 나간다
    const madeInside = ['library', 'mock', ...(overseas ? ['local'] : [])];
    const recentStories = recentRows
      .filter((r) => !madeInside.includes(r.generatedBy))
      .slice(0, RECENT_STORY_LIMIT)
      .map((r) => ({ title: r.title, narrative: JSON.parse(r.narrativeJson) as string[] }));
    // 기록은 지금 테마로 쓴다 — 서버 프로필이 정본이다 (요청 본문으로 받지 않는다)
    const themeId = storedThemeId(profile?.themeId ?? 'normal');
    const theme = getThemeText(themeId);
    // 튜토리얼 첫 기록이면 전리품이 꼭 하나 떨어진다 (다음 단계가 줍기). record를 적기 전에 정해 두고,
    // 늦게 오는 이야기(early)의 전리품에도 같게 쓴다
    const firstRecord = isFirstTutorialRecord(profile?.tutorialJson, JSON.parse(entryRow.activityTagsJson));
    // 피로도가 높으면 회복 드랍(회복 칸 전리품 하나, 쉰 기록이면 회복 칭호)이 조금 더 잘 나온다.
    // 이 기록까지 센 피로도로, 기록 id 주사위로 한 번 정해 늦게 오는 이야기에도 같게 쓴다. 보상 숫자는 그대로다
    const entryRecord = entryToHeroRecord(entryRow);
    const recoveryDrop = hasRecoveryDrop(loadFatigue(db, userId, { today: entryRow.date }), rollRecovery(entryRow.id));
    // 연속 기록 경험치 보너스 — 이 기록 날까지 저장한 기록으로 센 연속 기록 (이 기록 자신은 아직 세지 않는다).
    // 키워드 엔진이 경험치에 넣고(mock·openai·library 모두 같은 값), LLM이 경험치를 정하는 claude·local에는 서버가 더한다
    const streak = loadStreakDays(db, userId, entryRow.date);
    const streakBonus = streakBonusXp(streak);
    // 경험치 버프 (첫 레벨업 선물, GAME_SYSTEM 24절) — 이 기록을 쓴 때 켜져 있으면 기록 경험치(기본 + 활동)의 0.5배를 더한다.
    // 연속 기록 보너스에는 곱하지 않는다. 경험치가 정해질 때마다(먼저 보내는 값, 종류가 바뀐 값) 같은 규칙으로 다시 센다
    const boost = loadXpBoost(db, userId);
    const boostOf = (xpWithStreak: number) => boostBonusXp(xpWithStreak - streakBonus, boost, entryRow.createdAt);
    // 기록 종류 (docs/GAME_SYSTEM.md 23절) — 한 일인지, 가는 중·하기 싫음처럼 아직 안 한 일인지.
    // 능력치 결정기가 같은 요청의 선택 질문으로 정하고, 확신이 낮거나 못 정하면 원문 규칙(settleEntryKind).
    // 키워드 엔진·번역 묶음·번역 결과 정리(settleUndone)·숙련도·모습이 모두 이 한 값을 쓴다.
    // 한 일이 없는 종류는 칭호·숙련도·해낸 일 전리품이 없고, 능력치는 결정기 대신 키워드 엔진 값이다.
    const tags: string[] = [...JSON.parse(entryRow.moodTagsJson), ...JSON.parse(entryRow.activityTagsJson)];
    const ruleKind = settleEntryKind(null, entryRow.rawText, tags);
    // 전리품은 여기까지 칸으로 오고, 마지막에 한 번 굴려 변형이 된다 (빈손 막기·희귀도·★3 신호, shared lootRoll.ts)
    // 지난 기록은 지금 한 번만 읽는다 — 늦게 오는 이야기를 굴릴 때는 이 기록이 이미 저장돼 있을 수 있다
    const lootHistory = loadLootHistory(db, userId, entryRow.id);
    const lootMinute = minuteOfEntry(entryRow.createdAt, localMin);
    const skillsBefore = loadSkillRecords(db, userId);
    const moodBefore = loadMoodRecords(db, userId, entryRow);
    const writtenNow = new Date();
    const withLoot = (result: AdventureResult, kind: SettledKind, planned: PlanOutcome | null): AdventureResult => {
      const settled = settleUndone(result, entryRow.rawText, tags, kind.value);
      const lootKind = lootKindOf(entryRow.rawText, tags, kind.by === 'rules' ? undefined : kind.value);
      const guaranteed =
        firstRecord && isUndoneKind(lootKind)
          ? { ...settled, loot: withFirstRecordLoot(settled.loot, theme) }
          : settled;
      // 회복 드랍의 회복 칭호·모습도 같은 종류로 본다 (결정기가 정한 종류만 기록에 붙인다)
      const record = kind.by === 'decider' ? { ...entryRecord, kind: kind.value } : entryRecord;
      const dropped = recoveryDrop ? withRecoveryDrop(guaranteed, theme, record) : guaranteed;
      return {
        ...dropped,
        loot: rollLoot(dropped.loot, {
          userId,
          date: entryRow.date,
          minute: lootMinute,
          kind: lootKind,
          theme,
          history: lootHistory,
          skillGains: skillGainsFor({ rawText: entryRow.rawText, tags, date: entryRow.date, kind: kind.value }, skillsBefore),
          planKept: (planned?.bonusXp ?? 0) > 0,
          recovered: recoversFromTired(moodBefore, record, writtenNow),
        }),
      };
    };
    const generationInput: AdventureGenerationInput = {
      rawText: entryRow.rawText,
      moodTags: JSON.parse(entryRow.moodTagsJson),
      activityTags: JSON.parse(entryRow.activityTagsJson),
      date: entryRow.date,
      locale: 'ko-KR',
      profile: {
        // 임시 닉네임(모험가384920)은 이야기에 부르지 않는다
        displayName: !user || (termsOn() && user.nicknamePick) ? NICKNAME_FALLBACK : shownName(user, termsOn()),
        level: profile?.level ?? 1,
        className: classNameFor(theme, profile?.level ?? 1),
        streakDays: streak,
      },
      theme: themeId,
      stillOverseas,
      recentStories,
      recentTitles: recentRows.map((r) => r.title),
    };
    // 계획 (docs/GAME_SYSTEM.md 20절, game/planLink.ts). 계획 묻기("그대로 했어·바꿔서 했어")로 남긴 기록이면 그 계획을 끝낸
    // 기록이다 — 보너스를 바로 정한다. 아니면 열린 계획의 이름을 기록과 견주고(서버 안에서만, 결정기에는 넘기지 않는다),
    // 할 일 기록이면 그 내용을 계획 하나로 넣는다. 보너스 경험치는 xpGained에 더한다
    const checkedPlan = db.select().from(plans).where(and(eq(plans.userId, userId), eq(plans.entryId, entryRow.id))).get();
    const openPlans = checkedPlan ? [] : openPlansFor(db, userId, entryRow, localMin);
    type PlanOutcome = { link: RecordPlanLink | null; bonusXp: number; info: StatDecisionRecord['planLink'] | null };
    const checkedOutcome: PlanOutcome | null = checkedPlan
      ? (() => {
          const bonus = planBonusFor(db, userId, checkedPlan, entryRow, checkedPlan.status === 'changed' ? 'changed' : 'kept');
          db.update(plans).set({ bonusXp: bonus.xp }).where(eq(plans.id, checkedPlan.id)).run();
          return {
            link: { done: { id: checkedPlan.id, title: checkedPlan.title, bonusXp: bonus.xp } },
            bonusXp: bonus.xp,
            info: { planId: checkedPlan.id, by: 'plan_check', bonusXp: bonus.xp, ...(bonus.noBonus ? { noBonus: bonus.noBonus } : {}) },
          };
        })()
      : null;
    /**
     * 종류가 정해진 뒤 한 번 — 할 일이면 계획을 넣고, 한 일이면 끝낸 계획을 닫는다.
     * 능력치 칸(보너스 경험치)과 이야기 칸(계획을 지킨 날의 전리품)이 함께 쓰므로 먼저 온 쪽이 정한 값을 나눠 쓴다
     */
    let plannedOnce: PlanOutcome | null = checkedOutcome;
    const settlePlans = (d: Decided): PlanOutcome => (plannedOnce ??= closePlans(d));
    const closePlans = (d: Decided): PlanOutcome => {
      // 채우는 동안 기록(이나 계정)을 지웠으면 원문에서 나온 계획을 다시 만들지 않는다
      if (!db.select({ id: entries.id }).from(entries).where(eq(entries.id, entryRow.id)).get()) return { link: null, bonusXp: 0, info: null };
      if (d.kind.value === 'plan') {
        const made = makePlanFromRecord(db, userId, entryRow, localMin);
        return { link: { made: madeLink(made) }, bonusXp: 0, info: { planId: made.id, by: 'made', bonusXp: 0 } };
      }
      const done = planDoneBy(openPlans, entryRow, d.kind.value, localMin);
      if (done) {
        const bonus = planBonusFor(db, userId, done, entryRow);
        if (claimPlanForEntry(db, done.id, entryRow.id, bonus.xp)) {
          return {
            link: { done: { id: done.id, title: done.title, bonusXp: bonus.xp } },
            bonusXp: bonus.xp,
            info: { planId: done.id, by: 'rules', bonusXp: bonus.xp, ...(bonus.noBonus ? { noBonus: bonus.noBonus } : {}) },
          };
        }
      }
      return { link: null, bonusXp: 0, info: null };
    };
    const planJsonOf = (o: PlanOutcome) => (o.link ? JSON.stringify(o.link) : null);

    // 결정기는 기록마다 한 번 — 능력치와 기록 종류를 같은 요청에서 묻는다 (decide()는 던지지 않지만 혹시 몰라 막는다)
    const decided: Promise<Decided> = statDecider
      .decide(generationInput)
      .catch((error: unknown): StatDecision => ({
        statDeltas: null,
        record: { decidedBy: 'fallback', fallbackReason: 'call_failed', error: errorKind(error) },
        kind: null,
      }))
      .then((decision) => {
        ops.statsDecided(decision.record);
        return { decision, kind: settleEntryKind(decision.kind, entryRow.rawText, tags) };
      });
    // 키워드 엔진·번역 묶음은 종류가 정해질 때까지 기다린다 (OpenAI 번역은 기다리지 않고 함께 부른다)
    const storyInput: AdventureGenerationInput = { ...generationInput, entryKind: decided.then((d) => d.kind.value) };
    const makeStory = async () => {
      const made = await generateAdventure(provider, storyInput);
      ops.storyMade(made);
      return made;
    };
    const rememberKind = (kind: SettledKind) =>
      db
        .update(entries)
        .set({ kind: kind.by === 'decider' ? kind.value : null })
        .where(eq(entries.id, entryRow.id))
        .run();
    // early: 키워드 엔진 값으로 먼저 저장·응답하고, 능력치와 이야기는 끝나는 대로 그 칸을 고친다.
    // 보상(경험치·별가루)이 키워드 엔진 값인 프로바이더(openai·mock)만 이렇게 나눌 수 있다.
    if (early && provider.storyOnly) {
      // 먼저 보내는 값은 원문 규칙의 종류로 — 결정기가 다른 종류로 정하면 능력치 칸(경험치·별가루·숙련도 포함)이 고친다
      const base = await keywordEngine.generate({ ...generationInput, entryKind: ruleKind.value });
      const adventureId = crypto.randomUUID();
      const toResult = (output: typeof base, kind: SettledKind, planned: PlanOutcome | null) =>
        withLoot(
          outputToAdventureResult({ output, theme, id: adventureId, entryId: entryRow.id, date: entryRow.date }),
          kind,
          planned,
        );
      const draft = toResult(base, ruleKind, checkedOutcome);
      // 버프는 기록 경험치에만 — 계획 완수 보너스를 더하기 전에 잰다 (GAME_SYSTEM 24절)
      const draftBoost = boostOf(draft.xpGained);
      // 계획 묻기로 남긴 기록은 보너스가 처음부터 정해져 있다
      draft.xpGained += checkedOutcome?.bonusXp ?? 0;
      const now = new Date().toISOString();
      await db.insert(adventures).values({
        id: adventureId,
        userId,
        entryId: entryRow.id,
        date: entryRow.date,
        themeId,
        title: draft.title,
        subtitle: draft.subtitle,
        narrativeJson: JSON.stringify(draft.narrative),
        statDeltasJson: statDeltasToJson(draft.statDeltas),
        xpGained: draft.xpGained + draftBoost,
        streakBonusXp: streakBonus,
        boostBonusXp: draftBoost,
        currencyGained: draft.currencyGained,
        lootJson: lootToJson(draft.loot),
        titleSlot: draft.titleSlot,
        titleBadge: '',
        privacyWarningsJson: JSON.stringify(privacyWarnings),
        shareCardText: draft.shareCardText,
        heroTheme: draft.heroTheme,
        generatedBy: keywordEngine.name,
        skillGainsJson: JSON.stringify(skillGainsForEntry(db, userId, entryRow, ruleKind.value)),
        planJson: checkedOutcome ? planJsonOf(checkedOutcome) : null,
        statsPending: true,
        storyPending: true,
        isSaved: false,
        isShared: false,
        createdAt: now,
        updatedAt: now,
      });
      markRecordStep(userId, entryRow);
      countQuests(userId, entryRow, adventureId, draft.statDeltas);

      const work: LateWork = {
        stats: finishPart(adventureId, 'stats', async () => {
          const d = await decided;
          // 종류가 규칙과 다르면 보상(경험치·별가루·키워드 능력치)도 그 종류로 다시 센다
          const keyword =
            d.kind.value === ruleKind.value
              ? base
              : await keywordEngine.generate({ ...generationInput, entryKind: d.kind.value });
          const stats = statsFor(d, keyword.statDeltas);
          const planned = settlePlans(d);
          const result = toResult({ ...keyword, statDeltas: stats.statDeltas }, d.kind, planned);
          // 결정기가 키워드 밖의 쉼·걷기·만남을 알아봤으면 퀘스트가 더 움직일 수 있다 (달성은 더해지기만 한다)
          countQuests(userId, entryRow, adventureId, result.statDeltas);
          rememberKind(d.kind);
          return {
            statDeltasJson: statDeltasToJson(result.statDeltas),
            statDecisionJson: JSON.stringify({ ...stats.record, ...(planned.info ? { planLink: planned.info } : {}) }),
            xpGained: result.xpGained + boostOf(result.xpGained) + planned.bonusXp,
            boostBonusXp: boostOf(result.xpGained),
            currencyGained: result.currencyGained,
            skillGainsJson: JSON.stringify(skillGainsForEntry(db, userId, entryRow, d.kind.value)),
            planJson: planJsonOf(planned),
          };
        }),
        story: finishPart(adventureId, 'story', async () => {
          const { output, generatedBy } = await makeStory();
          const d = await decided;
          const story = toResult(output, d.kind, settlePlans(d));
          return {
            title: story.title,
            subtitle: story.subtitle,
            narrativeJson: JSON.stringify(story.narrative),
            lootJson: lootToJson(story.loot),
            titleSlot: story.titleSlot,
            shareCardText: story.shareCardText,
            heroTheme: story.heroTheme,
            generatedBy,
          };
        }),
      };
      const allDone = Promise.all(Object.values(work));
      lateWork.set(adventureId, work);
      void allDone.then(() => lateWork.delete(adventureId));
      ops.track(allDone);

      await Promise.race([allDone, delay(EARLY_GRACE_MS)]);
      const row = await db.select().from(adventures).where(eq(adventures.id, adventureId)).get();
      return generateResponse(row!);
    }

    const [{ output, generatedBy }, d] = await Promise.all([makeStory(), decided]);

    // 4) 검증된 출력 → 도메인 타입 → 저장 (아직 미저장 상태: isSaved=false)
    //    결정기가 정하지 못했으면 프로바이더의 statDeltas를 쓴다 (mock·openai면 키워드 엔진 값)
    const adventureId = crypto.randomUUID();
    const stats = statsFor(d, output.statDeltas);
    const statDecision = { ...d.decision, record: stats.record };
    const planned = settlePlans(d);
    const adventure = withLoot(
      outputToAdventureResult({
        output: { ...output, statDeltas: stats.statDeltas },
        theme,
        id: adventureId,
        entryId: entryRow.id,
        date: entryRow.date,
      }),
      d.kind,
      planned,
    );
    const skillGains = skillGainsForEntry(db, userId, entryRow, d.kind.value);
    adventure.privacyWarnings = privacyWarnings;
    adventure.skillGains = skillGains;
    if (d.kind.by === 'decider') adventure.entryKind = d.kind.value;
    rememberKind(d.kind);
    // claude·local은 LLM이 경험치를 정한다 — 한 일이 없는 기록은 키워드 엔진과 같은 값으로 맞춘다
    if (generatedBy === 'claude' || generatedBy === 'local') {
      adventure.xpGained = (isUndoneKind(d.kind.value) ? RECORD_XP_RULES.undone : adventure.xpGained) + streakBonus;
    }
    if (streakBonus > 0) adventure.streakBonusXp = streakBonus;
    // 버프는 기록 경험치에만 — 계획 완수 보너스를 더하기 전에 잰다 (GAME_SYSTEM 24절)
    const boostBonus = boostOf(adventure.xpGained);
    if (boostBonus > 0) {
      adventure.xpGained += boostBonus;
      adventure.boostBonusXp = boostBonus;
    }
    adventure.xpGained += planned.bonusXp;
    if (planned.link) adventure.plan = planned.link;
    if (planned.info) statDecision.record = { ...statDecision.record, planLink: planned.info };

    const now = new Date().toISOString();
    await db.insert(adventures).values({
      id: adventureId,
      userId,
      entryId: entryRow.id,
      date: entryRow.date,
      themeId,
      title: adventure.title,
      subtitle: adventure.subtitle,
      narrativeJson: JSON.stringify(adventure.narrative),
      statDeltasJson: statDeltasToJson(adventure.statDeltas),
      xpGained: adventure.xpGained,
      streakBonusXp: streakBonus,
      boostBonusXp: boostBonus,
      currencyGained: adventure.currencyGained,
      lootJson: lootToJson(adventure.loot),
      titleSlot: adventure.titleSlot,
      titleBadge: '',
      privacyWarningsJson: JSON.stringify(privacyWarnings),
      shareCardText: adventure.shareCardText,
      heroTheme: adventure.heroTheme,
      generatedBy,
      statDecisionJson: JSON.stringify(statDecision.record),
      skillGainsJson: JSON.stringify(skillGains),
      planJson: planJsonOf(planned),
      isSaved: false,
      isShared: false,
      createdAt: now,
      updatedAt: now,
    });
    markRecordStep(userId, entryRow);
    const questTouches = countQuests(userId, entryRow, adventureId, adventure.statDeltas);
    if (questTouches.length > 0) adventure.quests = questTouches;

    // 보상은 저장/공유 시점에 적용 — 여기서는 예상치(projection)만 응답
    return {
      adventure,
      profileDelta: { xpGained: adventure.xpGained, currencyGained: adventure.currencyGained },
      inventoryDelta: adventure.loot.map((l) => ({
        itemId: l.id,
        name: l.name,
        quantityAdded: l.quantity,
      })),
      privacyWarnings,
      generatedBy,
      statsDecidedBy: statDecision.record.decidedBy,
    };
  }

  app.post('/adventures/generate', async (c) => {
    const parsed = await parseBody(c, generateSchema);
    if (!parsed.ok) return parsed.response;
    const userId = currentUserId(c);
    const data = parsed.data;

    // 1) 기록 확보 (기존 entry 로드 또는 신규 생성)
    let entryRow: EntryRow;
    if (data.entryId) {
      const row = await db.select().from(entries).where(eq(entries.id, data.entryId)).get();
      if (!row || row.userId !== userId) {
        return errorResponse(c, 404, 'not_found', '기록을 찾을 수 없어요.');
      }
      entryRow = row;
    } else {
      // 지운 기록의 id로 다시 보냈다 (오프라인 대기열) — 되살리지 않는다. 앱은 410을 받으면 그 일을 버린다
      const gone = data.id ? deletedEntryOwner(db, data.id) : null;
      if (gone) {
        return gone === userId
          ? errorResponse(c, 410, 'entry_deleted', '지운 기록이에요.')
          : errorResponse(c, 409, 'entry_id_taken', '이미 쓰인 기록 id예요.');
      }
      const sent = data.id ? await db.select().from(entries).where(eq(entries.id, data.id)).get() : undefined;
      if (sent) {
        // 같은 id로 다시 보냈다 — 이미 만든 결과를 준다 (만들기 전에 끊겼으면 이제 만든다)
        if (sent.userId !== userId) return errorResponse(c, 409, 'entry_id_taken', '이미 쓰인 기록 id예요.');
        const made = await db
          .select({ id: adventures.id })
          .from(adventures)
          .where(eq(adventures.entryId, sent.id))
          .orderBy(desc(adventures.createdAt))
          .get();
        const row = made ? await loadAdventure(made.id) : undefined;
        if (row) return c.json(generateResponse(row), 200);
        entryRow = sent;
      } else {
        const { row } = await insertEntry(
          userId,
          {
            rawText: data.rawText!,
            moodTags: data.moodTags,
            activityTags: data.activityTags,
            attachmentMetadata: data.attachmentMetadata,
            date: data.date,
            visibility: 'private',
            consent: data.consent,
          },
          { id: data.id, writtenAt: data.writtenAt },
        );
        entryRow = row;
      }
    }

    // 이미 있던 기록을 그 동의 없이 다시 보냈다 (그사이 거절했다). 한번 비운 것은 다시 채우지 않는다
    if (entryRow.consentId !== null && entryRow.consentId !== data.consent) {
      db.update(entries).set({ consentId: null }).where(eq(entries.id, entryRow.id)).run();
      db.update(plans).set({ consentId: null }).where(eq(plans.sourceEntryId, entryRow.id)).run();
      entryRow = { ...entryRow, consentId: null };
    }
    return c.json(await generateForEntry(userId, entryRow, data.early, { localMin: data.localMin }), 201);
  });

  app.get('/adventures', async (c) => {
    const rows = await db
      .select()
      .from(adventures)
      .where(
        and(
          eq(adventures.userId, currentUserId(c)),
          or(eq(adventures.isSaved, true), eq(adventures.isShared, true)),
        ),
      )
      .orderBy(desc(adventures.date), desc(adventures.createdAt))
      .all();
    return c.json({ adventures: rows.map(adventureRowToResult) });
  });

  async function loadAdventure(id: string): Promise<AdventureRow | undefined> {
    const row = await db.select().from(adventures).where(eq(adventures.id, id)).get();
    if (!row || pendingParts(row).length === 0 || lateWork.has(id)) return row;
    // 채우던 서버가 다시 시작돼 뒤 작업을 잃었다 — 키워드 엔진 값으로 끝낸다
    db.update(adventures)
      .set({ statsPending: false, storyPending: false, updatedAt: new Date().toISOString() })
      .where(eq(adventures.id, id))
      .run();
    return { ...row, statsPending: false, storyPending: false };
  }

  async function ownedAdventure(c: Context<AppEnv>) {
    const id = c.req.param('id');
    if (!id) return null;
    const row = await loadAdventure(id);
    if (!row || row.userId !== currentUserId(c)) return null;
    return row;
  }

  /** 뒤 작업이 다 끝날 때까지 기다린 행. 저장·공유는 이것으로 보상과 광장 카드를 만든다 */
  async function settledAdventure(c: Context<AppEnv>) {
    const row = await ownedAdventure(c);
    const work = row ? lateWork.get(row.id) : undefined;
    if (!row || !work) return row;
    await Promise.all(Object.values(work));
    return (await loadAdventure(row.id)) ?? null;
  }

  app.get('/adventures/:id', async (c) => {
    const row = await ownedAdventure(c);
    if (!row) return errorResponse(c, 404, 'not_found', '모험을 찾을 수 없어요.');
    return c.json({ adventure: adventureRowToResult(row) });
  });

  /**
   * 긴 기다림(long-poll): pending에 적은 부분 중 하나라도 끝나면(또는 timeoutMs가 지나면) 그때의 모험을 준다.
   * 앱은 돌아온 adventure.pending이 빌 때까지 다시 부른다.
   */
  const waitQuerySchema = z.object({
    pending: z
      .string()
      .optional()
      .transform((v) => (v ?? 'stats,story').split(',').filter((p): p is AdventurePart => p === 'stats' || p === 'story')),
    timeoutMs: z.coerce.number().int().min(0).max(WAIT_MAX_MS).default(WAIT_DEFAULT_MS),
  });

  app.get('/adventures/:id/wait', async (c) => {
    const query = waitQuerySchema.safeParse(c.req.query());
    if (!query.success) return errorResponse(c, 400, 'validation_error', '기다릴 부분이나 시간이 올바르지 않아요.');
    const row = await ownedAdventure(c);
    if (!row) return errorResponse(c, 404, 'not_found', '모험을 찾을 수 없어요.');

    const now = pendingParts(row);
    const work = lateWork.get(row.id);
    // 앱이 아직 기다린다고 아는 부분이 이미 끝났으면 바로 준다
    const waiting = query.data.pending.filter((p) => now.includes(p));
    if (!work || waiting.length < query.data.pending.length || waiting.length === 0) {
      return c.json({ adventure: adventureRowToResult(row) });
    }
    await Promise.race([...waiting.map((p) => work[p] ?? Promise.resolve()), delay(query.data.timeoutMs)]);
    const latest = await loadAdventure(row.id);
    return c.json({ adventure: adventureRowToResult(latest ?? row) });
  });

  /**
   * 최초 저장 플립 — 조건부 UPDATE로 원자적으로 isSaved를 세운다.
   * 동시 요청이 몰려도 changes>0인 요청 하나만 보상을 적용한다 (이중 보상 방지).
   */
  function flipSavedOnce(adventureId: string): boolean {
    const res = db
      .update(adventures)
      .set({ isSaved: true, updatedAt: new Date().toISOString() })
      .where(and(eq(adventures.id, adventureId), eq(adventures.isSaved, false)))
      .run();
    return res.changes > 0;
  }

  /** 나만 보기로 저장 — 처음 저장하는 요청만 보상한다. 번역이 끝난 행으로 부른다 */
  function saveAdventureOnce(row: AdventureRow) {
    const result = adventureRowToResult({ ...row, isSaved: true });
    if (!flipSavedOnce(row.id)) return { adventure: result, profileDelta: null, inventoryDelta: null };
    const { profileDelta, inventoryDelta } = applyAdventureRewards(db, row.userId, result);
    return { adventure: result, profileDelta, inventoryDelta };
  }

  app.post('/adventures/:id/save', async (c) => {
    // 전리품이 번역에서 정해지므로, 번역이 끝난 뒤의 값으로 보상한다
    const row = await settledAdventure(c);
    if (!row) return errorResponse(c, 404, 'not_found', '모험을 찾을 수 없어요.');
    return c.json(saveAdventureOnce(row));
  });

  app.post('/adventures/:id/share', async (c) => {
    // 광장 카드는 번역된 제목·서사로 만든다 (키워드 엔진 자리값이 광장에 나가지 않게)
    const row = await settledAdventure(c);
    if (!row) return errorResponse(c, 404, 'not_found', '모험을 찾을 수 없어요.');
    const userId = currentUserId(c);
    const band = bandOf(userId);
    if (!canWritePlaza(band) && !ageUnasked(band, termsOn())) {
      // 나이를 묻기 전의 옛 앱은 이 거절을 받으면 쌓아 둔 기록을 버린다 — 일지에는 남도록 나만 보기로 저장해 둔다
      saveAdventureOnce(row);
      return errorResponse(c, 403, 'age_required', AGE_DENIAL_MESSAGE.age_required);
    }
    const now = new Date().toISOString();
    const adventure = adventureRowToResult({ ...row, isSaved: true, isShared: true });

    // 1) 보상은 최초 저장 플립에 성공한 요청만 1회 적용
    let profileDelta = null;
    let inventoryDelta = null;
    if (flipSavedOnce(row.id)) {
      const rewards = applyAdventureRewards(db, userId, adventure);
      profileDelta = rewards.profileDelta;
      inventoryDelta = rewards.inventoryDelta;
    }

    // 2) 공유 플립에 성공한 요청만 피드 포스트를 만든다 (unique(adventureId)가 최후 방어선)
    const shareFlip = db
      .update(adventures)
      .set({ isShared: true, updatedAt: now })
      .where(and(eq(adventures.id, row.id), eq(adventures.isShared, false)))
      .run();

    if (shareFlip.changes > 0) {
      // 공유 카드 생성 — 판타지 필드만 사용, rawText는 구조적으로 유입될 수 없다
      const user = await db.select().from(users).where(eq(users.id, userId)).get();
      await db
        .insert(feedPosts)
        .values({
          id: crypto.randomUUID(),
          userId,
          adventureId: row.id,
          authorName: user ? shownName(user, termsOn()) : NICKNAME_FALLBACK,
          authorAvatar: user?.avatarKey ?? '🧑‍🎓',
          authorColorRole: 'will',
          // 카드는 그 기록을 쓴 때의 테마로 그린다 (나중에 테마를 바꿔도 이미 올린 카드는 그대로)
          themeId: adventure.themeId,
          adventureTitle: adventure.title,
          summaryJson: JSON.stringify(adventure.narrative.slice(0, 3)),
          statTagsJson: JSON.stringify(statTagsFor(adventure)),
          lootTagsJson: JSON.stringify(lootTagsFor(adventure)),
          imageVariant: adventure.heroTheme,
          visibility: 'public',
          seedReactionsJson: JSON.stringify({ cheer: 1 }),
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();
    }

    const postRow = cards(eq(feedPosts.adventureId, row.id)).get();
    return c.json({
      adventure,
      post: postRow ? feedPostRowToFeedPost(postRow, {}, 0, userId) : null,
      profileDelta,
      inventoryDelta,
    });
  });

  /** 광장에서 내리기 — 광장 카드만 내리고 기록은 나만 보기로 남긴다 (보상은 그대로). 다시 올리면 새 카드다 */
  app.delete('/adventures/:id/share', async (c) => {
    const result = unshareAdventure(db, currentUserId(c), c.req.param('id'));
    if (result.kind === 'not_found') return errorResponse(c, 404, 'not_found', '모험을 찾을 수 없어요.');
    const row = await loadAdventure(c.req.param('id'));
    return c.json({ adventure: row ? adventureRowToResult(row) : null, removed: result.removed });
  });

  // ── 계획 (계획 탭) — 묻기 답은 위 보통 기록 흐름을 그대로 탄다 ──
  registerPlanRoutes(app, { db, insertEntry, generateForEntry, saveAdventureOnce, today });

  // ── 피드 — sanitize된 콘텐츠만, rawText 절대 노출 금지 ───────

  async function reactionCountsFor(postId: string): Promise<Partial<ReactionCounts>> {
    const rows = await db
      .select({ type: reactions.type, count: sql<number>`count(*)` })
      .from(reactions)
      .where(eq(reactions.postId, postId))
      .groupBy(reactions.type)
      .all();
    return Object.fromEntries(rows.map((r) => [r.type, r.count]));
  }

  /**
   * 만 14세 미만이 전에 올린 카드와 댓글은 지우지 않고 남에게만 감춘다 (광장 글도 같다, plaza/routes.ts).
   * 카드에 한 응원·댓글도 없는 글처럼 답한다. users를 함께 읽는 쿼리에 붙인다
   */
  const authorShown = or(isNull(users.ageBand), ne(users.ageBand, 'under14'));

  /** 공유 카드. 닉네임이 켜지면 글쓴이는 카드에 적어 둔 author_name이 아니라 지금 닉네임이다 (author_name은 앞 버전이 읽는다) */
  const cards = (where: SQL | undefined) =>
    db
      .select({
        ...getTableColumns(feedPosts),
        authorName: termsOn() ? sql<string>`coalesce(${users.nickname}, ${NICKNAME_FALLBACK})` : sql<string>`${feedPosts.authorName}`,
      })
      .from(feedPosts)
      .innerJoin(users, eq(users.id, feedPosts.userId))
      .where(where);

  const shownFeedPost = (postId: string) => cards(and(eq(feedPosts.id, postId), authorShown)).get();

  async function commentCountFor(postId: string): Promise<number> {
    const row = await db
      .select({ count: sql<number>`count(*)` })
      .from(comments)
      .innerJoin(users, eq(users.id, comments.userId))
      .where(and(eq(comments.postId, postId), authorShown))
      .get();
    return row?.count ?? 0;
  }

  app.get('/feed', async (c) => {
    const userId = currentUserId(c);
    const rows = cards(and(eq(feedPosts.visibility, 'public'), authorShown))
      .orderBy(desc(feedPosts.createdAt))
      .limit(50)
      .all();
    const posts = [];
    for (const row of rows) {
      posts.push(
        feedPostRowToFeedPost(row, await reactionCountsFor(row.id), await commentCountFor(row.id), userId),
      );
    }
    return c.json({ posts });
  });

  const reactionTypeSchema = z.enum(['blessing', 'potion', 'cheer']);

  app.post('/feed/:postId/reactions', async (c) => {
    const parsed = await parseBody(c, z.object({ type: reactionTypeSchema }));
    if (!parsed.ok) return parsed.response;
    const postId = c.req.param('postId');
    const post = shownFeedPost(postId);
    if (!post) return errorResponse(c, 404, 'not_found', '게시물을 찾을 수 없어요.');
    await db
      .insert(reactions)
      .values({
        id: crypto.randomUUID(),
        postId,
        userId: currentUserId(c),
        type: parsed.data.type,
        createdAt: new Date().toISOString(),
      })
      .onConflictDoNothing();
    return c.json({
      post: feedPostRowToFeedPost(post, await reactionCountsFor(postId), await commentCountFor(postId), currentUserId(c)),
    });
  });

  app.delete('/feed/:postId/reactions/:type', async (c) => {
    const type = reactionTypeSchema.safeParse(c.req.param('type'));
    if (!type.success) return errorResponse(c, 400, 'validation_error', '알 수 없는 리액션이에요.');
    const postId = c.req.param('postId');
    const userId = currentUserId(c);
    await db
      .delete(reactions)
      .where(and(eq(reactions.postId, postId), eq(reactions.userId, userId), eq(reactions.type, type.data)));
    // 거두기는 감춘 카드·광장이 닫힌 사람도 된다. 카드 내용은 볼 수 있는 사람에게만 준다
    const post = canReadPlaza(bandOf(userId)) ? shownFeedPost(postId) : undefined;
    if (!post) return errorResponse(c, 404, 'not_found', '게시물을 찾을 수 없어요.');
    return c.json({
      post: feedPostRowToFeedPost(post, await reactionCountsFor(postId), await commentCountFor(postId), userId),
    });
  });

  app.get('/feed/:postId/comments', async (c) => {
    const postId = c.req.param('postId');
    if (!shownFeedPost(postId)) return c.json({ comments: [] });
    const rows = await db
      .select({ comment: comments, author: users })
      .from(comments)
      .innerJoin(users, eq(comments.userId, users.id))
      .where(and(eq(comments.postId, postId), authorShown))
      .orderBy(desc(comments.createdAt))
      .all();
    return c.json({
      comments: rows.map(({ comment, author }) => ({
        id: comment.id,
        body: comment.body,
        author: { name: shownName(author, termsOn()), avatar: author.avatarKey },
        createdAt: comment.createdAt,
      })),
    });
  });

  app.post('/feed/:postId/comments', async (c) => {
    const parsed = await parseBody(c, z.object({ body: z.string().min(1).max(300) }));
    if (!parsed.ok) return parsed.response;
    const postId = c.req.param('postId');
    const post = shownFeedPost(postId);
    if (!post) return errorResponse(c, 404, 'not_found', '게시물을 찾을 수 없어요.');
    const id = crypto.randomUUID();
    await db.insert(comments).values({
      id,
      postId,
      userId: currentUserId(c),
      body: parsed.data.body,
      createdAt: new Date().toISOString(),
    });
    return c.json({ id }, 201);
  });

  // ── 캐릭터 / 인벤토리 / 월드 ────────────────────────────────

  app.get('/character', async (c) => {
    const profile = await profileOf(currentUserId(c));
    if (!profile) return errorResponse(c, 404, 'not_found', '프로필을 찾을 수 없어요.');
    return c.json({
      profile,
      stats: profile.stats,
      recentUnlocks: profile.titleKeys.slice(0, 3).map((key, i) => ({
        name: profile.titles[i],
        effect: TITLE_EFFECTS[key] ?? '새로운 칭호!',
      })),
      inventoryPreview: profile.inventory.slice(0, 4),
      worldProgress: profile.worldAreas,
    });
  });

  app.get('/inventory', async (c) => {
    const profile = await profileOf(currentUserId(c));
    if (!profile) return errorResponse(c, 404, 'not_found', '프로필을 찾을 수 없어요.');
    return c.json({
      currency: { stardust: profile.stardust, memoryStones: profile.memoryStones },
      items: profile.inventory,
      titleKeys: profile.titleKeys,
      titles: profile.titles,
    });
  });

  app.get('/inventory/:itemId', async (c) => {
    const userId = currentUserId(c);
    const itemId = c.req.param('itemId');
    if (!isLootId(itemId)) return errorResponse(c, 404, 'not_found', '아이템을 찾을 수 없어요.');
    const profile = await db.select().from(profiles).where(eq(profiles.userId, userId)).get();
    const owned = await db
      .select()
      .from(userInventory)
      .where(and(eq(userInventory.userId, userId), eq(userInventory.itemId, itemId)))
      .get();
    return c.json({ item: themedLoot(itemId, owned?.quantity ?? 0, getThemeText(profile?.themeId)) });
  });

  app.get('/world', async (c) => {
    const profile = await profileOf(currentUserId(c));
    if (!profile) return errorResponse(c, 404, 'not_found', '프로필을 찾을 수 없어요.');
    return c.json({ areas: profile.worldAreas });
  });

  return app;
}
