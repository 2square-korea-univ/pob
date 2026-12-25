import type { HeroRecord } from '@/services/heroMood';
import { AdventureResult, Stat, UserProfile, WorldArea } from '@/types';
import { shiftIsoDate } from '@/utils/date';
import { EMPTY_TUTORIAL, type LootSlot, NORMAL_THEME, themedLoot } from '../../packages/shared/src';

/** 오프라인 데모 전리품 — 칸으로 두고 노말 이름을 채운다 (화면은 그릴 때 지금 테마 이름으로 다시 찾는다) */
const loot = (slot: LootSlot, quantity = 1) => themedLoot(slot, quantity, NORMAL_THEME);

/** 새 계정의 처음 능력치 — 모두 같은 값 (서버 스타터 팩 server/src/game/starter.ts와 같게) */
const START_STAT = 10;
const USER_STATS: Stat[] = [
  { key: 'health', label: '체력', value: START_STAT, icon: 'heart', colorRole: 'health' },
  { key: 'intellect', label: '지성', value: START_STAT, icon: 'book', colorRole: 'mind' },
  { key: 'emotion', label: '감성', value: START_STAT, icon: 'moon', colorRole: 'fatigue' },
  { key: 'social', label: '사교', value: START_STAT, icon: 'people', colorRole: 'social' },
  { key: 'will', label: '의지', value: START_STAT, icon: 'shield-half', colorRole: 'will' },
  { key: 'recovery', label: '회복', value: START_STAT, icon: 'leaf', colorRole: 'recovery' },
  { key: 'luck', label: '행운', value: START_STAT, icon: 'sparkles', colorRole: 'luck' },
];

const WORLD_AREAS: WorldArea[] = [
  { id: 'iron-castle', name: '철의 성채', progress: 0, locked: false, theme: 'castle' },
  { id: 'training-mountains', name: '단련의 산맥', progress: 0, locked: false, theme: 'mountain' },
  { id: 'moonsleep-forest', name: '달잠의 숲', progress: 0, locked: false, theme: 'forest' },
  { id: 'starlight-sea', name: '별빛 바다', progress: 0, locked: true, theme: 'sea' },
];

/**
 * 서버에 닿기 전(연결 중)과 오프라인 데모의 프로필 — 서버의 새 계정과 같은 Lv 1 시작점.
 * 연결 중에 잠깐 보여도 새 계정 화면과 어긋나지 않게 한다.
 */
export const INITIAL_PROFILE: UserProfile = {
  id: 'user-1',
  name: '모험가',
  avatar: '🧑‍🎓',
  level: 1,
  className: '탐험가',
  streakDays: 0,
  xp: 0,
  nextLevelXp: 300,
  stardust: 0,
  memoryStones: 0,
  stats: USER_STATS,
  fatigue: 0,
  themeId: 'normal',
  titleKeys: [],
  titles: [],
  inventory: [],
  worldAreas: WORLD_AREAS,
  tutorial: EMPTY_TUTORIAL,
  ownedThemeIds: ['normal'],
  skills: [],
};

/** 오프라인 데모 일지 — 데모 기록(seedHeroRecords)과 entryId·날짜가 짝이 맞는 모험 */
const SEED_ADVENTURE_TEMPLATES: AdventureResult[] = [
  {
    id: 'adv-seed-3',
    entryId: 'entry-seed-3',
    date: '2026-07-02',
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
    loot: [loot('rain'), loot('meeting'), loot('meal'), loot('workout')],
    themeId: 'normal',
    titleSlot: 'rain-commute',
    titleBadge: '비를 뚫고 출근한 자',
    privacyWarnings: [],
    shareCardText: '비의 성채를 통과한 견습 기사 — 빗속의 돌길을 걸으며 흔들림 없이 성채의 문을 지나갔어요.',
    heroTheme: 'rain',
    visibility: 'private',
  },
  {
    id: 'adv-seed-2',
    entryId: 'entry-seed-2',
    date: '2026-07-01',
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
    loot: [loot('meal'), loot('cafe')],
    themeId: 'normal',
    titleSlot: null, // 엔진 칸이 없는 옛 칭호
    titleBadge: '노을 골목의 미식가',
    privacyWarnings: [],
    shareCardText: '붉은 만찬과 바람의 산책자 — 노을이 내려앉은 골목에서 붉은 만찬의 향이 모험가를 불러 세웠습니다.',
    heroTheme: 'sunset',
    visibility: 'shared',
  },
  {
    id: 'adv-seed-1',
    entryId: 'entry-seed-1',
    date: '2026-06-30',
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
    loot: [loot('rest')],
    themeId: 'normal',
    titleSlot: 'rest',
    titleBadge: '달잠의 숲의 수호자',
    privacyWarnings: [],
    shareCardText: '달잠의 숲에서 회복한 여행자 — 달잠의 숲에서 천천히 숨을 고르며 잃었던 기력을 되찾았어요.',
    heroTheme: 'forest',
    visibility: 'private',
  },
];

/** 데모 기록 하나 → 짝이 되는 모험 (템플릿 순서: rec-1 걷기, rec-2 야근·김밥, rec-3 야근) */
const SEED_PAIRS: [recordId: string, templateId: string][] = [
  ['seed-rec-1', 'adv-seed-2'],
  ['seed-rec-2', 'adv-seed-3'],
  ['seed-rec-3', 'adv-seed-1'],
];

export function seedAdventures(today: string): AdventureResult[] {
  const records = new Map(seedHeroRecords(today).map((r) => [r.id, r]));
  return SEED_PAIRS.map(([recordId, templateId]) => {
    const template = SEED_ADVENTURE_TEMPLATES.find((a) => a.id === templateId) as AdventureResult;
    const record = records.get(recordId) as HeroRecord;
    return { ...template, entryId: record.id, date: record.date };
  }).reverse();
}

const DEMO_RECORD_PREFIX = 'seed-rec-';

/** 오프라인 데모 기록인지 — 이 사용자가 쓴 것이 아니다 */
export const isDemoRecord = (record: Pick<HeroRecord, 'id'>) => record.id.startsWith(DEMO_RECORD_PREFIX);

export function seedHeroRecords(today: string): HeroRecord[] {
  const at = (daysAgo: number, time: string) => {
    const date = shiftIsoDate(today, -daysAgo);
    return { date, createdAt: `${date}T${time}:00` };
  };
  return [
    { id: 'seed-rec-1', rawText: '점심 먹고 회사 근처 20분 걸었다', ...at(3, '13:20') },
    { id: 'seed-rec-2', rawText: '야근하고 편의점 김밥으로 저녁', ...at(2, '22:05') },
    { id: 'seed-rec-3', rawText: '오늘도 야근, 집에 오니 11시 반', ...at(1, '23:40') },
  ];
}
