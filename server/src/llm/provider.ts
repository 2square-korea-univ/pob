import { z } from 'zod';

import type { AdventureResult, HeroTheme, LootItem, StatDelta } from '../../../packages/shared/src/index.js';
import {
  LOOT_LIBRARY,
  LootKey,
  extractActivities,
  findLootKey,
  lootKeysForActivities,
  makeLoot,
} from '../../../packages/shared/src/index.js';

/**
 * 모험 생성 프로바이더 계약.
 * LLM 경계의 JSON 스키마는 제품 스펙을 따르고(rarity 문자열 등),
 * 저장/응답에는 shared AdventureResult 타입으로 매핑해 쓴다.
 */

/** 판타지 번역 테마. 지금은 normal 하나 — 테마가 늘면 여기와 llm/openai/themes.ts에 더한다 */
export type AdventureThemeId = 'normal';

/** 프롬프트에 넣는 최근 이야기 수. 많을수록 겹침을 잘 피하지만 입력 토큰이 는다 */
export const RECENT_STORY_LIMIT = 4;

/** 번역 묶음이 "최근에 받은 것"으로 보는 이야기 수. 같은 일을 매일 적어도 한참 동안 같은 번역이 다시 오지 않게 */
export const RECENT_TITLE_LIMIT = 60;

/** 같은 사용자의 최근 이야기 — 번역이 같은 무대·문장을 되풀이하지 않게 프롬프트에 넣는다 */
export interface RecentStory {
  title: string;
  narrative: string[];
}

export interface AdventureGenerationInput {
  rawText: string;
  moodTags: string[];
  activityTags: string[];
  date: string; // yyyy-mm-dd
  locale: 'ko-KR';
  profile: {
    displayName: string;
    level: number;
    className: string;
    streakDays: number;
  };
  /** 기본 normal. OpenAI 번역만 읽는다 */
  theme?: AdventureThemeId;
  /** 최신 것이 앞. OpenAI 번역만 읽는다 */
  recentStories?: RecentStory[];
  /**
   * 같은 사용자가 최근에 받은 이야기 제목 (최신 것이 앞, RECENT_TITLE_LIMIT개까지).
   * 번역 묶음이 최근에 준 변주를 다시 주지 않으려고 읽는다. 없으면 recentStories의 제목을 쓴다
   */
  recentTitles?: string[];
}

export const statKeySchema = z.enum([
  'health',
  'intellect',
  'emotion',
  'social',
  'will',
  'recovery',
  'luck',
  'fatigue',
]);

/** LLM이 반환해야 하는 구조화 출력 스키마 (제품 스펙의 JSON 계약) */
export const adventureGenerationOutputSchema = z.object({
  title: z.string(),
  subtitle: z.string(),
  narrative: z.array(z.string()),
  statDeltas: z.array(
    z.object({
      key: statKeySchema,
      label: z.string(),
      delta: z.number(),
      tone: z.enum(['positive', 'neutral', 'fatigue']),
    }),
  ),
  xpGained: z.number(),
  currencyGained: z.number(),
  loot: z.array(
    z.object({
      key: z.string(),
      name: z.string(),
      description: z.string(),
      rarity: z.enum(['common', 'rare', 'epic', 'legendary']),
      quantity: z.number(),
      flavorText: z.string(),
    }),
  ),
  titleBadge: z.string(),
  privacyWarnings: z.array(
    z.object({
      type: z.string(),
      message: z.string(),
      severity: z.enum(['low', 'medium']),
    }),
  ),
  shareCardText: z.string(),
  heroTheme: z.enum(['rain', 'sunset', 'forest', 'night', 'dawn']).optional(),
});

export type AdventureGenerationOutput = z.infer<typeof adventureGenerationOutputSchema>;

/** 지어낸 전리품을 대신할 아이템을 고를 때 보는 원래 기록 */
export type LootSourceRecord = Pick<AdventureGenerationInput, 'rawText' | 'moodTags' | 'activityTags'>;

export type ProviderName = 'mock' | 'claude' | 'local' | 'openai' | 'library';

export interface AdventureGeneration {
  output: AdventureGenerationOutput;
  /** 실제로 이 출력을 만든 프로바이더. 폴백했으면 감싼 프로바이더가 아니라 폴백한 쪽이다 */
  generatedBy: ProviderName;
}

export interface AdventureGenerationProvider {
  readonly name: ProviderName;
  /**
   * true면 이 프로바이더가 정하는 것은 이야기(제목·부제·서사·칭호·공유 문장·전리품·장면 테마)뿐이고,
   * 경험치·별가루·능력치는 키워드 엔진(mock) 값과 같다. 그래서 서버가 보상을 먼저 응답하고
   * 이야기는 뒤이어 채울 수 있다 (POST /adventures/generate의 early). claude·local은 보상도 LLM이 정해서 false.
   */
  readonly storyOnly?: boolean;
  generate(input: AdventureGenerationInput): Promise<AdventureGenerationOutput>;
  /** 다른 프로바이더로 넘길 수 있는 프로바이더만 구현한다 (FallbackProvider) */
  generateWithSource?(input: AdventureGenerationInput): Promise<AdventureGeneration>;
}

/** 출력과 그것을 실제로 만든 프로바이더 이름. generatedBy 기록·응답은 이것을 쓴다 */
export async function generateAdventure(
  provider: AdventureGenerationProvider,
  input: AdventureGenerationInput,
): Promise<AdventureGeneration> {
  if (provider.generateWithSource) return provider.generateWithSource(input);
  return { output: await provider.generate(input), generatedBy: provider.name };
}

// ── 매핑 헬퍼: LLM 출력 ↔ shared 도메인 타입 ─────────────────────

const TONE_TO_SHARED = { positive: 'gain', neutral: 'gentle', fatigue: 'effort' } as const;
export const TONE_FROM_SHARED = { gain: 'positive', gentle: 'neutral', effort: 'fatigue' } as const;

export function rarityToString(n: number): 'common' | 'rare' | 'epic' | 'legendary' {
  if (n >= 4) return 'legendary';
  if (n === 3) return 'epic';
  if (n === 2) return 'rare';
  return 'common';
}

function clampInt(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(n)));
}

/** 지어낸 전리품을 채울 활동 전리품이 남지 않았을 때. 어떤 하루에도 맞는 "아무도 모르게 이겨낸 하루"의 깃발. */
const FALLBACK_LOOT_KEY: LootKey = 'victoryFlag';

/**
 * 출력 loot → 카탈로그 LootItem. 카탈로그 밖 id는 저장 때 user_inventory 외래키에 걸려
 * 기록 저장이 통째로 실패하므로 여기서 카탈로그 id로만 받는다.
 * 지어낸 key는 버리지 않고, 그 기록의 활동이 떨어뜨리는 아이템(없으면 FALLBACK_LOOT_KEY) 중
 * 아직 안 나온 것으로 바꾼다 — AI가 준 보상 수가 줄지 않게.
 */
function catalogLoot(
  loot: AdventureGenerationOutput['loot'],
  record: LootSourceRecord,
): LootItem[] {
  const items = loot.slice(0, 4).map((item) => ({ item, key: findLootKey(item.key) }));
  const chosen = new Set(items.flatMap(({ key }) => (key ? [key] : [])));
  const hints = extractActivities(record.rawText, [...record.moodTags, ...record.activityTags]);
  const spare = [...lootKeysForActivities(hints), FALLBACK_LOOT_KEY].filter((k) => !chosen.has(k));

  const result: LootItem[] = [];
  for (const { item, key } of items) {
    const finalKey = key ?? spare.shift();
    if (!finalKey || result.some((l) => l.id === LOOT_LIBRARY[finalKey].id)) continue;
    result.push(makeLoot(finalKey, clampInt(item.quantity, 1, 9)));
  }
  return result;
}

/** 제목/스탯에서 히어로 테마 추정 (LLM이 생략했을 때의 폴백) */
function inferHeroTheme(output: AdventureGenerationOutput): HeroTheme {
  const text = output.title + output.narrative.join(' ');
  if (/비|빗|폭풍|성채/.test(text)) return 'rain';
  if (/숲|달잠|휴식|회복/.test(text)) return 'forest';
  if (/노을|저녁|마감|만찬/.test(text)) return 'sunset';
  if (/밤|별|달빛/.test(text)) return 'night';
  return 'dawn';
}

/**
 * 검증된 LLM 출력 → 저장/응답용 shared AdventureResult.
 * 보상 수치는 서버가 상한을 강제한다 (LLM이 과한 값을 줘도 게임 밸런스 유지).
 */
export function outputToAdventureResult(params: {
  output: AdventureGenerationOutput;
  record: LootSourceRecord;
  id: string;
  entryId: string;
  date: string;
}): AdventureResult {
  const { output, record, id, entryId, date } = params;
  // 능력치는 오르기만 한다. 1 미만(0·음수)을 1로 끌어올리면 "피로가 풀렸다(−5)"가
  // "피로도 +1"로 뒤집히므로, 클램프 전에 버린다.
  const statDeltas: StatDelta[] = output.statDeltas
    .filter((d) => d.delta >= 1)
    .slice(0, 6)
    .map((d) => ({
      key: d.key,
      label: d.label,
      delta: clampInt(d.delta, 1, 5),
      tone: TONE_TO_SHARED[d.tone],
    }));
  return {
    id,
    entryId,
    date,
    title: output.title.slice(0, 40),
    subtitle: output.subtitle.slice(0, 80),
    narrative: output.narrative.slice(0, 5),
    statDeltas,
    xpGained: clampInt(output.xpGained, 10, 300),
    currencyGained: clampInt(output.currencyGained, 10, 400),
    loot: catalogLoot(output.loot, record),
    titleBadge: output.titleBadge.slice(0, 30),
    privacyWarnings: [], // 프라이버시 경고는 서버 감지기가 단일 진실 공급원
    shareCardText: output.shareCardText.slice(0, 200),
    heroTheme: output.heroTheme ?? inferHeroTheme(output),
    visibility: 'private',
  };
}
