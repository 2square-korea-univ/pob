import { env } from '../env.js';
import { type Recipients, recipientsOf } from '../ai/consent.js';
import {
  DisabledStatDecider,
  type EntryKindAnswer,
  type StatDecider,
  type StatDecision,
  type StatDecisionRecord,
} from './jev/decider.js';
import { createStatDecider, type StatDeciderConfig } from './jev/index.js';
import type { OpenAiResponsesClient } from './openai/client.js';
import { getOpenAiClient } from './openai/index.js';
import { OpenAiStatDecider } from './openai/statDecider.js';
import { BudgetCappedStatDecider } from './budget.js';
import type { AdventureGenerationInput } from './provider.js';

/**
 * 능력치 결정 경로 (STAT_DECIDER).
 *
 *   openai  — OpenAI가 정한다. 넘기면 Jev(켜져 있을 때) → 프로바이더 statDeltas(mock이면 키워드 엔진) 순으로 넘어간다.
 *   jev     — Jev가 정한다 (JEV_PROVIDER=treg|openrouter와 그 키가 있어야 켜진다). 넘기면 OpenAI(키가 있을 때) →
 *             프로바이더 statDeltas 순. 운영은 2026-12-10부터 이것이다 (오너 결정: Jev로 전환).
 *   keyword — 결정기를 쓰지 않고 프로바이더 statDeltas를 쓴다.
 *
 * 비워 두면 OPENAI_API_KEY가 있을 때 openai, 없으면 keyword. JEV_PROVIDER 기본은 off.
 *
 * OpenAI 하루 상한(llm/budget.ts)에 걸린 기록은 withoutOpenAi를 쓴다 — OpenAI만 빼고 Jev는 그대로 묻는다.
 */
export type StatDeciderSetting = 'openai' | 'jev' | 'keyword';

/**
 * 앞 결정기가 넘기면(statDeltas: null) 다음 결정기에 묻는다. 넘긴 기록은 previous에 남긴다.
 * 기록 종류 답은 물어본 결정기 중 확신이 가장 높은 것 (능력치를 넘긴 결정기의 종류 답도 쓸 수 있다)
 */
export class StatDeciderChain implements StatDecider {
  readonly recipients: Recipients;

  constructor(private deciders: StatDecider[]) {
    this.recipients = recipientsOf(deciders);
  }

  async decide(input: AdventureGenerationInput): Promise<StatDecision> {
    const previous: StatDecisionRecord[] = [];
    const kinds: EntryKindAnswer[] = [];
    for (const [i, decider] of this.deciders.entries()) {
      // 앞 결정기를 기다리는 사이 동의를 거두거나, 만 14세 미만을 고르거나, 지웠을 수 있다
      if (i > 0 && !input.stillOverseas()) {
        return { statDeltas: null, record: { decidedBy: 'fallback', fallbackReason: 'no_consent', previous }, kind: null };
      }
      const result = await decider.decide(input);
      if (result.kind) kinds.push(result.kind);
      if (result.statDeltas || i === this.deciders.length - 1) {
        return {
          ...result,
          kind: kinds.reduce<EntryKindAnswer | null>((best, k) => (!best || k.confidence > best.confidence ? k : best), null),
          ...(previous.length ? { record: { ...result.record, previous } } : {}),
        };
      }
      previous.push(result.record);
    }
    return new DisabledStatDecider().decide();
  }
}

export interface StatDeciderSelection {
  /** 비우면 OpenAI 클라이언트가 있을 때 openai, 없으면 keyword */
  setting?: StatDeciderSetting;
  openAiClient: OpenAiResponsesClient | null;
  openAiModel: string;
  jev: StatDeciderConfig;
  log?: (message: string) => void;
}

const KEYWORD = '프로바이더 statDeltas(mock이면 키워드 엔진)';

export interface SelectedStatDecider {
  decider: StatDecider;
  /** OpenAI 하루 상한에 걸린 기록의 결정기 — decider에서 OpenAI만 뺀 것 (Jev가 넘기면 키워드 엔진, 이유 budget) */
  withoutOpenAi: StatDecider;
  summary: string;
}

export function selectStatDecider(selection: StatDeciderSelection): SelectedStatDecider {
  const setting = selection.setting ?? (selection.openAiClient ? 'openai' : 'keyword');
  const jev = createStatDecider(selection.jev);
  const jevOn = !(jev.decider instanceof DisabledStatDecider);
  const off = new DisabledStatDecider();
  const jevThenBudget = jevOn ? new StatDeciderChain([jev.decider, new BudgetCappedStatDecider()]) : new BudgetCappedStatDecider();

  if (setting === 'keyword') return { decider: off, withoutOpenAi: off, summary: `${KEYWORD} (STAT_DECIDER=keyword)` };
  if (!selection.openAiClient) {
    if (!jevOn) return { decider: off, withoutOpenAi: off, summary: `${setting === 'jev' ? `Jev ${jev.summary}` : 'OpenAI 키 없음'} → ${KEYWORD}` };
    return { decider: jev.decider, withoutOpenAi: jev.decider, summary: `${jev.summary} → 넘기면 ${KEYWORD}` };
  }
  const openai = new OpenAiStatDecider({
    client: selection.openAiClient,
    model: selection.openAiModel,
    log: selection.log,
  });
  const openAiName = `OpenAI ${selection.openAiModel}`;
  if (setting === 'jev') {
    if (!jevOn) {
      return { decider: openai, withoutOpenAi: jevThenBudget, summary: `Jev ${jev.summary} → ${openAiName} → 넘기면 ${KEYWORD}` };
    }
    return {
      decider: new StatDeciderChain([jev.decider, openai]),
      withoutOpenAi: jevThenBudget,
      summary: `${jev.summary} → 넘기면 ${openAiName} → ${KEYWORD}`,
    };
  }
  return {
    decider: jevOn ? new StatDeciderChain([openai, jev.decider]) : openai,
    withoutOpenAi: jevThenBudget,
    summary: `${openAiName} → 넘기면 ${jevOn ? `${jev.summary} → ` : ''}${KEYWORD}`,
  };
}

let cached: SelectedStatDecider | null = null;

/** 환경변수에 따른 능력치 결정기 */
export function getStatDecider(): SelectedStatDecider {
  cached ??= selectStatDecider({
    setting: env.STAT_DECIDER,
    openAiClient: getOpenAiClient(),
    openAiModel: env.OPENAI_STAT_MODEL,
    jev: {
      provider: env.JEV_PROVIDER,
      tregToken: env.TREG_TOKEN,
      openRouterApiKey: env.OPENROUTER_API_KEY,
      model: env.JEV_MODEL,
    },
  });
  return cached;
}
