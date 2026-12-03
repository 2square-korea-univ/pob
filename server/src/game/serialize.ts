import { asc, eq } from 'drizzle-orm';

import type {
  AdventurePart,
  AdventureResult,
  FeedPost,
  LootItem,
  Stat,
  UserProfile,
  WorldArea,
} from '../../../packages/shared/src/index.js';
import { timeAgoLabel } from '../../../packages/shared/src/index.js';
import type { DB } from '../db/index.js';
import {
  adventures,
  feedPosts,
  inventoryItems,
  profiles,
  userInventory,
  userWorldProgress,
  users,
  worldAreas,
} from '../db/schema.js';

/**
 * DB row → shared 도메인 타입 직렬화.
 * API 경계에서는 항상 shared 타입 모양으로 응답해 모바일 화면 코드가 그대로 동작하게 한다.
 */

type AdventureRow = typeof adventures.$inferSelect;
type FeedPostRow = typeof feedPosts.$inferSelect;

export function adventureRowToResult(row: AdventureRow): AdventureResult {
  const pending: AdventurePart[] = [
    ...(row.statsPending ? (['stats'] as const) : []),
    ...(row.storyPending ? (['story'] as const) : []),
  ];
  return {
    id: row.id,
    entryId: row.entryId,
    date: row.date,
    title: row.title,
    subtitle: row.subtitle,
    narrative: JSON.parse(row.narrativeJson),
    statDeltas: JSON.parse(row.statDeltasJson),
    xpGained: row.xpGained,
    currencyGained: row.currencyGained,
    loot: JSON.parse(row.lootJson),
    titleBadge: row.titleBadge,
    privacyWarnings: JSON.parse(row.privacyWarningsJson),
    shareCardText: row.shareCardText,
    heroTheme: row.heroTheme as AdventureResult['heroTheme'],
    visibility: row.isShared ? 'shared' : 'private',
    ...(pending.length > 0 ? { pending } : {}),
  };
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
  return {
    id: row.id,
    author: {
      name: row.authorName,
      avatar: row.authorAvatar,
      colorRole: row.authorColorRole as FeedPost['author']['colorRole'],
    },
    timeAgo: timeAgoLabel(row.createdAt),
    adventureTitle: row.adventureTitle,
    summary: JSON.parse(row.summaryJson),
    statTags: JSON.parse(row.statTagsJson),
    lootTags: JSON.parse(row.lootTagsJson),
    reactions: [
      { type: 'blessing', label: '축복', count: count('blessing') },
      { type: 'potion', label: '포션', count: count('potion') },
      { type: 'cheer', label: '응원', count: count('cheer') },
    ],
    commentsCount: (seed.comment ?? 0) + commentsCount,
    imageVariant: row.imageVariant as FeedPost['imageVariant'],
    isMine: row.userId === currentUserId,
  };
}

/** 유저의 전체 프로필(스탯/칭호/인벤토리/월드)을 shared UserProfile로 조립 */
export async function loadUserProfile(db: DB, userId: string): Promise<UserProfile | null> {
  const user = await db.select().from(users).where(eq(users.id, userId)).get();
  const profile = await db.select().from(profiles).where(eq(profiles.userId, userId)).get();
  if (!user || !profile) return null;

  const inventoryRows = await db
    .select({ inv: userInventory, item: inventoryItems })
    .from(userInventory)
    .innerJoin(inventoryItems, eq(userInventory.itemId, inventoryItems.id))
    .where(eq(userInventory.userId, userId))
    .all();

  const inventory: LootItem[] = inventoryRows.map(({ inv, item }) => ({
    id: item.id,
    name: item.name,
    description: item.description,
    rarity: item.rarity as LootItem['rarity'],
    icon: item.icon,
    quantity: inv.quantity,
    source: item.sourceCondition,
    flavorText: item.flavorText,
    category: item.category as LootItem['category'],
    colorRole: item.colorRole as LootItem['colorRole'],
  }));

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

  const stats = JSON.parse(profile.statsJson) as Stat[];
  const titles = JSON.parse(profile.titlesJson) as string[];

  return {
    id: user.id,
    name: user.displayName,
    avatar: user.avatarKey,
    level: profile.level,
    className: profile.className,
    streakDays: profile.streakDays,
    xp: profile.xp,
    nextLevelXp: profile.nextLevelXp,
    stardust: profile.stardust,
    memoryStones: profile.memoryStones,
    stats,
    titles,
    inventory,
    worldAreas: areas,
  };
}
