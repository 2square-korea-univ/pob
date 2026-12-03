import type { DailyEntry, UserProfile } from '../../../packages/shared/src/index.js';
import { generateAdventureFromEntry } from '../../../packages/shared/src/index.js';
import {
  AdventureGenerationInput,
  AdventureGenerationOutput,
  AdventureGenerationProvider,
  TONE_FROM_SHARED,
  rarityToString,
} from './provider.js';

/** shared LootItem.id(케밥) → LOOT_LIBRARY key(카멜) 역매핑 */
const LOOT_ID_TO_KEY: Record<string, string> = {
  'wet-cloak': 'wetCloak',
  'meeting-rune': 'meetingRune',
  'gimbap-scroll': 'gimbapScroll',
  'strength-ember': 'strengthEmber',
  'coffee-grail': 'coffeeGrail',
  'moon-blanket': 'moonBlanket',
  'friendship-shard': 'friendshipShard',
  'victory-flag': 'victoryFlag',
  'wisdom-quill': 'wisdomQuill',
  'tidy-charm': 'tidyCharm',
};

/**
 * MockAdventureProvider — 기본 프로바이더.
 * shared의 결정적 키워드 엔진을 그대로 사용한다. API 키 불필요, 과금 없음.
 * 모바일의 "AI 변환 미리보기"와 동일한 로직이라 미리보기↔결과가 일관된다.
 */
export class MockAdventureProvider implements AdventureGenerationProvider {
  readonly name = 'mock' as const;
  readonly storyOnly = true;

  async generate(input: AdventureGenerationInput): Promise<AdventureGenerationOutput> {
    const entry: DailyEntry = {
      id: 'gen',
      date: input.date,
      rawText: input.rawText,
      moodTags: input.moodTags,
      activityTags: input.activityTags,
      attachments: [],
      visibility: 'private',
      createdAt: `${input.date}T12:00:00Z`,
    };
    // 엔진은 streakDays만 참조한다 — 나머지는 형태만 맞춘 최소 프로필
    const profile: UserProfile = {
      id: 'gen',
      name: input.profile.displayName,
      avatar: '🧑‍🎓',
      level: input.profile.level,
      className: input.profile.className,
      streakDays: input.profile.streakDays,
      xp: 0,
      nextLevelXp: 1,
      stardust: 0,
      memoryStones: 0,
      stats: [],
      titles: [],
      inventory: [],
      worldAreas: [],
    };

    const result = generateAdventureFromEntry(entry, profile);

    return {
      title: result.title,
      subtitle: result.subtitle,
      narrative: result.narrative,
      statDeltas: result.statDeltas.map((d) => ({
        key: d.key,
        label: d.label,
        delta: d.delta,
        tone: TONE_FROM_SHARED[d.tone],
      })),
      xpGained: result.xpGained,
      currencyGained: result.currencyGained,
      loot: result.loot.map((item) => ({
        key: LOOT_ID_TO_KEY[item.id] ?? item.id,
        name: item.name,
        description: item.description,
        rarity: rarityToString(item.rarity),
        quantity: item.quantity,
        flavorText: item.flavorText,
      })),
      titleBadge: result.titleBadge,
      privacyWarnings: result.privacyWarnings.map((w) => ({
        type: w.kind,
        message: w.message,
        severity: 'low' as const,
      })),
      shareCardText: result.shareCardText,
      heroTheme: result.heroTheme,
    };
  }
}
