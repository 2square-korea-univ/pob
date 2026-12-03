import { and, desc, eq, notLike, or, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import crypto from 'node:crypto';
import { z } from 'zod';

import { detectPrivacyWarnings, STARTER_RECORD_TAG, todayIso } from '../../packages/shared/src/index.js';
import { AnonymousAuthProvider, currentUserId, issueToken, requireUser } from './auth.js';
import type { DB } from './db/index.js';
import {
  adventures,
  comments,
  entries,
  feedPosts,
  inventoryItems,
  profiles,
  reactions,
  userInventory,
  users,
} from './db/schema.js';
import { errorResponse, parseBody } from './errors.js';
import {
  ReactionCounts,
  adventureRowToResult,
  feedPostRowToFeedPost,
  loadUserProfile,
} from './game/serialize.js';
import { applyAdventureRewards } from './game/rewards.js';
import { createStarterData } from './game/starter.js';
import { DisabledStatDecider, type StatDecider } from './llm/jev/index.js';
import type { AdventureGenerationInput, AdventureGenerationProvider } from './llm/provider.js';
import { generateAdventure, outputToAdventureResult, RECENT_STORY_LIMIT } from './llm/provider.js';
import type { RateLimitRule } from './middleware/rateLimit.js';
import { keyByIp, keyByUserOrIp, rateLimit } from './middleware/rateLimit.js';

const SERVICE_VERSION = '0.1.0';

/** 칭호 → 축복 효과 (캐릭터 화면 "최근 해금" 카드) */
const TITLE_EFFECTS: Record<string, string> = {
  '철벽의 수련자': '방어력이 +5%',
  '비를 뚫고 출근한 자': '의지가 +3%',
  '모닥불의 동료': '회복력이 +5%',
};

type AppEnv = { Variables: { userId: string } };

type RateLimitBucket = 'auth' | 'generate' | 'reaction' | 'comment';

/** 기본 레이트리밋 규칙 — 셀프호스팅 규모에 맞춘 관대한 상한이다. */
const DEFAULT_RATE_LIMITS: Record<RateLimitBucket, RateLimitRule> = {
  auth: { windowMs: 5 * 60 * 1000, max: 10 }, // 5분당 IP 10회 — 익명 계정 남발 방지
  generate: { windowMs: 60 * 1000, max: 8 }, // 1분당 유저 8회 — 모험 생성(LLM 호출) 남발 방지
  reaction: { windowMs: 60 * 1000, max: 60 }, // 1분당 유저 60회
  comment: { windowMs: 60 * 1000, max: 20 }, // 1분당 유저 20회
};

const MAX_BODY_BYTES = 64 * 1024; // 64KB

export interface AppDeps {
  db: DB;
  jwtSecret: string;
  corsOrigin: string;
  provider: AdventureGenerationProvider;
  /** 능력치 결정기 (llm/stats.ts). 생략하면 꺼진 결정기 — 프로바이더가 쓴 statDeltas를 그대로 쓴다 */
  statDecider?: StatDecider;
  quiet?: boolean;
  /** false로 넘기면 레이트리밋을 완전히 비활성화한다 (기본은 DEFAULT_RATE_LIMITS 사용). */
  rateLimits?: false | Partial<Record<RateLimitBucket, RateLimitRule>>;
  /**
   * true면 리버스 프록시(Cloudflare Tunnel 등)가 심어주는 클라이언트 IP 헤더를 신뢰한다.
   * 포트가 직접 노출된 환경에서 true로 설정하면 헤더 스푸핑으로 rate limit을 우회당할 수 있다.
   * 기본 false.
   */
  trustProxy?: boolean;
}

export function createApp({
  db,
  jwtSecret,
  corsOrigin,
  provider,
  statDecider = new DisabledStatDecider(),
  quiet,
  rateLimits,
  trustProxy = false,
}: AppDeps) {
  const app = new Hono<AppEnv>();
  const anonymousAuth = new AnonymousAuthProvider();

  const limits: Record<RateLimitBucket, RateLimitRule> | null =
    rateLimits === false
      ? null
      : { ...DEFAULT_RATE_LIMITS, ...(rateLimits ?? {}) };

  const byIp = keyByIp(trustProxy);
  const byUserOrIp = keyByUserOrIp(trustProxy);

  if (!quiet) app.use(logger());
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
    if (contentLength && Number(contentLength) > MAX_BODY_BYTES) {
      return errorResponse(
        c,
        413,
        'payload_too_large',
        '요청이 너무 커요. 조금 줄여서 다시 보내 주세요.',
      );
    }
    await next();
  });

  app.onError((err, c) => {
    console.error('[api] unhandled error:', err);
    return errorResponse(c, 500, 'internal_error', '서버에서 문제가 발생했어요. 잠시 후 다시 시도해 주세요.');
  });
  app.notFound((c) => errorResponse(c, 404, 'not_found', '요청한 경로를 찾을 수 없어요.'));

  // ── 공개 엔드포인트 ─────────────────────────────────────────

  app.get('/health', (c) =>
    c.json({ ok: true, service: 'haru-dungeon-api', version: SERVICE_VERSION }),
  );

  if (limits) app.use('/auth/anonymous', rateLimit('auth', limits.auth, byIp));

  app.post('/auth/anonymous', async (c) => {
    const parsed = await parseBody(c, z.object({ deviceName: z.string().max(100).optional() }).default({}));
    if (!parsed.ok) return parsed.response;
    const { userId } = await anonymousAuth.authenticate(db, parsed.data);
    await createStarterData(db, userId);
    const token = await issueToken(db, jwtSecret, userId, parsed.data.deviceName);
    const user = await db.select().from(users).where(eq(users.id, userId)).get();
    const profile = await loadUserProfile(db, userId);
    return c.json({ token, user, profile }, 201);
  });

  // ── 이하 전부 인증 필요 ─────────────────────────────────────

  const auth = requireUser(db, jwtSecret);
  for (const path of ['/me', '/me/*', '/entries', '/entries/*', '/adventures', '/adventures/*', '/feed', '/feed/*', '/character', '/inventory', '/inventory/*', '/world']) {
    app.use(path, auth);
  }

  // 인증(userId 확정) 이후에만 유저 단위 레이트리밋을 걸 수 있다 — 라우트별로 메서드를 좁혀 등록한다.
  if (limits) {
    app.post('/adventures/generate', rateLimit('generate', limits.generate, byUserOrIp));
    app.post('/feed/:postId/reactions', rateLimit('reaction', limits.reaction, byUserOrIp));
    app.post('/feed/:postId/comments', rateLimit('comment', limits.comment, byUserOrIp));
  }

  app.get('/me', async (c) => {
    const userId = currentUserId(c);
    const user = await db.select().from(users).where(eq(users.id, userId)).get();
    const profile = await loadUserProfile(db, userId);
    return c.json({ user, profile });
  });

  app.put('/me/profile', async (c) => {
    const parsed = await parseBody(
      c,
      z.object({
        displayName: z.string().min(1).max(30).optional(),
        avatarKey: z.string().max(20).optional(),
      }),
    );
    if (!parsed.ok) return parsed.response;
    const userId = currentUserId(c);
    await db
      .update(users)
      .set({ ...parsed.data, updatedAt: new Date().toISOString() })
      .where(eq(users.id, userId));
    const profile = await loadUserProfile(db, userId);
    const user = await db.select().from(users).where(eq(users.id, userId)).get();
    return c.json({ user, profile });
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
  });

  async function insertEntry(userId: string, data: z.infer<typeof createEntrySchema>) {
    const warnings = detectPrivacyWarnings(data.rawText);
    const now = new Date().toISOString();
    const entryId = crypto.randomUUID();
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
      createdAt: now,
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

  // ── 모험 생성/조회/저장/공유 ────────────────────────────────

  const generateSchema = z
    .object({
      entryId: z.string().optional(),
      rawText: z.string().min(1).max(2000).optional(),
      moodTags: z.array(z.string().max(30)).max(10).default([]),
      activityTags: z.array(z.string().max(30)).max(10).default([]),
      attachmentMetadata: z.array(attachmentSchema).max(10).default([]),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(() => todayIso()),
      locale: z.literal('ko-KR').default('ko-KR'),
    })
    .refine((d) => d.entryId || d.rawText, { message: 'entryId 또는 rawText가 필요해요.' });

  app.post('/adventures/generate', async (c) => {
    const parsed = await parseBody(c, generateSchema);
    if (!parsed.ok) return parsed.response;
    const userId = currentUserId(c);
    const data = parsed.data;

    // 1) 기록 확보 (기존 entry 로드 또는 신규 생성)
    let entryRow: typeof entries.$inferSelect;
    if (data.entryId) {
      const row = await db.select().from(entries).where(eq(entries.id, data.entryId)).get();
      if (!row || row.userId !== userId) {
        return errorResponse(c, 404, 'not_found', '기록을 찾을 수 없어요.');
      }
      entryRow = row;
    } else {
      const { row } = await insertEntry(userId, {
        rawText: data.rawText!,
        moodTags: data.moodTags,
        activityTags: data.activityTags,
        attachmentMetadata: data.attachmentMetadata,
        date: data.date,
        visibility: 'private',
      });
      entryRow = row;
    }

    // 2) 생성 전 프라이버시 감지 (서버가 단일 진실 공급원)
    const privacyWarnings = detectPrivacyWarnings(entryRow.rawText);

    // 3) 프로바이더(제목·서사·칭호·전리품)와 능력치 결정기를 함께 부른다.
    //    서로 기다리지 않게 동시에 돌리고, decide()는 던지지 않는다.
    const profile = await db.select().from(profiles).where(eq(profiles.userId, userId)).get();
    const user = await db.select().from(users).where(eq(users.id, userId)).get();
    // 같은 사용자의 최근 이야기 — 번역이 같은 장면을 되풀이하지 않게 (판타지 필드만, 원문은 넣지 않는다).
    // 스타터 팩 예시 기록은 사용자가 쓴 이야기가 아니라서 뺀다.
    const recentStories = db
      .select({ title: adventures.title, narrativeJson: adventures.narrativeJson })
      .from(adventures)
      .innerJoin(entries, eq(entries.id, adventures.entryId))
      .where(
        and(
          eq(adventures.userId, userId),
          notLike(entries.activityTagsJson, `%${JSON.stringify(STARTER_RECORD_TAG)}%`),
        ),
      )
      .orderBy(desc(adventures.createdAt))
      .limit(RECENT_STORY_LIMIT)
      .all()
      .map((r) => ({ title: r.title, narrative: JSON.parse(r.narrativeJson) as string[] }));
    const generationInput: AdventureGenerationInput = {
      rawText: entryRow.rawText,
      moodTags: JSON.parse(entryRow.moodTagsJson),
      activityTags: JSON.parse(entryRow.activityTagsJson),
      date: entryRow.date,
      locale: 'ko-KR',
      profile: {
        displayName: user?.displayName ?? '모험가',
        level: profile?.level ?? 1,
        className: profile?.className ?? '탐험가',
        streakDays: profile?.streakDays ?? 0,
      },
      theme: 'normal',
      recentStories,
    };
    const [{ output, generatedBy }, statDecision] = await Promise.all([
      generateAdventure(provider, generationInput),
      statDecider.decide(generationInput),
    ]);

    // 4) 검증된 출력 → 도메인 타입 → 저장 (아직 미저장 상태: isSaved=false)
    //    결정기가 정하지 못했으면 프로바이더의 statDeltas를 쓴다 (mock·openai면 키워드 엔진 값)
    const adventureId = crypto.randomUUID();
    const adventure = outputToAdventureResult({
      output: { ...output, statDeltas: statDecision.statDeltas ?? output.statDeltas },
      record: generationInput,
      id: adventureId,
      entryId: entryRow.id,
      date: entryRow.date,
    });
    adventure.privacyWarnings = privacyWarnings;

    const now = new Date().toISOString();
    await db.insert(adventures).values({
      id: adventureId,
      userId,
      entryId: entryRow.id,
      date: entryRow.date,
      title: adventure.title,
      subtitle: adventure.subtitle,
      narrativeJson: JSON.stringify(adventure.narrative),
      statDeltasJson: JSON.stringify(adventure.statDeltas),
      xpGained: adventure.xpGained,
      currencyGained: adventure.currencyGained,
      lootJson: JSON.stringify(adventure.loot),
      titleBadge: adventure.titleBadge,
      privacyWarningsJson: JSON.stringify(privacyWarnings),
      shareCardText: adventure.shareCardText,
      heroTheme: adventure.heroTheme,
      generatedBy,
      statDecisionJson: JSON.stringify(statDecision.record),
      isSaved: false,
      isShared: false,
      createdAt: now,
      updatedAt: now,
    });

    // 보상은 저장/공유 시점에 적용 — 여기서는 예상치(projection)만 응답
    return c.json(
      {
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
      },
      201,
    );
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

  async function ownedAdventure(c: Context<AppEnv>) {
    const id = c.req.param('id');
    if (!id) return null;
    const row = await db.select().from(adventures).where(eq(adventures.id, id)).get();
    if (!row || row.userId !== currentUserId(c)) return null;
    return row;
  }

  app.get('/adventures/:id', async (c) => {
    const row = await ownedAdventure(c);
    if (!row) return errorResponse(c, 404, 'not_found', '모험을 찾을 수 없어요.');
    return c.json({ adventure: adventureRowToResult(row) });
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

  app.post('/adventures/:id/save', async (c) => {
    const row = await ownedAdventure(c);
    if (!row) return errorResponse(c, 404, 'not_found', '모험을 찾을 수 없어요.');
    if (!flipSavedOnce(row.id)) {
      return c.json({ adventure: adventureRowToResult({ ...row, isSaved: true }), profileDelta: null, inventoryDelta: null });
    }
    const result = adventureRowToResult({ ...row, isSaved: true });
    const { profileDelta, inventoryDelta } = applyAdventureRewards(db, row.userId, result);
    return c.json({ adventure: result, profileDelta, inventoryDelta });
  });

  app.post('/adventures/:id/share', async (c) => {
    const row = await ownedAdventure(c);
    if (!row) return errorResponse(c, 404, 'not_found', '모험을 찾을 수 없어요.');
    const userId = currentUserId(c);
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
          authorName: user?.displayName ?? '모험가',
          authorAvatar: user?.avatarKey ?? '🧑‍🎓',
          authorColorRole: 'will',
          adventureTitle: adventure.title,
          summaryJson: JSON.stringify(adventure.narrative.slice(0, 3)),
          statTagsJson: JSON.stringify(
            adventure.statDeltas
              .filter((d) => d.tone !== 'effort')
              .slice(0, 2)
              .map((d) => ({ label: `${d.label} +${d.delta}`, colorRole: 'will' })),
          ),
          lootTagsJson: JSON.stringify(
            adventure.loot.slice(0, 1).map((l) => ({ label: l.name, icon: l.icon })),
          ),
          imageVariant: adventure.heroTheme,
          visibility: 'public',
          seedReactionsJson: JSON.stringify({ cheer: 1 }),
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoNothing();
    }

    const postRow = await db
      .select()
      .from(feedPosts)
      .where(eq(feedPosts.adventureId, row.id))
      .get();
    return c.json({
      adventure,
      post: postRow ? feedPostRowToFeedPost(postRow, {}, 0, userId) : null,
      profileDelta,
      inventoryDelta,
    });
  });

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

  async function commentCountFor(postId: string): Promise<number> {
    const row = await db
      .select({ count: sql<number>`count(*)` })
      .from(comments)
      .where(eq(comments.postId, postId))
      .get();
    return row?.count ?? 0;
  }

  app.get('/feed', async (c) => {
    const userId = currentUserId(c);
    const rows = await db
      .select()
      .from(feedPosts)
      .where(eq(feedPosts.visibility, 'public'))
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
    const post = await db.select().from(feedPosts).where(eq(feedPosts.id, postId)).get();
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
    const post = await db.select().from(feedPosts).where(eq(feedPosts.id, postId)).get();
    if (!post) return errorResponse(c, 404, 'not_found', '게시물을 찾을 수 없어요.');
    await db
      .delete(reactions)
      .where(
        and(
          eq(reactions.postId, postId),
          eq(reactions.userId, currentUserId(c)),
          eq(reactions.type, type.data),
        ),
      );
    return c.json({
      post: feedPostRowToFeedPost(post, await reactionCountsFor(postId), await commentCountFor(postId), currentUserId(c)),
    });
  });

  app.get('/feed/:postId/comments', async (c) => {
    const postId = c.req.param('postId');
    const rows = await db
      .select({ comment: comments, author: users })
      .from(comments)
      .innerJoin(users, eq(comments.userId, users.id))
      .where(eq(comments.postId, postId))
      .orderBy(desc(comments.createdAt))
      .all();
    return c.json({
      comments: rows.map(({ comment, author }) => ({
        id: comment.id,
        body: comment.body,
        author: { name: author.displayName, avatar: author.avatarKey },
        createdAt: comment.createdAt,
      })),
    });
  });

  app.post('/feed/:postId/comments', async (c) => {
    const parsed = await parseBody(c, z.object({ body: z.string().min(1).max(300) }));
    if (!parsed.ok) return parsed.response;
    const postId = c.req.param('postId');
    const post = await db.select().from(feedPosts).where(eq(feedPosts.id, postId)).get();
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
    const profile = await loadUserProfile(db, currentUserId(c));
    if (!profile) return errorResponse(c, 404, 'not_found', '프로필을 찾을 수 없어요.');
    return c.json({
      profile,
      stats: profile.stats,
      recentUnlocks: profile.titles.slice(0, 3).map((name) => ({
        name,
        effect: TITLE_EFFECTS[name] ?? '새로운 칭호!',
      })),
      inventoryPreview: profile.inventory.slice(0, 4),
      worldProgress: profile.worldAreas,
    });
  });

  app.get('/inventory', async (c) => {
    const profile = await loadUserProfile(db, currentUserId(c));
    if (!profile) return errorResponse(c, 404, 'not_found', '프로필을 찾을 수 없어요.');
    return c.json({
      currency: { stardust: profile.stardust, memoryStones: profile.memoryStones },
      items: profile.inventory,
      titles: profile.titles,
    });
  });

  app.get('/inventory/:itemId', async (c) => {
    const userId = currentUserId(c);
    const itemId = c.req.param('itemId');
    const item = await db.select().from(inventoryItems).where(eq(inventoryItems.id, itemId)).get();
    if (!item) return errorResponse(c, 404, 'not_found', '아이템을 찾을 수 없어요.');
    const owned = await db
      .select()
      .from(userInventory)
      .where(and(eq(userInventory.userId, userId), eq(userInventory.itemId, itemId)))
      .get();
    return c.json({
      item: {
        id: item.id,
        name: item.name,
        description: item.description,
        rarity: item.rarity,
        icon: item.icon,
        quantity: owned?.quantity ?? 0,
        source: item.sourceCondition,
        flavorText: item.flavorText,
        category: item.category,
        colorRole: item.colorRole,
      },
    });
  });

  app.get('/world', async (c) => {
    const profile = await loadUserProfile(db, currentUserId(c));
    if (!profile) return errorResponse(c, 404, 'not_found', '프로필을 찾을 수 없어요.');
    return c.json({ areas: profile.worldAreas });
  });

  return app;
}
