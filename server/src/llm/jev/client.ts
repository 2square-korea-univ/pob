import { createHash } from 'node:crypto';

import type { AiRecipient } from '../../../../packages/shared/src/index.js';
import type { JevRequestBody } from './questions.js';

/**
 * Jev 호출 경로 두 가지. 요청·응답 본문 모양은 같고 주소와 인증만 다르다.
 * - treg: Treg 경유(도구 openrouter.ai-judge.decide). 2026-12-03 실험이 이 경로로 검증됐다.
 * - openrouter: OpenRouter Decisions API 직접 호출. Treg 수수료가 없어 더 싸다.
 *
 * 토큰·키는 서버 환경변수에서만 받는다. 앱 번들(EXPO_PUBLIC_*)에 넣으면 누구나 꺼내 과금을 일으킬 수 있다.
 */

export type JevRoute = 'treg' | 'openrouter';

export interface JevHttpResult {
  status: number;
  text: string;
  /** 실제 청구액(µ$)을 응답 헤더로 알려 주는 경로만 채운다. 없으면 응답 본문의 usage.cost를 쓴다 */
  costMicro: number | null;
}

export interface JevClient {
  readonly route: JevRoute;
  readonly recipients: readonly AiRecipient[];
  /** 네트워크 오류는 던진다. HTTP 오류 상태는 던지지 않고 그대로 돌려준다 */
  call(body: JevRequestBody, signal: AbortSignal): Promise<JevHttpResult>;
}

export const TREG_DECIDE_URL = 'https://treg.to/call/openrouter.ai-judge.decide';
export const OPENROUTER_DECISIONS_URL = 'https://openrouter.ai/api/alpha/decisions';

/** 카탈로그 가격 $0.0005/호출(예약 상한). 실제 정산은 약 $0.00007이다. 이보다 비싼 예약은 Treg가 거절한다 */
const TREG_MAX_COST_USD = '0.001';

export class TregJevClient implements JevClient {
  readonly route = 'treg' as const;
  readonly recipients = ['treg', 'openrouter', 'typesafe'] as const;

  constructor(
    private token: string,
    private fetchImpl: typeof fetch = fetch,
  ) {}

  async call(body: JevRequestBody, signal: AbortSignal): Promise<JevHttpResult> {
    const json = JSON.stringify(body);
    const res = await this.fetchImpl(TREG_DECIDE_URL, {
      method: 'POST',
      redirect: 'error', // 넘겨주는 주소는 동의 글에 없는 곳일 수 있다
      headers: {
        'Content-Type': 'application/json',
        'X-Treg-Token': this.token,
        // 같은 본문(같은 기록·태그)은 같은 키 → 재시도해도 Treg가 저장된 답을 돌려주고 다시 과금하지 않는다
        'Idempotency-Key': `haru-jev-${createHash('sha256').update(json).digest('hex').slice(0, 32)}`,
        'X-Treg-Route-Max-Cost': TREG_MAX_COST_USD,
      },
      body: json,
      signal,
    });
    const text = await res.text();
    const costHeader = res.headers.get('x-treg-cost-micro');
    const costMicro = costHeader !== null && Number.isFinite(Number(costHeader)) ? Number(costHeader) : null;
    return { status: res.status, text, costMicro };
  }
}

export class OpenRouterJevClient implements JevClient {
  readonly route = 'openrouter' as const;
  readonly recipients = ['openrouter', 'typesafe'] as const;

  constructor(
    private apiKey: string,
    private fetchImpl: typeof fetch = fetch,
  ) {}

  async call(body: JevRequestBody, signal: AbortSignal): Promise<JevHttpResult> {
    const res = await this.fetchImpl(OPENROUTER_DECISIONS_URL, {
      method: 'POST',
      redirect: 'error', // 넘겨주는 주소는 동의 글에 없는 곳일 수 있다
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(body),
      signal,
    });
    return { status: res.status, text: await res.text(), costMicro: null };
  }
}
