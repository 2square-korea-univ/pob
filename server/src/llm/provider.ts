import { z } from 'zod';

import type {
  AdventureResult,
  EntryKind,
  HeroTheme,
  LootItem,
  StatDelta,
  ThemeId,
  ThemeText,
} from '../../../packages/shared/src/index.js';
import {
  isLootSlot,
  LOOT_SLOTS,
  LootSlot,
  themedLoot,
  TITLE_SLOTS,
} from '../../../packages/shared/src/index.js';

/** 결정기 선택 질문의 계획 보기 하나 */
export interface OpenPlanOption {
  key: string;
  title: string;
  when: string;
}

/**
 * 모험 생성 프로바이더 계약.
 * LLM 경계의 JSON 스키마는 제품 스펙을 따르고(rarity 문자열 등),
 * 저장/응답에는 shared AdventureResult 타입으로 매핑해 쓴다.
 */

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
    /** 그 테마의 직업 이름 (classNameFor) */
    className: string;
    streakDays: number;
  };
  /** 기록을 쓰는 테마 (프로필의 지금 테마). 기본 normal. 프롬프트의 세계관 블록과 mock 문장표를 고른다 */
  theme?: ThemeId;
  /** 최신 것이 앞. OpenAI 번역만 읽는다 */
  recentStories?: RecentStory[];
  /**
   * 같은 사용자가 최근에 받은 이야기 제목 (최신 것이 앞, RECENT_TITLE_LIMIT개까지).
   * 번역 묶음이 최근에 준 변주를 다시 주지 않으려고 읽는다. 없으면 recentStories의 제목을 쓴다
   */
  recentTitles?: string[];
  /** 지금도 원문을 해외 AI로 보내도 되는지 — 기다리는 사이 만 14세 미만을 고를 수 있어 다음 결정기를 부르기 전에 다시 묻는다 */
  stillOverseas?: () => boolean;
  /**
   * 기록 종류 (docs/GAME_SYSTEM.md 23절) — 정해졌으면 그 값, 능력치 결정기의 답을 기다리는 중이면 그 약속.
   * 키워드 엔진(보상·mock 이야기)과 번역 묶음(씨앗 고르기)이 읽는다. OpenAI 번역은 이 값을 기다리지 않고 부르고
   * 보상 쪽(키워드 엔진)만 함께 기다린다. 없으면 원문 규칙
   */
  entryKind?: EntryKind | Promise<EntryKind>;
  /**
   * 한 일 기록이 끝냈을 수 있는 열린 계획 (가까운 날부터, 최대 PLAN_BONUS_RULES.maxCandidates).
   * 있으면 능력치 결정기가 같은 요청의 선택 질문으로 "어떤 계획을 끝냈나"를 묻는다 (docs/GAME_SYSTEM.md 20절).
   * key는 보기 키("1"…), title은 사용자가 쓴 계획 이름, when은 "2026-12-10 16:50" 같은 때
   */
  openPlans?: OpenPlanOption[];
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

/** 전리품 칸 id — AI는 칸만 고르고, 이름·설명은 테마 글에서 채운다 (지어낸 전리품이 저장까지 갈 수 없다) */
export const lootSlotSchema = z.enum(LOOT_SLOTS);
/** 칭호 칸 id — 칭호 문구는 테마 글에서 채운다 */
export const titleSlotSchema = z.enum(TITLE_SLOTS);

/**
 * LLM이 반환해야 하는 구조화 출력 스키마.
 * 이름(능력치·전리품·칭호)은 받지 않는다 — 키·칸만 받고 이름은 그 기록의 테마로 그릴 때 찾는다.
 */
export const adventureGenerationOutputSchema = z.object({
  title: z.string(),
  subtitle: z.string(),
  narrative: z.array(z.string()),
  statDeltas: z.array(
    z.object({
      key: statKeySchema,
      delta: z.number(),
      tone: z.enum(['positive', 'neutral', 'fatigue']),
    }),
  ),
  xpGained: z.number(),
  currencyGained: z.number(),
  loot: z.array(z.object({ key: lootSlotSchema, quantity: z.number() })),
  titleSlot: titleSlotSchema,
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


export type ProviderName = 'mock' | 'claude' | 'local' | 'openai' | 'library';

export interface AdventureGeneration {
  output: AdventureGenerationOutput;
  /** 실제로 이 출력을 만든 프로바이더. 폴백했으면 감싼 프로바이더가 아니라 폴백한 쪽이다 */
  generatedBy: ProviderName;
  /** 앞에서 실패한 AI 프로바이더와 실패 종류 (운영 상태가 센다) */
  failures?: { provider: ProviderName; kind: string }[];
}

export interface AdventureGenerationProvider {
  readonly name: ProviderName;
  /**
   * true면 이 프로바이더가 정하는 것은 이야기(제목·부제·서사·칭호 칸·공유 문장·전리품 칸·장면 테마)뿐이고,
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

function clampInt(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(n)));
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

/** 출력 전리품 칸 → 화면용 LootItem (겹친 칸은 한 번, 최대 4개) */
function slotLoot(loot: AdventureGenerationOutput['loot'], theme: ThemeText): LootItem[] {
  const seen = new Set<LootSlot>();
  const result: LootItem[] = [];
  for (const item of loot) {
    // 스키마가 칸 enum이라 칸 밖 값은 오지 않지만, 검증을 건너뛴 프로바이더가 있어도 저장까지 가지 않게 한 번 더
    if (!isLootSlot(item.key) || seen.has(item.key) || result.length >= 4) continue;
    seen.add(item.key);
    result.push(themedLoot(item.key, clampInt(item.quantity, 1, 9), theme));
  }
  return result;
}

/**
 * 검증된 LLM 출력 → 저장/응답용 shared AdventureResult. theme은 이 기록을 쓰는 테마다 —
 * 능력치·전리품·칭호 이름을 여기서 채운다(옛 앱 호환). 저장은 키·칸만 한다(game/store.ts).
 * 보상 수치는 서버가 상한을 강제한다 (LLM이 과한 값을 줘도 게임 밸런스 유지).
 */
export function outputToAdventureResult(params: {
  output: AdventureGenerationOutput;
  theme: ThemeText;
  id: string;
  entryId: string;
  date: string;
}): AdventureResult {
  const { output, theme, id, entryId, date } = params;
  // 능력치는 오르기만 한다. 1 미만(0·음수)을 1로 끌어올리면 "피로가 풀렸다(−5)"가
  // "피로도 +1"로 뒤집히므로, 클램프 전에 버린다.
  const statDeltas: StatDelta[] = output.statDeltas
    .filter((d) => d.delta >= 1)
    .slice(0, 6)
    .map((d) => ({
      key: d.key,
      label: theme.stats[d.key],
      delta: clampInt(d.delta, 1, 5),
      tone: TONE_TO_SHARED[d.tone],
    }));
  return {
    id,
    entryId,
    date,
    themeId: theme.id,
    title: output.title.slice(0, 40),
    subtitle: output.subtitle.slice(0, 80),
    narrative: output.narrative.slice(0, 5),
    statDeltas,
    xpGained: clampInt(output.xpGained, 10, 300),
    currencyGained: clampInt(output.currencyGained, 10, 400),
    loot: slotLoot(output.loot, theme),
    titleSlot: output.titleSlot,
    titleBadge: theme.titles[output.titleSlot],
    privacyWarnings: [], // 프라이버시 경고는 서버 감지기가 단일 진실 공급원
    shareCardText: output.shareCardText.slice(0, 200),
    heroTheme: output.heroTheme ?? inferHeroTheme(output),
    visibility: 'private',
  };
}

