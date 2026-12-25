import { env, isClaudeEnabled, isLocalLlmEnabled, isOpenAiTranslationEnabled } from '../env.js';
import { type Recipients, recipientsOf } from '../ai/consent.js';
import { ClaudeAdventureProvider } from './claudeProvider.js';
import { cachedLibraryLoader, LibraryAdventureProvider } from './library/provider.js';
import { LocalAdventureProvider } from './localProvider.js';
import { MockAdventureProvider } from './mockProvider.js';
import { errorKind } from '../ops/safeLog.js';
import { getOpenAiClient } from './openai/index.js';
import { OpenAiAdventureProvider } from './openai/translator.js';
import {
  AdventureGeneration,
  AdventureGenerationInput,
  AdventureGenerationOutput,
  AdventureGenerationProvider,
  generateAdventure,
  ProviderName,
} from './provider.js';

/**
 * 실패 시 다음 프로바이더(mock, 또는 번역 묶음 → mock)로 넘기는 래퍼.
 * 데모/서비스가 LLM 장애로 죽지 않도록 보장한다.
 */
export class FallbackProvider implements AdventureGenerationProvider {
  readonly name: ProviderName;
  readonly storyOnly: boolean;
  readonly recipients: Recipients;

  constructor(
    private primary: AdventureGenerationProvider,
    private fallback: AdventureGenerationProvider,
  ) {
    this.name = primary.name;
    this.storyOnly = !!primary.storyOnly && !!fallback.storyOnly;
    this.recipients = recipientsOf([primary, fallback]);
  }

  async generate(input: AdventureGenerationInput): Promise<AdventureGenerationOutput> {
    return (await this.generateWithSource(input)).output;
  }

  async generateWithSource(input: AdventureGenerationInput): Promise<AdventureGeneration> {
    try {
      return await generateAdventure(this.primary, input);
    } catch (error) {
      console.error(`[llm] ${this.primary.name} 프로바이더 실패 → ${this.fallback.name} 폴백: ${errorKind(error)}`);
      const next = await generateAdventure(this.fallback, input);
      // 묶음에 맞는 씨앗이 없는 것은 실패가 아니다 — 문장표로 넘기는 보통 길이다
      if (this.primary.name === 'library') return next;
      const kind = (error as { kind?: unknown } | undefined)?.kind;
      return { ...next, failures: [{ provider: this.primary.name, kind: typeof kind === 'string' ? kind : 'failed' }, ...(next.failures ?? [])] };
    }
  }
}

let cached: AdventureGenerationProvider | null = null;

/** 번역 묶음에서 고르고, 맞는 씨앗이 없으면 mock */
export function libraryThenMock(
  dir: string = env.TRANSLATION_LIBRARY_DIR,
  mock: AdventureGenerationProvider = new MockAdventureProvider(),
): FallbackProvider {
  return new FallbackProvider(new LibraryAdventureProvider({ libraryFor: cachedLibraryLoader(dir) }), mock);
}

/** 환경에 따른 프로바이더 선택. 기본은 mock — 과금 없는 로컬 데모가 항상 가능해야 한다. */
export function getAdventureProvider(): AdventureGenerationProvider {
  if (cached) return cached;
  const mock = new MockAdventureProvider();
  if (isOpenAiTranslationEnabled()) {
    console.log(
      `[llm] OpenAI 판타지 번역 활성화 (${env.OPENAI_TRANSLATION_MODEL} — 과금 발생, 실패 시 번역 묶음 → mock 폴백)`,
    );
    cached = new FallbackProvider(
      new OpenAiAdventureProvider({ client: getOpenAiClient()!, model: env.OPENAI_TRANSLATION_MODEL }),
      libraryThenMock(env.TRANSLATION_LIBRARY_DIR, mock),
    );
  } else if (env.LLM_PROVIDER === 'openai' || env.LLM_PROVIDER === 'library') {
    // openai인데 키가 없을 때도 여기 — 과금 없이 미리 만든 번역을 쓴다
    console.log(`[llm] 번역 묶음 프로바이더 (${env.TRANSLATION_LIBRARY_DIR} — 과금 없음, 맞는 씨앗이 없으면 mock)`);
    cached = libraryThenMock(env.TRANSLATION_LIBRARY_DIR, mock);
  } else if (isClaudeEnabled()) {
    console.log('[llm] Claude 프로바이더 — 동의 글과 처리방침에 넣기 전에는 부르지 않고 서버 안에서 만든다 (docs/PRIVACY_AND_SAFETY.md 10.2)');
    cached = new FallbackProvider(new ClaudeAdventureProvider(env.ANTHROPIC_API_KEY!), mock);
  } else if (isLocalLlmEnabled()) {
    console.log(
      `[llm] 로컬 LLM 프로바이더 활성화 (${env.LOCAL_LLM_BASE_URL} — 과금 없음, 실패 시 mock 폴백)`,
    );
    cached = new FallbackProvider(
      new LocalAdventureProvider({
        baseUrl: env.LOCAL_LLM_BASE_URL,
        model: env.LOCAL_LLM_MODEL || undefined,
        timeoutMs: env.LOCAL_LLM_TIMEOUT_MS,
      }),
      mock,
    );
  } else {
    cached = mock;
  }
  return cached;
}

/**
 * OpenAI 하루 상한(llm/budget.ts)에 걸린 기록의 프로바이더 — OpenAI를 부르지 않는 길.
 * OpenAI 번역이 켜져 있으면 그것이 넘길 때와 같은 번역 묶음 → mock, 아니면 지금 프로바이더 그대로다.
 */
export function getBudgetCappedProvider(): AdventureGenerationProvider {
  return isOpenAiTranslationEnabled() ? libraryThenMock(env.TRANSLATION_LIBRARY_DIR) : getAdventureProvider();
}

/** 테스트에서 프로바이더를 주입/초기화할 때 사용 */
export function resetProviderCache() {
  cached = null;
}
