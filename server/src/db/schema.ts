import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { AGE_BANDS } from '../../../packages/shared/src/age.js';

/**
 * 하루던전 SQLite 스키마 (Drizzle).
 *
 * 포터빌리티 원칙 (미래 Postgres 이전 대비):
 * - id는 텍스트 UUID
 * - 날짜/시각은 ISO 문자열 (Postgres timestamptz로 캐스팅 용이)
 * - 복합 데이터는 *Json 텍스트 컬럼 (Postgres jsonb로 캐스팅 용이)
 * - boolean은 integer 0/1 (drizzle boolean mode)
 */

const id = () => text('id').primaryKey();
const createdAt = () => text('created_at').notNull();
const updatedAt = () => text('updated_at').notNull();

export const users = sqliteTable('users', {
  id: id(),
  /** 닉네임이 켜지기 전의 이름 (겹칠 수 있다). 켜진 뒤 화면은 nickname을 쓰고, 이 칸은 되돌리거나 미뤄도 이름이 남게 둔다 */
  displayName: text('display_name').notNull(),
  /** 닉네임. 바뀐 약관이 시행되기 전에는 아래 다섯 칸이 모두 비어 있고, 시행 뒤 첫 요청이 채운다 (social/nicknames.ts) */
  nickname: text('nickname'),
  /** 겹침 검사용 값 (NFC, 영문 소문자) */
  nicknameKey: text('nickname_key'),
  nicknameChangedAt: text('nickname_changed_at'),
  /** 아직 고르지 않은 까닭 — first(새 계정)·moved(옮기면서 바뀜), 골랐으면 null */
  nicknamePick: text('nickname_pick'),
  /** 처음 고른 뒤 아직 바꾸지 않았다 — 앱이 답을 못 받고 고르기 화면에서 한 번 더 고르면 바꾸기로 세지 않는다 */
  nicknameRepick: integer('nickname_repick', { mode: 'boolean' }),
  avatarKey: text('avatar_key').notNull().default('🧑‍🎓'),
  authProvider: text('auth_provider').notNull().default('anonymous'),
  ageBand: text('age_band', { enum: AGE_BANDS }),
  ageBandSetAt: text('age_band_set_at'),
  recoveryCardSeenAt: text('recovery_card_seen_at'),
  /** 하나뿐이던 로그인을 제공자 쪽에서 끊었다 — 앱이 다음에 켤 때 알린다. 닫거나 다시 이으면 null (accounts/link.ts) */
  loginLostProvider: text('login_lost_provider'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex('users_nickname_key').on(t.nicknameKey)]);

/**
 * 묶어 둔 닉네임 — 아무도 가져가지 못한다.
 * 운영·NPC 이름은 user_id와 until이 비어 계속 묶인다. 바꾸기 전 닉네임은 그 사람만 until까지 되돌릴 수 있다 —
 * 임시 닉네임과 되돌리면서 놓은 닉네임은 name을 비워 묶어만 둔다.
 * 지운 계정의 것은 user_id·name을 비우고 nickname_key도 비교값(HMAC)으로 바꿔, 누구 것이었는지도 무슨 이름이었는지도 남지 않는다.
 */
export const nicknameHolds = sqliteTable('nickname_holds', {
  nicknameKey: text('nickname_key').primaryKey(),
  name: text('name'),
  userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
  until: text('until'),
}, (t) => [index('nickname_holds_user').on(t.userId), index('nickname_holds_until').on(t.until)]);

export const profiles = sqliteTable('profiles', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id),
  /** 지금 테마 (ThemeId). 바꾸는 API는 3단계(PUT /me/theme) */
  themeId: text('theme_id').notNull().default('normal'),
  level: integer('level').notNull().default(1),
  /** 쓰지 않는다 — 직업 이름은 테마와 레벨로 찾는다 (classNameFor). 옛 데이터라 열만 남긴다 */
  className: text('class_name').notNull().default('탐험가'),
  streakDays: integer('streak_days').notNull().default(0),
  xp: integer('xp').notNull().default(0),
  nextLevelXp: integer('next_level_xp').notNull().default(300),
  stardust: integer('stardust').notNull().default(0),
  memoryStones: integer('memory_stones').notNull().default(0),
  /** Stat[]에서 label을 뺀 것 (이름은 그릴 때 테마에서). 옛 행에는 label이 남아 있을 수 있다 — 읽을 때 무시 */
  statsJson: text('stats_json').notNull(),
  /** 옛 칭호 문장 string[] (칸이 생기기 전). title_keys_json으로 옮긴 뒤로는 고치지 않는다 */
  titlesJson: text('titles_json').notNull().default('[]'),
  /**
   * 모은 칭호 TitleKey[] (최근순) — 칸 id, 칸에 맞추지 못한 옛 칭호는 문장 그대로.
   * null이면 아직 titles_json에서 옮기지 않은 옛 행이다 (서버 시작 때 db/themeBackfill.ts가 채운다)
   */
  titleKeysJson: text('title_keys_json'),
  /** 튜토리얼 진행 { steps, completedAt, unlockSeenAt } — 2단계에서 쓴다 */
  tutorialJson: text('tutorial_json').notNull().default('{}'),
  /**
   * 첫 레벨업 선물 { openedAt, coatWorn, boost } (packages/shared/src/firstReward.ts, GAME_SYSTEM 24절).
   * 아공간 주머니·겨울 코트는 열었을 때(openedAt) 생기고, 버프권은 로그인 전이면 held로 기다린다
   */
  firstRewardJson: text('first_reward_json').notNull().default('{}'),
  settingsJson: text('settings_json').notNull().default('{}'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const entries = sqliteTable(
  'entries',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    date: text('date').notNull(), // yyyy-mm-dd
    /** 원본 기록 — 소유자 외에는 어떤 API로도 노출 금지 */
    rawText: text('raw_text').notNull(),
    moodTagsJson: text('mood_tags_json').notNull().default('[]'),
    activityTagsJson: text('activity_tags_json').notNull().default('[]'),
    attachmentMetadataJson: text('attachment_metadata_json').notNull().default('[]'),
    visibility: text('visibility').notNull().default('private'), // private | friends | public
    privacyStatus: text('privacy_status').notNull().default('clean'), // clean | warned
    /**
     * 결정기가 정한 기록 종류 (done | plan | reluctant | thought | mixed, docs/GAME_SYSTEM.md 23절).
     * 결정기 답을 쓴 기록만 남기고, 없으면(null) 원문 규칙으로 그때그때 정한다
     */
    kind: text('kind'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('entries_user_date_idx').on(t.userId, t.date)],
);

export const adventures = sqliteTable(
  'adventures',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    entryId: text('entry_id')
      .notNull()
      .references(() => entries.id),
    date: text('date').notNull(),
    /** 쓴 때의 테마 — 제목·서사·칭호·전리품 이름·능력치 이름을 이 테마로 그린다 */
    themeId: text('theme_id').notNull().default('normal'),
    title: text('title').notNull(),
    subtitle: text('subtitle').notNull().default(''),
    /** string[] — 줄 단위 서사 */
    narrativeJson: text('narrative_json').notNull(),
    /** StatDelta[]에서 label을 뺀 것 (옛 행에는 label이 남아 있다 — 읽을 때 무시) */
    statDeltasJson: text('stat_deltas_json').notNull(),
    xpGained: integer('xp_gained').notNull().default(0),
    /** xp_gained 안에 든 연속 기록 보너스 — 만들 때 센 연속 기록으로 정하고 바뀌지 않는다 (GAME_SYSTEM 3절) */
    streakBonusXp: integer('streak_bonus_xp').notNull().default(0),
    /** xp_gained 안에 든 경험치 버프 몫 — 기록을 쓴 때 버프가 켜져 있었으면 (GAME_SYSTEM 24절). 연속 기록 보너스에는 곱하지 않는다 */
    boostBonusXp: integer('boost_bonus_xp').notNull().default(0),
    currencyGained: integer('currency_gained').notNull().default(0),
    /**
     * {id: 칸 id, quantity}[]. 칸이 생기기 전 행은 옛 id(wet-cloak …)의 LootItem 전체라 읽을 때 LEGACY_LOOT_ID로 칸을 찾는다.
     * 칸을 못 찾는 옛 항목은 저장된 이름 그대로 보여 준다.
     */
    lootJson: text('loot_json').notNull(),
    /** 칭호 칸 (TitleSlot). 칸에 맞추지 못한 옛 기록은 null이고 title_badge 문장을 쓴다 */
    titleSlot: text('title_slot'),
    /** 옛 칭호 문장 — 칸이 생긴 뒤 행은 빈 문자열 */
    titleBadge: text('title_badge').notNull(),
    /** PrivacyWarning[] */
    privacyWarningsJson: text('privacy_warnings_json').notNull().default('[]'),
    shareCardText: text('share_card_text').notNull(),
    heroTheme: text('hero_theme').notNull().default('dawn'),
    /** 어떤 프로바이더가 생성했는지 (mock | claude | local) */
    generatedBy: text('generated_by').notNull().default('mock'),
    /**
     * 능력치를 누가 정했는지 (StatDecisionRecord): jev인지, 넘겼다면 이유, Jev 점수·확신도·단계확률.
     * 실제 기록으로 문턱(1.5 / 0.4)을 다시 정할 자료다. 서버 내부용이라 API로 내보내지 않는다.
     * 이 컬럼이 생기기 전 모험은 null.
     */
    statDecisionJson: text('stat_decision_json'),
    /**
     * 응답을 먼저 보내고 서버가 이어서 채우는 중인지 (POST /adventures/generate의 early).
     * 그동안 해당 칸은 키워드 엔진 값이다. 서버가 그사이 다시 시작되면 키워드 엔진 값으로 끝낸다.
     */
    /**
     * 이 기록이 움직인 퀘스트 QuestTouch[] (진행·달성·보너스, GAME_SYSTEM 19절). 저장할 때 달성 보너스를 같이 준다.
     * 퀘스트가 생기기 전 기록은 '[]'
     */
    questsJson: text('quests_json').notNull().default('[]'),
    /**
     * 이 기록이 기른 숙련도 SkillGain[] (취미 id·숙련 경험치·그때까지의 합, GAME_SYSTEM 21절). 만들 때 한 번 정한다.
     * 사용자의 숙련도는 저장한 기록의 이 값을 더해 센다 (따로 저장하지 않는다). 원문은 담지 않는다.
     * null이면 숙련도가 생기기 전 기록이다 — 서버가 시작할 때 game/skills.ts backfillSkills가 채운다
     */
    skillGainsJson: text('skill_gains_json'),
    /**
     * 이 기록과 계획 (RecordPlanLink, GAME_SYSTEM 20절): 할 일 기록이 넣은 계획(made)·이 기록이 끝낸 계획(done)과 받은
     * 계획 완수 보너스. 보너스 경험치는 xp_gained 안에 든다 (지우면 같이 빠진다). 계획과 상관없는 기록은 null
     */
    planJson: text('plan_json'),
    statsPending: integer('stats_pending', { mode: 'boolean' }).notNull().default(false),
    storyPending: integer('story_pending', { mode: 'boolean' }).notNull().default(false),
    isSaved: integer('is_saved', { mode: 'boolean' }).notNull().default(false),
    isShared: integer('is_shared', { mode: 'boolean' }).notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('adventures_user_idx').on(t.userId, t.date)],
);

export const feedPosts = sqliteTable(
  'feed_posts',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    /** 모험 1개당 피드 포스트 1개 (unique). 시드 NPC 포스트는 null — SQLite는 다중 null 허용 */
    adventureId: text('adventure_id').unique(),
    authorName: text('author_name').notNull(),
    authorAvatar: text('author_avatar').notNull().default('🧙'),
    authorColorRole: text('author_color_role').notNull().default('will'),
    /** 올린 때의 테마 — 카드 이름표·아이콘을 이 테마로 그린다 */
    themeId: text('theme_id').notNull().default('normal'),
    adventureTitle: text('adventure_title').notNull(),
    /** string[] — sanitize된 판타지 요약만. rawText 유입 금지 */
    summaryJson: text('summary_json').notNull(),
    /** {key, delta}[] — 이름은 카드 테마에서 (옛 {label: '체력 +2'}은 db/themeBackfill.ts가 옮긴다) */
    statTagsJson: text('stat_tags_json').notNull().default('[]'),
    /** {slot}[] — 이름·그림은 카드 테마에서 (옛 {label, icon}은 db/themeBackfill.ts가 옮긴다) */
    lootTagsJson: text('loot_tags_json').notNull().default('[]'),
    imageVariant: text('image_variant').notNull().default('dawn'),
    /** public만 남에게 보인다 | restore: 백업을 복원하며 되살아났는데 그 사이 내린 카드일 수 있어 숨김 (쓴 사람이 내렸다 다시 올리면 새 카드) */
    visibility: text('visibility').notNull().default('public'),
    /** 데모 시드용 기본 리액션 수 {blessing,potion,cheer,comment} */
    seedReactionsJson: text('seed_reactions_json').notNull().default('{}'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('feed_posts_created_idx').on(t.createdAt)],
);

export const reactions = sqliteTable(
  'reactions',
  {
    id: id(),
    postId: text('post_id')
      .notNull()
      .references(() => feedPosts.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    type: text('type').notNull(), // blessing | potion | cheer
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('reactions_unique_idx').on(t.postId, t.userId, t.type)],
);

export const comments = sqliteTable(
  'comments',
  {
    id: id(),
    postId: text('post_id')
      .notNull()
      .references(() => feedPosts.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    body: text('body').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('comments_post_idx').on(t.postId)],
);

/**
 * 전리품 칸 목록 — id·key는 칸 id(shared themes/slots.ts), 행은 칸 정의와 노말 이름으로 채운다.
 * 화면 이름은 이 행이 아니라 테마 글에서 찾는다. 외래키(user_inventory.item_id)가 지어낸 id를 막는 자리다.
 */
export const inventoryItems = sqliteTable('inventory_items', {
  id: id(),
  key: text('key').notNull().unique(),
  name: text('name').notNull(),
  description: text('description').notNull(),
  rarity: integer('rarity').notNull().default(1),
  icon: text('icon').notNull(),
  category: text('category').notNull(), // equipment | consumable | memory | title
  colorRole: text('color_role').notNull().default('gold'),
  flavorText: text('flavor_text').notNull(),
  sourceCondition: text('source_condition').notNull(),
  createdAt: createdAt(),
});

export const userInventory = sqliteTable(
  'user_inventory',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    itemId: text('item_id')
      .notNull()
      .references(() => inventoryItems.id),
    quantity: integer('quantity').notNull().default(1),
    firstAcquiredAt: text('first_acquired_at').notNull(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('user_inventory_unique_idx').on(t.userId, t.itemId)],
);

/**
 * 퀘스트 — 한 줄이 퀘스트 하나 (GAME_SYSTEM 19절). 칸 id·받은 때의 테마만 두고, 이름은 그릴 때 테마에서.
 * status는 active → completed | expired | swapped | hidden 한 방향이다. 원문은 담지 않는다.
 */
export const quests = sqliteTable(
  'quests',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    /** QuestSlot */
    slot: text('slot').notNull(),
    /** QuestKind — 칸 정의에서 나오지만, 판을 셀 때 칸 정의가 바뀌어도 받은 때의 결로 센다 */
    kind: text('kind').notNull(),
    /** 받은 때의 테마 */
    themeId: text('theme_id').notNull().default('normal'),
    status: text('status').notNull().default('active'),
    target: integer('target').notNull().default(1),
    /** 센 기록 {adventureId, date}[] — 하루에 한 번까지 */
    progressJson: text('progress_json').notNull().default('[]'),
    /** 이어 가기·넓히기를 준 까닭 (QuestSignal) */
    basis: text('basis'),
    /** 넓히기를 그 사람의 숙련도에서 골랐으면 그 취미 (HobbyId) — 까닭 한 줄에 쓴다 */
    basisSkill: text('basis_skill'),
    bonusXp: integer('bonus_xp').notNull().default(0),
    bonusStardust: integer('bonus_stardust').notNull().default(0),
    /** 받은 날·마지막 날 (yyyy-mm-dd, 마지막 날 포함) */
    issuedOn: text('issued_on').notNull(),
    endsOn: text('ends_on').notNull(),
    completedAt: text('completed_at'),
    /** 달성·바꾸기·숨기기·기간 지남을 정리한 날 (yyyy-mm-dd) — 자리 계산과 다시 주지 않는 날 수에 쓴다 */
    closedOn: text('closed_on'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('quests_user_status_idx').on(t.userId, t.status)],
);

/**
 * 테마를 가질 권리 — 무료 해금(tutorial)·기본(default)·구매(purchase)·복원(restore)·운영 지급(grant).
 * 1단계는 표만 만든다. 넣고 읽는 것은 2단계(튜토리얼)·3단계(옷장)·5단계(결제)에서.
 */
export const themeEntitlements = sqliteTable(
  'theme_entitlements',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    themeId: text('theme_id').notNull(),
    source: text('source').notNull(), // default | tutorial | purchase | restore | grant
    store: text('store'), // app_store | play | null
    storeTransactionId: text('store_transaction_id'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('theme_entitlements_user_theme').on(t.userId, t.themeId)],
);

/**
 * 계획 한 칸 (계획 탭, packages/shared/src/plan.ts). 시각은 그날 0시부터 분(기기 시각) — 끝났는지는 앱이 정한다.
 * 그대로 했어·바꿔서 했어면 entry_id에 남긴(또는 같은 날 같은 활동이라 이어 붙인) 기록이 있다.
 * 보상은 그 기록의 보통 흐름에서만 나온다 — 계획 행에는 보상 값이 없다.
 */
export const plans = sqliteTable(
  'plans',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    date: text('date').notNull(), // yyyy-mm-dd (기기 날짜)
    startMin: integer('start_min').notNull(),
    endMin: integer('end_min').notNull(),
    /** morning | day | evening | null (시각을 정한 계획) */
    part: text('part'),
    /** PlanActKey */
    act: text('act').notNull(),
    title: text('title').notNull(),
    /** planned | kept | changed | skipped */
    status: text('status').notNull().default('planned'),
    entryId: text('entry_id').references(() => entries.id),
    /** 퀘스트 시트 "계획에 넣기"로 만든 계획이면 그 퀘스트 */
    questId: text('quest_id'),
    /** 할 일 기록이 넣은 계획이면 그 기록 (그 기록을 지우면 아직 안 끝난 계획도 지운다). 기록이 지워져도 끝난 계획은 남아 null */
    sourceEntryId: text('source_entry_id'),
    /** 이 계획을 끝낸 기록이 받은 계획 완수 보너스 경험치 — 그 기록을 지우면 0으로 */
    bonusXp: integer('bonus_xp').notNull().default(0),
    checkedAt: text('checked_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index('plans_user_date_idx').on(t.userId, t.date)],
);

export const worldAreas = sqliteTable('world_areas', {
  id: id(),
  key: text('key').notNull().unique(),
  name: text('name').notNull(),
  theme: text('theme').notNull(), // castle | mountain | forest | sea
  sortOrder: integer('sort_order').notNull().default(0),
  createdAt: createdAt(),
});

export const userWorldProgress = sqliteTable(
  'user_world_progress',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    areaId: text('area_id')
      .notNull()
      .references(() => worldAreas.id),
    progress: integer('progress').notNull().default(0),
    locked: integer('locked', { mode: 'boolean' }).notNull().default(false),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex('user_world_unique_idx').on(t.userId, t.areaId)],
);

export const sessions = sqliteTable(
  'sessions',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    tokenHash: text('token_hash').notNull(),
    deviceName: text('device_name'),
    createdAt: createdAt(),
    expiresAt: text('expires_at').notNull(),
    /** 이 토큰으로 처음 들어온 때 (API 또는 갱신). 갱신 응답이 앱에 닿았는지 아는 표시 — auth.ts */
    usedAt: text('used_at'),
    /** 갱신(POST /auth/refresh)으로 다음 세션에 자리를 넘긴 때. 넘긴 토큰은 잠깐만 API에 받는다 */
    rotatedAt: text('rotated_at'),
    /** 자리를 넘겨받은 세션 id */
    replacedBy: text('replaced_by'),
    /** 거둔 때 — 받지 못한 다음 토큰을 같은 옛 토큰이 다시 갱신할 때 거둔다. 거둔 세션은 받지 않는다 */
    revokedAt: text('revoked_at'),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

/**
 * 지운 기록 (docs/GAME_SYSTEM.md 22절) — 원문·결과는 지우고 id만 남긴다. 오프라인 대기열이 같은 id로 다시 보내도
 * 그 기록이 되살아나지 않게 (POST /adventures/generate가 410으로 거절한다). 원문은 담지 않는다.
 */
export const deletedEntries = sqliteTable(
  'deleted_entries',
  {
    /** 지운 기록(entries)의 id */
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    deletedAt: text('deleted_at').notNull(),
  },
  (t) => [index('deleted_entries_user_idx').on(t.userId)],
);

/**
 * 지운 것의 표식 — 적고 치우는 규칙은 db/goneMarks.ts, 쓰는 곳은 scripts/deploy/restore.sh.
 * 번호는 앞 18자(무작위 60비트)만, 14일 안에 치운다: 백업의 줄과 견줄 수는 있고, 그것만으로는 누구인지도 사진 주소도 나오지 않는다.
 */
export const goneMarks = sqliteTable('gone_marks', {
  /** 지운 차례. 치워도 다시 쓰지 않는다 — 빈 순번이 있으면 근거가 모자란 것이다 */
  seq: integer('seq').primaryKey({ autoIncrement: true }),
  /** 계정·사진 번호의 앞 18자, 계보면 무작위 값, 기록·공유 카드면 비움 */
  mark: text('mark'),
  /**
   * account: 지운 계정 | photo: 글에 붙은 채 지운 사진 | draft: 글에 붙지 않은 채 치운 사진. 저절로도 치우므로, 다른 백업에서 글에
   * 붙어 있으면 지운 것으로 보지 않는다 | record: 지운 기록 | card: 내린 공유 카드 | origin: 이 DB의 계보(줄 하나, 치우지 않는다)
   */
  kind: text('kind').notNull(),
  /** 지운 때, 시간까지만. 계보면 비움 */
  goneAt: text('gone_at'),
});

/**
 * 하루 사용량 (한국 시간 날짜별) — OpenAI로 보낸 기록 수·쓴 돈, 광장 사진 바이트 (server/src/usage.ts).
 * subject는 사용자 id, 또는 서비스 전체면 '*'. 사용자 행은 계정을 지우면 같이 지우고, 서비스 행은 남는다
 * (지운 계정의 사용분도 그날 상한에 그대로 센다). 원문은 담지 않는다. 오래된 행은 서버가 치운다.
 */
export const dailyUsage = sqliteTable(
  'daily_usage',
  {
    /** 한국 시간 yyyy-mm-dd */
    day: text('day').notNull(),
    subject: text('subject').notNull(),
    /** openai_records | openai_micro_usd | plaza_photo_bytes */
    kind: text('kind').notNull(),
    amount: integer('amount').notNull().default(0),
    updatedAt: updatedAt(),
  },
  (t) => [primaryKey({ columns: [t.day, t.subject, t.kind] }), index('daily_usage_subject_idx').on(t.subject)],
);

/**
 * 로그인(계정 지키기)으로 이은 계정 — Apple·Google·카카오의 사용자 id (server/src/accounts/, 파티 기획 6.3).
 * 제공자 안의 사용자 id(subject)만 둔다. 이메일·이름·전화번호는 받지 않는다. 한 제공자 계정은 하루던전 계정 하나에만 잇는다
 */
export const authIdentities = sqliteTable(
  'auth_identities',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    /** apple | google | kakao (개발용 dev는 운영에서 꺼져 있다) */
    provider: text('provider').notNull(),
    subject: text('subject').notNull(),
    createdAt: createdAt(),
    /** 이 로그인을 마지막으로 확인한 때(잇기·들어가기). null이면 이 칸이 생기기 전에 이은 것 — createdAt을 본다 */
    verifiedAt: text('verified_at'),
  },
  (t) => [
    uniqueIndex('auth_identities_provider_subject').on(t.provider, t.subject),
    index('auth_identities_user_idx').on(t.userId),
  ],
);

/**
 * 친구 초대 링크·코드 (server/src/social/invites.ts). 6자 코드(헷갈리는 0·O·1·I 뺌), 7일, 여럿이 쓸 수 있다.
 * 파티는 아직 없어 kind는 friend 하나다
 */
export const invites = sqliteTable(
  'invites',
  {
    id: id(),
    kind: text('kind').notNull().default('friend'),
    inviterId: text('inviter_id')
      .notNull()
      .references(() => users.id),
    code: text('code').notNull().unique(),
    expiresAt: text('expires_at').notNull(),
    maxUses: integer('max_uses').notNull(),
    uses: integer('uses').notNull().default(0),
    revokedAt: text('revoked_at'),
    createdAt: createdAt(),
  },
  (t) => [index('invites_inviter_idx').on(t.inviterId)],
);

/** 친구 — 정렬한 짝 하나 (user_a < user_b). 초대를 받아 맺는다. 친구만으로는 서로의 상태가 보이지 않는다 */
export const friendships = sqliteTable(
  'friendships',
  {
    userA: text('user_a')
      .notNull()
      .references(() => users.id),
    userB: text('user_b')
      .notNull()
      .references(() => users.id),
    /** invite (닉네임 검색·파티·길드 신청은 나중에) */
    source: text('source').notNull(),
    inviteId: text('invite_id'),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userA, t.userB] }), index('friendships_user_b_idx').on(t.userB)],
);

// 광장 사용자 글 (모임·대회·중고·과외) — 따로 둔 파일
export * from './plazaSchema.js';

// 내 캐릭터 (셀카·고르기) — 따로 둔 파일
export * from './avatarSchema.js';
