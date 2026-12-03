import { z } from 'zod';

import { findPrivacyMatches, LOOT_LIBRARY, findLootKey } from '../../../../packages/shared/src/index.js';
import { MockAdventureProvider } from '../mockProvider.js';
import {
  type AdventureGenerationInput,
  type AdventureGenerationOutput,
  type AdventureGenerationProvider,
  rarityToString,
} from '../provider.js';
import { OpenAiCallError, type OpenAiResponse, type OpenAiResponsesClient } from './client.js';
import { supportsNoReasoning } from './pricing.js';
import {
  buildTranslationInput,
  buildTranslationInstructions,
  pickSeed,
  TRANSLATION_JSON_SCHEMA,
  type TranslationOutput,
  type TranslationSeed,
  translationOutputSchema,
} from './translationPrompt.js';

/**
 * OpenAI 판타지 번역 프로바이더 (LLM_PROVIDER=openai).
 *
 * OpenAI는 이야기만 쓴다: 제목·서사·부제·칭호·공유 문장·전리품·장면 테마.
 * 경험치·별가루·능력치는 키워드 엔진(mock) 값을 그대로 쓴다 — 보상이 어느 AI 경로를 탔는지에 따라
 * 달라지면 안 되고, 능력치는 별도 결정기(STAT_DECIDER)가 정한다. 그래서 이 프로바이더가 실패해
 * mock으로 넘어가도 보상은 같다.
 *
 * 실패(호출 실패·시간 초과·검증 실패·공유 문구에 원문 민감 표현이 샘)는 던지고,
 * 상위 FallbackProvider가 mock으로 넘긴다.
 */

export const TRANSLATION_TIMEOUT_MS = 25_000;

/** 어느 전리품도 맞지 않을 때의 흔한 보상. 다른 전리품과 함께 오면 뺀다 (자주 나오면 시시해진다) */
const COMMON_LOOT_KEY = 'victoryFlag';

/** 번역이 고른 전리품 key — 겹친 것과, 다른 전리품이 있을 때의 흔한 깃발을 뺀다 */
export function pickStoryLoot(keys: readonly string[]): string[] {
  const unique = [...new Set(keys)];
  const specific = unique.filter((k) => k !== COMMON_LOOT_KEY);
  return specific.length > 0 ? specific : unique;
}
/** effort none 모델의 온도. 무작위 장면 재료·최근 이야기와 함께 매번 다른 장면을 만든다 */
export const TRANSLATION_TEMPERATURE = 1;

export class TranslationRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TranslationRejectedError';
  }
}

/** 이번 번역의 내역 — 로그·평가 스크립트용 (원문은 담지 않는다) */
export interface TranslationTrace {
  model: string;
  latencyMs: number;
  costMicro: number | null;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  reasoningTokens: number;
  seed: TranslationSeed;
  structure: TranslationOutput['structure'];
  scene: string;
}

export interface OpenAiTranslatorOptions {
  client: OpenAiResponsesClient;
  model: string;
  timeoutMs?: number;
  random?: () => number;
  /** 성공한 번역마다 한 줄. 기본은 console.log */
  log?: (message: string) => void;
  /** 평가 스크립트가 내역을 받아 갈 때 */
  onTrace?: (trace: TranslationTrace) => void;
}

/**
 * 사람 이름 뒤 호칭을 떼어 낸 이름 줄기 ("김민수 팀장" → "김민수").
 * 감지기는 "오후에 팀장"도 이름으로 읽는다('오'씨 + 두 글자). 조사(에·의·을·를·도·와·과·랑)로 끝나는 줄기는
 * 이름이 아니라 말이므로 줄기로 찾지 않는다 — "오후에"가 들어간 번역을 개인정보로 버리지 않게.
 */
function nameStem(text: string): string | null {
  const stem = text.replace(/\s?(씨|님|과장|팀장|대리|부장|선배|교수)$/, '').trim();
  return /[에의을를도와과랑]$/.test(stem) ? null : stem;
}

/**
 * 공유될 수 있는 문구에 원문의 민감한 표현(전화번호·주소·회사/학교·이름·병원/약·금액)이 그대로 들어갔는지.
 * 판타지 문구를 감지기로 다시 훑지 않고 "원문에서 감지된 표현이 그대로 옮겨졌는지"만 본다 —
 * "정령님"·"주사위"·"토스트" 같은 판타지 말이 이름·병원·회사로 오인돼 번역을 버리는 일을 막는다.
 */
export function leakedPrivacyKinds(rawText: string, shared: string[]): string[] {
  const haystack = shared.join('\n');
  const kinds = new Set<string>();
  for (const match of findPrivacyMatches(rawText)) {
    const needles = [match.text.trim()];
    if (match.kind === 'name') {
      const stem = nameStem(match.text);
      if (!stem) continue; // 이름이 아닌 말("오후에 팀장")은 통째로도 찾지 않는다
      needles.push(stem);
    }
    if (match.kind === 'phone') needles.push(match.text.replace(/\D/g, ''));
    if (needles.some((n) => n.length >= 2 && haystack.includes(n))) kinds.add(match.kind);
  }
  return [...kinds];
}

function errorMessage(err: unknown): string {
  if (err instanceof z.ZodError) {
    return err.issues
      .slice(0, 3)
      .map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`)
      .join('; ');
  }
  return err instanceof Error ? err.message : String(err);
}

export class OpenAiAdventureProvider implements AdventureGenerationProvider {
  readonly name = 'openai' as const;
  readonly storyOnly = true;
  private base = new MockAdventureProvider();
  private client: OpenAiResponsesClient;
  private model: string;
  private timeoutMs: number;
  private random: () => number;
  private log: (message: string) => void;
  private onTrace?: (trace: TranslationTrace) => void;

  constructor(options: OpenAiTranslatorOptions) {
    this.client = options.client;
    this.model = options.model;
    this.timeoutMs = options.timeoutMs ?? TRANSLATION_TIMEOUT_MS;
    this.random = options.random ?? Math.random;
    this.log = options.log ?? ((m) => console.log(m));
    this.onTrace = options.onTrace;
  }

  /** Responses API 요청 본문. 테스트와 평가 스크립트가 그대로 확인한다 */
  buildRequest(input: AdventureGenerationInput, seed: TranslationSeed): Record<string, unknown> {
    const noReasoning = supportsNoReasoning(this.model);
    return {
      model: this.model,
      instructions: buildTranslationInstructions(input.theme),
      input: buildTranslationInput(input, seed),
      text: {
        format: { type: 'json_schema', name: 'haru_translation', strict: true, schema: TRANSLATION_JSON_SCHEMA },
      },
      reasoning: { effort: noReasoning ? 'none' : 'low' },
      ...(noReasoning ? { temperature: TRANSLATION_TEMPERATURE } : {}),
      max_output_tokens: noReasoning ? 1_200 : 4_000,
      // 기록 원문을 OpenAI 쪽에 30일 보관하지 않게 한다 (Responses API 기본은 보관)
      store: false,
    };
  }

  async generate(input: AdventureGenerationInput): Promise<AdventureGenerationOutput> {
    const seed = pickSeed(input.theme, this.random);
    const [base, response] = await Promise.all([
      this.base.generate(input),
      this.client.create(this.buildRequest(input, seed), this.timeoutMs),
    ]);
    const story = this.parse(response, input.rawText);
    const usage = response.usage;
    const trace: TranslationTrace = {
      model: response.model,
      latencyMs: response.latencyMs,
      costMicro: response.costMicro,
      inputTokens: usage?.input_tokens ?? 0,
      cachedTokens: usage?.input_tokens_details?.cached_tokens ?? 0,
      outputTokens: usage?.output_tokens ?? 0,
      reasoningTokens: usage?.output_tokens_details?.reasoning_tokens ?? 0,
      seed,
      structure: story.structure,
      scene: story.scene,
    };
    this.onTrace?.(trace);
    this.log(
      `[openai] 번역 ${trace.model} ${trace.latencyMs}ms ${trace.inputTokens}+${trace.outputTokens}토큰` +
        ` ${trace.costMicro ?? '?'}µ$`,
    );

    return {
      ...base,
      title: story.title,
      subtitle: story.subtitle,
      narrative: story.narrative,
      titleBadge: story.titleBadge,
      shareCardText: story.shareCardText,
      heroTheme: story.heroTheme,
      // 지어낸 key가 와도 그대로 넘긴다 — outputToAdventureResult의 카탈로그 문지기가 카탈로그 아이템으로 바꾼다.
      // 비었으면 키워드 엔진의 전리품을 쓴다
      loot: story.loot.length === 0 ? base.loot : pickStoryLoot(story.loot).map((key) => {
        const found = findLootKey(key);
        const item = found ? LOOT_LIBRARY[found] : null;
        return {
          key,
          name: item?.name ?? key,
          description: item?.description ?? '',
          rarity: rarityToString(item?.rarity ?? 1),
          quantity: 1,
          flavorText: item?.flavorText ?? '',
        };
      }),
    };
  }

  private parse(response: OpenAiResponse, rawText: string): TranslationOutput {
    let story: TranslationOutput;
    try {
      story = translationOutputSchema.parse(JSON.parse(response.text));
    } catch (err) {
      throw new OpenAiCallError(
        'invalid',
        `번역 응답 검증 실패: ${err instanceof SyntaxError ? '응답이 JSON이 아님' : errorMessage(err)}`,
      );
    }
    const leaked = leakedPrivacyKinds(rawText, [
      story.title,
      story.subtitle,
      ...story.narrative,
      story.titleBadge,
      story.shareCardText,
    ]);
    if (leaked.length > 0) {
      throw new TranslationRejectedError(`공유 문구에 원문의 민감한 표현이 들어감 (${leaked.join(', ')})`);
    }
    return story;
  }
}
