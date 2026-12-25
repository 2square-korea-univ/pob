import { and, desc, eq, gt, inArray, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import { Hono, type Context, type MiddlewareHandler } from 'hono';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { z } from 'zod';

import {
  type AgeBand,
  canOfferLesson,
  type HobbyId,
  LOCAL_DATE_TIME,
  NICKNAME_FALLBACK,
  PLAZA_LIMITS,
  PLAZA_REPORT_HIDE_AT,
  PLAZA_REPORT_REASONS,
  type PlazaAd,
  type PlazaDetail,
  type PlazaMe,
  type PlazaPost,
  type PlazaPostDraft,
  type PlazaViewer,
  getThemeText,
  hobbyOf,
  isHobbyId,
  isOnline,
  isRegionKey,
  josa,
  plazaPrivacyWarnings,
  plazaProblemMessage,
  plazaProblems,
  plazaTier,
  showsPlazaPost,
  startsAtOf,
  todayIso,
} from '../../../packages/shared/src/index.js';
import { currentUserId } from '../auth.js';
import type { DB } from '../db/index.js';
import { CLEARED_POST } from '../db/ownerless.js';
import {
  plazaAds,
  plazaBlocks,
  plazaMembers,
  plazaPhotos,
  plazaPosts,
  plazaReports,
  users,
} from '../db/schema.js';
import { errorResponse, parseBody } from '../errors.js';
import { loadSkills } from '../game/skills.js';
import { ageUnasked } from '../middleware/ageGate.js';
import { type RateLimitRule, rateLimit } from '../middleware/rateLimit.js';
import { shownName } from '../social/nicknames.js';
import { addUsage, kstDay, usageOf } from '../usage.js';
import { stripImageMetadata } from './photos.js';
import { photoFilePath, removePhotoFiles as removeFiles } from './sweep.js';

/**
 * 광장 사용자 글 API (/plaza/*)와 운영자 검수 API (/admin/plaza/*) — docs/API_SPEC.md "광장".
 *
 * - 연락 방법은 POST /plaza/posts/:id/contact로만 나간다. 목록·상세에는 없다.
 * - 차단은 양쪽으로: 내가 막았거나 나를 막은 사람의 글은 서로 보이지 않는다(404).
 * - 신고가 서로 다른 사람에게서 PLAZA_REPORT_HIDE_AT건 쌓이면 숨기고 운영자 검토 대기열로.
 * - 글·연락·신고는 보상과 무관하다 — 이 파일은 프로필·가방을 건드리지 않는다.
 */

type PlazaEnv = { Variables: { userId: string } };
type PostRow = typeof plazaPosts.$inferSelect;

/** 사진 올리기 본문 상한 (base64라 지운 뒤 상한의 4/3 + 여유). app.ts 본문 가드가 이 경로만 이만큼 받는다 */
export const PLAZA_PHOTO_BODY_BYTES = Math.ceil((PLAZA_LIMITS.photoBytes * 4) / 3) + 1024;

/** 새 계정(가입 7일 안)은 하루 3개, 그 뒤로는 하루 10개 */
export const PLAZA_DAILY_POSTS = { newAccount: 3, regular: 10, newAccountDays: 7 } as const;

/** 짧은 시간에 몰아치는 것 막기 — 하루 상한과 별개 (app.ts rateLimits:false면 둘 다 꺼지지는 않는다: 하루 상한은 DB로 센다) */
const PLAZA_RATE_LIMITS = {
  post: { windowMs: 10 * 60 * 1000, max: 5 },
  photo: { windowMs: 10 * 60 * 1000, max: 20 },
  report: { windowMs: 60 * 60 * 1000, max: 20 },
  block: { windowMs: 60 * 60 * 1000, max: 20 },
  contact: { windowMs: 60 * 1000, max: 30 },
} satisfies Record<string, RateLimitRule>;

/**
 * 광장 분당 제한 안내 — 기록 쓰기의 "모험이 너무 빨라요!" 대신 광장 말 (2026-12-10 오너 결정).
 * 앱은 지금 테마의 광장 말(ThemeText.plaza.tooFast)로 바꿔 보이고, 서버는 노말 말을 싣는다.
 */
const PLAZA_TOO_FAST = getThemeText('normal').plaza.tooFast;

/**
 * 광장 사진 사람당 하루 올리기 용량 (2026-12-10). 앱은 긴 변 1600px·JPEG 80%로 줄여 올려 한 장이 보통 0.3~0.8MB다.
 * 하루 글 상한(10개) × 사진 3장 = 30장을 다 채워도 들어가는 30MB로 두고, 앱을 거치지 않고 3MB짜리를 몰아 올리는
 * 경우(10분 20장 제한만이면 하루 수 GB)를 막는다. 운영에서는 PLAZA_PHOTO_DAILY_MB로 바꾼다.
 */
export const PLAZA_PHOTO_DAILY_BYTES = 30 * 1024 * 1024;

/** 운영자 정지 기본 7일 */
const DEFAULT_SUSPEND_DAYS = 7;
const FEED_SCAN = 400;
const FEED_LIMIT = 100;

export interface PlazaDeps {
  db: DB;
  /** 로그인 확인 (app.ts의 requireUser) */
  auth: MiddlewareHandler;
  rateLimited: boolean;
  byUserOrIp: (c: Context) => string;
  /** 비우면 운영자 API가 꺼진다(404) */
  adminToken?: string;
  photoDir: string;
  /** 사람당 하루 사진 용량 (바이트, 한국 시간 하루) */
  photoDailyBytes?: number;
  /** 하루 사용량을 세는 시계 (ms) */
  clock?: () => number;
  /** 바뀐 약관이 시행됐는지 — 나이 구간을 묻고(middleware/ageGate.ts) 닉네임을 보이는 때 */
  termsOn?: () => boolean;
}

// ── 검증 ──

const priceSchema = z.number().int().min(0).max(PLAZA_LIMITS.price);
const startsAtSchema = z.string().regex(LOCAL_DATE_TIME);

const detailSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('meetup'), startsAt: startsAtSchema, online: z.boolean() }),
  z.object({ kind: z.literal('race'), startsAt: startsAtSchema, online: z.boolean() }),
  z.object({ kind: z.literal('used'), price: priceSchema }),
  z.object({
    kind: z.literal('lesson'),
    subject: z.string().trim().min(1).max(PLAZA_LIMITS.subject),
    online: z.boolean(),
    price: priceSchema.nullable(),
  }),
]);

const draftSchema = z.object({
  hobbyId: z.string().refine(isHobbyId, '알 수 없는 취미예요.'),
  region: z.string().refine(isRegionKey, '알 수 없는 지역이에요.').nullable(),
  title: z.string().trim().min(2).max(PLAZA_LIMITS.title),
  body: z.string().trim().min(1).max(PLAZA_LIMITS.body),
  contact: z.string().trim().min(2).max(PLAZA_LIMITS.contact),
  photoIds: z.array(z.string().max(64)).max(PLAZA_LIMITS.photos).default([]),
  detail: detailSchema,
  adultConfirmed: z.boolean().default(false),
});

/** 현지 시각 "yyyy-mm-ddThh:mm" */
function localNow(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${todayIso()}T${p(now.getHours())}:${p(now.getMinutes())}`;
}

function validLocalDateTime(value: string): boolean {
  const [d, t] = value.split('T');
  const [y, m, day] = d.split('-').map(Number);
  const [hh, mm] = t.split(':').map(Number);
  const date = new Date(y, m - 1, day, hh, mm);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === day && hh < 24 && mm < 60;
}

/** 칸 모양 다음의 규칙. 어기면 화면에 그대로 쓸 수 있는 말을 돌려준다 */
function draftRuleError(draft: PlazaPostDraft, mayOfferLesson: boolean): { code: string; message: string } | null {
  if (!draft.region && !isOnline(draft.detail)) {
    return { code: 'region_required', message: '만나는 글은 동네(시·구)를 골라 주세요. 온라인이면 동네 없이도 돼요.' };
  }
  if (draft.detail.kind === 'lesson' && !(mayOfferLesson && draft.adultConfirmed)) {
    return { code: 'adult_required', message: '과외 글은 쓰는 분이 성인이라는 확인이 필요해요.' };
  }
  const startsAt = startsAtOf(draft.detail);
  if (startsAt) {
    if (!validLocalDateTime(startsAt)) return { code: 'invalid_time', message: '날짜와 시각을 다시 골라 주세요.' };
    if (startsAt < localNow()) return { code: 'past_time', message: '지난 시각이에요. 앞으로의 날짜를 골라 주세요.' };
  }
  const problems = plazaProblems(draft.detail.kind, [
    draft.title,
    draft.body,
    draft.detail.kind === 'lesson' ? draft.detail.subject : '',
  ]);
  if (problems.length > 0) {
    const first = problems[0];
    return { code: first.kind, message: plazaProblemMessage(first) };
  }
  return null;
}

// ── 응답 모양 ──

function postState(row: PostRow): PlazaPost['state'] {
  if (row.moderation !== 'visible') return 'reviewing';
  return row.closedAt ? 'closed' : 'open';
}

export function createPlazaRoutes({
  db,
  auth,
  rateLimited,
  byUserOrIp,
  adminToken,
  photoDir,
  photoDailyBytes = PLAZA_PHOTO_DAILY_BYTES,
  clock = Date.now,
  termsOn = () => true,
}: PlazaDeps) {
  const user = new Hono<PlazaEnv>();
  const admin = new Hono<PlazaEnv>();

  // 사진 보기는 <Image>가 머리글을 못 보내서 로그인 없이 연다 — 보이는 글에 붙은 사진만 준다
  user.use('*', async (c, next) => {
    if (c.req.method === 'GET' && /^\/plaza\/photos\/[^/]+$/.test(c.req.path)) return next();
    return auth(c, next);
  });
  if (rateLimited) {
    user.post('/posts', rateLimit('plaza-post', PLAZA_RATE_LIMITS.post, byUserOrIp, PLAZA_TOO_FAST));
    user.post('/photos', rateLimit('plaza-photo', PLAZA_RATE_LIMITS.photo, byUserOrIp, PLAZA_TOO_FAST));
    user.post('/posts/:id/report', rateLimit('plaza-report', PLAZA_RATE_LIMITS.report, byUserOrIp, PLAZA_TOO_FAST));
    user.post('/posts/:id/block', rateLimit('plaza-block', PLAZA_RATE_LIMITS.block, byUserOrIp, PLAZA_TOO_FAST));
    user.post('/posts/:id/contact', rateLimit('plaza-contact', PLAZA_RATE_LIMITS.contact, byUserOrIp, PLAZA_TOO_FAST));
  }

  // ── 사람 ──

  function memberRow(userId: string) {
    const row = db.select().from(plazaMembers).where(eq(plazaMembers.userId, userId)).get();
    if (row) return row;
    const now = new Date().toISOString();
    db.insert(plazaMembers).values({ userId, createdAt: now, updatedAt: now }).onConflictDoNothing().run();
    return db.select().from(plazaMembers).where(eq(plazaMembers.userId, userId)).get()!;
  }

  function isSuspended(row: { suspendedUntil: string | null } | undefined, now = new Date().toISOString()) {
    return !!row?.suspendedUntil && row.suspendedUntil > now;
  }

  /** 내 숙련도의 취미 (많이 자란 순) — 저장한 기록에서 자란 것. 원문은 읽지 않는다 */
  function recordHobbies(userId: string): HobbyId[] {
    return loadSkills(db, userId).map((s) => s.hobbyId);
  }

  function plazaMe(userId: string): PlazaMe {
    const row = memberRow(userId);
    return {
      region: isRegionKey(row.region) ? row.region : null,
      hobbies: (JSON.parse(row.hobbiesJson) as unknown[]).filter(isHobbyId),
      recordHobbies: recordHobbies(userId),
      suspended: isSuspended(row),
    };
  }

  /** 나와 서로 막힌 사람 (내가 막았거나 나를 막았거나) */
  function blockedWith(userId: string): Set<string> {
    const rows = db
      .select({ blockerId: plazaBlocks.blockerId, blockedId: plazaBlocks.blockedId })
      .from(plazaBlocks)
      .where(or(eq(plazaBlocks.blockerId, userId), eq(plazaBlocks.blockedId, userId)))
      .all();
    return new Set(rows.map((r) => (r.blockerId === userId ? r.blockedId : r.blockerId)));
  }

  function suspendedAuthors(): Set<string> {
    const now = new Date().toISOString();
    const rows = db
      .select({ userId: plazaMembers.userId })
      .from(plazaMembers)
      .where(gt(plazaMembers.suspendedUntil, now))
      .all();
    return new Set(rows.map((r) => r.userId));
  }

  // ── 글 ──

  function photosFor(postIds: string[]) {
    if (postIds.length === 0) return new Map<string, PlazaPost['photos']>();
    const rows = db
      .select()
      .from(plazaPhotos)
      .where(inArray(plazaPhotos.postId, postIds))
      .orderBy(plazaPhotos.position)
      .all();
    const byPost = new Map<string, PlazaPost['photos']>();
    for (const r of rows) {
      const list = byPost.get(r.postId!) ?? [];
      list.push({ id: r.id, path: `/plaza/photos/${r.id}`, width: r.width, height: r.height });
      byPost.set(r.postId!, list);
    }
    return byPost;
  }

  function serialize(rows: PostRow[], viewerId: string): PlazaPost[] {
    const photos = photosFor(rows.map((r) => r.id));
    const authorIds = [...new Set(rows.map((r) => r.userId))];
    const authors = new Map(
      authorIds.length === 0
        ? []
        : db
            .select({ id: users.id, nickname: users.nickname, displayName: users.displayName, band: users.ageBand })
            .from(users)
            .where(inArray(users.id, authorIds))
            .all()
            .map((u) => [u.id, u]),
    );
    const nicknames = termsOn();
    const nameOf = (userId: string) => {
      const author = authors.get(userId);
      return author ? shownName(author, nicknames) : NICKNAME_FALLBACK;
    };
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind as PlazaPost['kind'],
      hobbyId: row.hobbyId as HobbyId,
      region: isRegionKey(row.region) ? row.region : null,
      title: row.title,
      body: row.body,
      photos: photos.get(row.id) ?? [],
      detail: JSON.parse(row.detailJson) as PlazaDetail,
      state: postState(row),
      author: { name: nameOf(row.userId), isMine: row.userId === viewerId },
      ...(row.userId === viewerId && !showsPlazaPost(authors.get(row.userId)?.band ?? null, row.kind) ? { hiddenForAge: true as const } : {}),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    }));
  }

  /**
   * 이 사람에게 보이는 글: 내 글은 지운 것만 빼고 다, 남의 글은 운영이 숨기지 않았고, 쓴 사람이 정지 중이 아니고
   * 그 나이 구간이 올릴 수 있는 종류이며(age.ts showsPlazaPost), 서로 막히지 않은 것. 보이지 않으면 없는 글처럼 404.
   */
  function visiblePost(id: string, viewerId: string): PostRow | null {
    const row = db.select().from(plazaPosts).where(eq(plazaPosts.id, id)).get();
    if (!row || row.moderation === 'removed') return null;
    if (row.userId === viewerId) return row;
    if (row.moderation !== 'visible') return null;
    if (isSuspended(db.select().from(plazaMembers).where(eq(plazaMembers.userId, row.userId)).get())) return null;
    if (!showsPlazaPost(bandOf(row.userId), row.kind)) return null;
    if (blockedWith(viewerId).has(row.userId)) return null;
    return row;
  }

  const notFound = (c: Context) => errorResponse(c, 404, 'not_found', '글을 찾을 수 없어요.');

  const bandOf = (userId: string) => db.select({ band: users.ageBand }).from(users).where(eq(users.id, userId)).get()?.band ?? null;
  const mayOfferLesson = (band: AgeBand | null) => canOfferLesson(band) || ageUnasked(band, termsOn());

  function postsToday(userId: string): number {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    return (
      db
        .select({ n: sql<number>`count(*)` })
        .from(plazaPosts)
        .where(and(eq(plazaPosts.userId, userId), gt(plazaPosts.createdAt, since)))
        .get()?.n ?? 0
    );
  }

  function dailyLimit(userId: string): number {
    const joined = db.select({ createdAt: users.createdAt }).from(users).where(eq(users.id, userId)).get()?.createdAt;
    const ageDays = joined ? (Date.now() - Date.parse(joined)) / 86_400_000 : 0;
    return ageDays < PLAZA_DAILY_POSTS.newAccountDays ? PLAZA_DAILY_POSTS.newAccount : PLAZA_DAILY_POSTS.regular;
  }

  /** 붙일 사진: 내 것이고, 아직 어디에도 안 붙었거나 이 글에 붙은 것 */
  function claimablePhotos(userId: string, photoIds: string[], postId: string | null): boolean {
    if (photoIds.length === 0) return true;
    if (new Set(photoIds).size !== photoIds.length) return false;
    const rows = db.select().from(plazaPhotos).where(inArray(plazaPhotos.id, photoIds)).all();
    return (
      rows.length === photoIds.length &&
      rows.every((r) => r.userId === userId && (r.postId === null || r.postId === postId))
    );
  }

  function removePhotoFiles(rows: (typeof plazaPhotos.$inferSelect)[]) {
    removeFiles(photoDir, rows);
  }

  /** 사진을 이 글에 이 차례로 붙이고, 빠진 사진은 지운다 */
  function attachPhotos(postId: string, photoIds: string[]) {
    const dropped = db
      .select()
      .from(plazaPhotos)
      .where(and(eq(plazaPhotos.postId, postId), photoIds.length > 0 ? notInArray(plazaPhotos.id, photoIds) : undefined))
      .all();
    if (dropped.length > 0) {
      db.delete(plazaPhotos).where(inArray(plazaPhotos.id, dropped.map((r) => r.id))).run();
      removePhotoFiles(dropped);
    }
    photoIds.forEach((photoId, position) => {
      db.update(plazaPhotos).set({ postId, position }).where(eq(plazaPhotos.id, photoId)).run();
    });
  }

  function draftValues(draft: PlazaPostDraft) {
    return {
      kind: draft.detail.kind,
      hobbyId: draft.hobbyId,
      region: draft.region,
      title: draft.title,
      body: draft.body,
      detailJson: JSON.stringify(draft.detail),
      contact: draft.contact,
      startsAt: startsAtOf(draft.detail),
      adultConfirmedAt: draft.detail.kind === 'lesson' ? new Date().toISOString() : null,
    };
  }

  // ── 광고 ──

  function pickAd(viewer: PlazaViewer, record: readonly HobbyId[]): PlazaAd | null {
    const today = todayIso();
    const rows = db
      .select()
      .from(plazaAds)
      .where(eq(plazaAds.active, true))
      .orderBy(desc(plazaAds.createdAt))
      .all()
      .filter((ad) => (!ad.startsOn || ad.startsOn <= today) && (!ad.endsOn || ad.endsOn >= today));
    const ad =
      rows.find((r) => r.hobbyId && isHobbyId(r.hobbyId) && viewer.hobbies.includes(r.hobbyId)) ??
      rows.find((r) => !r.hobbyId);
    if (!ad) return null;
    const hobby = ad.hobbyId && isHobbyId(ad.hobbyId) ? hobbyOf(ad.hobbyId).name : null;
    const reason = !hobby
      ? null
      : record.includes(ad.hobbyId as HobbyId)
        ? `${hobby} 기록이 있어서`
        : `관심 취미에 ${josa(hobby, '이', '가')} 있어서`;
    return {
      id: ad.id,
      advertiser: ad.advertiser,
      brandMark: ad.brandMark,
      title: ad.title,
      meta: ad.meta,
      why: reason ? `${reason} 보여요` : '광장을 여는 모두에게 보여요',
      whyDetail: `${reason ? `${reason} 이 광고를 골랐어요. ` : ''}광고를 누르거나 사지 않아도 경험치와 능력치는 그대로예요.`,
      cta: ad.cta,
      url: ad.url,
    };
  }

  // ── 라우트: 내 광장 ──

  user.get('/me', (c) => c.json({ me: plazaMe(currentUserId(c)) }));

  user.put('/me', async (c) => {
    const parsed = await parseBody(
      c,
      z.object({
        region: z.string().refine(isRegionKey, '알 수 없는 지역이에요.').optional(),
        hobbies: z.array(z.string().refine(isHobbyId, '알 수 없는 취미예요.')).max(8).optional(),
      }),
    );
    if (!parsed.ok) return parsed.response;
    const userId = currentUserId(c);
    memberRow(userId);
    db.update(plazaMembers)
      .set({
        ...(parsed.data.region ? { region: parsed.data.region } : {}),
        ...(parsed.data.hobbies ? { hobbiesJson: JSON.stringify([...new Set(parsed.data.hobbies)]) } : {}),
        updatedAt: new Date().toISOString(),
      })
      .where(eq(plazaMembers.userId, userId))
      .run();
    return c.json({ me: plazaMe(userId) });
  });

  // ── 라우트: 찾기 ──

  /**
   * 광장 목록: 내 동네(또는 온라인) → 같은 시·도 → 먼 곳, 그 안에서 내 취미 먼저, 같은 칸은 새 글 먼저.
   * 닫힌 글·지난 모임·숨긴 글·정지된 사람의 글·서로 막힌 사람의 글·내가 신고한 글은 빠진다.
   */
  user.get('/feed', (c) => {
    const userId = currentUserId(c);
    const me = plazaMe(userId);
    const viewer: PlazaViewer = { region: me.region, hobbies: [...new Set([...me.recordHobbies, ...me.hobbies])] };
    const hidden = new Set([...blockedWith(userId), ...suspendedAuthors()]);
    const reported = new Set(
      db
        .select({ postId: plazaReports.postId })
        .from(plazaReports)
        .where(eq(plazaReports.reporterId, userId))
        .all()
        .map((r) => r.postId),
    );
    const now = localNow();
    const rows = db
      .select({ post: plazaPosts, band: users.ageBand })
      .from(plazaPosts)
      .innerJoin(users, eq(users.id, plazaPosts.userId))
      .where(and(eq(plazaPosts.moderation, 'visible'), isNull(plazaPosts.closedAt)))
      .orderBy(desc(plazaPosts.createdAt))
      .limit(FEED_SCAN)
      .all()
      .filter(({ post, band }) => showsPlazaPost(band, post.kind))
      .map(({ post }) => post)
      .filter((r) => !hidden.has(r.userId) && !reported.has(r.id) && !(r.startsAt && r.startsAt < now));
    const posts = serialize(rows, userId)
      .map((post, i) => ({ post, tier: plazaTier(post, viewer), i }))
      .sort((a, b) => a.tier - b.tier || a.i - b.i)
      .slice(0, FEED_LIMIT)
      .map((x) => x.post);
    return c.json({ me, posts, ad: pickAd(viewer, me.recordHobbies) });
  });

  user.get('/posts/mine', (c) => {
    const userId = currentUserId(c);
    const rows = db
      .select()
      .from(plazaPosts)
      .where(and(eq(plazaPosts.userId, userId), ne(plazaPosts.moderation, 'removed')))
      .orderBy(desc(plazaPosts.createdAt))
      .all();
    return c.json({ posts: serialize(rows, userId) });
  });

  user.get('/posts/:id', (c) => {
    const userId = currentUserId(c);
    const row = visiblePost(c.req.param('id'), userId);
    if (!row) return notFound(c);
    return c.json({ post: serialize([row], userId)[0] });
  });

  // ── 라우트: 쓰기·고치기·닫기 ──

  user.post('/posts', async (c) => {
    const parsed = await parseBody(c, draftSchema);
    if (!parsed.ok) return parsed.response;
    const draft = parsed.data as PlazaPostDraft;
    const userId = currentUserId(c);
    if (isSuspended(memberRow(userId))) {
      return errorResponse(c, 403, 'suspended', '운영 정책에 따라 지금은 광장에 글을 올릴 수 없어요.');
    }
    const rule = draftRuleError(draft, mayOfferLesson(bandOf(userId)));
    if (rule) return errorResponse(c, 400, rule.code, rule.message);
    if (postsToday(userId) >= dailyLimit(userId)) {
      return errorResponse(c, 429, 'daily_limit', '오늘은 광장에 올릴 수 있는 글을 다 썼어요. 내일 다시 올려 주세요.');
    }
    if (!claimablePhotos(userId, draft.photoIds, null)) {
      return errorResponse(c, 400, 'invalid_photos', '사진을 다시 올려 주세요.');
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    db.insert(plazaPosts)
      .values({ id, userId, ...draftValues(draft), createdAt: now, updatedAt: now })
      .run();
    attachPhotos(id, draft.photoIds);
    const row = db.select().from(plazaPosts).where(eq(plazaPosts.id, id)).get()!;
    return c.json(
      { post: serialize([row], userId)[0], privacyWarnings: plazaPrivacyWarnings([draft.title, draft.body]) },
      201,
    );
  });

  user.put('/posts/:id', async (c) => {
    const parsed = await parseBody(c, draftSchema);
    if (!parsed.ok) return parsed.response;
    const draft = parsed.data as PlazaPostDraft;
    const userId = currentUserId(c);
    const row = db.select().from(plazaPosts).where(eq(plazaPosts.id, c.req.param('id'))).get();
    if (!row || row.userId !== userId || row.moderation === 'removed') return notFound(c);
    if (isSuspended(memberRow(userId))) {
      return errorResponse(c, 403, 'suspended', '운영 정책에 따라 지금은 광장 글을 고칠 수 없어요.');
    }
    if (row.closedAt) return errorResponse(c, 409, 'closed', '닫은 글은 고칠 수 없어요.');
    // 운영자가 신고된 그대로를 보도록, 검토가 끝날 때까지는 고치지 못한다
    if (row.moderation === 'hidden') return errorResponse(c, 409, 'reviewing', '운영자가 살펴보는 동안은 고칠 수 없어요.');
    if (draft.detail.kind !== row.kind) return errorResponse(c, 400, 'kind_changed', '글 종류는 바꿀 수 없어요.');
    const rule = draftRuleError(draft, mayOfferLesson(bandOf(userId)));
    if (rule) return errorResponse(c, 400, rule.code, rule.message);
    if (!claimablePhotos(userId, draft.photoIds, row.id)) {
      return errorResponse(c, 400, 'invalid_photos', '사진을 다시 올려 주세요.');
    }
    db.update(plazaPosts)
      .set({ ...draftValues(draft), updatedAt: new Date().toISOString() })
      .where(eq(plazaPosts.id, row.id))
      .run();
    attachPhotos(row.id, draft.photoIds);
    const updated = db.select().from(plazaPosts).where(eq(plazaPosts.id, row.id)).get()!;
    return c.json({ post: serialize([updated], userId)[0], privacyWarnings: plazaPrivacyWarnings([draft.title, draft.body]) });
  });

  /** 마감·판매 완료. 여러 번 눌러도 같다 */
  user.post('/posts/:id/close', (c) => {
    const userId = currentUserId(c);
    const row = db.select().from(plazaPosts).where(eq(plazaPosts.id, c.req.param('id'))).get();
    if (!row || row.userId !== userId || row.moderation === 'removed') return notFound(c);
    const now = new Date().toISOString();
    db.update(plazaPosts)
      .set({ closedAt: now, updatedAt: now })
      .where(and(eq(plazaPosts.id, row.id), isNull(plazaPosts.closedAt)))
      .run();
    const updated = db.select().from(plazaPosts).where(eq(plazaPosts.id, row.id)).get()!;
    return c.json({ post: serialize([updated], userId)[0] });
  });

  // ── 라우트: 연락·신고·차단 ──

  /** 연락 방법 — 로그인한 사람이 "연락하기"를 눌렀을 때만. 앱은 그 전에 안전 안내를 보여 준다 */
  user.post('/posts/:id/contact', (c) => {
    const userId = currentUserId(c);
    const row = visiblePost(c.req.param('id'), userId);
    if (!row) return notFound(c);
    if (row.closedAt) return errorResponse(c, 409, 'closed', '이미 닫힌 글이에요.');
    return c.json({ contact: row.contact });
  });

  user.post('/posts/:id/report', async (c) => {
    const parsed = await parseBody(c, z.object({ reason: z.enum(PLAZA_REPORT_REASONS) }));
    if (!parsed.ok) return parsed.response;
    const userId = currentUserId(c);
    const row = visiblePost(c.req.param('id'), userId);
    if (!row) return notFound(c);
    if (row.userId === userId) return errorResponse(c, 400, 'own_post', '내 글은 신고할 수 없어요.');
    db.insert(plazaReports)
      .values({ id: crypto.randomUUID(), postId: row.id, reporterId: userId, reason: parsed.data.reason, createdAt: new Date().toISOString() })
      .onConflictDoNothing()
      .run();
    const open =
      db
        .select({ n: sql<number>`count(distinct ${plazaReports.reporterId})` })
        .from(plazaReports)
        .where(and(eq(plazaReports.postId, row.id), isNull(plazaReports.resolvedAt)))
        .get()?.n ?? 0;
    if (open >= PLAZA_REPORT_HIDE_AT) {
      const now = new Date().toISOString();
      db.update(plazaPosts)
        .set({ moderation: 'hidden', hiddenReason: 'reports', hiddenAt: now, updatedAt: now })
        .where(and(eq(plazaPosts.id, row.id), eq(plazaPosts.moderation, 'visible')))
        .run();
    }
    return c.json({ ok: true });
  });

  /** 이 글을 쓴 사람 막기 — 서로의 글이 보이지 않는다 */
  user.post('/posts/:id/block', (c) => {
    const userId = currentUserId(c);
    const row = visiblePost(c.req.param('id'), userId);
    if (!row) return notFound(c);
    if (row.userId === userId) return errorResponse(c, 400, 'own_post', '나를 차단할 수는 없어요.');
    db.insert(plazaBlocks)
      .values({ id: crypto.randomUUID(), blockerId: userId, blockedId: row.userId, createdAt: new Date().toISOString() })
      .onConflictDoNothing()
      .run();
    return c.json({ ok: true });
  });

  user.get('/blocks', (c) => {
    const rows = db
      .select({ id: plazaBlocks.id, createdAt: plazaBlocks.createdAt })
      .from(plazaBlocks)
      .where(eq(plazaBlocks.blockerId, currentUserId(c)))
      .orderBy(desc(plazaBlocks.createdAt))
      .all();
    return c.json({ blocks: rows });
  });

  user.delete('/blocks/:id', (c) => {
    db.delete(plazaBlocks)
      .where(and(eq(plazaBlocks.id, c.req.param('id')), eq(plazaBlocks.blockerId, currentUserId(c))))
      .run();
    return c.json({ ok: true });
  });

  // ── 라우트: 사진 ──

  user.post('/photos', async (c) => {
    const parsed = await parseBody(c, z.object({ data: z.string().min(16).max(PLAZA_PHOTO_BODY_BYTES) }));
    if (!parsed.ok) return parsed.response;
    const raw = Buffer.from(parsed.data.data, 'base64');
    if (raw.length > PLAZA_LIMITS.photoBytes) {
      return errorResponse(c, 413, 'photo_too_large', '사진이 너무 커요. 한 장에 3MB까지 올릴 수 있어요.');
    }
    const clean = stripImageMetadata(raw);
    if (!clean) return errorResponse(c, 400, 'invalid_photo', 'JPEG나 PNG 사진만 올릴 수 있어요.');
    const userId = currentUserId(c);
    // 사람당 하루 용량 — 올린 양을 센다 (지워도 돌려받지 않는다). 하루는 한국 시간 자정에 새로 시작한다
    const day = kstDay(clock());
    if (usageOf(db, day, userId, 'plaza_photo_bytes') + clean.bytes.length > photoDailyBytes) {
      return errorResponse(c, 429, 'photo_daily_limit', '오늘은 사진을 더 올릴 수 없어요. 내일 다시 올려 주세요.');
    }
    const id = crypto.randomUUID();
    fs.mkdirSync(photoDir, { recursive: true });
    fs.writeFileSync(photoFilePath(photoDir, { id, mime: clean.mime }), clean.bytes);
    db.insert(plazaPhotos)
      .values({
        id,
        userId,
        mime: clean.mime,
        bytes: clean.bytes.length,
        width: clean.width,
        height: clean.height,
        createdAt: new Date().toISOString(),
      })
      .run();
    addUsage(db, day, userId, 'plaza_photo_bytes', clean.bytes.length);
    // 글에 붙지 않고 하루가 지난 사진은 한 시간마다 도는 청소(plaza/sweep.ts)가 치운다
    return c.json({ photo: { id, path: `/plaza/photos/${id}`, width: clean.width, height: clean.height } }, 201);
  });

  user.get('/photos/:id', (c) => {
    const photo = db.select().from(plazaPhotos).where(eq(plazaPhotos.id, c.req.param('id'))).get();
    const post = photo?.postId ? db.select().from(plazaPosts).where(eq(plazaPosts.id, photo.postId)).get() : undefined;
    const author = post ? db.select().from(plazaMembers).where(eq(plazaMembers.userId, post.userId)).get() : undefined;
    if (!photo || !post || post.moderation !== 'visible' || isSuspended(author) || !showsPlazaPost(bandOf(post.userId), post.kind)) {
      return errorResponse(c, 404, 'not_found', '사진을 찾을 수 없어요.');
    }
    const file = photoFilePath(photoDir, photo);
    if (!fs.existsSync(file)) return errorResponse(c, 404, 'not_found', '사진을 찾을 수 없어요.');
    return c.body(fs.readFileSync(file), 200, {
      'Content-Type': photo.mime,
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    });
  });

  // ── 운영자 검수 (/admin/plaza) ──

  admin.use('*', async (c, next) => {
    if (!adminToken) return errorResponse(c, 404, 'not_found', '요청한 경로를 찾을 수 없어요.');
    const given = c.req.header('Authorization')?.replace(/^Bearer /, '') ?? '';
    const a = Buffer.from(given);
    const b = Buffer.from(adminToken);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return errorResponse(c, 401, 'unauthorized', '운영자 토큰이 필요해요.');
    }
    await next();
  });

  function adminView(row: PostRow) {
    const reports = db
      .select({ reason: plazaReports.reason, resolvedAt: plazaReports.resolvedAt, createdAt: plazaReports.createdAt })
      .from(plazaReports)
      .where(eq(plazaReports.postId, row.id))
      .all();
    const member = db.select().from(plazaMembers).where(eq(plazaMembers.userId, row.userId)).get();
    return {
      ...serialize([row], '')[0],
      authorId: row.userId,
      authorSuspended: isSuspended(member),
      contact: row.contact,
      moderation: row.moderation,
      hiddenReason: row.hiddenReason,
      hiddenAt: row.hiddenAt,
      closedAt: row.closedAt,
      reports,
    };
  }

  /** 검토 대기열 — 숨긴 글 (신고로 숨겨진 것과 운영자가 숨긴 것), 오래된 순 */
  admin.get('/queue', (c) => {
    const rows = db
      .select()
      .from(plazaPosts)
      .where(eq(plazaPosts.moderation, 'hidden'))
      .orderBy(plazaPosts.hiddenAt)
      .all();
    return c.json({ posts: rows.map(adminView) });
  });

  admin.get('/posts/:id', (c) => {
    const row = db.select().from(plazaPosts).where(eq(plazaPosts.id, c.req.param('id'))).get();
    if (!row) return notFound(c);
    return c.json({ post: adminView(row) });
  });

  admin.post('/posts/:id/hide', (c) => {
    const row = db.select().from(plazaPosts).where(eq(plazaPosts.id, c.req.param('id'))).get();
    if (!row || row.moderation === 'removed') return notFound(c);
    const now = new Date().toISOString();
    db.update(plazaPosts)
      .set({ moderation: 'hidden', hiddenReason: 'admin', hiddenAt: now, updatedAt: now })
      .where(eq(plazaPosts.id, row.id))
      .run();
    return c.json({ post: adminView(db.select().from(plazaPosts).where(eq(plazaPosts.id, row.id)).get()!) });
  });

  /** 복구 — 다시 보이게 하고, 지금까지의 신고는 검토 끝으로 (같은 신고로 다시 숨겨지지 않게) */
  admin.post('/posts/:id/restore', (c) => {
    const row = db.select().from(plazaPosts).where(eq(plazaPosts.id, c.req.param('id'))).get();
    if (!row || row.moderation === 'removed') return notFound(c);
    const now = new Date().toISOString();
    db.update(plazaReports)
      .set({ resolvedAt: now })
      .where(and(eq(plazaReports.postId, row.id), isNull(plazaReports.resolvedAt)))
      .run();
    db.update(plazaPosts)
      .set({ moderation: 'visible', hiddenReason: null, hiddenAt: null, updatedAt: now })
      .where(eq(plazaPosts.id, row.id))
      .run();
    return c.json({ post: adminView(db.select().from(plazaPosts).where(eq(plazaPosts.id, row.id)).get()!) });
  });

  /** 삭제 — 사진과 쓴 내용(제목·글·연락처·값과 때)은 지우고, 신고 기록이 딸린 빈 줄만 removed로 남긴다 */
  admin.delete('/posts/:id', (c) => {
    const row = db.select().from(plazaPosts).where(eq(plazaPosts.id, c.req.param('id'))).get();
    if (!row) return notFound(c);
    const photos = db.select().from(plazaPhotos).where(eq(plazaPhotos.postId, row.id)).all();
    db.delete(plazaPhotos).where(eq(plazaPhotos.postId, row.id)).run();
    removePhotoFiles(photos);
    const now = new Date().toISOString();
    db.update(plazaPosts)
      .set({ ...CLEARED_POST, moderation: 'removed', updatedAt: now })
      .where(eq(plazaPosts.id, row.id))
      .run();
    return c.json({ ok: true });
  });

  admin.post('/users/:userId/suspend', async (c) => {
    const parsed = await parseBody(
      c,
      z.object({ days: z.number().int().min(1).max(3650).default(DEFAULT_SUSPEND_DAYS), reason: z.string().max(200).default('') }).default({
        days: DEFAULT_SUSPEND_DAYS,
        reason: '',
      }),
    );
    if (!parsed.ok) return parsed.response;
    const userId = c.req.param('userId');
    if (!db.select({ id: users.id }).from(users).where(eq(users.id, userId)).get()) {
      return errorResponse(c, 404, 'not_found', '사용자를 찾을 수 없어요.');
    }
    memberRow(userId);
    const until = new Date(Date.now() + parsed.data.days * 86_400_000).toISOString();
    db.update(plazaMembers)
      .set({ suspendedUntil: until, suspendedReason: parsed.data.reason || null, updatedAt: new Date().toISOString() })
      .where(eq(plazaMembers.userId, userId))
      .run();
    return c.json({ userId, suspendedUntil: until });
  });

  admin.post('/users/:userId/unsuspend', (c) => {
    const userId = c.req.param('userId');
    db.update(plazaMembers)
      .set({ suspendedUntil: null, suspendedReason: null, updatedAt: new Date().toISOString() })
      .where(eq(plazaMembers.userId, userId))
      .run();
    return c.json({ userId, suspendedUntil: null });
  });

  return { user, admin };
}
