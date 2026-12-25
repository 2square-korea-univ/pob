import { readFeatures, type Features } from '../../packages/shared/src/features';

/** 스위치 확인 상태. unreachable = 서버에 닿지 못해 모두 꺼진 것으로 봄 */
export interface FeatureFlags {
  status: 'loading' | 'known' | 'unreachable';
  features: Features;
  /** 내리 받지 못한 횟수 */
  missed: number;
}

export const FEATURES_LOADING: FeatureFlags = { status: 'loading', features: readFeatures(null), missed: 0 };

/**
 * 서버 답 하나를 반영한다 (못 받았으면 null). 값을 못 받으면 꺼진 것으로 보되, 받아 둔 값은 한 번 놓친 것으로 버리지 않는다 —
 * 배포로 서버가 다시 켜지는 몇 초나 막 깨어난 폰의 첫 요청에, 열어 둔 화면이 닫히고 쓰던 글이 사라지지 않게.
 * 그 사이에도 닫힌 기능은 서버가 거절한다. 서버가 껐다고 답하면 바로 꺼진다.
 */
export function settleFeatures(prev: FeatureFlags, answer: unknown): FeatureFlags {
  if (answer !== null) return { status: 'known', features: readFeatures(answer), missed: 0 };
  const missed = prev.missed + 1;
  if (prev.status === 'known' && missed < 2) return { ...prev, missed };
  return { status: 'unreachable', features: readFeatures(null), missed };
}
