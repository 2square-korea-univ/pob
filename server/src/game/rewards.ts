import { and, eq, sql } from 'drizzle-orm';
import crypto from 'node:crypto';

import type { AdventureResult } from '../../../packages/shared/src/index.js';
import { isLootId, questBonusOf, type QuestBonus } from '../../../packages/shared/src/index.js';
import type { DB } from '../db/index.js';
import { profiles, userInventory, userWorldProgress } from '../db/schema.js';
import { profileTitleKeys, type StoredStat, statsToJson, titleKeyOf } from './store.js';

/**
 * 모험 보상 적용 — 저장/공유 시점에 한 번만 실행된다 (생성 시점 아님). 그 기록이 달성한 퀘스트 보너스도 여기서 들어간다.
 * 규칙: 레벨업은 XP overflow 이월, 스탯은 0~100 클램프, 피로도는 영구 스탯이 아니므로 미반영.
 */

export interface ProfileDelta {
  /** 들어간 경험치 — 기록 경험치 + 퀘스트 보너스 */
  xpGained: number;
  /** 들어간 별가루 — 기록 별가루 + 퀘스트 보너스 */
  currencyGained: number;
  /** 이 기록이 달성한 퀘스트 보너스 (없으면 0) */
  questBonus: QuestBonus;
  leveledUp: boolean;
  level: number;
  /** 새로 모은 칭호의 이름 (그 기록 테마 문구) */
  newTitle: string | null;
}

export interface InventoryDelta {
  itemId: string;
  name: string;
  quantityAdded: number;
}

/** heroTheme → 진행도가 오르는 월드 지역 */
const THEME_TO_AREA: Record<string, string> = {
  rain: 'iron-castle',
  night: 'iron-castle',
  sunset: 'training-mountains',
  dawn: 'training-mountains',
  forest: 'moonsleep-forest',
};

/**
 * better-sqlite3 동기 트랜잭션으로 전체를 감싼다 — 동시 저장 요청이 인터리빙되어도
 * read-modify-write가 원자적으로 실행된다 (리뷰 지적: lost-update 방지).
 */
export function applyAdventureRewards(
  db: DB,
  userId: string,
  adventure: AdventureResult,
): { profileDelta: ProfileDelta; inventoryDelta: InventoryDelta[] } {
  return db.transaction((tx) => applyRewardsInTx(tx, userId, adventure));
}

export type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];

/** Lv 1에서 다음 레벨까지 경험치. 레벨마다 1.15배 (반올림) */
const FIRST_LEVEL_XP = 300;
const nextOf = (levelXp: number) => Math.round(levelXp * 1.15);

/** 그 레벨에서 다음 레벨까지 경험치 (Lv 1 = 300) */
export function levelXpOf(level: number): number {
  let need = FIRST_LEVEL_XP;
  for (let l = 1; l < level; l++) need = nextOf(need);
  return need;
}

/** 경험치를 더한다 — 레벨업은 넘친 만큼 이월 */
function gainXp(profile: { xp: number; level: number; nextLevelXp: number }, gained: number) {
  let xp = profile.xp + gained;
  let level = profile.level;
  let nextLevelXp = profile.nextLevelXp;
  let leveledUp = false;
  while (xp >= nextLevelXp) {
    xp -= nextLevelXp;
    level += 1;
    nextLevelXp = nextOf(nextLevelXp);
    leveledUp = true;
  }
  return { xp, level, nextLevelXp, leveledUp };
}

/**
 * 경험치를 뺀다 (기록 지우기) — 더할 때의 거꾸로. 지금 레벨의 경험치보다 많이 빼면 한 레벨 아래로 내려가 그 레벨의
 * 남은 경험치에서 뺀다. Lv 1 아래로는 내려가지 않고 0에서 멈춘다. 아래 레벨의 칸 크기는 곡선(levelXpOf)에서 다시 센다.
 */
export function loseXp(profile: { xp: number; level: number; nextLevelXp: number }, lost: number) {
  let xp = profile.xp - lost;
  let level = profile.level;
  let nextLevelXp = profile.nextLevelXp;
  while (xp < 0 && level > 1) {
    level -= 1;
    nextLevelXp = levelXpOf(level);
    xp += nextLevelXp;
  }
  return { xp: Math.max(0, xp), level, nextLevelXp, leveledDown: level < profile.level };
}

/**
 * 퀘스트 달성 보너스만 넣는다 — 이미 저장(보상)한 기록에 계획 답을 이어 퀘스트가 끝났을 때 (quests.ts progressPlannedQuest).
 * 보통은 기록을 저장할 때 applyAdventureRewards가 함께 넣는다. 능력치는 건드리지 않는다.
 */
export function applyQuestBonusInTx(db: Tx, userId: string, bonus: QuestBonus, now = new Date().toISOString()) {
  const profile = db.select().from(profiles).where(eq(profiles.userId, userId)).get();
  if (!profile) return;
  const { xp, level, nextLevelXp } = gainXp(profile, bonus.xp);
  db.update(profiles)
    .set({ xp, level, nextLevelXp, stardust: profile.stardust + bonus.stardust, updatedAt: now })
    .where(eq(profiles.userId, userId))
    .run();
}

function applyRewardsInTx(
  db: Tx,
  userId: string,
  adventure: AdventureResult,
): { profileDelta: ProfileDelta; inventoryDelta: InventoryDelta[] } {
  const now = new Date().toISOString();
  const profile = db.select().from(profiles).where(eq(profiles.userId, userId)).get();
  if (!profile) throw new Error(`profile not found: ${userId}`);

  // 이 기록이 달성한 퀘스트 보너스도 같이 (능력치는 올리지 않는다)
  const questBonus = questBonusOf(adventure.quests);
  const xpGained = adventure.xpGained + questBonus.xp;
  const currencyGained = adventure.currencyGained + questBonus.stardust;

  // XP / 레벨업
  const { xp, level, nextLevelXp, leveledUp } = gainXp(profile, xpGained);

  // 스탯 반영 (피로도 제외, 0~100 클램프). 이름은 저장하지 않는다 (그릴 때 테마에서)
  const stats = JSON.parse(profile.statsJson) as StoredStat[];
  for (const delta of adventure.statDeltas) {
    if (delta.key === 'fatigue') continue;
    const stat = stats.find((s) => s.key === delta.key);
    if (stat) stat.value = Math.max(0, Math.min(100, stat.value + delta.delta));
  }

  // 칭호 — 칸으로 모은다 (칸이 없는 옛 미저장 기록이면 문장 그대로)
  const titleKeys = profileTitleKeys(profile);
  const titleKey = titleKeyOf(adventure);
  let newTitle: string | null = null;
  if (titleKey && !titleKeys.includes(titleKey)) {
    titleKeys.unshift(titleKey);
    newTitle = adventure.titleBadge;
  }

  db.update(profiles)
    .set({
      xp,
      level,
      nextLevelXp,
      stardust: profile.stardust + currencyGained,
      statsJson: statsToJson(stats),
      titleKeysJson: JSON.stringify(titleKeys),
      updatedAt: now,
    })
    .where(eq(profiles.userId, userId))
    .run();

  // 인벤토리 upsert
  const inventoryDelta: InventoryDelta[] = [];
  for (const item of adventure.loot) {
    // 새 기록은 늘 변형 id(LootId)다. 칸이 생기기 전 claude·local이 만든 미저장 기록은 지어낸 id를 들고 있을 수 있다 —
    // 그런 id는 외래키에 걸려 저장 전체를 깨뜨리므로 그 한 줄만 건너뛴다.
    if (!isLootId(item.id)) continue;
    const itemId = item.id;
    const existing = db
      .select()
      .from(userInventory)
      .where(and(eq(userInventory.userId, userId), eq(userInventory.itemId, itemId)))
      .get();
    if (existing) {
      db.update(userInventory)
        .set({ quantity: existing.quantity + item.quantity, updatedAt: now })
        .where(eq(userInventory.id, existing.id))
        .run();
    } else {
      db.insert(userInventory).values({
        id: crypto.randomUUID(),
        userId,
        itemId,
        quantity: item.quantity,
        firstAcquiredAt: now,
        updatedAt: now,
      }).run();
    }
    inventoryDelta.push({ itemId, name: item.name, quantityAdded: item.quantity });
  }

  // 월드 진행도 +2
  const areaId = THEME_TO_AREA[adventure.heroTheme];
  if (areaId) {
    db.update(userWorldProgress)
      .set({ progress: sql`min(100, ${userWorldProgress.progress} + 2)`, updatedAt: now })
      .where(and(eq(userWorldProgress.userId, userId), eq(userWorldProgress.areaId, areaId)))
      .run();
  }

  return {
    profileDelta: {
      xpGained,
      currencyGained,
      questBonus,
      leveledUp,
      level,
      newTitle,
    },
    inventoryDelta,
  };
}

export interface RevokedRewards {
  /** 빠진 경험치 — 기록 경험치(연속 기록 보너스 포함) + 그 기록이 받은 의뢰 보수 */
  xpLost: number;
  currencyLost: number;
  level: number;
  leveledDown: boolean;
}

/**
 * 저장한 기록의 보상을 되돌린다 (기록 지우기, docs/GAME_SYSTEM.md 22절) — applyRewardsInTx의 거꾸로.
 * 경험치(레벨이 내려갈 수 있다)·별가루·능력치·전리품·월드 진행도를 뺀다. 의뢰 보수는 이 기록의 quests에 적힌 것만
 * (이 기록이 끝낸 의뢰). 칭호는 남은 기록으로 다시 세야 해서 부르는 쪽(recordDelete.ts)이 정리한다.
 * 0 아래·100 위로는 가지 않는다 — 더할 때 잘린 만큼은 되돌리지 못하지만, 칸을 벗어나지는 않는다.
 */
export function revokeRewardsInTx(tx: Tx, userId: string, adventure: AdventureResult, now: string): RevokedRewards {
  const profile = tx.select().from(profiles).where(eq(profiles.userId, userId)).get();
  if (!profile) throw new Error(`profile not found: ${userId}`);

  const questBonus = questBonusOf(adventure.quests);
  const xpLost = adventure.xpGained + questBonus.xp;
  const currencyLost = adventure.currencyGained + questBonus.stardust;
  const { xp, level, nextLevelXp, leveledDown } = loseXp(profile, xpLost);

  const stats = JSON.parse(profile.statsJson) as StoredStat[];
  for (const delta of adventure.statDeltas) {
    if (delta.key === 'fatigue') continue;
    const stat = stats.find((s) => s.key === delta.key);
    if (stat) stat.value = Math.max(0, Math.min(100, stat.value - delta.delta));
  }

  tx.update(profiles)
    .set({
      xp,
      level,
      nextLevelXp,
      stardust: Math.max(0, profile.stardust - currencyLost),
      statsJson: statsToJson(stats),
      updatedAt: now,
    })
    .where(eq(profiles.userId, userId))
    .run();

  for (const item of adventure.loot) {
    if (!isLootId(item.id)) continue;
    const existing = tx
      .select()
      .from(userInventory)
      .where(and(eq(userInventory.userId, userId), eq(userInventory.itemId, item.id)))
      .get();
    if (!existing) continue;
    const quantity = existing.quantity - item.quantity;
    if (quantity > 0) {
      tx.update(userInventory).set({ quantity, updatedAt: now }).where(eq(userInventory.id, existing.id)).run();
    } else {
      tx.delete(userInventory).where(eq(userInventory.id, existing.id)).run();
    }
  }

  const areaId = THEME_TO_AREA[adventure.heroTheme];
  if (areaId) {
    tx.update(userWorldProgress)
      .set({ progress: sql`max(0, ${userWorldProgress.progress} - 2)`, updatedAt: now })
      .where(and(eq(userWorldProgress.userId, userId), eq(userWorldProgress.areaId, areaId)))
      .run();
  }

  return { xpLost, currencyLost, level, leveledDown };
}
