import { env, isClaudeEnabled, isLocalLlmEnabled } from '../env.js';
import { ClaudeAdventureProvider } from './claudeProvider.js';
import { LocalAdventureProvider } from './localProvider.js';
import { MockAdventureProvider } from './mockProvider.js';
import {
  AdventureGenerationInput,
  AdventureGenerationOutput,
  AdventureGenerationProvider,
  ProviderName,
} from './provider.js';

/**
 * 실패 시 mock으로 폴백하는 래퍼.
 * 데모/서비스가 LLM 장애로 죽지 않도록 보장한다.
 */
class FallbackProvider implements AdventureGenerationProvider {
  readonly name: ProviderName;

  constructor(
    private primary: AdventureGenerationProvider,
    private fallback: AdventureGenerationProvider,
  ) {
    this.name = primary.name;
  }

  async generate(input: AdventureGenerationInput): Promise<AdventureGenerationOutput> {
    try {
      return await this.primary.generate(input);
    } catch (error) {
      // 에러 객체 전체를 남기지 않는다 — 요청 메타/헤더가 섞일 수 있어 메시지만 기록
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[llm] ${this.primary.name} 프로바이더 실패 → mock 폴백: ${message}`);
      return this.fallback.generate(input);
    }
  }
}

let cached: AdventureGenerationProvider | null = null;

/** 환경에 따른 프로바이더 선택. 기본은 mock — 과금 없는 로컬 데모가 항상 가능해야 한다. */
export function getAdventureProvider(): AdventureGenerationProvider {
  if (cached) return cached;
  const mock = new MockAdventureProvider();
  if (isClaudeEnabled()) {
    console.log('[llm] Claude 프로바이더 활성화 (실 API 호출 — 과금 발생, 실패 시 mock 폴백)');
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

/** 테스트에서 프로바이더를 주입/초기화할 때 사용 */
export function resetProviderCache() {
  cached = null;
}
