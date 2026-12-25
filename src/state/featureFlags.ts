import { readFeatures, type Features } from '../../packages/shared/src/features';
import { readNewTerms, type NewTerms } from '../../packages/shared/src/newTerms';

/** 스위치 확인 상태. unreachable = 서버에 닿지 못해 모두 꺼진 것으로 봄 */
export interface FeatureFlags {
  status: 'loading' | 'known' | 'unreachable';
  features: Features;
  /** 바뀐 약관의 시행일과 시행 여부. 서버가 마지막으로 알려 준 값이고, 이번 실행에서 아직 못 들었으면 null — 기기 시계로 정하지 않는다 */
  newTerms: NewTerms | null;
  /** 내리 받지 못하기 시작한 때 (ms). 받았으면 null */
  missedSince: number | null;
}

export const FEATURES_LOADING: FeatureFlags = { status: 'loading', features: readFeatures(null), newTerms: null, missedSince: null };

/** 다음에 다시 묻기까지. 첫 답을 기다리는 동안에는 자주 — 막 깨어난 폰은 첫 요청을 놓치곤 한다 */
export const FEATURE_POLL_MS = { loading: 2_000, known: 60_000, unreachable: 15_000 } as const;
/** 못 받아도 이만큼은 지금 상태로 둔다. 확인을 한 번 놓친 것(배포로 서버가 다시 켜지는 몇 초)으로 열어 둔 화면이 닫히지 않게 */
const GRACE_MS = { loading: 5_000, known: 50_000, unreachable: 0 } as const;

/**
 * 서버 답 하나를 반영한다 (못 받았으면 null). 값을 못 받으면 꺼진 것으로 보되, 잠깐 놓친 것으로는 바꾸지 않는다.
 * 그 사이에도 닫힌 기능은 서버가 거절한다. 서버가 껐다고 답하면 바로 꺼진다.
 */
export function settleFeatures(prev: FeatureFlags, answer: unknown, now: number): FeatureFlags {
  if (answer !== null) return { status: 'known', features: readFeatures(answer), newTerms: readNewTerms(answer), missedSince: null };
  const missedSince = prev.missedSince ?? now;
  if (prev.status !== 'unreachable' && now - missedSince < GRACE_MS[prev.status]) return { ...prev, missedSince };
  return { ...prev, status: 'unreachable', features: readFeatures(null), missedSince };
}
