import { env } from '../../env.js';
import { OpenAiResponsesClient } from './client.js';

/**
 * 서버에 하나뿐인 OpenAI 클라이언트. 판타지 번역과 능력치 결정이 같은 키를 쓰므로 같은 클라이언트를 써서,
 * 크레딧이 끝났을 때 경고가 한 번만 나오고 쉬는 시간(BLOCK_MS)도 함께 지키게 한다.
 * OPENAI_API_KEY가 없으면 null — 그때는 아무것도 OpenAI로 가지 않는다 (과금 없음).
 */
let cached: OpenAiResponsesClient | null | undefined;
let costListener: ((microUsd: number) => void) | null = null;

export function getOpenAiClient(): OpenAiResponsesClient | null {
  if (cached === undefined) {
    cached = env.OPENAI_API_KEY
      ? new OpenAiResponsesClient({
          apiKey: env.OPENAI_API_KEY,
          baseUrl: env.OPENAI_BASE_URL,
          onCost: (micro) => costListener?.(micro),
        })
      : null;
  }
  return cached;
}

/** 응답마다 비용(µ$)을 받을 곳 — 서버 시작 때 하루 비용 상한(OpenAiBudget.spend)을 건다 */
export function setOpenAiCostListener(listener: ((microUsd: number) => void) | null): void {
  costListener = listener;
}

export { BLOCK_MS, OpenAiCallError, OpenAiResponsesClient } from './client.js';
export { OpenAiStatDecider } from './statDecider.js';
export { OpenAiAdventureProvider } from './translator.js';
