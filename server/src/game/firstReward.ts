import { eq } from 'drizzle-orm';

import {
  claimXpBoost,
  type FirstReward,
  openFirstReward,
  parseFirstReward,
  parseTutorial,
  reachedFirstLevelUp,
  type XpBoost,
} from '../../../packages/shared/src/index.js';
import { isRecoverable } from '../accounts/link.js';
import type { DB } from '../db/index.js';
import { profiles } from '../db/schema.js';
import type { Tx } from './rewards.js';

/**
 * 첫 레벨업 선물 (packages/shared/src/firstReward.ts, docs/GAME_SYSTEM.md 24절) — profiles.first_reward_json.
 * 연다(주머니·코트·버프권 보관), 버프권을 받는다(로그인한 계정만), 코트를 입고 벗는다. 모두 여러 번 불러도 같다.
 * 경험치·능력치·별가루·가방 전리품은 건드리지 않는다 — 버프는 그 뒤에 쓰는 기록의 경험치에만 붙는다.
 */

type Profile = typeof profiles.$inferSelect;

export function firstRewardOf(profile: Pick<Profile, 'firstRewardJson'> | undefined): FirstReward {
  if (!profile) return parseFirstReward(null);
  try {
    return parseFirstReward(JSON.parse(profile.firstRewardJson));
  } catch {
    return parseFirstReward(null);
  }
}

export function loadFirstReward(db: DB, userId: string): FirstReward {
  return firstRewardOf(db.select({ firstRewardJson: profiles.firstRewardJson }).from(profiles).where(eq(profiles.userId, userId)).get());
}

/** 기록을 쓸 때 붙는 버프 (없으면 null) */
export function loadXpBoost(db: DB, userId: string): XpBoost | null {
  return loadFirstReward(db, userId).boost;
}

export type FirstRewardError = 'not_found' | 'not_yet' | 'not_opened' | 'login_required';

function save(db: DB | Tx, userId: string, reward: FirstReward, now: string) {
  db.update(profiles)
    .set({ firstRewardJson: JSON.stringify(reward), updatedAt: now })
    .where(eq(profiles.userId, userId))
    .run();
}

/** 선물 열기 — 첫 레벨업 전이면 not_yet. 로그인한 계정이면 버프권을 바로 받는다 */
export function openFirstRewardFor(db: DB, userId: string, now = new Date().toISOString()): FirstReward | FirstRewardError {
  return db.transaction((tx) => {
    const profile = tx.select().from(profiles).where(eq(profiles.userId, userId)).get();
    if (!profile) return 'not_found' as const;
    const reward = firstRewardOf(profile);
    if (reward.openedAt) return reward;
    const tutorial = parseTutorial(JSON.parse(profile.tutorialJson));
    if (!reachedFirstLevelUp({ level: profile.level, tutorial })) return 'not_yet' as const;
    const opened = openFirstReward(reward, now, isRecoverable(tx, userId));
    save(tx, userId, opened, now);
    return opened;
  });
}

/** 보관한 버프권 받기 — 로그인(계정 지키기)한 계정만. 이미 받았으면 그대로 */
export function claimXpBoostFor(db: DB, userId: string, now = new Date().toISOString()): FirstReward | FirstRewardError {
  return db.transaction((tx) => {
    const profile = tx.select().from(profiles).where(eq(profiles.userId, userId)).get();
    if (!profile) return 'not_found' as const;
    const reward = firstRewardOf(profile);
    if (!reward.openedAt) return 'not_opened' as const;
    if (reward.boost?.state !== 'held') return reward;
    if (!isRecoverable(tx, userId)) return 'login_required' as const;
    const claimed = claimXpBoost(reward, now);
    save(tx, userId, claimed, now);
    return claimed;
  });
}

/** 코트 입기·벗기 — 그림만 바뀐다 */
export function wearCoatFor(db: DB, userId: string, worn: boolean, now = new Date().toISOString()): FirstReward | FirstRewardError {
  const reward = loadFirstReward(db, userId);
  if (!reward.openedAt) return 'not_opened';
  if (reward.coatWorn === worn) return reward;
  const next = { ...reward, coatWorn: worn };
  save(db, userId, next, now);
  return next;
}
