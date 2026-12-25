import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import { adventures, users } from './schema.js';

/**
 * 외부 AI로 보내도 되는지 답한 줄 (packages/shared/src/aiConsent.ts, server/src/ai/consent.ts).
 * 고치지 않고 더하기만 한다 — 그 사람·그 자료의 마지막 줄이 지금 답이고, 앞 줄은 언제 어떤 글에 동의하고 거뒀는지의 증거다.
 */
export const aiConsents = sqliteTable(
  'ai_consents',
  {
    /** 답한 차례. 같은 밀리초에 둘이 와도 마지막 답이 하나로 정해지게 번호로 둔다 */
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** record | selfie */
    scope: text('scope').notNull(),
    granted: integer('granted', { mode: 'boolean' }).notNull(),
    /** 보고 누른 글의 판 (AI_CONSENT[scope].version). 판을 말하지 않고 거절했으면 null — 동의에는 늘 있다 */
    version: text('version'),
    /** 앱이 누를 때마다 정한 id. 다시 온 요청을 가려내고, 이 동의로 쓴 글(entries·plans의 consent_id)이 가리킨다 */
    answerId: text('answer_id').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [index('ai_consents_user_idx').on(t.userId, t.scope, t.id), uniqueIndex('ai_consents_answer_idx').on(t.userId, t.answerId)],
);

/**
 * 이상한 AI 결과 알림 (packages/shared/src/aiReport.ts, server/src/ai/reports.ts). 어느 이야기·그림인지와 이유만 적는다 —
 * 글과 그림은 베끼지 않는다. 그래서 사용자가 기록이나 캐릭터를 지우면 운영자에게도 사라진다(처리방침 "보관 기간").
 * 그대로 두기로 하면 가리키던 것도 비운다. 내린 이야기는 번호를 남긴다 — 글은 이미 바뀌었고, 백업을 되살리면 옛 글이
 * 돌아와 다시 내려야 한다(scripts/deploy/restore.sh). 계정을 지우면 함께 지운다.
 */
export const aiReports = sqliteTable(
  'ai_reports',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    /** story | avatar */
    kind: text('kind').notNull(),
    /** story: 알린 이야기. 기록을 지우면 null */
    adventureId: text('adventure_id').references(() => adventures.id, { onDelete: 'set null' }),
    /** avatar: 알린 그림의 열쇠 (avatars의 image_key나 coat_key). 그사이 다시 그렸으면 아무것도 가리키지 않는다 */
    imageKey: text('image_key'),
    reason: text('reason').notNull(),
    /** 이야기를 만든 길 (openai | library | …). 캐릭터는 openai */
    generatedBy: text('generated_by'),
    themeId: text('theme_id'),
    status: text('status').notNull().default('open'),
    createdAt: text('created_at').notNull(),
    handledAt: text('handled_at'),
  },
  (t) => [index('ai_reports_status_idx').on(t.status, t.createdAt), index('ai_reports_user_idx').on(t.userId)],
);
