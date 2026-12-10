import {
  type EntryKind,
  entryKindByRules,
  isEntryKind,
  isUndoneKind,
  PLAN_RECORD_TAG,
} from '../../../packages/shared/src/index.js';
import type { EntryKindAnswer, StatDecision, StatDecisionRecord } from '../llm/jev/decider.js';
import type { AdventureGenerationOutput } from '../llm/provider.js';

/**
 * 기록 종류 정하기 (docs/GAME_SYSTEM.md 23절).
 *
 * 결정기(능력치를 정하는 같은 요청의 선택 질문 — Jev 또는 OpenAI 능력치 결정기)의 답을 확신이 이만큼일 때만 쓰고,
 * 아니면(못 받음·낮은 확신·상한·꺼짐) 원문 규칙(entryKindByRules)으로 간다. 문턱은 2026-12-10 시험 묶음
 * (scripts/experiments/entry-kind/)으로 정했다 — 바꾸면 그 묶음으로 다시 잴 것.
 */
export const ENTRY_KIND_RULE = { minConfidence: 0.6 } as const;

export type SettledKind = NonNullable<StatDecisionRecord['entryKind']>;

/** 결정기 답과 그것으로 정한 기록 종류 */
export interface Decided {
  decision: StatDecision;
  kind: SettledKind;
}

export function settleEntryKind(answer: EntryKindAnswer | null, rawText: string, tags: readonly string[]): SettledKind {
  // 계획 탭에서 "그대로 했어·바꿔서 했어"로 남긴 기록은 한 일이다 — 계획 이름("헬스 가기")을 할 일로 읽지 않게
  if (tags.includes(PLAN_RECORD_TAG)) return { value: 'done', by: 'plan_check' };
  if (answer && answer.confidence >= ENTRY_KIND_RULE.minConfidence) return { value: answer.value, by: 'decider' };
  return { value: entryKindByRules(rawText, tags), by: 'rules' };
}

type OutputStatDelta = AdventureGenerationOutput['statDeltas'][number];

/**
 * 기록에 쓸 능력치와 저장할 결정 기록. 한 일이 없는 종류면 결정기 능력치 대신 keyword(키워드 엔진·프로바이더 값)를 쓰고
 * 결정기의 기록은 previous에 남긴다 — "스쿼시 치러 갑니다"의 체력을 올리지 않게. 결정 기록에 정한 종류(entryKind)를 붙인다
 */
export function statsFor(
  { decision, kind }: Decided,
  keyword: OutputStatDelta[],
): { statDeltas: OutputStatDelta[]; record: StatDecisionRecord } {
  if (isUndoneKind(kind.value) && decision.statDeltas) {
    const { previous = [], ...own } = decision.record;
    return {
      statDeltas: keyword,
      record: { decidedBy: 'fallback', fallbackReason: 'undone', entryKind: kind, previous: [...previous, own] },
    };
  }
  return { statDeltas: decision.statDeltas ?? keyword, record: { ...decision.record, entryKind: kind } };
}

/** entries.kind → 종류 (결정기가 정한 것만 저장한다. 없거나 모르는 값이면 undefined → 원문 규칙) */
export function storedEntryKind(value: string | null | undefined): EntryKind | undefined {
  return isEntryKind(value) ? value : undefined;
}
