/**
 * 쓸 수 있는 OpenAI 모델의 표준(standard) 가격(100만 토큰당 달러)과 추론 설정.
 * 가격은 2026-12-04 OpenAI 가격 페이지에서 옮겼다. 결정 기록과 로그의 비용(µ$)을 계산하는 데만 쓰며,
 * 실제 청구는 OpenAI 대시보드가 기준이다. 표에 없는 모델은 비용을 null로 둔다 (모델을 바꾸면 한 줄 더할 것).
 */
export interface ModelPrice {
  input: number;
  cachedInput: number;
  /** 30분 프롬프트 캐시에 쓸 때 */
  cacheWrite: number;
  output: number;
  /**
   * reasoning.effort 'none'을 받는지. 받는 모델만 temperature·logprobs를 쓸 수 있다.
   * 못 받는 모델(sol·astra 일부)은 'low'로 부르고 temperature를 보내지 않는다 (보내면 400).
   */
  noReasoning: boolean;
}

export const OPENAI_PRICES: Record<string, ModelPrice> = {
  'gpt-6.2-astra': { input: 8, cachedInput: 0.4, cacheWrite: 10, output: 40, noReasoning: false },
  'gpt-6.2-sol': { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10, noReasoning: false },
  'gpt-6.1-sol': { input: 2, cachedInput: 0.1, cacheWrite: 2.5, output: 10, noReasoning: false },
  'gpt-6-sol': { input: 2, cachedInput: 0.2, cacheWrite: 2.5, output: 10, noReasoning: true },
  'gpt-6.1-terra': { input: 1, cachedInput: 0.05, cacheWrite: 1.25, output: 5, noReasoning: true },
  'gpt-6-luna': { input: 0.1, cachedInput: 0.01, cacheWrite: 0.125, output: 0.5, noReasoning: true },
};

/** 표에 없는 모델은 추론 없이 부를 수 있다고 보지 않는다 — 'low'가 더 많은 모델에서 통한다 */
export function supportsNoReasoning(model: string): boolean {
  return priceFor(model)?.noReasoning ?? false;
}

export interface OpenAiUsage {
  input_tokens: number;
  output_tokens: number;
  input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number };
  output_tokens_details?: { reasoning_tokens?: number };
}

/** 응답의 model은 날짜가 붙을 수 있다 (gpt-6-luna-2026-...). 가장 긴 접두어로 찾는다 */
export function priceFor(model: string): ModelPrice | null {
  const key = Object.keys(OPENAI_PRICES)
    .filter((k) => model === k || model.startsWith(`${k}-`))
    .sort((a, b) => b.length - a.length)[0];
  return key ? OPENAI_PRICES[key] : null;
}

/** 표에서 토큰값이 가장 비싼 모델의 가격 — 표에 없는 모델의 비용을 상한 쪽으로 셀 때 쓴다 */
function priciest(): ModelPrice {
  return Object.values(OPENAI_PRICES).reduce((a, b) => (b.output > a.output ? b : a));
}

/**
 * usage → 비용(µ$, 마이크로달러). 가격표에 없는 모델이면 null.
 * fallback 'priciest'면 표에 없는 모델도 표에서 가장 비싼 가격으로 센다 (하루 비용 상한용).
 */
export function costMicro(model: string, usage: OpenAiUsage, fallback: 'priciest'): number;
export function costMicro(model: string, usage: OpenAiUsage | undefined): number | null;
export function costMicro(model: string, usage: OpenAiUsage | undefined, fallback?: 'priciest'): number | null {
  const price = priceFor(model) ?? (fallback === 'priciest' ? priciest() : null);
  if (!price || !usage) return null;
  const cached = usage.input_tokens_details?.cached_tokens ?? 0;
  const written = usage.input_tokens_details?.cache_write_tokens ?? 0;
  const plain = Math.max(0, usage.input_tokens - cached - written);
  const dollarsPerMillion =
    plain * price.input + cached * price.cachedInput + written * price.cacheWrite + usage.output_tokens * price.output;
  // 100만 토큰당 $ × 토큰 = µ$
  return Math.round(dollarsPerMillion);
}

/**
 * 응답을 받지 못한 호출(시간 초과)의 비용 어림 (µ$). OpenAI 쪽에서 끝까지 만들었다고 보고,
 * 입력은 요청 본문 글자 수의 절반을 토큰으로, 출력은 max_output_tokens를 다 쓴 것으로 센다 — 넘치게 센다.
 */
export function estimateCostMicro(body: Record<string, unknown>): number {
  const model = String(body.model ?? '');
  const maxOutput = typeof body.max_output_tokens === 'number' ? body.max_output_tokens : 4_000;
  const inputTokens = Math.ceil(JSON.stringify(body).length / 2);
  return costMicro(model, { input_tokens: inputTokens, output_tokens: maxOutput }, 'priciest');
}
