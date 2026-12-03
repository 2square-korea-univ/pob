import { env } from '../../env.js';
import { OpenRouterJevClient, TregJevClient } from './client.js';
import { DisabledStatDecider, JevStatDecider, StatDecider } from './decider.js';
import { DEFAULT_JEV_MODEL } from './questions.js';

export type JevProviderSetting = 'treg' | 'openrouter' | 'off';

export interface StatDeciderConfig {
  provider: JevProviderSetting;
  tregToken?: string;
  openRouterApiKey?: string;
  model?: string;
  fetchImpl?: typeof fetch;
  log?: (message: string) => void;
}

/** 설정 → 결정기. 고른 경로의 키가 없으면 꺼진 결정기와 그 이유를 돌려준다 */
export function createStatDecider(config: StatDeciderConfig): { decider: StatDecider; summary: string } {
  const model = config.model || DEFAULT_JEV_MODEL;
  if (config.provider === 'treg') {
    if (!config.tregToken) {
      return { decider: new DisabledStatDecider(), summary: '꺼짐 (JEV_PROVIDER=treg인데 TREG_TOKEN 없음)' };
    }
    return {
      decider: new JevStatDecider({ client: new TregJevClient(config.tregToken, config.fetchImpl), model, log: config.log }),
      summary: `Jev ${model} (Treg 경유, 기록당 약 $0.0001)`,
    };
  }
  if (config.provider === 'openrouter') {
    if (!config.openRouterApiKey) {
      return {
        decider: new DisabledStatDecider(),
        summary: '꺼짐 (JEV_PROVIDER=openrouter인데 OPENROUTER_API_KEY 없음)',
      };
    }
    return {
      decider: new JevStatDecider({
        client: new OpenRouterJevClient(config.openRouterApiKey, config.fetchImpl),
        model,
        log: config.log,
      }),
      summary: `Jev ${model} (OpenRouter 직접)`,
    };
  }
  return { decider: new DisabledStatDecider(), summary: '꺼짐 (JEV_PROVIDER=off)' };
}

let cached: { decider: StatDecider; summary: string } | null = null;

/** 환경변수에 따른 능력치 결정기. 꺼져 있으면 프로바이더가 쓴 statDeltas를 그대로 쓴다 */
export function getStatDecider(): { decider: StatDecider; summary: string } {
  cached ??= createStatDecider({
    provider: env.JEV_PROVIDER,
    tregToken: env.TREG_TOKEN,
    openRouterApiKey: env.OPENROUTER_API_KEY,
    model: env.JEV_MODEL,
  });
  return cached;
}

export type { StatDecider, StatDecision, StatDecisionRecord } from './decider.js';
export { DisabledStatDecider } from './decider.js';
