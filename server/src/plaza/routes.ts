import { and, countDistinct, desc, eq, gt, inArray, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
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
  PLAZA_REPORT_CHOICES,
  PLAZA_REPORT_HIDE_AT,
  type PlazaAd,
  type PlazaDetail,
  type PlazaMe,
  type PlazaPhoto,
  type PlazaPost,
  type PlazaPostDraft,
  type PlazaViewer,
  getThemeText,
  hobbyOf,
  isHobbyId,
  isOnline,
  isRegionKey,
  isWebLink,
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
  plazaAdReports,
  plazaAds,
  plazaBlocks,
  plazaMembers,
  plazaPersonReports,
  plazaPhotos,
  plazaPosts,
  plazaRejectedPhotos,
  plazaReports,
  users,
} from '../db/schema.js';
import { errorResponse, parseBody } from '../errors.js';
import { errorKind } from '../ops/safeLog.js';
import { loadSkills } from '../game/skills.js';
import { ageUnasked } from '../middleware/ageGate.js';
import { type RateLimitRule, rateLimit } from '../middleware/rateLimit.js';
import { shownName } from '../social/nicknames.js';
import { addUsage, kstDay, usageOf } from '../usage.js';
import { moderationLog, settle, waitingAds, waitingPeople, waitingPosts } from './moderation.js';
import { stripImageMetadata } from './photos.js';
import { photoPath, stuckPhotoFiles, tryRemovePhotoFiles } from './sweep.js';

/**
 * 광장 사용자 글 API (/plaza/*)와 운영자 검수 API (/admin/plaza/*) — docs/API_SPEC.md "광장".
 *
 * - 연락 방법은 POST /plaza/posts/:id/contact로만 나간다. 목록·상세에는 없다.
 * - 차단은 양쪽으로: 내가 막았거나 나를 막은 사람의 글은 서로 보이지 않는다(404).
 * - 신고(글·쓴 사람·광고)는 첫 건부터 운영자 목록에 나온다. 글은 서로 다른 사람에게서 PLAZA_REPORT_HIDE_AT건 쌓이면 먼저 숨긴다.
 * - 신고한 사람이 누구인지는 어느 응답에도 없다 — 상대에게도, 운영자 목록에도.
 * - 사진은 운영자가 확인하기 전까지 쓴 사람에게만 보인다 (자동으로 거르지 않는 까닭: docs/PRIVACY_AND_SAFETY.md 7.1).
 *   주소를 아는 것으로는 열리지 않는다 — 쓴 사람은 로그인 토큰, 운영자는 운영자 토큰을 요청마다 확인한다.
 * - 글·연락·신고는 보상과 무관하다 — 이 파일은 프로필·가방을 건드리지 않는다.
 */

type PlazaEnv = { Variables: { userId: string } };
type PostRow = typeof plazaPosts.$inferSelect;
type PhotoRow = typeof plazaPhotos.$inferSelect;
type RejectedRow = typeof plazaRejectedPhotos.$inferSelect;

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
  ], draft.contact);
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

  // 사진 보기만 로그인 없이 받는다 — 확인한 사진은 <Image>가 머리글 없이 연다. 확인 전 사진은 라우트가 토큰을 본다
  user.use('*', async (c, next) => {
    if (c.req.method === 'GET' && /^\/plaza\/photos\/[^/]+$/.test(c.req.path)) return next();
    return auth(c, next);
  });
  if (rateLimited) {
    user.post('/posts', rateLimit('plaza-post', PLAZA_RATE_LIMITS.post, byUserOrIp, PLAZA_TOO_FAST));
    user.post('/photos', rateLimit('plaza-photo', PLAZA_RATE_LIMITS.photo, byUserOrIp, PLAZA_TOO_FAST));
    for (const path of ['/posts/:id/report', '/posts/:id/report-author', '/ads/:id/report']) {
      user.post(path, rateLimit('plaza-report', PLAZA_RATE_LIMITS.report, byUserOrIp, PLAZA_TOO_FAST));
    }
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
    const byPost = new Map<string, PhotoRow[]>();
    if (postIds.length === 0) return byPost;
    const rows = db.select().from(plazaPhotos).where(inArray(plazaPhotos.postId, postIds)).orderBy(plazaPhotos.position).all();
    for (const r of rows) byPost.set(r.postId!, [...(byPost.get(r.postId!) ?? []), r]);
    return byPost;
  }

  /** 이 글들에서 내린 사진 */
  function rejectedFor(postIds: string[]): RejectedRow[] {
    if (postIds.length === 0) return [];
    return db.select().from(plazaRejectedPhotos).where(inArray(plazaRejectedPhotos.postId, postIds)).orderBy(plazaRejectedPhotos.rejectedAt).all();
  }

  /** 남에게는 확인한 사진만, 쓴 사람에게는 확인 중인 것도 (주소는 같고, 열 때 쓴 사람의 토큰이 있어야 한다) */
  function photoView(rows: PhotoRow[], isMine: boolean): PlazaPhoto[] {
    return rows
      .filter((r) => r.review === 'approved' || (isMine && r.review === 'pending'))
      .map((r) => ({
        id: r.id,
        width: r.width,
        height: r.height,
        path: `/plaza/photos/${r.id}`,
        ...(r.review === 'pending' ? { pending: true as const } : {}),
      }));
  }

  function serialize(rows: PostRow[], viewerId: string): PlazaPost[] {
    const photos = photosFor(rows.map((r) => r.id));
    const rejectedMine = rejectedFor(rows.filter((r) => r.userId === viewerId).map((r) => r.id));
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
    const viewerSuspended = isSuspended(db.select().from(plazaMembers).where(eq(plazaMembers.userId, viewerId)).get());
    const nicknames = termsOn();
    const nameOf = (userId: string) => {
      const author = authors.get(userId);
      return author ? shownName(author, nicknames) : NICKNAME_FALLBACK;
    };
    return rows.map((row) => {
      const isMine = row.userId === viewerId;
      // 숨은 글이거나 정지 중이면 쓴 사람에게도 사진을 주지 않는다 (사진 라우트도 같다)
      const photosClosed = row.moderation !== 'visible' || (isMine && viewerSuspended);
      const attached = photos.get(row.id) ?? [];
      const rejected = rejectedMine.filter((r) => r.postId === row.id).length;
      return {
        id: row.id,
        kind: row.kind as PlazaPost['kind'],
        hobbyId: row.hobbyId as HobbyId,
        region: isRegionKey(row.region) ? row.region : null,
        title: row.title,
        body: row.body,
        photos: photosClosed ? [] : photoView(attached, isMine),
        detail: JSON.parse(row.detailJson) as PlazaDetail,
        state: postState(row),
        ...(isMine && row.moderation === 'hidden' && row.hiddenReason === 'admin' ? { takenDown: true as const } : {}),
        ...(rejected > 0 ? { rejectedPhotos: rejected } : {}),
        author: { name: nameOf(row.userId), isMine },
        ...(isMine && !showsPlazaPost(authors.get(row.userId)?.band ?? null, row.kind) ? { hiddenForAge: true as const } : {}),
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      };
    });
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

  /**
   * 신고·차단할 글. 서로 막혔는지는 보지 않는다 — 먼저 차단한 쪽이 상대의 신고를 막지 못하게.
   * 숨은 글은 내가 신고한 것만: 숨기는 마지막 신고를 한 사람이 이어서 쓴 사람을 신고하거나 차단할 수 있게.
   */
  function reportablePost(id: string, viewerId: string): PostRow | null {
    const row = db.select().from(plazaPosts).where(eq(plazaPosts.id, id)).get();
    if (!row || row.moderation === 'removed') return null;
    if (row.moderation === 'visible' || row.userId === viewerId) return row;
    const mine = db
      .select({ id: plazaReports.id })
      .from(plazaReports)
      .where(and(eq(plazaReports.postId, id), eq(plazaReports.reporterId, viewerId)))
      .get();
    return mine ? row : null;
  }

  /** 글에 붙은 사진 */
  function attachedPhoto(id: string) {
    const photo = db.select().from(plazaPhotos).where(eq(plazaPhotos.id, id)).get();
    return photo?.postId ? { ...photo, postId: photo.postId } : null;
  }

  const rejectedPhoto = (id: string) => db.select().from(plazaRejectedPhotos).where(eq(plazaRejectedPhotos.id, id)).get();

  const notFound = (c: Context) => errorResponse(c, 404, 'not_found', '글을 찾을 수 없어요.');
  const noPhoto = (c: Context) => errorResponse(c, 404, 'not_found', '사진을 찾을 수 없어요.');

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

  /**
   * 파일을 지우고 못 지운 수를 돌려준다. 던지지 않는다 — 줄은 이미 닫혔거나 없어서 아무에게도 열리지 않고,
   * 남은 파일은 청소가 한 시간마다 다시 지운다 (sweep.ts). 그때까지 운영자 목록과 상태 점검에 나온다.
   */
  function removePhotoFiles(rows: Pick<PhotoRow, 'id' | 'mime'>[]): number {
    const { left, error } = tryRemovePhotoFiles(photoDir, rows);
    if (left > 0) console.error(`[plaza] 사진 파일 ${left}개를 못 지움: ${errorKind(error)}`);
    return left;
  }

  /** 사진 보내기. 저장해 두더라도 볼 때마다 다시 묻게 한다 — 내린 사진이 브라우저에 남아 보이지 않게 */
  function sendPhoto(c: Context, photo: PhotoRow, cache: 'no-cache' | 'no-store') {
    const file = photoPath(photoDir, photo);
    if (!fs.existsSync(file)) return noPhoto(c);
    const etag = `"${photo.id}"`;
    const headers = { 'Cache-Control': `private, ${cache}`, 'X-Content-Type-Options': 'nosniff', ...(cache === 'no-cache' ? { ETag: etag } : {}) };
    if (cache === 'no-cache' && c.req.header('If-None-Match') === etag) return c.body(null, 304, headers);
    return c.body(fs.readFileSync(file), 200, { ...headers, 'Content-Type': photo.mime });
  }

  /** 이 요청을 보낸 사람. 토큰이 없거나 받지 않는 토큰이면 null */
  async function signedInUser(c: Context): Promise<string | null> {
    let known = false;
    await auth(c, async () => {
      known = true;
    });
    return known ? currentUserId(c) : null;
  }

  /** 사진을 이 글에 이 차례로 붙이고, 빠진 사진은 지운다. 전에 내린 사진의 알림도 여기서 끝난다 */
  function attachPhotos(postId: string, photoIds: string[]) {
    const rejected = rejectedFor([postId]);
    if (rejected.length > 0) {
      db.delete(plazaRejectedPhotos).where(eq(plazaRejectedPhotos.postId, postId)).run();
      removePhotoFiles(rejected);
    }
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

  /** 이 사람이 신고한 광고와 연결할 주소가 없는 광고는 나오지 않는다 */
  function pickAd(userId: string, viewer: PlazaViewer, record: readonly HobbyId[]): PlazaAd | null {
    const today = todayIso();
    const reported = new Set(
      db.select({ adId: plazaAdReports.adId }).from(plazaAdReports).where(eq(plazaAdReports.reporterId, userId)).all().map((r) => r.adId),
    );
    const rows = db
      .select()
      .from(plazaAds)
      .where(eq(plazaAds.active, true))
      .orderBy(desc(plazaAds.createdAt))
      .all()
      .filter((ad) => (!ad.startsOn || ad.startsOn <= today) && (!ad.endsOn || ad.endsOn >= today))
      .filter((ad) => !reported.has(ad.id))
      .flatMap((ad) => (isWebLink(ad.url) ? [{ ...ad, url: ad.url }] : []));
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
    return c.json({ me, posts, ad: pickAd(userId, viewer, me.recordHobbies) });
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
    const now = new Date().toISOString();
    db.update(plazaPosts)
      .set({ ...draftValues(draft), updatedAt: now, editedAt: now })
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

  const newReport = (reporterId: string, reason: string) => ({
    id: crypto.randomUUID(),
    reporterId,
    reason,
    createdAt: new Date().toISOString(),
  });

  /**
   * 숨길지 셀 때의 신고자 수. 전에 한 신고를 운영자가 이미 처리한 사람은 세지 않는다 —
   * 문제없다고 한 글을 같은 사람들이 되풀이해 숨기지 못하게. 그 신고도 운영자 목록에는 다시 나온다.
   */
  function newReporters(postId: string): number {
    const rows = db
      .select({ reporterId: plazaReports.reporterId, resolvedAt: plazaReports.resolvedAt })
      .from(plazaReports)
      .where(eq(plazaReports.postId, postId))
      .all();
    const heard = new Set(rows.filter((r) => r.resolvedAt).map((r) => r.reporterId));
    return new Set(rows.filter((r) => !heard.has(r.reporterId)).map((r) => r.reporterId)).size;
  }

  user.post('/posts/:id/report', async (c) => {
    const parsed = await parseBody(c, z.object({ reason: z.enum(PLAZA_REPORT_CHOICES.post) }));
    if (!parsed.ok) return parsed.response;
    const userId = currentUserId(c);
    const row = reportablePost(c.req.param('id'), userId);
    if (!row) return notFound(c);
    if (row.userId === userId) return errorResponse(c, 400, 'own_post', '내 글은 신고할 수 없어요.');
    if (row.hiddenReason === 'admin') return c.json({ ok: true }); // 운영자가 이미 내린 글은 목록에 다시 올리지 않는다
    db.insert(plazaReports).values({ ...newReport(userId, parsed.data.reason), postId: row.id }).onConflictDoNothing().run();
    if (newReporters(row.id) >= PLAZA_REPORT_HIDE_AT) {
      const now = new Date().toISOString();
      db.update(plazaPosts)
        .set({ moderation: 'hidden', hiddenReason: 'reports', hiddenAt: now, updatedAt: now })
        .where(and(eq(plazaPosts.id, row.id), eq(plazaPosts.moderation, 'visible')))
        .run();
    }
    return c.json({ ok: true });
  });

  /** 이 글을 쓴 사람 신고 — 차단과 따로다. 아무것도 숨기지 않고 운영자 목록에만 올린다 */
  user.post('/posts/:id/report-author', async (c) => {
    const parsed = await parseBody(c, z.object({ reason: z.enum(PLAZA_REPORT_CHOICES.person) }));
    if (!parsed.ok) return parsed.response;
    const userId = currentUserId(c);
    const row = reportablePost(c.req.param('id'), userId);
    if (!row) return notFound(c);
    if (row.userId === userId) return errorResponse(c, 400, 'own_post', '나를 신고할 수는 없어요.');
    db.insert(plazaPersonReports)
      .values({ ...newReport(userId, parsed.data.reason), userId: row.userId, postId: row.id })
      .onConflictDoNothing()
      .run();
    return c.json({ ok: true });
  });

  /** 광고 신고 — 신고한 사람에게는 그 광고가 더 나오지 않는다 */
  user.post('/ads/:id/report', async (c) => {
    const parsed = await parseBody(c, z.object({ reason: z.enum(PLAZA_REPORT_CHOICES.ad) }));
    if (!parsed.ok) return parsed.response;
    const ad = db.select({ id: plazaAds.id }).from(plazaAds).where(eq(plazaAds.id, c.req.param('id'))).get();
    if (!ad) return errorResponse(c, 404, 'not_found', '광고를 찾을 수 없어요.');
    db.insert(plazaAdReports).values({ ...newReport(currentUserId(c), parsed.data.reason), adId: ad.id }).onConflictDoNothing().run();
    return c.json({ ok: true });
  });

  /** 이 글을 쓴 사람 막기 — 서로의 글이 보이지 않는다 */
  user.post('/posts/:id/block', (c) => {
    const userId = currentUserId(c);
    const row = reportablePost(c.req.param('id'), userId);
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
    fs.writeFileSync(photoPath(photoDir, { id, mime: clean.mime }), clean.bytes);
    db.insert(plazaPhotos)
      .values({
        id,
        userId,
        mime: clean.mime,
        bytes: clean.bytes.length,
        width: clean.width,
        height: clean.height,
        reviewGate: true,
        createdAt: new Date().toISOString(),
      })
      .run();
    addUsage(db, day, userId, 'plaza_photo_bytes', clean.bytes.length);
    // 글에 붙지 않고 하루가 지난 사진은 한 시간마다 도는 청소(plaza/sweep.ts)가 치운다
    return c.json({ photo: { id, path: `/plaza/photos/${id}`, width: clean.width, height: clean.height } }, 201);
  });

  /** 확인한 사진은 누구나, 확인 전이거나 나이 때문에 감춘 글의 사진은 로그인한 쓴 사람만. 나머지는 까닭을 가리지 않고 없는 사진처럼 404 */
  user.get('/photos/:id', async (c) => {
    // 내린 사진은 plaza_photos에 없으므로 파일을 아직 못 지웠어도 누구에게도 열리지 않는다
    const photo = attachedPhoto(c.req.param('id'));
    if (!photo) return noPhoto(c);
    const post = db.select().from(plazaPosts).where(eq(plazaPosts.id, photo.postId)).get();
    const author = db.select().from(plazaMembers).where(eq(plazaMembers.userId, photo.userId)).get();
    if (post?.moderation !== 'visible' || isSuspended(author)) return noPhoto(c);
    // 쓴 사람의 나이 구간으로 올릴 수 없는 종류면 글과 함께 남에게 감춘다
    if (photo.review === 'approved' && showsPlazaPost(bandOf(photo.userId), post.kind)) return sendPhoto(c, photo, 'no-cache');
    return (await signedInUser(c)) === photo.userId ? sendPhoto(c, photo, 'no-store') : noPhoto(c);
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

  const postRow = (id: string) => db.select().from(plazaPosts).where(eq(plazaPosts.id, id)).get();

  function adminView(row: PostRow) {
    const reports = db
      .select({
        reason: plazaReports.reason,
        createdAt: plazaReports.createdAt,
        resolvedAt: plazaReports.resolvedAt,
        resolution: plazaReports.resolution,
      })
      .from(plazaReports)
      .where(eq(plazaReports.postId, row.id))
      .orderBy(plazaReports.createdAt)
      .all();
    const firstOpen = reports.find((r) => !r.resolvedAt)?.createdAt;
    const member = db.select().from(plazaMembers).where(eq(plazaMembers.userId, row.userId)).get();
    return {
      ...serialize([row], '')[0],
      // 확인 전이거나 숨긴 글의 사진도 운영자는 본다 (운영자 토큰으로 GET /admin/plaza/photos/:id)
      photos: [
        ...(photosFor([row.id]).get(row.id) ?? []).map((r) => ({ id: r.id, review: r.review })),
        ...rejectedFor([row.id]).map((r) => ({ id: r.id, review: 'rejected' })),
      ],
      authorId: row.userId,
      authorSuspended: isSuspended(member),
      contact: row.contact,
      moderation: row.moderation,
      hiddenReason: row.hiddenReason,
      hiddenAt: row.hiddenAt,
      closedAt: row.closedAt,
      editedAt: row.editedAt,
      /** 신고한 뒤에 쓴 사람이 고쳤다 — 지금 보이는 글이 신고한 그 글이 아닐 수 있다 */
      editedAfterReport: !!firstOpen && !!row.editedAt && row.editedAt > firstOpen,
      reports,
    };
  }

  function personView(userId: string) {
    const member = db.select().from(plazaMembers).where(eq(plazaMembers.userId, userId)).get();
    return {
      userId,
      suspendedUntil: isSuspended(member) ? member!.suspendedUntil : null,
      suspendedReason: isSuspended(member) ? member!.suspendedReason : null,
      /** 열린 신고를 한 사람 수 — 한 사람이 글마다 신고한 것을 여럿으로 보지 않게. 누구인지는 싣지 않는다 */
      reportedBy:
        db
          .select({ n: countDistinct(plazaPersonReports.reporterId) })
          .from(plazaPersonReports)
          .where(and(eq(plazaPersonReports.userId, userId), isNull(plazaPersonReports.resolvedAt)))
          .get()?.n ?? 0,
      reports: db
        .select({
          reason: plazaPersonReports.reason,
          postId: plazaPersonReports.postId,
          postTitle: plazaPosts.title,
          createdAt: plazaPersonReports.createdAt,
          resolvedAt: plazaPersonReports.resolvedAt,
          resolution: plazaPersonReports.resolution,
        })
        .from(plazaPersonReports)
        .innerJoin(plazaPosts, eq(plazaPersonReports.postId, plazaPosts.id))
        .where(eq(plazaPersonReports.userId, userId))
        .orderBy(plazaPersonReports.createdAt)
        .all(),
    };
  }

  function adView(ad: typeof plazaAds.$inferSelect) {
    return {
      id: ad.id,
      advertiser: ad.advertiser,
      title: ad.title,
      meta: ad.meta,
      url: ad.url,
      active: ad.active,
      startsOn: ad.startsOn,
      endsOn: ad.endsOn,
      reports: db
        .select({
          reason: plazaAdReports.reason,
          createdAt: plazaAdReports.createdAt,
          resolvedAt: plazaAdReports.resolvedAt,
          resolution: plazaAdReports.resolution,
        })
        .from(plazaAdReports)
        .where(eq(plazaAdReports.adId, ad.id))
        .orderBy(plazaAdReports.createdAt)
        .all(),
    };
  }

  /** 처리할 것 — 신고는 첫 건부터, 오래 기다린 것이 앞 (moderation.ts) */
  admin.get('/queue', (c) =>
    c.json({
      posts: [...waitingPosts(db)].map(([id, waitingSince]) => ({ ...adminView(postRow(id)!), waitingSince })),
      people: [...waitingPeople(db)].map(([id, waitingSince]) => ({ ...personView(id), waitingSince })),
      ads: [...waitingAds(db)].map(([id, waitingSince]) => ({
        ...adView(db.select().from(plazaAds).where(eq(plazaAds.id, id)).get()!),
        waitingSince,
      })),
      filesLeft: stuckPhotoFiles(db, photoDir, clock()),
    }),
  );

  /** 처리한 기록 — 무엇을 언제 했는지, 최근 것부터 */
  admin.get('/log', (c) => {
    const limit = Number(c.req.query('limit') ?? 50);
    return c.json({ actions: moderationLog(db, Number.isInteger(limit) && limit > 0 ? Math.min(limit, 500) : 50) });
  });

  admin.get('/posts/:id', (c) => {
    const row = postRow(c.req.param('id'));
    if (!row) return notFound(c);
    return c.json({ post: adminView(row) });
  });

  /** 내림 — 남에게 안 보이고, 쓴 사람에게는 내린 글로 보인다. 사진 파일은 남는다 */
  admin.post('/posts/:id/hide', (c) => {
    const row = postRow(c.req.param('id'));
    if (!row || row.moderation === 'removed') return notFound(c);
    const now = new Date().toISOString();
    db.transaction((tx) => {
      tx.update(plazaPosts).set({ moderation: 'hidden', hiddenReason: 'admin', hiddenAt: now, updatedAt: now }).where(eq(plazaPosts.id, row.id)).run();
      settle(tx, 'post', row.id, 'hide', now);
    });
    return c.json({ post: adminView(postRow(row.id)!) });
  });

  /** 되돌림 — 다시 보이게 하고, 지금까지의 신고는 검토 끝으로 (같은 신고로 다시 숨겨지지 않게) */
  admin.post('/posts/:id/restore', (c) => {
    const row = postRow(c.req.param('id'));
    if (!row || row.moderation === 'removed') return notFound(c);
    if (row.moderation !== 'hidden') return errorResponse(c, 409, 'not_hidden', '숨긴 글이 아니에요. 문제가 없으면 clear예요.');
    const now = new Date().toISOString();
    db.transaction((tx) => {
      tx.update(plazaPosts).set({ moderation: 'visible', hiddenReason: null, hiddenAt: null, updatedAt: now }).where(eq(plazaPosts.id, row.id)).run();
      settle(tx, 'post', row.id, 'restore', now);
    });
    return c.json({ post: adminView(postRow(row.id)!) });
  });

  /** 문제없음 — 보이는 글은 그대로 두고 신고만 닫는다 */
  admin.post('/posts/:id/clear', (c) => {
    const row = postRow(c.req.param('id'));
    if (!row || row.moderation === 'removed') return notFound(c);
    if (row.moderation === 'hidden') return errorResponse(c, 409, 'hidden', '숨은 글이에요. 다시 보이게 하려면 restore, 내려 두려면 hide예요.');
    db.transaction((tx) => settle(tx, 'post', row.id, 'clear', new Date().toISOString()));
    return c.json({ post: adminView(postRow(row.id)!) });
  });

  /** 삭제 — 사진과 쓴 내용(제목·글·연락처·값과 때)은 지우고, 신고 기록이 딸린 빈 줄만 removed로 남긴다 */
  admin.delete('/posts/:id', (c) => {
    const row = postRow(c.req.param('id'));
    if (!row) return notFound(c);
    const photos = [...db.select().from(plazaPhotos).where(eq(plazaPhotos.postId, row.id)).all(), ...rejectedFor([row.id])];
    const now = new Date().toISOString();
    db.transaction((tx) => {
      tx.delete(plazaPhotos).where(eq(plazaPhotos.postId, row.id)).run();
      tx.delete(plazaRejectedPhotos).where(eq(plazaRejectedPhotos.postId, row.id)).run();
      tx.update(plazaPosts).set({ ...CLEARED_POST, moderation: 'removed', updatedAt: now }).where(eq(plazaPosts.id, row.id)).run();
      settle(tx, 'post', row.id, 'delete', now);
    });
    return c.json({ ok: true, filesLeft: removePhotoFiles(photos) });
  });

  /** 사진 보기 — 글을 내렸거나 쓴 사람이 정지 중이어도 운영자는 본다. 내린 사진은 운영자에게도 열리지 않는다 */
  admin.get('/photos/:id', (c) => {
    const photo = attachedPhoto(c.req.param('id'));
    return photo ? sendPhoto(c, photo, 'no-store') : noPhoto(c);
  });

  // 사진 확인 — 글 단위가 아니라 본 사진마다. 보는 사이 쓴 사람이 바꾼 사진이 함께 열리지 않게
  admin.post('/photos/:id/approve', (c) => {
    const id = c.req.param('id');
    if (rejectedPhoto(id)) return errorResponse(c, 409, 'rejected', '이미 내린 사진이에요.');
    const photo = attachedPhoto(id);
    if (!photo) return noPhoto(c);
    if (!fs.existsSync(photoPath(photoDir, photo))) return errorResponse(c, 409, 'no_file', '사진 파일이 없어요.');
    const now = new Date().toISOString();
    db.transaction((tx) => {
      tx.update(plazaPhotos).set({ review: 'approved', reviewedAt: now }).where(eq(plazaPhotos.id, photo.id)).run();
      settle(tx, 'photo', photo.id, 'approve', now);
    });
    return c.json({ photo: { id: photo.id, review: 'approved' } });
  });

  /**
   * 사진만 내리기 — 먼저 내린 사진 표로 옮겨 닫고, 파일을 지운다. 쓴 사람에게는 내린 사진 수만 알린다. 글은 그대로.
   * 파일을 못 지웠으면(fileLeft) 다시 불러 파일만 다시 지운다. 기록은 처음 한 번만 남는다.
   */
  admin.post('/photos/:id/reject', (c) => {
    const id = c.req.param('id');
    const before = rejectedPhoto(id);
    const photo = before ?? attachedPhoto(id);
    if (!photo) return noPhoto(c);
    if (!before) {
      const now = new Date().toISOString();
      db.transaction((tx) => {
        settle(tx, 'photo', id, 'reject', now); // 누구의 사진인지 plaza_photos에서 찾으므로 옮기기 전에
        tx.insert(plazaRejectedPhotos).values({ id, userId: photo.userId, postId: photo.postId, mime: photo.mime, rejectedAt: now }).run();
        tx.delete(plazaPhotos).where(eq(plazaPhotos.id, id)).run();
      });
    }
    return c.json({ photo: { id, review: 'rejected', fileLeft: removePhotoFiles([photo]) > 0 } });
  });

  const knownUser = (id: string) => !!db.select({ id: users.id }).from(users).where(eq(users.id, id)).get();
  const noUser = (c: Context) => errorResponse(c, 404, 'not_found', '사용자를 찾을 수 없어요.');

  admin.get('/users/:userId', (c) => {
    const userId = c.req.param('userId');
    return knownUser(userId) ? c.json({ person: personView(userId) }) : noUser(c);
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
    if (!knownUser(userId)) return noUser(c);
    memberRow(userId);
    const now = new Date();
    const until = new Date(now.getTime() + parsed.data.days * 86_400_000).toISOString();
    db.transaction((tx) => {
      tx.update(plazaMembers)
        .set({ suspendedUntil: until, suspendedReason: parsed.data.reason || null, updatedAt: now.toISOString() })
        .where(eq(plazaMembers.userId, userId))
        .run();
      settle(tx, 'person', userId, 'suspend', now.toISOString());
    });
    return c.json({ userId, suspendedUntil: until });
  });

  admin.post('/users/:userId/unsuspend', (c) => {
    const userId = c.req.param('userId');
    if (!knownUser(userId)) return noUser(c);
    const now = new Date().toISOString();
    db.transaction((tx) => {
      tx.update(plazaMembers).set({ suspendedUntil: null, suspendedReason: null, updatedAt: now }).where(eq(plazaMembers.userId, userId)).run();
      settle(tx, 'person', userId, 'unsuspend', now);
    });
    return c.json({ userId, suspendedUntil: null });
  });

  /** 문제없음 — 정지하지 않고 사람 신고만 닫는다 */
  admin.post('/users/:userId/clear', (c) => {
    const userId = c.req.param('userId');
    if (!knownUser(userId)) return noUser(c);
    db.transaction((tx) => settle(tx, 'person', userId, 'clear', new Date().toISOString()));
    return c.json({ person: personView(userId) });
  });

  /** 광고: hide 내림(끄기) · restore 되돌림(켜기) · clear 문제없음 */
  admin.post('/ads/:id/:action{hide|restore|clear}', (c) => {
    const id = c.req.param('id');
    const action = c.req.param('action') as 'hide' | 'restore' | 'clear';
    const adRow = () => db.select().from(plazaAds).where(eq(plazaAds.id, id)).get();
    if (!adRow()) return errorResponse(c, 404, 'not_found', '광고를 찾을 수 없어요.');
    db.transaction((tx) => {
      if (action !== 'clear') tx.update(plazaAds).set({ active: action === 'restore' }).where(eq(plazaAds.id, id)).run();
      settle(tx, 'ad', id, action, new Date().toISOString());
    });
    return c.json({ ad: adView(adRow()!) });
  });

  return { user, admin };
}
