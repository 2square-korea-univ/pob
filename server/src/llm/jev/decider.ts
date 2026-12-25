import { z } from 'zod';

import { ENTRY_KINDS, type EntryKind, type StatKey } from '../../../../packages/shared/src/index.js';
import { errorKind } from '../../ops/safeLog.js';
import { aiDeadline } from '../deadline.js';
import type { OpenAiFailureKind } from '../openai/client.js';
import type { AdventureGenerationInput, AdventureGenerationOutput } from '../provider.js';
import type { JevClient, JevRoute } from './client.js';
import { buildJevRequest, JEV_KIND_KEY, JEV_PLAN_KEY, JEV_QUESTIONS_VERSION, JEV_STAT_KEYS, PLAN_NONE } from './questions.js';

/**
 * 능력치 결정기 — 기록 한 건의 능력치 증감을 정한다.
 *
 * 제목·서사·칭호·전리품은 기존 프로바이더(claude / local / mock)가 쓰고, 능력치만 여기서 정한다.
 * decide()는 절대 던지지 않는다. Jev로 못 정하면 statDeltas: null과 넘김 이유를 돌려주고,
 * 호출하는 쪽은 프로바이더가 쓴 statDeltas를 쓴다 (mock이면 키워드 엔진 값).
 */

type OutputStatDelta = AdventureGenerationOutput['statDeltas'][number];

/**
 * 2026-12-03 실험 7절의 규칙. 실제 기록이 쌓이면 저장된 점수·확신도로 다시 정할 값이라
 * 결정 기록마다 함께 남긴다.
 * - applyMin: 이 점수 이상인 능력치만 올린다 (반올림하면 2단계 이상)
 * - fillMin: 올린 능력치가 minStats개보다 적으면 이 점수 이상에서 큰 순서로 채운다
 * - minConfidence: 올릴 능력치(applyMin 이상) 중 확신도가 이 값 미만인 것이 하나라도 있으면 넘긴다
 */
export const JEV_RULE = {
  applyMin: 1.5,
  fillMin: 0.5,
  minConfidence: 0.4,
  minStats: 2,
  maxStats: 5,
} as const;

export const JEV_TIMEOUT_MS = 10_000;

export type StatFallbackReason =
  | 'disabled'
  | 'call_failed'
  | 'timeout'
  | 'invalid_response'
  | 'low_confidence'
  | 'no_stats'
  /** OpenAI 하루 상한(사람당 건수·서비스 전체 비용)에 걸려 부르지 않음 — llm/budget.ts */
  | 'budget'
  /**
   * 한 일이 없는 기록 (기록 종류 plan·reluctant·thought) — 결정기의 능력치를 쓰지 않고 키워드 엔진 값을 쓴다
   * (docs/GAME_SYSTEM.md 23절). 결정기가 정한 기록은 그 기록이 previous에 남는다
   */
  | 'undone';

/** 선택 질문의 답 — 고른 보기, 그 확신(Jev 답의 confidence, OpenAI는 고른 보기의 확률), 보기마다의 확률(없으면 고른 보기만 1) */
export interface ChoiceAnswer<K extends string = string> {
  value: K;
  confidence: number;
  probabilities: Record<K, number>;
}

/** 결정기가 답한 기록 종류 (같은 요청의 선택 질문). 확신이 낮으면 원문 규칙으로 간다 — game/entryKind.ts */
export type EntryKindAnswer = ChoiceAnswer<EntryKind>;

/** 결정기가 답한 "끝낸 계획" — 보기 키("1"…) 또는 none. 확신이 낮으면 잇지 않는다 — game/planLink.ts */
export type PlanAnswer = ChoiceAnswer;

export interface JevStatScore {
  /** 단계 0~5의 기대값 (단계별 확률을 곱해 더한 값) */
  score: number;
  /** "몇 단계인지"에 대한 확신. 올릴지 말지에 대한 확신이 아니다 */
  confidence: number;
  /** 단계 0~5의 확률 */
  probabilities: number[];
}

/**
 * adventures.stat_decision_json에 저장하는 결정 기록. Jev와 OpenAI 결정기(llm/openai/statDecider.ts)가 함께 쓴다.
 * 앞 결정기가 넘겨 다음 결정기로 갔으면 앞의 기록이 previous에 남는다 (StatDeciderChain).
 */
export interface StatDecisionRecord {
  decidedBy: 'jev' | 'openai' | 'fallback';
  fallbackReason?: StatFallbackReason;
  route?: JevRoute | 'openai';
  /** 응답이 검증되면 응답의 실제 모델(예: typesafe/jev-1.14-20261014), 아니면 요청한 모델 */
  model?: string;
  questions?: string;
  rule?: typeof JEV_RULE;
  latencyMs?: number;
  costMicro?: number | null;
  scores?: Record<StatKey, JevStatScore>;
  /** low_confidence일 때 문턱에 걸린 능력치 */
  lowConfidence?: StatKey[];
  /** 호출이 실패했으면 그 종류 (llm/openai/client.ts OpenAiFailureKind와 같은 말). 답을 받고 넘긴 것(낮은 확신)에는 없다 */
  failureKind?: OpenAiFailureKind;
  /** 짧은 원인. 응답 본문은 기록 원문을 되울릴 수 있어 넣지 않는다 */
  error?: string;
  /** OpenAI: 점수를 단계 숫자 토큰의 logprobs로 셌는지, 모델이 스스로 말한 단계·확신도로 셌는지 */
  scoring?: 'logprobs' | 'self_report' | 'mixed';
  /** OpenAI: 토큰 수 */
  tokens?: { input: number; cached: number; output: number };
  /** 이 결정기 앞에서 넘긴 결정기들의 기록 (먼저 시도한 것이 앞) */
  previous?: StatDecisionRecord[];
  /** 이 결정기가 답한 기록 종류 (못 받았으면 없다) */
  kind?: EntryKindAnswer;
  /** 이 결정기가 답한 끝낸 계획 (묻지 않았거나 못 받았으면 없다) */
  plan?: PlanAnswer;
  /** 기록이 끝낸 계획(결정기·원문 규칙·계획 묻기)과 보너스, 또는 할 일 기록이 넣은 계획(made) — 맨 바깥 기록에만 (game/planLink.ts) */
  planLink?: { planId: string | null; by: 'decider' | 'rules' | 'plan_check' | 'made'; bonusXp: number; noBonus?: string };
  /** 기록에 쓴 종류와 그 출처 — 결정기 답(decider)·원문 규칙(rules)·계획 묻기로 남긴 기록(plan_check). 맨 바깥 기록에만 */
  entryKind?: { value: EntryKind; by: 'decider' | 'rules' | 'plan_check' };
}

export interface StatDecision {
  /** null이면 프로바이더의 statDeltas를 쓴다 */
  statDeltas: OutputStatDelta[] | null;
  record: StatDecisionRecord;
  /** 기록 종류 답. 능력치를 넘겨도(낮은 확신) 종류 답은 따로 쓸 수 있다. 못 받았으면 null */
  kind: EntryKindAnswer | null;
  /** 끝낸 계획 답 (열린 계획을 보기로 물었을 때만). 못 받았으면 null·없음 */
  plan?: PlanAnswer | null;
}

export interface StatDecider {
  decide(input: AdventureGenerationInput): Promise<StatDecision>;
}

/** 능력치를 정하지 않는 결정기 (STAT_DECIDER=keyword, 키 없음, 테스트 기본값) */
export class DisabledStatDecider implements StatDecider {
  async decide(): Promise<StatDecision> {
    return { statDeltas: null, record: { decidedBy: 'fallback', fallbackReason: 'disabled' }, kind: null };
  }
}

// ── 응답 검증 ─────────────────────────────────────────────────

const scoreAnswerSchema = z.object({
  type: z.literal('score'),
  score: z.number().min(0).max(5),
  confidence: z.number().min(0).max(1),
  probabilities: z.record(z.string(), z.number()).optional(),
});

const choiceAnswerSchema = z.object({
  type: z.literal('choice'),
  choice: z.string(),
  confidence: z.number().min(0).max(1).optional(),
  probabilities: z.record(z.string(), z.number()).optional(),
});

const jevResponseSchema = z.object({
  model: z.string().startsWith('typesafe/jev-'),
  answers: z.object({
    ...(Object.fromEntries(JEV_STAT_KEYS.map((k) => [k, scoreAnswerSchema])) as Record<
      StatKey,
      typeof scoreAnswerSchema
    >),
    // 거절({type: 'refusal'})·빠짐·모르는 보기는 "답 없음" — 능력치는 그대로 쓴다
    [JEV_KIND_KEY]: z.unknown().optional(),
    [JEV_PLAN_KEY]: z.unknown().optional(),
  }),
  usage: z.object({ cost: z.number().optional() }).optional(),
});

export interface ParsedJevResponse {
  model: string;
  scores: Record<StatKey, JevStatScore>;
  kind: EntryKindAnswer | null;
  plan: PlanAnswer | null;
  costUsd: number | null;
}

/** 선택 답 → 보기 중 하나. 모르는 보기·거절·확신 없음은 null */
export function parseChoiceAnswer<K extends string>(raw: unknown, options: readonly K[]): ChoiceAnswer<K> | null {
  const parsed = choiceAnswerSchema.safeParse(raw);
  if (!parsed.success || !(options as readonly string[]).includes(parsed.data.choice)) return null;
  const { confidence, probabilities } = parsed.data;
  const choice = parsed.data.choice as K;
  const p = Object.fromEntries(
    options.map((k) => [k, probabilities ? round3(probabilities[k] ?? 0) : k === choice ? 1 : 0]),
  ) as Record<K, number>;
  const value = confidence ?? probabilities?.[choice];
  if (value === undefined) return null;
  return { value: choice, confidence: round3(value), probabilities: p };
}

/** 선택 답 → 종류 답. 모르는 보기·확신 없음은 null (원문 규칙으로 간다) */
export function parseKindAnswer(raw: unknown): EntryKindAnswer | null {
  return parseChoiceAnswer(raw, ENTRY_KINDS);
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * 응답 검증: model이 typesafe/jev-로 시작, 능력치 8문항 모두 score 답, 점수 0~5. 실패하면 ZodError를 던진다.
 * planOptions는 계획 질문의 보기 키 (none 포함) — 묻지 않았으면 비운다
 */
export function parseJevResponse(raw: unknown, planOptions: readonly string[] = []): ParsedJevResponse {
  const parsed = jevResponseSchema.parse(raw);
  const scores = Object.fromEntries(
    JEV_STAT_KEYS.map((k) => {
      const a = parsed.answers[k];
      const probabilities = [0, 1, 2, 3, 4, 5].map((stage) => a.probabilities?.[String(stage)] ?? 0);
      return [k, { score: a.score, confidence: a.confidence, probabilities }];
    }),
  ) as Record<StatKey, JevStatScore>;
  return {
    model: parsed.model,
    scores,
    kind: parseKindAnswer(parsed.answers[JEV_KIND_KEY]),
    plan: planOptions.length ? parseChoiceAnswer(parsed.answers[JEV_PLAN_KEY], planOptions) : null,
    costUsd: parsed.usage?.cost ?? null,
  };
}

/** 계획 질문의 보기 키 (none + 열린 계획) — 열린 계획이 없으면 묻지 않으므로 빈 배열 */
export function planOptionsOf(input: Pick<AdventureGenerationInput, 'openPlans'>): string[] {
  return input.openPlans?.length ? [PLAN_NONE, ...input.openPlans.map((p) => p.key)] : [];
}

// ── 점수 → statDeltas ────────────────────────────────────────

/** 올릴 능력치(applyMin 이상) 중 확신도가 minConfidence 미만인 것 */
export function lowConfidenceStats(scores: Record<StatKey, JevStatScore>): StatKey[] {
  return JEV_STAT_KEYS.filter(
    (k) => scores[k].score >= JEV_RULE.applyMin && scores[k].confidence < JEV_RULE.minConfidence,
  );
}

const TONE: Partial<Record<StatKey, OutputStatDelta['tone']>> = {
  fatigue: 'fatigue', // 애쓴 흔적이지 실패가 아니다
  recovery: 'neutral', // 키워드 엔진과 같은 잔잔한 회복 톤
};

/**
 * 점수 1.5 이상을 반올림한 단계(1~5)만큼 올리고 최대 5개. 2개가 안 되면 0.5 이상에서 큰 순서로 채운다.
 * 결과는 능력치 표준 순서(피로도가 마지막)로 둔다. 실험 analyze.ts의 jevToAppDeltas와 같은 규칙이다.
 */
export function scoresToStatDeltas(scores: Record<StatKey, JevStatScore>): OutputStatDelta[] {
  // 안정 정렬: 점수가 같으면 표준 순서가 앞선 능력치가 먼저
  const byScore = [...JEV_STAT_KEYS].sort((a, b) => scores[b].score - scores[a].score);
  const picked = byScore.filter((k) => scores[k].score >= JEV_RULE.applyMin).slice(0, JEV_RULE.maxStats);
  for (const k of byScore) {
    if (picked.length >= JEV_RULE.minStats) break;
    if (!picked.includes(k) && scores[k].score >= JEV_RULE.fillMin) picked.push(k);
  }
  return JEV_STAT_KEYS.filter((k) => picked.includes(k)).map((k) => ({
    key: k,
    delta: Math.min(5, Math.max(1, Math.round(scores[k].score))),
    tone: TONE[k] ?? 'positive',
  }));
}

// ── 결정기 ───────────────────────────────────────────────────

class JevTimeoutError extends Error {
  constructor(ms: number) {
    super(`Jev 응답이 ${ms}ms 안에 오지 않음`);
  }
}

/** fetch가 signal을 무시하더라도 제한 시간에 끊는다 */
async function withTimeout<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let settle = () => {};
  const timeout = new Promise<never>((_, reject) => {
    settle = aiDeadline(ms, () => {
      const err = new JevTimeoutError(ms);
      controller.abort(err);
      reject(err);
    });
  });
  try {
    return await Promise.race([run(controller.signal), timeout]);
  } finally {
    settle();
  }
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

/** 402는 Treg 잔액이 끝난 것이다 */
function httpFailureKind(status: number): OpenAiFailureKind {
  if (status === 401 || status === 403) return 'auth';
  if (status === 402) return 'quota';
  return status === 429 ? 'rate_limit' : 'http';
}

export interface JevStatDeciderOptions {
  client: JevClient;
  model: string;
  timeoutMs?: number;
  /** 넘김 로그. 테스트에서 조용히 하려고 주입한다 */
  log?: (message: string) => void;
}

export class JevStatDecider implements StatDecider {
  private client: JevClient;
  private model: string;
  private timeoutMs: number;
  private log: (message: string) => void;

  constructor(options: JevStatDeciderOptions) {
    this.client = options.client;
    this.model = options.model;
    this.timeoutMs = options.timeoutMs ?? JEV_TIMEOUT_MS;
    this.log = options.log ?? ((m) => console.warn(m));
  }

  async decide(input: AdventureGenerationInput): Promise<StatDecision> {
    const base: StatDecisionRecord = {
      decidedBy: 'fallback',
      route: this.client.route,
      model: this.model,
      questions: JEV_QUESTIONS_VERSION,
      rule: JEV_RULE,
    };
    const body = buildJevRequest(input, this.model);
    const started = performance.now();
    const elapsed = () => Math.round(performance.now() - started);

    let http;
    try {
      http = await withTimeout(this.timeoutMs, (signal) => this.client.call(body, signal));
    } catch (err) {
      const reason = err instanceof JevTimeoutError ? 'timeout' : 'call_failed';
      return this.fallback(reason, {
        ...base,
        latencyMs: elapsed(),
        failureKind: reason === 'timeout' ? 'timeout' : 'network',
        error: errorKind(err),
      });
    }
    const latencyMs = elapsed();
    if (http.status < 200 || http.status >= 300) {
      return this.fallback('call_failed', {
        ...base,
        latencyMs,
        costMicro: http.costMicro,
        failureKind: httpFailureKind(http.status),
        error: `HTTP ${http.status}`,
      });
    }

    let parsed: ParsedJevResponse;
    try {
      parsed = parseJevResponse(JSON.parse(http.text), planOptionsOf(input));
    } catch (err) {
      return this.fallback('invalid_response', {
        ...base,
        latencyMs,
        costMicro: http.costMicro,
        failureKind: 'invalid',
        error: err instanceof SyntaxError ? '응답이 JSON이 아님' : errorMessage(err),
      });
    }

    const { kind, plan } = parsed;
    const record: StatDecisionRecord = {
      ...base,
      model: parsed.model,
      latencyMs,
      costMicro: http.costMicro ?? (parsed.costUsd !== null ? Math.round(parsed.costUsd * 1e6) : null),
      scores: parsed.scores,
      ...(kind ? { kind } : {}),
      ...(plan ? { plan } : {}),
    };
    const low = lowConfidenceStats(parsed.scores);
    if (low.length > 0) {
      return this.fallback('low_confidence', { ...record, lowConfidence: low }, kind, plan);
    }
    const statDeltas = scoresToStatDeltas(parsed.scores);
    if (statDeltas.length === 0) {
      // 모든 능력치가 0.5 미만. "기록한 것 자체를 보상한다" 원칙상 빈 결과는 두지 않는다
      return this.fallback('no_stats', record, kind, plan);
    }
    return { statDeltas, record: { ...record, decidedBy: 'jev' }, kind, plan };
  }

  private fallback(
    reason: StatFallbackReason,
    record: StatDecisionRecord,
    kind: EntryKindAnswer | null = null,
    plan: PlanAnswer | null = null,
  ): StatDecision {
    this.log(
      `[jev] 능력치 결정 넘김 → 프로바이더 statDeltas: ${reason}${record.failureKind ? ` (${record.failureKind})` : ''}`,
    );
    return { statDeltas: null, record: { ...record, decidedBy: 'fallback', fallbackReason: reason }, kind, plan };
  }
}
