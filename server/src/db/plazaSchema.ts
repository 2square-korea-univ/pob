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
    hiddenReason: text('hidden_reason'), // reports | admin
    hiddenAt: text('hidden_at'),
    /** 마감·판매 완료 */
    closedAt: text('closed_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [index('plaza_posts_moderation_idx').on(t.moderation, t.createdAt), index('plaza_posts_user_idx').on(t.userId, t.createdAt)],
);

/** 올린 사진 — 메타데이터(EXIF·GPS)를 지운 바이트만 디스크에 남긴다. 글에 붙기 전에는 post_id가 null */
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
    createdAt: text('created_at').notNull(),
  },
  (t) => [index('plaza_photos_post_idx').on(t.postId), index('plaza_photos_user_idx').on(t.userId)],
);

/** 신고 — 한 사람이 한 글에 한 번. 운영자가 복구하면 resolved_at이 찍혀 다시 세지 않는다 */
export const plazaReports = sqliteTable(
  'plaza_reports',
  {
    id: text('id').primaryKey(),
    postId: text('post_id')
      .notNull()
      .references(() => plazaPosts.id),
    reporterId: text('reporter_id')
      .notNull()
      .references(() => users.id),
    reason: text('reason').notNull(),
    resolvedAt: text('resolved_at'),
    createdAt: text('created_at').notNull(),
  },
  (t) => [uniqueIndex('plaza_reports_unique_idx').on(t.postId, t.reporterId)],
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

/** 광고 칸 — 운영자가 넣는다. 취미(hobby_id)로만 고르고, 누르거나 사도 보상은 그대로다 */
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
