import type { TutorialState } from './tutorial';

/**
 * 첫 레벨업 선물 (docs/GAME_SYSTEM.md 24절) — 서버(profiles.first_reward_json, /me/first-reward)와 앱이 같은 모양·같은 규칙을 쓴다.
 *
 * 첫 레벨업(Lv 2, 튜토리얼을 마치면 서버가 넣는다)에 셋이 온다.
 * - 아공간 주머니(pouch): 가방 안의 "특별한 물건" 칸이 열린다. 기록에서 나오지 않는 물건(코트, 버프권)이 여기 들어가고,
 *   로그인 전의 버프권도 여기서 기다린다. 가방 칸 수를 늘리는 물건이 아니다 — 가방에는 칸 수 제한이 없다.
 * - 겨울 코트(coat): 윤슬이 입는 옷. 받으면 바로 입고, 주머니에서 벗고 입는다. 숫자는 바꾸지 않는다(모습 그림만).
 * - 일주일 경험치 버프권(boost): 받은 때부터 7일, 기록 경험치 × XP_BOOST_MULTIPLIER. 로그인(계정 지키기)해야 받는다.
 *   로그인 전에는 "held"로 주머니에 보관한다.
 *
 * 이름·설명은 테마(ThemeText.keepsakes)가 쓰고, 여기에는 키와 숫자만 있다.
 */

/** 특별한 물건 — 기록에서 떨어지지 않는 물건. 전리품 10칸(LOOT_SLOTS)과 따로다 */
export const KEEPSAKES = ['pouch', 'coat'] as const;
export type Keepsake = (typeof KEEPSAKES)[number];

/** 주머니에 들어가는 것 — 특별한 물건 둘과 버프권. 테마 글(ThemeText.keepsakes)의 키 */
export const POUCH_ITEMS = ['pouch', 'coat', 'boost'] as const;
export type PouchItem = (typeof POUCH_ITEMS)[number];

/** 버프 배율 — 기록 경험치(기본 + 활동)를 1.5배. 연속 기록 보너스·의뢰 보수·계획 보너스에는 곱하지 않는다 */
export const XP_BOOST_MULTIPLIER = 1.5;
export const XP_BOOST_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * 버프권 — 로그인 전이면 held(보관), 받으면 active(startsAt부터 7일).
 * 끝난 뒤에도 active 그대로 남는다(끝난 때가 지난 것으로 끝남을 안다) — 다시 주지 않는다.
 */
export type XpBoost = { state: 'held'; heldAt: string } | { state: 'active'; startsAt: string; endsAt: string };

export interface FirstReward {
  /** 선물을 연 때 — 주머니·코트가 들어오고 버프권이 생긴 때. null이면 아직 열지 않았다 */
  openedAt: string | null;
  /** 코트를 입고 있는지. 받으면 입는다 */
  coatWorn: boolean;
  boost: XpBoost | null;
}

export const EMPTY_FIRST_REWARD: FirstReward = { openedAt: null, coatWorn: false, boost: null };

/** 첫 레벨업을 했는지 — Lv 2 이상이거나 튜토리얼을 마쳤다 (튜토리얼을 마치면 서버가 경험치를 넣어 Lv 2가 된다) */
export function reachedFirstLevelUp(profile: { level: number; tutorial?: TutorialState | null }): boolean {
  return profile.level >= 2 || !!profile.tutorial?.completedAt;
}

/** 선물을 열 차례인지 — 첫 레벨업을 했고 아직 열지 않았다 */
export function isFirstRewardDue(
  profile: { level: number; tutorial?: TutorialState | null },
  reward: FirstReward,
): boolean {
  return reachedFirstLevelUp(profile) && !reward.openedAt;
}

/** 선물 열기 — 주머니·코트를 넣고(코트는 입은 채로) 버프권을 보관(로그인했으면 바로 받기)한다. 이미 열었으면 그대로 */
export function openFirstReward(reward: FirstReward, at: string, signedIn: boolean): FirstReward {
  if (reward.openedAt) return reward;
  const opened: FirstReward = { openedAt: at, coatWorn: true, boost: { state: 'held', heldAt: at } };
  return signedIn ? claimXpBoost(opened, at) : opened;
}

/** 보관한 버프권 받기 (로그인한 뒤) — 받은 때부터 7일. 보관 중이 아니면 그대로 */
export function claimXpBoost(reward: FirstReward, at: string): FirstReward {
  if (reward.boost?.state !== 'held') return reward;
  const endsAt = new Date(Date.parse(at) + XP_BOOST_DAYS * DAY_MS).toISOString();
  return { ...reward, boost: { state: 'active', startsAt: at, endsAt } };
}

/** 그 시각에 버프가 켜져 있는지 — [startsAt, endsAt) */
export function isBoostOn(boost: XpBoost | null | undefined, at: string): boolean {
  if (boost?.state !== 'active') return false;
  const t = Date.parse(at);
  return t >= Date.parse(boost.startsAt) && t < Date.parse(boost.endsAt);
}

/**
 * 기록 한 건에 붙는 버프 경험치. baseXp는 연속 기록 보너스를 뺀 기록 경험치(기본 + 활동), at은 그 기록을 쓴 때.
 * 연속 기록 보너스는 곱하지 않고 그대로 더한다: 기록 경험치 = 기본 + 활동 + 버프(기본 + 활동의 0.5배) + 연속 기록.
 * 기록을 만들 때 한 번 정해 그 기록의 xpGained 안에 든다(adventure.boostBonusXp) — 지우면 그 기록 경험치와 함께 빠진다.
 */
export function boostBonusXp(baseXp: number, boost: XpBoost | null | undefined, at: string): number {
  if (!isBoostOn(boost, at)) return 0;
  return Math.round(Math.max(0, baseXp) * (XP_BOOST_MULTIPLIER - 1));
}

/** 남은 날 (올림, 켜져 있지 않으면 0) — "6일 남음" */
export function boostDaysLeft(boost: XpBoost | null | undefined, now: string): number {
  if (!isBoostOn(boost, now) || boost?.state !== 'active') return 0;
  return Math.ceil((Date.parse(boost.endsAt) - Date.parse(now)) / DAY_MS);
}

/** 저장된 값(first_reward_json을 푼 것) → FirstReward. 모르는 모양은 버린다 */
export function parseFirstReward(value: unknown): FirstReward {
  if (typeof value !== 'object' || value === null) return EMPTY_FIRST_REWARD;
  const raw = value as { openedAt?: unknown; coatWorn?: unknown; boost?: unknown };
  const openedAt = typeof raw.openedAt === 'string' && raw.openedAt ? raw.openedAt : null;
  if (!openedAt) return EMPTY_FIRST_REWARD;
  return { openedAt, coatWorn: raw.coatWorn === true, boost: parseBoost(raw.boost) };
}

function parseBoost(value: unknown): XpBoost | null {
  const raw = value as { state?: unknown; heldAt?: unknown; startsAt?: unknown; endsAt?: unknown } | null;
  const time = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);
  if (raw?.state === 'held') {
    const heldAt = time(raw.heldAt);
    return heldAt ? { state: 'held', heldAt } : null;
  }
  if (raw?.state === 'active') {
    const startsAt = time(raw.startsAt);
    const endsAt = time(raw.endsAt);
    return startsAt && endsAt ? { state: 'active', startsAt, endsAt } : null;
  }
  return null;
}
