import { openAiRecipients, type Recipients } from '../../ai/consent.js';
import { errorKind } from '../../ops/safeLog.js';
import { aiDeadline } from '../deadline.js';
import { costMicro, estimateCostMicro, type OpenAiUsage } from './pricing.js';

/**
 * OpenAI Responses API 호출 하나. 판타지 번역과 능력치 결정이 같은 클라이언트(같은 키)를 쓴다.
 *
 * 실패는 전부 OpenAiCallError로 던지고, 넘김(폴백)은 부르는 쪽이 한다.
 * 키가 거절되거나(401) 크레딧·한도가 끝나면(429 insufficient_quota) 같은 실패가 계속될 것이므로
 * 서버 로그에 경고를 한 번 크게 남기고, BLOCK_MS 동안은 부르지 않고 바로 실패시킨다 —
 * 그동안 모든 기록이 기존 경로(mock·키워드 엔진)로 즉시 넘어가 앱은 멈추지 않는다.
 *
 * 키는 서버 환경변수에서만 받는다. 앱 번들(EXPO_PUBLIC_*)에 넣으면 누구나 꺼내 과금을 일으킬 수 있다.
 */

export type OpenAiFailureKind =
  | 'auth' // 401·403: 키가 없거나 만료됨
  | 'quota' // 429 insufficient_quota: 크레딧 만료·월 한도 초과
  | 'rate_limit' // 429 그 밖: 잠깐 몰림
  | 'blocked' // auth·quota 뒤 BLOCK_MS 동안 부르지 않음
  | 'no_consent' // 사용자가 외부로 보내는 데 동의하지 않았거나 거뒀다 — 보내지 않음
  | 'timeout'
  | 'http' // 그 밖의 HTTP 오류 (400·5xx)
  | 'network'
  | 'refused' // 모델이 이 글에는 답하지 않겠다고 함 — AI가 안 되는 것이 아니다
  | 'invalid'; // 200인데 완료되지 않았거나 본문이 없음 (max_output_tokens 등)

export class OpenAiCallError extends Error {
  constructor(
    readonly kind: OpenAiFailureKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'OpenAiCallError';
  }
}

/** auth·quota 실패 뒤 다시 부르기까지 쉬는 시간. 크레딧을 다시 채우면 이 시간 안에 되살아난다 */
export const BLOCK_MS = 10 * 60 * 1000;

export interface OutputTokenLogprob {
  token: string;
  logprob: number;
  top_logprobs?: { token: string; logprob: number }[];
}

export interface OpenAiResponse {
  /** 응답에 실린 실제 모델 (날짜가 붙을 수 있다) */
  model: string;
  text: string;
  logprobs: OutputTokenLogprob[] | null;
  usage: OpenAiUsage | undefined;
  costMicro: number | null;
  latencyMs: number;
}

export interface OpenAiClientOptions {
  apiKey: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  log?: (message: string) => void;
  now?: () => number;
  /**
   * 응답 한 번마다 그 비용(µ$)을 알린다 — 하루 비용 상한(llm/budget.ts)이 더한다. 본문이 왔으면 쓸 수 없는
   * 응답(미완료·거절)이어도 OpenAI는 토큰값을 받으므로 센다. 시간 초과는 OpenAI 쪽에서 끝까지 만들었을 수 있어
   * 요청 크기로 어림한 값을 센다. 가격표에 없는 모델은 표에서 가장 비싼 값으로 센다 (상한을 넘지 않는 쪽으로).
   */
  onCost?: (microUsd: number) => void;
}

interface RawResponse {
  status?: string;
  model?: string;
  incomplete_details?: { reason?: string } | null;
  output?: {
    type: string;
    content?: { type: string; text?: string; refusal?: string; logprobs?: OutputTokenLogprob[] }[];
  }[];
  usage?: OpenAiUsage;
}

class TimeoutSignal extends Error {}

export class OpenAiResponsesClient {
  /** 이 주소로 보내면 받는 회사 (ai/consent.ts) */
  readonly recipients: Recipients;
  private apiKey: string;
  private baseUrl: string;
  private fetchImpl: typeof fetch;
  private log: (message: string) => void;
  private now: () => number;
  private onCost: (microUsd: number) => void;
  private blockedUntil = 0;
  private blockedBecause: 'auth' | 'quota' | null = null;
  private warned = new Set<'auth' | 'quota'>();

  constructor(options: OpenAiClientOptions) {
    this.apiKey = options.apiKey;
    this.baseUrl = (options.baseUrl ?? 'https://api.openai.com/v1').replace(/\/$/, '');
    this.recipients = openAiRecipients(this.baseUrl);
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.log = options.log ?? ((m) => console.warn(m));
    this.now = options.now ?? Date.now;
    this.onCost = options.onCost ?? (() => {});
  }

  /** POST /responses. body는 Responses API 요청 그대로다. stillAllowed는 이 글을 지금도 보내도 되는지 — 보내기 바로 앞에서 묻는다 */
  async create(body: Record<string, unknown>, timeoutMs: number, stillAllowed: () => boolean): Promise<OpenAiResponse> {
    if (!stillAllowed()) throw new OpenAiCallError('no_consent', '외부로 보내는 데 동의하지 않음');
    if (this.now() < this.blockedUntil) {
      throw new OpenAiCallError('blocked', `OpenAI 호출을 쉬는 중 (${this.blockedBecause})`);
    }
    const started = performance.now();
    const controller = new AbortController();
    let settle = () => {};
    // fetch가 signal을 무시하더라도 제한 시간에 끊는다
    const timeout = new Promise<never>((_, reject) => {
      settle = aiDeadline(timeoutMs, () => {
        controller.abort();
        reject(new TimeoutSignal());
      });
    });

    let status: number;
    let text: string;
    try {
      const res = await Promise.race([
        this.fetchImpl(`${this.baseUrl}/responses`, {
          method: 'POST',
          redirect: 'error', // 넘겨주는 주소는 동의 글에 없는 곳일 수 있다
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.apiKey}` },
          body: JSON.stringify(body),
          signal: controller.signal,
        }),
        timeout,
      ]);
      status = res.status;
      text = await Promise.race([res.text(), timeout]);
    } catch (err) {
      if (err instanceof TimeoutSignal) {
        this.onCost(estimateCostMicro(body));
        throw new OpenAiCallError('timeout', `OpenAI 응답이 ${timeoutMs}ms 안에 오지 않음`);
      }
      throw new OpenAiCallError('network', errorKind(err));
    } finally {
      settle();
    }
    const latencyMs = Math.round(performance.now() - started);

    if (status < 200 || status >= 300) throw this.httpError(status, text);

    let raw: RawResponse;
    try {
      raw = JSON.parse(text) as RawResponse;
    } catch {
      throw new OpenAiCallError('invalid', '응답이 JSON이 아님', status);
    }
    const model = raw.model ?? String(body.model);
    const cost = costMicro(model, raw.usage);
    this.onCost(cost ?? (raw.usage ? costMicro(model, raw.usage, 'priciest')! : estimateCostMicro(body)));
    if (raw.status !== 'completed') {
      throw new OpenAiCallError(
        'invalid',
        `응답 미완료 (${raw.status ?? '상태 없음'}${raw.incomplete_details?.reason ? `: ${raw.incomplete_details.reason}` : ''})`,
        status,
      );
    }
    const content = (raw.output ?? []).filter((o) => o.type === 'message').flatMap((o) => o.content ?? []);
    if (content.some((c) => c.type === 'refusal')) {
      throw new OpenAiCallError('refused', 'OpenAI가 응답을 거절함 (refusal)', status);
    }
    const parts = content.filter((c) => c.type === 'output_text' && typeof c.text === 'string');
    if (parts.length === 0) throw new OpenAiCallError('invalid', '응답에 output_text가 없음', status);

    const withLogprobs = parts.every((p) => Array.isArray(p.logprobs));
    return {
      model,
      text: parts.map((p) => p.text).join(''),
      logprobs: withLogprobs ? parts.flatMap((p) => p.logprobs ?? []) : null,
      usage: raw.usage,
      costMicro: cost,
      latencyMs,
    };
  }

  /** HTTP 오류 → 실패 종류. 본문은 요청을 되울릴 수 있어 오류 code만 꺼낸다 */
  private httpError(status: number, text: string): OpenAiCallError {
    let code = '';
    try {
      const parsed = JSON.parse(text) as { error?: { code?: string | null; type?: string } };
      code = parsed.error?.code ?? parsed.error?.type ?? '';
    } catch {
      // 본문이 JSON이 아니면 상태 코드만 쓴다
    }
    const label = `HTTP ${status}${code ? ` ${code}` : ''}`;
    if (status === 401 || status === 403) {
      this.block('auth');
      return new OpenAiCallError('auth', label, status);
    }
    if (status === 429 && code === 'insufficient_quota') {
      this.block('quota');
      return new OpenAiCallError('quota', label, status);
    }
    if (status === 429) return new OpenAiCallError('rate_limit', label, status);
    return new OpenAiCallError('http', label, status);
  }

  private block(reason: 'auth' | 'quota') {
    this.blockedUntil = this.now() + BLOCK_MS;
    this.blockedBecause = reason;
    if (this.warned.has(reason)) return;
    this.warned.add(reason);
    const why =
      reason === 'quota'
        ? 'OpenAI 크레딧이 끝났거나 월 사용 한도를 넘었습니다 (429 insufficient_quota). ' +
          'OpenAI 대시보드의 잔액과 월 한도를 확인하세요.'
        : 'OpenAI 키가 거절됐습니다 (401/403). 키가 만료됐거나 지워졌을 수 있습니다.';
    this.log(
      [
        '',
        '⚠️ ════════════════════════════════════════════════════════════',
        `⚠️ [openai] ${why}`,
        '⚠️ 앱은 계속 돕니다: 판타지 번역은 번역 묶음(맞는 게 없으면 mock)으로, 능력치는 다음 결정기로 넘깁니다.',
        `⚠️ ${BLOCK_MS / 60000}분마다 한 번 다시 시도합니다. 되살리려면 크레딧·키를 확인하거나`,
        '⚠️ LLM_PROVIDER=library, STAT_DECIDER=keyword로 바꾸고 서버를 다시 시작하세요.',
        '⚠️ 이 경고는 서버가 켜져 있는 동안 한 번만 나옵니다.',
        '⚠️ ════════════════════════════════════════════════════════════',
      ].join('\n'),
    );
  }
}
