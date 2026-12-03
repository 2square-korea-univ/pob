import { env } from '../../env.js';
import { OpenAiResponsesClient } from './client.js';

/**
 * 서버에 하나뿐인 OpenAI 클라이언트. 판타지 번역과 능력치 결정이 같은 키를 쓰므로 같은 클라이언트를 써서,
 * 크레딧이 끝났을 때 경고가 한 번만 나오고 쉬는 시간(BLOCK_MS)도 함께 지키게 한다.
 * OPENAI_API_KEY가 없으면 null — 그때는 아무것도 OpenAI로 가지 않는다 (과금 없음).
 */
let cached: OpenAiResponsesClient | null | undefined;

export function getOpenAiClient(): OpenAiResponsesClient | null {
  if (cached === undefined) {
    cached = env.OPENAI_API_KEY
      ? new OpenAiResponsesClient({ apiKey: env.OPENAI_API_KEY, baseUrl: env.OPENAI_BASE_URL })
      : null;
  }
  return cached;
}

export { BLOCK_MS, OpenAiCallError, OpenAiResponsesClient } from './client.js';
export { OpenAiStatDecider } from './statDecider.js';
export { OpenAiAdventureProvider } from './translator.js';
