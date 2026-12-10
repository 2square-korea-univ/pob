import { env } from '../env.js';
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
import type { AdventureGenerationInput } from './provider.js';

/**
 * 능력치 결정 경로 (STAT_DECIDER).
 *
 *   openai  — OpenAI가 정한다. 넘기면 Jev(켜져 있을 때) → 프로바이더 statDeltas(mock이면 키워드 엔진) 순으로 넘어간다.
 *   jev     — Jev가 정한다 (JEV_PROVIDER=treg|openrouter와 그 키가 있어야 켜진다). 넘기면 프로바이더 statDeltas.
 *   keyword — 결정기를 쓰지 않고 프로바이더 statDeltas를 쓴다.
 *
 * 비워 두면 OPENAI_API_KEY가 있을 때 openai, 없으면 keyword. Jev는 2026-12-04부터 꺼 두었다 (JEV_PROVIDER 기본 off).
 */
export type StatDeciderSetting = 'openai' | 'jev' | 'keyword';

/**
 * 앞 결정기가 넘기면(statDeltas: null) 다음 결정기에 묻는다. 넘긴 기록은 previous에 남긴다.
 * 기록 종류 답은 물어본 결정기 중 확신이 가장 높은 것 (능력치를 넘긴 결정기의 종류 답도 쓸 수 있다)
 */
export class StatDeciderChain implements StatDecider {
  constructor(private deciders: StatDecider[]) {}

  async decide(input: AdventureGenerationInput): Promise<StatDecision> {
    const previous: StatDecisionRecord[] = [];
    const kinds: EntryKindAnswer[] = [];
    for (const [i, decider] of this.deciders.entries()) {
      const result = await decider.decide(input);
      if (result.kind) kinds.push(result.kind);
      if (result.statDeltas || i === this.deciders.length - 1) {
        const kind = kinds.reduce<EntryKindAnswer | null>((best, k) => (!best || k.confidence > best.confidence ? k : best), null);
        return { ...result, kind, ...(previous.length ? { record: { ...result.record, previous } } : {}) };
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

export function selectStatDecider(selection: StatDeciderSelection): { decider: StatDecider; summary: string } {
  const setting = selection.setting ?? (selection.openAiClient ? 'openai' : 'keyword');
  const jev = createStatDecider(selection.jev);
  const jevOn = !(jev.decider instanceof DisabledStatDecider);

  if (setting === 'keyword') return { decider: new DisabledStatDecider(), summary: `${KEYWORD} (STAT_DECIDER=keyword)` };
  if (setting === 'jev') return { decider: jev.decider, summary: jevOn ? jev.summary : `${KEYWORD} — Jev ${jev.summary}` };

  if (!selection.openAiClient) {
    return jevOn
      ? { decider: jev.decider, summary: `OpenAI 키 없음 → ${jev.summary}` }
      : { decider: new DisabledStatDecider(), summary: `OpenAI 키 없음 → ${KEYWORD}` };
  }
  const openai = new OpenAiStatDecider({
    client: selection.openAiClient,
    model: selection.openAiModel,
    log: selection.log,
  });
  return {
    decider: jevOn ? new StatDeciderChain([openai, jev.decider]) : openai,
    summary: `OpenAI ${selection.openAiModel} → 넘기면 ${jevOn ? `${jev.summary} → ` : ''}${KEYWORD}`,
  };
}

let cached: { decider: StatDecider; summary: string } | null = null;

/** 환경변수에 따른 능력치 결정기 */
export function getStatDecider(): { decider: StatDecider; summary: string } {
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
