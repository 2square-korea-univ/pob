import type { AgeBand } from '../../../packages/shared/src';

/** 나이 구간 이름과 묻는 말 — 안전에 닿는 말이라 세 테마가 같다 */
export const AGE_LABELS: Record<AgeBand, string> = {
  under14: '만 14세 미만',
  teen: '만 14~18세',
  adult: '만 19세 이상',
};

/** 화면 읽기 프로그램이 "~"를 건너뛰어도 구간으로 들리게 */
export const AGE_SPOKEN: Record<AgeBand, string> = {
  under14: '만 14세 미만',
  teen: '만 14세부터 18세까지',
  adult: '만 19세 이상',
};

export const AGE_ASK = {
  title: '나이 구간을 골라 주세요',
  note: '생일은 묻지 않아요.\n한 번 고르면 더 높은 구간으로만 바꿔요.',
  failed: '나이 구간을 저장하지 못했어요. 다시 눌러 주세요.',
} as const;
