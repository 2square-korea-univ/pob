import { isNull } from 'drizzle-orm';
import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import { users } from './schema.js';

/**
 * 광장 사용자 글 (모임·대회·중고·과외)과 안전장치 — docs/PRIVACY_AND_SAFETY.md 7절.
 * 글은 두 축으로 산다: 쓴 사람이 닫았는지(closed_at)와 운영(moderation: visible·hidden·removed).
 * 숨긴 글을 복구하면 닫혀 있던 글은 닫힌 채로 돌아온다.
 */

/** 한 사람의 광장 설정과 정지 상태. 광장을 처음 열 때 생긴다 */
export const plazaMembers = sqliteTable('plaza_members', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id),
  /** "서울 마포구" (RegionKey). 처음 광장을 열고 고르기 전에는 null */
  region: text('region'),
  /** 내가 더한 취미 HobbyId[] (기록에서 찾은 취미는 그때그때 센다) */
  hobbiesJson: text('hobbies_json').notNull().default('[]'),
  /** 운영자 정지 — 이 시각까지 글을 올리거나 고칠 수 없고, 그 사람 글은 광장에서 빠진다 */
  suspendedUntil: text('suspended_until'),
  suspendedReason: text('suspended_reason'),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const plazaPosts = sqliteTable(
  'plaza_posts',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    kind: text('kind').notNull(), // meetup | race | used | lesson
    hobbyId: text('hobby_id').notNull(),
    /** RegionKey. 온라인 글이면 null일 수 있다 */
    region: text('region'),
    title: text('title').notNull(),
    body: text('body').notNull(),
    /** PlazaDetail (종류마다 다른 칸) */
    detailJson: text('detail_json').notNull(),
    /** 연락 방법 — POST /plaza/posts/:id/contact로만 나간다. 목록·상세 응답에 넣지 않는다 */
    contact: text('contact').notNull(),
    /** 모임·대회 시각 (지난 모임은 광장에서 빠진다). 중고·과외는 null */
    startsAt: text('starts_at'),
    /** 과외: 쓴 사람이 성인임을 확인한 시각 */
    adultConfirmedAt: text('adult_confirmed_at'),
    moderation: text('moderation').notNull().default('visible'), // visible | hidden | removed
    hiddenReason: text('hidden_reason'), // reports | admin | restore (지운 계정의 글이 복원으로 되살아남, scripts/deploy/restore.sh)
    hiddenAt: text('hidden_at'),
    /** 마감·판매 완료 */
    closedAt: text('closed_at'),
    /** 쓴 사람이 마지막으로 고친 시각 — 신고 뒤에 내용을 바꿨는지 운영자가 안다 (updated_at은 숨기기·닫기에도 바뀐다) */
    editedAt: text('edited_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('plaza_posts_moderation_idx').on(t.moderation, t.createdAt), index('plaza_posts_user_idx').on(t.userId, t.createdAt)],
);

/**
 * 올린 사진 — 메타데이터(EXIF·GPS)를 지운 바이트만 디스크에 남긴다. 글에 붙기 전에는 post_id가 null.
 * 운영자가 확인한 것(approved)만 남에게 보인다. 내린 사진은 여기 두지 않고 plaza_rejected_photos로 옮긴다.
 */
export const plazaPhotos = sqliteTable(
  'plaza_photos',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    postId: text('post_id').references(() => plazaPosts.id),
    position: integer('position').notNull().default(0),
    mime: text('mime').notNull(),
    bytes: integer('bytes').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    review: text('review').notNull().default('pending'), // pending | approved
    reviewedAt: text('reviewed_at'),
    /** 사진 확인을 거치는 서버가 넣은 줄. 아니면 DB가 넣기를 거절한다 (db/index.ts PHOTO_REVIEW_GUARD) */
    reviewGate: integer('review_gate', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    index('plaza_photos_post_idx').on(t.postId),
    index('plaza_photos_user_idx').on(t.userId),
    index('plaza_photos_review_idx').on(t.review, t.createdAt),
  ],
);

/**
 * 운영자가 내린 사진 — 쓴 사람에게 몇 장인지 알리고, 못 지운 파일을 다시 지우려고 남긴다. 파일은 내릴 때 지운다.
 * plaza_photos에 표시만 하지 않고 옮기는 까닭: 사진 확인을 모르는 앞 버전은 plaza_photos에 줄이 있고 파일이 있으면 누구에게나 준다.
 * 줄이 없으면 파일을 못 지웠어도 열지 못한다.
 */
export const plazaRejectedPhotos = sqliteTable(
  'plaza_rejected_photos',
  {
    /** plaza_photos에 있던 id 그대로 */
    id: text('id').primaryKey(),
    // 이 표를 모르는 앞 버전에서도 계정과 글을 지울 수 있게 따라 지워진다 (아래 신고 표와 같다)
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    postId: text('post_id')
      .notNull()
      .references(() => plazaPosts.id, { onDelete: 'cascade' }),
    mime: text('mime').notNull(),
    rejectedAt: text('rejected_at').notNull(),
  },
  (t) => [index('plaza_rejected_photos_post_idx').on(t.postId), index('plaza_rejected_photos_user_idx').on(t.userId)],
);

/**
 * 신고 셋(글·사람·광고)이 같이 쓰는 열. 운영자가 처리하면 resolved_at과 무엇을 했는지(resolution)가 남는다.
 * 같은 사람의 같은 신고는 처리하기 전에는 하나뿐이고, 처리한 뒤 다시 신고하면 새 줄이 된다.
 */
const reportColumns = () => ({
  id: text('id').primaryKey(),
  reason: text('reason').notNull(),
  resolvedAt: text('resolved_at'),
  /** 그때 운영자가 한 일 (ModerationAction). 이 열이 생기기 전에 처리한 신고는 null */
  resolution: text('resolution'),
  createdAt: text('created_at').notNull(),
});

/**
 * 신고한 사람. 계정을 지우면 따라 지워진다(cascade) — 이 표를 모르는 앞 버전으로 되돌려도 계정 지우기가 막히지 않게.
 * 뒤에 더한 표(사람·광고 신고, 처리 기록)만 이렇다. 글 신고는 앞 버전도 스스로 지운다.
 */
const reporterId = () =>
  text('reporter_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' });

/** 글 신고 */
export const plazaReports = sqliteTable(
  'plaza_reports',
  {
    ...reportColumns(),
    reporterId: text('reporter_id')
      .notNull()
      .references(() => users.id),
    postId: text('post_id')
      .notNull()
      .references(() => plazaPosts.id),
  },
  (t) => [
    uniqueIndex('plaza_reports_open_idx').on(t.postId, t.reporterId).where(isNull(t.resolvedAt)),
    index('plaza_reports_reporter_idx').on(t.reporterId),
  ],
);

/** 사람 신고 — 광장 글에서 한다. 차단과 따로이고, 신고당한 사람에게는 알리지 않는다 */
export const plazaPersonReports = sqliteTable(
  'plaza_person_reports',
  {
    ...reportColumns(),
    reporterId: reporterId(),
    /** 신고당한 사람 */
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** 신고한 자리 (그 사람의 글) */
    postId: text('post_id')
      .notNull()
      .references(() => plazaPosts.id, { onDelete: 'cascade' }),
  },
  (t) => [
    uniqueIndex('plaza_person_reports_open_idx').on(t.userId, t.reporterId, t.postId).where(isNull(t.resolvedAt)),
    index('plaza_person_reports_reporter_idx').on(t.reporterId),
  ],
);

/** 광고 신고 */
export const plazaAdReports = sqliteTable(
  'plaza_ad_reports',
  {
    ...reportColumns(),
    reporterId: reporterId(),
    adId: text('ad_id')
      .notNull()
      .references(() => plazaAds.id, { onDelete: 'cascade' }),
  },
  (t) => [
    uniqueIndex('plaza_ad_reports_open_idx').on(t.adId, t.reporterId).where(isNull(t.resolvedAt)),
    index('plaza_ad_reports_reporter_idx').on(t.reporterId),
  ],
);

/**
 * 운영자가 한 일 — 내림·되돌림·문제없음·지움·정지·사진 확인을 한 줄씩. 신고 없이 한 일도 남는다.
 * 글 내용이나 신고한 사람은 적지 않는다. 계정을 지우면 그 사람·그 사람 글·사진의 줄도 지운다.
 */
export const plazaModerationLog = sqliteTable(
  'plaza_moderation_log',
  {
    id: text('id').primaryKey(),
    target: text('target').notNull(), // post | person | ad | photo
    targetId: text('target_id').notNull(),
    /** 누구의 글·사진인지 (사람이면 그 사람, 광고면 null) — 계정을 지울 때만 쓴다 */
    userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
    action: text('action').notNull(), // plaza/moderation.ts ModerationAction
    /** 이 일로 처리한 신고 수 */
    reports: integer('reports').notNull().default(0),
    createdAt: text('created_at').notNull(),
  },
  (t) => [index('plaza_moderation_log_time_idx').on(t.createdAt), index('plaza_moderation_log_user_idx').on(t.userId)],
);

/** 차단 — 한쪽이 막아도 서로의 글이 보이지 않는다 */
export const plazaBlocks = sqliteTable(
  'plaza_blocks',
  {
    id: text('id').primaryKey(),
    blockerId: text('blocker_id')
      .notNull()
      .references(() => users.id),
    blockedId: text('blocked_id')
      .notNull()
      .references(() => users.id),
    createdAt: text('created_at').notNull(),
  },
  (t) => [uniqueIndex('plaza_blocks_unique_idx').on(t.blockerId, t.blockedId), index('plaza_blocks_blocked_idx').on(t.blockedId)],
);

/** 광고 칸 — 운영자가 넣는다. 취미(hobby_id)로만 고르고, 누르거나 사도 보상은 그대로다. url이 비면 내보내지 않는다 */
export const plazaAds = sqliteTable('plaza_ads', {
  id: text('id').primaryKey(),
  advertiser: text('advertiser').notNull(),
  brandMark: text('brand_mark').notNull(),
  title: text('title').notNull(),
  meta: text('meta').notNull(),
  /** 이 취미가 있는 사람에게 먼저. null이면 누구에게나 */
  hobbyId: text('hobby_id'),
  cta: text('cta').notNull(),
  url: text('url'),
  active: integer('active', { mode: 'boolean' }).notNull().default(true),
  /** yyyy-mm-dd, 둘 다 그날 포함 */
  startsOn: text('starts_on'),
  endsOn: text('ends_on'),
  createdAt: text('created_at').notNull(),
});
