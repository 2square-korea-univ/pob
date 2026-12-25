import { asc, eq, getTableColumns } from 'drizzle-orm';

import type {
  AdventurePart,
  AdventureResult,
  FeedPost,
  LootItem,
  LootId,
  RecordPlanLink,
  UserProfile,
  WorldArea,
} from '../../../packages/shared/src/index.js';
import {
  BAG_LOOT_ORDER,
  classNameFor,
  getThemeText,
  isEntryKind,
  isLootId,
  isThemeId,
  LOOT_SLOT_DEFS,
  lootSlotOf,
  ownedThemes,
  parseTutorial,
  themedLoot,
  timeAgoLabel,
  titleText,
  todayIso,
  tutorialForClients,
} from '../../../packages/shared/src/index.js';
import type { DB } from '../db/index.js';
import { linkedProviders } from '../accounts/link.js';
import { ageUnasked } from '../middleware/ageGate.js';
import { loadFatigue } from './fatigue.js';
import { firstRewardOf } from './firstReward.js';
import { loadSkills, skillGainsFromJson } from './skills.js';
import { loadStreakDays } from './streak.js';
import { loadNicknameState, shownName } from '../social/nicknames.js';
import {
  adventures,
  feedPosts,
  inventoryItems,
  profiles,
  themeEntitlements,
  userInventory,
  userWorldProgress,
  users,
  worldAreas,
} from '../db/schema.js';
import {
  adventureTitle,
  lootFromJson,
  profileTitleKeys,
  questTouchesFromJson,
  statDeltasFromJson,
  statsFromJson,
  upgradeLootTag,
  upgradeStatTag,
} from './store.js';

/**
 * DB row → shared 도메인 타입 직렬화.
 * API 경계에서는 항상 shared 타입 모양으로 응답해 모바일 화면 코드가 그대로 동작하게 한다.
 * DB에는 키·칸만 있고, 이름(능력치·전리품·칭호·직업)은 여기서 테마 글로 채운다(옛 앱 호환 필드):
 * 기록·광장 카드는 쓴 때의 테마, 프로필·가방은 지금 테마.
 */

/** 저장된 테마 id → ThemeId (모르는 값은 노말) */
export function storedThemeId(value: string) {
  return isThemeId(value) ? value : 'normal';
}

type AdventureRow = typeof adventures.$inferSelect;
type FeedPostRow = typeof feedPosts.$inferSelect;

export function adventureRowToResult(row: AdventureRow): AdventureResult {
  const pending: AdventurePart[] = [
    ...(row.statsPending ? (['stats'] as const) : []),
    ...(row.storyPending ? (['story'] as const) : []),
  ];
  const theme = getThemeText(row.themeId);
  const questTouches = questTouchesFromJson(row.questsJson);
  return {
    id: row.id,
    entryId: row.entryId,
    date: row.date,
    themeId: storedThemeId(row.themeId),
    title: row.title,
    subtitle: row.subtitle,
    narrative: JSON.parse(row.narrativeJson),
    statDeltas: statDeltasFromJson(row.statDeltasJson, theme),
    xpGained: row.xpGained,
    ...(row.streakBonusXp > 0 ? { streakBonusXp: row.streakBonusXp } : {}),
    ...(row.boostBonusXp > 0 ? { boostBonusXp: row.boostBonusXp } : {}),
    currencyGained: row.currencyGained,
    loot: lootFromJson(row.lootJson, theme),
    ...adventureTitle(row, theme),
    privacyWarnings: JSON.parse(row.privacyWarningsJson),
    shareCardText: row.shareCardText,
    heroTheme: row.heroTheme as AdventureResult['heroTheme'],
    visibility: row.isShared ? 'shared' : 'private',
    ...(pending.length > 0 ? { pending } : {}),
    ...(questTouches.length > 0 ? { quests: questTouches } : {}),
    skillGains: skillGainsFromJson(row.skillGainsJson),
    ...entryKindOf(row.statDecisionJson),
    ...(row.planJson ? { plan: JSON.parse(row.planJson) as RecordPlanLink } : {}),
  };
}

/** 결정기가 정한 기록 종류 (stat_decision_json.entryKind, 출처가 결정기일 때만) — 원문 규칙이면 앱도 같은 규칙으로 안다 */
function entryKindOf(json: string | null): Pick<AdventureResult, 'entryKind'> {
  if (!json) return {};
  const kind = (JSON.parse(json) as { entryKind?: { value?: unknown; by?: unknown } }).entryKind;
  return kind?.by === 'decider' && isEntryKind(kind.value) ? { entryKind: kind.value } : {};
}

export interface ReactionCounts {
  blessing: number;
  potion: number;
  cheer: number;
  comment: number;
}

export function feedPostRowToFeedPost(
  row: FeedPostRow,
  liveCounts: Partial<ReactionCounts>,
  commentsCount: number,
  currentUserId: string,
): FeedPost {
  const seed = JSON.parse(row.seedReactionsJson || '{}') as Partial<ReactionCounts>;
  const count = (type: keyof ReactionCounts) => (seed[type] ?? 0) + (liveCounts[type] ?? 0);
  const theme = getThemeText(row.themeId);
  // 옛 모양({label}) 태그도 읽는다 — 서버 시작 때 db/themeBackfill.ts가 옮기지만, 그 전에 불려도 깨지지 않게
  const statTags = (JSON.parse(row.statTagsJson) as unknown[]).flatMap((t) => upgradeStatTag(t) ?? []);
  const lootTags = (JSON.parse(row.lootTagsJson) as unknown[]).flatMap((t) => upgradeLootTag(t) ?? []);
  return {
    id: row.id,
    themeId: storedThemeId(row.themeId),
    author: {
      name: row.authorName,
      avatar: row.authorAvatar,
      colorRole: row.authorColorRole as FeedPost['author']['colorRole'],
    },
    timeAgo: timeAgoLabel(row.createdAt),
    adventureTitle: row.adventureTitle,
    summary: JSON.parse(row.summaryJson),
    statTags: statTags.map(({ key, delta }) => ({
      key,
      delta,
      label: `${theme.stats[key]} +${delta}`,
      colorRole: 'will' as const,
    })),
    lootTags: lootTags.flatMap(({ slot }) =>
      isLootId(slot) ? [{ slot, label: theme.loot[slot].name, icon: LOOT_SLOT_DEFS[lootSlotOf(slot)].emoji }] : [],
    ),
    reactions: [
      { type: 'blessing', label: '축복', count: count('blessing') },
      { type: 'potion', label: '포션', count: count('potion') },
      { type: 'cheer', label: '응원', count: count('cheer') },
    ],
    commentsCount: (seed.comment ?? 0) + commentsCount,
    imageVariant: row.imageVariant as FeedPost['imageVariant'],
    isMine: row.userId === currentUserId,
    // 내 카드에만 — 광장에서 내리기(DELETE /adventures/:id/share)에 쓴다. 남의 카드에는 싣지 않는다
    ...(row.userId === currentUserId && row.adventureId ? { adventureId: row.adventureId } : {}),
  };
}

/** 응답의 `user` 줄. 닉네임 칸은 싣지 않는다 — 앱은 `profile.name`·`profile.nicknameState`를 보고, 시행 전 응답은 닉네임이 없던 때와 같아야 한다 */
export async function ownUser(db: DB, userId: string) {
  const { nickname, nicknameKey, nicknameChangedAt, nicknamePick, nicknameRepick, ...columns } = getTableColumns(users);
  return db.select(columns).from(users).where(eq(users.id, userId)).get();
}

/** 유저의 전체 프로필(스탯/칭호/인벤토리/월드)을 shared UserProfile로 조립. termsOn은 바뀐 약관이 시행됐는지 — 나이 구간과 닉네임이 이때 켜진다 */
export async function loadUserProfile(
  db: DB,
  userId: string,
  today = todayIso(),
  termsOn = true,
  now = Date.now(),
): Promise<UserProfile | null> {
  const user = await db.select().from(users).where(eq(users.id, userId)).get();
  const profile = await db.select().from(profiles).where(eq(profiles.userId, userId)).get();
  if (!user || !profile) return null;

  const inventoryRows = await db
    .select({ inv: userInventory, item: inventoryItems })
    .from(userInventory)
    .innerJoin(inventoryItems, eq(userInventory.itemId, inventoryItems.id))
    .where(eq(userInventory.userId, userId))
    .all();

  const theme = getThemeText(profile.themeId);
  // 가방은 칸 행만 가리킨다 (마이그레이션 0004). 이름은 지금 테마로
  const inventory: LootItem[] = inventoryRows
    .flatMap(({ inv, item }) => (isLootId(item.id) ? [themedLoot(item.id, inv.quantity, theme)] : []))
    .sort((a, b) => BAG_LOOT_ORDER.indexOf(a.id as LootId) - BAG_LOOT_ORDER.indexOf(b.id as LootId));

  const worldRows = await db
    .select({ progress: userWorldProgress, area: worldAreas })
    .from(userWorldProgress)
    .innerJoin(worldAreas, eq(userWorldProgress.areaId, worldAreas.id))
    .where(eq(userWorldProgress.userId, userId))
    .orderBy(asc(worldAreas.sortOrder))
    .all();

  const areas: WorldArea[] = worldRows.map(({ progress, area }) => ({
    id: area.key,
    name: area.name,
    progress: progress.progress,
    locked: progress.locked,
    theme: area.theme as WorldArea['theme'],
  }));

  const titleKeys = profileTitleKeys(profile);

  const entitled = await db
    .select({ themeId: themeEntitlements.themeId })
    .from(themeEntitlements)
    .where(eq(themeEntitlements.userId, userId))
    .all();

  return {
    id: user.id,
    // 구간 칸이 없으면 앱은 나이를 묻지 않는다
    ...(ageUnasked(user.ageBand, termsOn) ? {} : { ageBand: user.ageBand, ageBandSetAt: user.ageBandSetAt }),
    name: shownName(user, termsOn),
    // 닉네임 칸도 없으면 앱은 닉네임을 보이지도 묻지도 않는다
    ...(termsOn && user.nicknameKey ? { nicknameState: loadNicknameState(db, user, now) } : {}),
    avatar: user.avatarKey,
    themeId: storedThemeId(profile.themeId),
    level: profile.level,
    className: classNameFor(theme, profile.level),
    streakDays: loadStreakDays(db, userId, today),
    xp: profile.xp,
    nextLevelXp: profile.nextLevelXp,
    stardust: profile.stardust,
    memoryStones: profile.memoryStones,
    stats: statsFromJson(profile.statsJson, theme),
    fatigue: loadFatigue(db, userId),
    titleKeys,
    titles: titleKeys.map((key) => titleText(key, theme)),
    inventory,
    worldAreas: areas,
    tutorial: tutorialForClients(parseTutorial(JSON.parse(profile.tutorialJson))),
    ownedThemeIds: ownedThemes(entitled.map((e) => e.themeId)),
    skills: loadSkills(db, userId, today),
    firstReward: firstRewardOf(profile),
    linkedProviders: linkedProviders(db, userId),
    loginLost: user.loginLostProvider,
  };
}
