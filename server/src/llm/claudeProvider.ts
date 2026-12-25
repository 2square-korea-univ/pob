import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';

import { NoConsentError } from '../ai/consent.js';
import { env } from '../env.js';
import {
  ADVENTURE_COMMON_PROMPT,
  buildAdventureThemeBlock,
  buildUserPrompt,
} from './prompts/adventureGenerationPrompt.js';
import {
  AdventureGenerationInput,
  AdventureGenerationOutput,
  AdventureGenerationProvider,
  adventureGenerationOutputSchema,
} from './provider.js';

/**
 * ClaudeAdventureProvider — 서버 전용 실 LLM 프로바이더.
 *
 * 안전 규칙:
 * - 기본 비활성. LLM_PROVIDER=claude + ANTHROPIC_API_KEY가 있을 때만 인스턴스화된다.
 * - API 키는 서버 환경변수에서만 읽는다. 클라이언트로 절대 전달하지 않는다.
 * - 구조화 출력(output_config.format + zod)으로 응답을 강제하고, 저장 전에 스키마 검증한다.
 * - 실패 시 상위(createProvider의 FallbackProvider)에서 mock으로 폴백한다.
 */
export class ClaudeAdventureProvider implements AdventureGenerationProvider {
  readonly name = 'claude' as const;
  /** 동의 글(shared aiConsent.ts)에도 처리방침에도 없다. 쓰려면 둘에 먼저 넣고 회사 이름으로 바꾼다 */
  readonly recipients = 'undisclosed' as const;
  private client: Anthropic;

  constructor(apiKey: string) {
    this.client = new Anthropic({ apiKey });
  }

  async generate(input: AdventureGenerationInput): Promise<AdventureGenerationOutput> {
    if (!input.stillOverseas()) throw new NoConsentError();
    const response = await this.client.messages.parse(
      {
        model: env.ANTHROPIC_MODEL,
        max_tokens: 4096,
        thinking: { type: 'adaptive' },
        // 공통 규칙과 테마 블록 둘 다 고정 — 공통 규칙은 테마끼리, 테마 블록까지는 같은 테마끼리 캐시를 같이 쓴다
        system: [
          { type: 'text', text: ADVENTURE_COMMON_PROMPT, cache_control: { type: 'ephemeral' } },
          { type: 'text', text: buildAdventureThemeBlock(input.theme), cache_control: { type: 'ephemeral' } },
        ],
        messages: [{ role: 'user', content: buildUserPrompt(input) }],
        output_config: {
          format: zodOutputFormat(adventureGenerationOutputSchema),
        },
      },
      // 스스로 다시 보내지 않는다 — 그 사이 동의를 거두거나 만 14세 미만을 골랐을 수 있다. 실패하면 mock으로 폴백한다
      { maxRetries: 0 },
    );

    if (response.stop_reason === 'refusal') {
      throw new Error('Claude가 요청을 거절했습니다 (stop_reason: refusal)');
    }
    if (!response.parsed_output) {
      throw new Error('Claude 구조화 출력 파싱 실패');
    }
    // parse()가 이미 스키마 검증을 하지만, 저장 직전 한 번 더 명시적으로 검증한다.
    return adventureGenerationOutputSchema.parse(response.parsed_output);
  }
}
