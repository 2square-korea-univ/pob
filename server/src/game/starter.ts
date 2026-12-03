import crypto from 'node:crypto';

import type { Stat } from '../../../packages/shared/src/index.js';
import { LOOT_LIBRARY, LootKey, STARTER_RECORD_TAG } from '../../../packages/shared/src/index.js';
import type { DB } from '../db/index.js';
import {
  adventures,
  entries,
  inventoryItems,
  profiles,
  userInventory,
  userWorldProgress,
  worldAreas,
} from '../db/schema.js';

/**
 * 신규 익명 계정의 "스타터 팩".
 * 데모가 첫 화면부터 풍성하도록, 새 모험가는 Lv.12 탐험가의 여정 중간에서 시작한다.
 * (실서비스 전환 시 Lv.1 신규 온보딩으로 교체할 자리)
 */

export const STARTER_STATS: Stat[] = [
  { key: 'health', label: '체력', value: 82, icon: 'heart', colorRole: 'health' },
  { key: 'intellect', label: '지성', value: 76, icon: 'book', colorRole: 'mind' },
  { key: 'emotion', label: '감성', value: 64, icon: 'moon', colorRole: 'fatigue' },
  { key: 'social', label: '사교', value: 58, icon: 'people', colorRole: 'social' },
  { key: 'will', label: '의지', value: 71, icon: 'shield-half', colorRole: 'will' },
  { key: 'recovery', label: '회복', value: 69, icon: 'leaf', colorRole: 'recovery' },
  { key: 'luck', label: '행운', value: 45, icon: 'sparkles', colorRole: 'luck' },
];

export const STARTER_TITLES = ['철벽의 수련자', '비를 뚫고 출근한 자', '모닥불의 동료'];

const STARTER_INVENTORY: [LootKey, number][] = [
  ['coffeeGrail', 1],
  ['wetCloak', 2],
  ['meetingRune', 4],
  ['gimbapScroll', 2],
  ['strengthEmber', 3],
  ['moonBlanket', 1],
  ['friendshipShard', 7],
  ['victoryFlag', 2],
];

export const WORLD_AREA_DEFS = [
  { key: 'iron-castle', name: '철의 성채', theme: 'castle', sortOrder: 1, progress: 100, locked: false },
  { key: 'training-mountains', name: '단련의 산맥', theme: 'mountain', sortOrder: 2, progress: 68, locked: false },
  { key: 'moonsleep-forest', name: '달잠의 숲', theme: 'forest', sortOrder: 3, progress: 32, locked: false },
  { key: 'starlight-sea', name: '별빛 바다', theme: 'sea', sortOrder: 4, progress: 0, locked: true },
] as const;

/** 새 계정의 모험일지를 채우는 시드 모험 (원본 rawText 포함 — 소유자 본인 것) */
const SEED_ADVENTURES = [
  {
    daysAgo: 2,
    rawText: '비 맞으면서 출근하고 회의 3개, 저녁엔 헬스장 갔어요',
    title: '비의 성채를 통과한 견습 기사',
    subtitle: '오늘 기록에서는 조금 지친 기운이 느껴져요. 그래도 끝까지 걸어냈네요.',
    narrative: [
      '빗속의 돌길을 걸으며 흔들림 없이 성채의 문을 지나갔어요.',
      '낯선 시선 속에서도 당신은 스스로를 믿고 나아갔죠.',
      '세 번의 원탁 회의에서 정신력은 흔들렸지만, 밤의 단련장에서 다시 불씨를 피워냈습니다.',
      '오늘도 한 걸음, 더욱 단단한 기사가 되었습니다.',
      '내일의 모험도 당신과 함께할게요.',
    ],
    statDeltas: [
      { key: 'health', label: '체력', delta: 2, tone: 'gain' },
      { key: 'will', label: '의지', delta: 3, tone: 'gain' },
      { key: 'recovery', label: '회복', delta: 1, tone: 'gentle' },
      { key: 'fatigue', label: '피로도', delta: 4, tone: 'effort' },
    ],
    xpGained: 139,
    currencyGained: 160,
    lootKeys: ['wetCloak', 'meetingRune', 'gimbapScroll', 'strengthEmber'] as LootKey[],
    titleBadge: '비를 뚫고 출근한 자',
    heroTheme: 'rain',
    isShared: false,
  },
  {
    daysAgo: 3,
    rawText: '맛있는 저녁 먹고 산책했어요',
    title: '붉은 만찬과 바람의 산책자',
    subtitle: '오늘 기록에서는 반짝이는 기운이 느껴져요.',
    narrative: [
      '노을이 내려앉은 골목에서 붉은 만찬의 향이 모험가를 불러 세웠습니다.',
      '든든해진 발걸음으로 바람의 다리를 천천히 건넜어요.',
      '반짝이는 하루의 조각들이 모험 일지에 별처럼 박혔습니다.',
      '내일의 모험도 당신과 함께할게요.',
    ],
    statDeltas: [
      { key: 'recovery', label: '회복', delta: 2, tone: 'gentle' },
      { key: 'emotion', label: '감성', delta: 2, tone: 'gain' },
      { key: 'health', label: '체력', delta: 1, tone: 'gain' },
    ],
    xpGained: 94,
    currencyGained: 100,
    lootKeys: ['gimbapScroll', 'coffeeGrail'] as LootKey[],
    titleBadge: '노을 골목의 미식가',
    heroTheme: 'sunset',
    isShared: true,
  },
  {
    daysAgo: 4,
    rawText: '아무것도 안 하고 푹 쉬었어요',
    title: '달잠의 숲에서 회복한 여행자',
    subtitle: '오늘 기록에서는 잔잔하고 고요한 기운이 느껴져요.',
    narrative: [
      '달잠의 숲에서 천천히 숨을 고르며 잃었던 기력을 되찾았어요.',
      '아무것도 하지 않은 것이 아니라, 다음 모험을 준비한 하루였습니다.',
      '회복도 성장입니다.',
      '내일의 모험도 당신과 함께할게요.',
    ],
    statDeltas: [
      { key: 'recovery', label: '회복', delta: 3, tone: 'gentle' },
      { key: 'emotion', label: '감성', delta: 1, tone: 'gain' },
    ],
    xpGained: 79,
    currencyGained: 80,
    lootKeys: ['moonBlanket'] as LootKey[],
    titleBadge: '달잠의 숲의 수호자',
    heroTheme: 'forest',
    isShared: false,
  },
];

function isoDaysAgo(days: number): { date: string; createdAt: string } {
  const d = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return { date: d.toISOString().slice(0, 10), createdAt: d.toISOString() };
}

/** 전역 카탈로그(전리품/월드 지역)를 시드한다. 이미 있으면 건너뜀 (멱등). */
export async function ensureCatalog(db: DB) {
  const now = new Date().toISOString();
  for (const [key, item] of Object.entries(LOOT_LIBRARY)) {
    await db
      .insert(inventoryItems)
      .values({
        id: item.id,
        key,
        name: item.name,
        description: item.description,
        rarity: item.rarity,
        icon: item.icon,
        category: item.category,
        colorRole: item.colorRole,
        flavorText: item.flavorText,
        sourceCondition: item.source,
        createdAt: now,
      })
      .onConflictDoNothing();
  }
  for (const area of WORLD_AREA_DEFS) {
    await db
      .insert(worldAreas)
      .values({
        id: area.key,
        key: area.key,
        name: area.name,
        theme: area.theme,
        sortOrder: area.sortOrder,
        createdAt: now,
      })
      .onConflictDoNothing();
  }
}

/** 신규 계정에 프로필/인벤토리/월드/시드 모험일지를 채운다. */
export async function createStarterData(db: DB, userId: string) {
  const now = new Date().toISOString();

  await db.insert(profiles).values({
    userId,
    level: 12,
    className: '탐험가',
    streakDays: 7,
    xp: 1250,
    nextLevelXp: 1800,
    stardust: 1240,
    memoryStones: 18,
    statsJson: JSON.stringify(STARTER_STATS),
    titlesJson: JSON.stringify(STARTER_TITLES),
    settingsJson: '{}',
    createdAt: now,
    updatedAt: now,
  });

  for (const [key, quantity] of STARTER_INVENTORY) {
    await db.insert(userInventory).values({
      id: crypto.randomUUID(),
      userId,
      itemId: LOOT_LIBRARY[key].id,
      quantity,
      firstAcquiredAt: now,
      updatedAt: now,
    });
  }

  for (const area of WORLD_AREA_DEFS) {
    await db.insert(userWorldProgress).values({
      id: crypto.randomUUID(),
      userId,
      areaId: area.key,
      progress: area.progress,
      locked: area.locked,
      updatedAt: now,
    });
  }

  for (const seed of SEED_ADVENTURES) {
    const { date, createdAt } = isoDaysAgo(seed.daysAgo);
    const entryId = crypto.randomUUID();
    await db.insert(entries).values({
      id: entryId,
      userId,
      date,
      rawText: seed.rawText,
      moodTagsJson: '[]',
      // 예시 기록 표시 — 일지에는 보이지만 윤슬 모습 계산에서는 빠진다 (첫 화면은 푹 쉬는 중)
      activityTagsJson: JSON.stringify([STARTER_RECORD_TAG]),
      attachmentMetadataJson: '[]',
      visibility: 'private',
      privacyStatus: 'clean',
      createdAt,
      updatedAt: createdAt,
    });
    await db.insert(adventures).values({
      id: crypto.randomUUID(),
      userId,
      entryId,
      date,
      title: seed.title,
      subtitle: seed.subtitle,
      narrativeJson: JSON.stringify(seed.narrative),
      statDeltasJson: JSON.stringify(seed.statDeltas),
      xpGained: seed.xpGained,
      currencyGained: seed.currencyGained,
      lootJson: JSON.stringify(seed.lootKeys.map((k) => ({ ...LOOT_LIBRARY[k] }))),
      titleBadge: seed.titleBadge,
      privacyWarningsJson: '[]',
      shareCardText: `${seed.title} — ${seed.narrative[0]}`,
      heroTheme: seed.heroTheme,
      generatedBy: 'mock',
      isSaved: true,
      isShared: seed.isShared,
      createdAt,
      updatedAt: createdAt,
    });
  }
}
