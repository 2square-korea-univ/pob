import crypto from 'node:crypto';

import type { LootSlot, TitleSlot } from '../../../packages/shared/src/index.js';
import {
  LOOT_IDS,
  LOOT_SLOT_DEFS,
  lootRarity,
  lootSource,
  lootSlotOf,
  NORMAL_THEME,
  STARTER_RECORD_TAG,
} from '../../../packages/shared/src/index.js';
import type { DB } from '../db/index.js';
import {
  adventures,
  entries,
  inventoryItems,
  profiles,
  userWorldProgress,
  worldAreas,
} from '../db/schema.js';
import { type StoredStat, statsToJson } from './store.js';
import { NEW_ACCOUNT_TUTORIAL_JSON } from './tutorial.js';

/**
 * 신규 익명 계정의 "스타터 팩".
 * 새 모험가는 Lv 1, 빈 가방, 모은 칭호 없이 시작하고, 튜토리얼 "윤슬과 첫 하루"가 첫 경험이다 (game/tutorial.ts).
 * 첫 기록으로 경험치·전리품이 처음 쌓이는 것이 보상이다.
 * 예시 기록 3개는 일지가 비어 보이지 않게 남긴다 — 모습 계산·선반에서는 빠지고, 보상은 가방에 들어 있지 않다.
 */

/** 처음 능력치 — 모두 같은 값에서 시작한다. 이름은 저장하지 않는다 (그릴 때 프로필 테마에서) */
const START_STAT = 10;
export const STARTER_STATS: StoredStat[] = [
  { key: 'health', value: START_STAT, icon: 'heart', colorRole: 'health' },
  { key: 'intellect', value: START_STAT, icon: 'book', colorRole: 'mind' },
  { key: 'emotion', value: START_STAT, icon: 'moon', colorRole: 'fatigue' },
  { key: 'social', value: START_STAT, icon: 'people', colorRole: 'social' },
  { key: 'will', value: START_STAT, icon: 'shield-half', colorRole: 'will' },
  { key: 'recovery', value: START_STAT, icon: 'leaf', colorRole: 'recovery' },
  { key: 'luck', value: START_STAT, icon: 'sparkles', colorRole: 'luck' },
];

/** 월드 지역과 새 계정의 진행도 (처음엔 모두 0) */
export const WORLD_AREA_DEFS = [
  { key: 'iron-castle', name: '철의 성채', theme: 'castle', sortOrder: 1, progress: 0, locked: false },
  { key: 'training-mountains', name: '단련의 산맥', theme: 'mountain', sortOrder: 2, progress: 0, locked: false },
  { key: 'moonsleep-forest', name: '달잠의 숲', theme: 'forest', sortOrder: 3, progress: 0, locked: false },
  { key: 'starlight-sea', name: '별빛 바다', theme: 'sea', sortOrder: 4, progress: 0, locked: true },
] as const;

/**
 * 새 계정의 모험일지를 채우는 시드 모험 (원본 rawText 포함 — 소유자 본인 것).
 * 노말 테마로 쓴 기록이다. 제목·서사는 글 그대로 남기고, 능력치·전리품·칭호는 키·칸으로 저장한다.
 * 둘째 기록의 칭호 '노을 골목의 미식가'는 칸이 없어 옛 칭호 문장으로 둔다.
 */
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
      { key: 'health', delta: 2, tone: 'gain' },
      { key: 'will', delta: 3, tone: 'gain' },
      { key: 'recovery', delta: 1, tone: 'gentle' },
      { key: 'fatigue', delta: 4, tone: 'effort' },
    ],
    xpGained: 139,
    currencyGained: 160,
    lootSlots: ['rain', 'meeting', 'meal', 'workout'] as LootSlot[],
    titleSlot: 'rain-commute' as TitleSlot | null,
    titleBadge: '',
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
      { key: 'recovery', delta: 2, tone: 'gentle' },
      { key: 'emotion', delta: 2, tone: 'gain' },
      { key: 'health', delta: 1, tone: 'gain' },
    ],
    xpGained: 94,
    currencyGained: 100,
    lootSlots: ['meal', 'cafe'] as LootSlot[],
    titleSlot: null as TitleSlot | null,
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
      { key: 'recovery', delta: 3, tone: 'gentle' },
      { key: 'emotion', delta: 1, tone: 'gain' },
    ],
    xpGained: 79,
    currencyGained: 80,
    lootSlots: ['rest'] as LootSlot[],
    titleSlot: 'rest' as TitleSlot | null,
    titleBadge: '',
    heroTheme: 'forest',
    isShared: false,
  },
];

function isoDaysAgo(days: number): { date: string; createdAt: string } {
  const d = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return { date: d.toISOString().slice(0, 10), createdAt: d.toISOString() };
}

/**
 * 전역 카탈로그(전리품 변형/월드 지역)를 시드한다. 이미 있으면 건너뜀 (멱등) — 새 변형은 서버가 다시 뜰 때 들어간다.
 * 전리품은 변형 행(LOOT_IDS)만 넣는다 — 옛 id(wet-cloak …)로 다시 넣으면 마이그레이션 0004가 지운 행이 되살아난다.
 */
export async function ensureCatalog(db: DB) {
  const now = new Date().toISOString();
  for (const id of LOOT_IDS) {
    const def = LOOT_SLOT_DEFS[lootSlotOf(id)];
    const text = NORMAL_THEME.loot[id];
    await db
      .insert(inventoryItems)
      .values({
        id,
        key: id,
        name: text.name,
        description: text.description,
        rarity: lootRarity(id),
        icon: def.emoji,
        category: def.category,
        colorRole: def.colorRole,
        flavorText: text.flavorText,
        sourceCondition: lootSource(id),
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

  // 레벨·경험치 곡선은 열 기본값 (Lv 1, 다음 레벨까지 300 XP — rewards.ts가 레벨마다 1.15배)
  await db.insert(profiles).values({
    userId,
    themeId: 'normal',
    level: 1,
    streakDays: 0,
    xp: 0,
    nextLevelXp: 300,
    stardust: 0,
    memoryStones: 0,
    statsJson: statsToJson(STARTER_STATS),
    titlesJson: '[]',
    titleKeysJson: '[]',
    tutorialJson: NEW_ACCOUNT_TUTORIAL_JSON,
    settingsJson: '{}',
    createdAt: now,
    updatedAt: now,
  });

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
      themeId: 'normal',
      title: seed.title,
      subtitle: seed.subtitle,
      narrativeJson: JSON.stringify(seed.narrative),
      statDeltasJson: JSON.stringify(seed.statDeltas),
      xpGained: seed.xpGained,
      currencyGained: seed.currencyGained,
      lootJson: JSON.stringify(seed.lootSlots.map((id) => ({ id, quantity: 1 }))),
      titleSlot: seed.titleSlot,
      titleBadge: seed.titleBadge,
      privacyWarningsJson: '[]',
      shareCardText: `${seed.title} — ${seed.narrative[0]}`,
      heroTheme: seed.heroTheme,
      generatedBy: 'mock',
      // 예시 기록은 숙련도를 기르지 않는다
      skillGainsJson: '[]',
      isSaved: true,
      isShared: seed.isShared,
      createdAt,
      updatedAt: createdAt,
    });
  }
}
