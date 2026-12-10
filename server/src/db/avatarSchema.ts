import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import { users } from './schema.js';

/**
 * 내 캐릭터 (셀카 또는 머리·옷 색 고르기로 만든, 윤슬 대신 서는 나) — docs/GAME_SYSTEM.md 25절.
 * 그림 파일은 AVATAR_DIR/<image_key>/<모습>@2x|3x.png (코트 차림은 <coat_key>/…). 셀카는 어디에도 저장하지 않는다.
 * 사람마다 한 줄이고, 계정을 지우면 함께 지운다(외래 키 cascade, 파일은 부르는 쪽이 지운다).
 */
export const avatars = sqliteTable('avatars', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  /** 지금 서 있는 그림의 폴더 열쇠 (32자 16진수, 새로 만들 때마다 바뀐다). null이면 윤슬 */
  imageKey: text('image_key'),
  /** selfie | picked */
  source: text('source'),
  /** 이 그림이 입은 테마 옷 (지금은 normal) */
  themeId: text('theme_id').notNull().default('normal'),
  /** 고르기로 만들었을 때 고른 것 AvatarPicks (JSON) */
  picksJson: text('picks_json'),
  imageCreatedAt: text('image_created_at'),
  /**
   * 첫 레벨업 선물 겨울 코트를 입은 같은 캐릭터 그림의 폴더 열쇠 (image_key가 바뀌면 함께 지운다).
   * null이면 아직 없다 — 코트를 입어도 지금 모습으로 그린다
   */
  coatKey: text('coat_key'),
  /** 코트 그리기가 안 된 때 — 같은 날(한국 시간)에는 다시 그리지 않는다 */
  coatFailedAt: text('coat_failed_at'),
  /** 셀카 작업: making | failed | null */
  jobState: text('job_state'),
  /** failed일 때 까닭 AvatarFailure */
  jobReason: text('job_reason'),
  jobAt: text('job_at'),
  /** 셀카로 만든 횟수 (만들어진 것만 센다 — 상한 AVATAR_SELFIE_LIMIT) */
  selfieCount: integer('selfie_count').notNull().default(0),
  /** 셀카 캐릭터 이미지 생성에 쓴 돈 (µ$, 안 된 호출 포함) */
  costMicroUsd: integer('cost_micro_usd').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});
