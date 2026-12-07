import type { ColorRole, LootCategory, Rarity } from '../types';

/**
 * 테마 뼈대 — 모든 테마가 같은 칸이다. 테마는 칸의 이름·문구·그림만 바꾼다 (ThemeText, ThemeLook).
 *
 * 칸 id는 저장 키다. 가방(user_inventory)·기록(loot_json, title_slot)·광장 카드가 이 id로 남으므로
 * 이름을 바꾸거나 지우지 않는다. 칸 id는 노말 이름이 아니라 "어떤 하루에서 나오나"로 짓는다 —
 * AI에게 칸을 고르게 할 때도 뜻이 그대로 전해진다.
 */

// ── 전리품 10칸 ───────────────────────────────────────────────

export const LOOT_SLOTS = [
  'rain',
  'meeting',
  'meal',
  'workout',
  'cafe',
  'rest',
  'friend',
  'done',
  'study',
  'tidy',
] as const;
export type LootSlot = (typeof LOOT_SLOTS)[number];

/** 전리품 칸의 고정 정의. 이름·설명·이야기는 테마(ThemeText.loot)가 쓴다 */
export interface LootSlotDef {
  rarity: Rarity;
  category: LootCategory;
  colorRole: ColorRole;
  /** 언제 생기는지, 현실 말로. 모든 테마가 같다 */
  source: string;
  /** 그림을 찾지 못한 화면(옛 앱 등)의 대체 글자. 테마 그림이 있으면 쓰지 않는다 */
  emoji: string;
}

export const LOOT_SLOT_DEFS: Readonly<Record<LootSlot, LootSlotDef>> = {
  rain: { rarity: 1, category: 'equipment', colorRole: 'mind', source: '비 오는 날 밖에 다녀오면', emoji: '🧥' },
  meeting: { rarity: 2, category: 'memory', colorRole: 'will', source: '회의·미팅을 마치면', emoji: '💠' },
  meal: { rarity: 2, category: 'consumable', colorRole: 'recovery', source: '끼니를 챙기면', emoji: '📜' },
  workout: { rarity: 2, category: 'equipment', colorRole: 'health', source: '몸을 움직이면', emoji: '🔥' },
  cafe: { rarity: 3, category: 'consumable', colorRole: 'gold', source: '카페·커피와 함께한 시간', emoji: '☕' },
  rest: { rarity: 3, category: 'equipment', colorRole: 'fatigue', source: '충분히 쉬면', emoji: '🌙' },
  friend: { rarity: 3, category: 'memory', colorRole: 'social', source: '친구·동료와 시간을 보내면', emoji: '💎' },
  done: { rarity: 2, category: 'memory', colorRole: 'health', source: '해야 할 일을 해내면', emoji: '🚩' },
  study: { rarity: 2, category: 'equipment', colorRole: 'mind', source: '공부·독서를 하면', emoji: '🪶' },
  tidy: { rarity: 1, category: 'consumable', colorRole: 'recovery', source: '청소·정리를 마치면', emoji: '🧹' },
};

/**
 * 가방에 놓는 차례. 칸이 생기기 전 가방은 옛 id(coffee-grail, friendship-shard, …)의 알파벳 차례로 나왔다
 * (user_inventory 인덱스 차례). 가방 시트·캐릭터 선반이 옮기기 전과 같게 보이도록 그 차례를 그대로 적어 둔다.
 */
export const BAG_ORDER: readonly LootSlot[] = [
  'cafe',
  'friend',
  'meal',
  'meeting',
  'rest',
  'workout',
  'tidy',
  'done',
  'rain',
  'study',
];

/**
 * 옛 전리품 id(케밥)와 옛 카탈로그 key(카멜) → 칸.
 * 칸이 생기기 전 기록(adventures.loot_json)과 미리 만든 번역 묶음을 읽을 때 쓴다. 지우지 않는다.
 */
export const LEGACY_LOOT_ID: Readonly<Record<string, LootSlot>> = {
  'wet-cloak': 'rain',
  wetCloak: 'rain',
  'meeting-rune': 'meeting',
  meetingRune: 'meeting',
  'gimbap-scroll': 'meal',
  gimbapScroll: 'meal',
  'strength-ember': 'workout',
  strengthEmber: 'workout',
  'coffee-grail': 'cafe',
  coffeeGrail: 'cafe',
  'moon-blanket': 'rest',
  moonBlanket: 'rest',
  'friendship-shard': 'friend',
  friendshipShard: 'friend',
  'victory-flag': 'done',
  victoryFlag: 'done',
  'wisdom-quill': 'study',
  wisdomQuill: 'study',
  'tidy-charm': 'tidy',
  tidyCharm: 'tidy',
};

export function isLootSlot(value: unknown): value is LootSlot {
  return typeof value === 'string' && (LOOT_SLOTS as readonly string[]).includes(value);
}

/** 칸 id·옛 id·옛 key → 칸. 어느 것도 아니면 null (AI가 지어낸 key 등) */
export function toLootSlot(keyOrId: string): LootSlot | null {
  if (isLootSlot(keyOrId)) return keyOrId;
  return Object.hasOwn(LEGACY_LOOT_ID, keyOrId) ? LEGACY_LOOT_ID[keyOrId] : null;
}

// ── 칭호 12칸 ────────────────────────────────────────────────

export const TITLE_SLOTS = [
  'commute',
  'rain-commute',
  'meeting',
  'workout',
  'cafe',
  'friend',
  'rest',
  'study',
  'work',
  'tidy',
  'hard-day',
  'recorded',
] as const;
export type TitleSlot = (typeof TITLE_SLOTS)[number];

/** 칭호 칸이 언제 붙는지, 현실 말로 (AI가 칸을 고를 때 본다). 모든 테마가 같다 */
export const TITLE_SLOT_WHEN: Readonly<Record<TitleSlot, string>> = {
  commute: '출퇴근·통근한 날',
  'rain-commute': '비 오는 날 출퇴근한 날',
  meeting: '회의·미팅·발표가 있던 날',
  workout: '운동하거나 몸을 움직인 날',
  cafe: '카페·커피와 함께한 날',
  friend: '친구·동료와 시간을 보낸 날',
  rest: '쉬거나 푹 잔 날',
  study: '공부·독서한 날',
  work: '업무·마감에 매달린 날',
  tidy: '청소·정리를 한 날',
  'hard-day': '힘들거나 지친 하루',
  recorded: '그 밖의 모든 기록',
};

export function isTitleSlot(value: unknown): value is TitleSlot {
  return typeof value === 'string' && (TITLE_SLOTS as readonly string[]).includes(value);
}

/**
 * 모은 칭호 하나. 칸이면 테마 문구로 그리고, 칸에 맞추지 못한 옛 칭호는 문장 그대로 둔다.
 * 칸 id는 영문 케밥이고 옛 칭호는 한글 문장이라 섞여도 헷갈리지 않는다 (titleText()로 그린다).
 */
export type TitleKey = TitleSlot | (string & {});

// ── 재화 ─────────────────────────────────────────────────────

/** 재화 2개. 키는 프로필의 재화 필드 이름과 같다 */
export const CURRENCY_KEYS = ['stardust', 'memoryStones'] as const;
export type CurrencyKey = (typeof CURRENCY_KEYS)[number];

// ── 엔진 활동 (오프라인·mock 서사의 문장표 키) ─────────────────

/** 키워드 엔진의 활동 id. 키워드·능력치·전리품 칸·칭호 칸 규칙은 엔진에 고정, 문장만 테마 */
export const ACTIVITY_IDS = [
  'rain',
  'commute',
  'meeting',
  'meal',
  'workout',
  'cafe',
  'friend',
  'rest',
  'study',
  'work',
  'clean',
  'hardday',
] as const;
export type ActivityId = (typeof ACTIVITY_IDS)[number];

/** 제목의 무대("○○을 통과한 …")를 가진 활동 */
export const PLACE_ACTIVITIES = ['rain', 'workout', 'friend', 'rest', 'study', 'work'] as const;
export type PlaceActivity = (typeof PLACE_ACTIVITIES)[number];

/** 제목의 주인공("… 견습 기사")을 가진 활동 */
export const ACTOR_ACTIVITIES = ['commute', 'workout', 'friend', 'rest', 'study', 'work'] as const;
export type ActorActivity = (typeof ACTOR_ACTIVITIES)[number];
