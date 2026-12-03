import { Ionicons } from '@expo/vector-icons';

import { makeLoot } from '@/data/loot';
import type { HeroRecord } from '@/services/heroMood';
import { AdventureResult, FeedPost, MoodChip, Stat, UserProfile, WorldArea } from '@/types';
import { shiftIsoDate } from '@/utils/date';

/** 오늘 화면의 무드/활동 칩 */
export const MOOD_CHIPS: MoodChip[] = [
  { id: 'tired', emoji: '😵', label: '피곤' },
  { id: 'workout', emoji: '💪', label: '운동' },
  { id: 'cafe', emoji: '☕', label: '카페' },
  { id: 'friend', emoji: '👥', label: '친구' },
];

/** 예시 입력 — 레퍼런스의 대표 변환 예제 */
export const EXAMPLE_ENTRY_TEXT = '비 맞으면서 출근하고 회의 3개, 저녁엔 헬스장 갔어요';

export const USER_STATS: Stat[] = [
  { key: 'health', label: '체력', value: 82, icon: 'heart', colorRole: 'health' },
  { key: 'intellect', label: '지성', value: 76, icon: 'book', colorRole: 'mind' },
  { key: 'emotion', label: '감성', value: 64, icon: 'moon', colorRole: 'fatigue' },
  { key: 'social', label: '사교', value: 58, icon: 'people', colorRole: 'social' },
  { key: 'will', label: '의지', value: 71, icon: 'shield-half', colorRole: 'will' },
  { key: 'recovery', label: '회복', value: 69, icon: 'leaf', colorRole: 'recovery' },
  { key: 'luck', label: '행운', value: 45, icon: 'sparkles', colorRole: 'luck' },
];

export const WORLD_AREAS: WorldArea[] = [
  { id: 'iron-castle', name: '철의 성채', progress: 100, locked: false, theme: 'castle' },
  { id: 'training-mountains', name: '단련의 산맥', progress: 68, locked: false, theme: 'mountain' },
  { id: 'moonsleep-forest', name: '달잠의 숲', progress: 32, locked: false, theme: 'forest' },
  { id: 'starlight-sea', name: '별빛 바다', progress: 0, locked: true, theme: 'sea' },
];

/** 칭호와 그 축복 효과 (레퍼런스의 "최근 해금" 카드) */
export const TITLE_UNLOCKS: {
  name: string;
  effect: string;
  icon: keyof typeof Ionicons.glyphMap;
  tint: 'will' | 'mind' | 'recovery';
}[] = [
  { name: '철벽의 수련자', effect: '방어력이 +5%', icon: 'shield', tint: 'will' },
  { name: '비를 뚫고 출근한 자', effect: '의지가 +3%', icon: 'umbrella', tint: 'mind' },
  { name: '모닥불의 동료', effect: '회복력이 +5%', icon: 'bonfire', tint: 'recovery' },
];

export const INITIAL_PROFILE: UserProfile = {
  id: 'user-1',
  name: '이승현',
  avatar: '🧑‍🎓',
  level: 12,
  className: '탐험가',
  streakDays: 7,
  xp: 1250,
  nextLevelXp: 1800,
  stardust: 1240,
  memoryStones: 18,
  stats: USER_STATS,
  titles: TITLE_UNLOCKS.map((t) => t.name),
  inventory: [
    makeLoot('coffeeGrail', 1),
    makeLoot('wetCloak', 2),
    makeLoot('meetingRune', 4),
    makeLoot('gimbapScroll', 2),
    makeLoot('strengthEmber', 3),
    makeLoot('moonBlanket', 1),
    makeLoot('friendshipShard', 7),
    makeLoot('victoryFlag', 2),
  ],
  worldAreas: WORLD_AREAS,
};

/** 모험일지 시드 — 과거의 기록들 */
export const SEED_ADVENTURES: AdventureResult[] = [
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
    loot: [makeLoot('wetCloak'), makeLoot('meetingRune'), makeLoot('gimbapScroll'), makeLoot('strengthEmber')],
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
    loot: [makeLoot('gimbapScroll'), makeLoot('coffeeGrail')],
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
    loot: [makeLoot('moonBlanket')],
    titleBadge: '달잠의 숲의 수호자',
    privacyWarnings: [],
    shareCardText: '달잠의 숲에서 회복한 여행자 — 달잠의 숲에서 천천히 숨을 고르며 잃었던 기력을 되찾았어요.',
    heroTheme: 'forest',
    visibility: 'private',
  },
];

/** 피드 스토리 아바타 행 */
export const STORY_AVATARS: { id: string; name: string; avatar: string; colorRole: 'will' | 'gold' | 'mind' | 'fatigue' | 'social'; isMe?: boolean; online?: boolean }[] = [
  { id: 'me', name: '내 이야기', avatar: '🧑‍🎓', colorRole: 'will', isMe: true },
  { id: 'minji', name: '민지', avatar: '🧙‍♀️', colorRole: 'gold', online: true },
  { id: 'hyunwoo', name: '현우', avatar: '🧝', colorRole: 'mind', online: true },
  { id: 'sohee', name: '소희', avatar: '🧚', colorRole: 'fatigue', online: true },
  { id: 'guild', name: '길드 소식', avatar: '🐈‍⬛', colorRole: 'social' },
];

export const SEED_FEED_POSTS: FeedPost[] = [
  {
    id: 'post-minji',
    author: { name: '민지', avatar: '🧙‍♀️', colorRole: 'gold' },
    timeAgo: '2시간 전',
    adventureTitle: '지하철 던전을 돌파한 빛의 사제',
    summary: [
      '어둠 속의 환영을 이겨내고, 잊힌 제단을 밝혔어요.',
      '동료들과의 믿음이 길이 되어 준 모험이었습니다.',
      '다음엔 더 깊은 곳으로!',
    ],
    statTags: [
      { label: '인내 +2', colorRole: 'will' },
      { label: '사교 +1', colorRole: 'health' },
    ],
    lootTags: [{ label: '커피의 성배', icon: '☕' }],
    reactions: [
      { type: 'blessing', label: '축복', count: 27 },
      { type: 'potion', label: '포션', count: 18 },
      { type: 'cheer', label: '응원', count: 34 },
    ],
    commentsCount: 6,
    imageVariant: 'night',
  },
  {
    id: 'post-hyunwoo',
    author: { name: '현우', avatar: '🧝', colorRole: 'mind' },
    timeAgo: '4시간 전',
    adventureTitle: '마감의 용을 베어낸 서기',
    summary: [
      '노을의 언덕에서 마감의 용을 맞아 싸웠습니다.',
      '기록은 힘이 되고, 협력은 기적이 되었어요.',
      '오늘도 한 줄의 역사를 새겨봅니다.',
    ],
    statTags: [
      { label: '지식 +2', colorRole: 'mind' },
      { label: '민첩 +1', colorRole: 'recovery' },
    ],
    lootTags: [{ label: '용의 비늘 조각', icon: '🐉' }],
    reactions: [
      { type: 'blessing', label: '축복', count: 41 },
      { type: 'potion', label: '포션', count: 23 },
      { type: 'cheer', label: '응원', count: 52 },
    ],
    commentsCount: 12,
    imageVariant: 'sunset',
  },
];

/**
 * 오프라인 데모용 최근 기록 — 시안 F 일지의 한 주를 오늘 기준으로 옮긴 것.
 * 야근 두 번 → 지쳐 있음. 여기서 "퇴근하고 한강에서 5km 뛰었다"를 쓰면 개운한 회복으로 바뀐다.
 */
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
