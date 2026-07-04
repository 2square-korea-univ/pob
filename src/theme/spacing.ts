import { ViewStyle } from 'react-native';

/** 4pt 그리드 스페이싱 */
export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
  screenX: 18,
} as const;

export const radius = {
  sm: 10,
  md: 16,
  lg: 20,
  xl: 24,
  pill: 999,
} as const;

/** 은은한 카드 그림자 — 크림 배경 위에서 살짝 떠 보이는 정도만. */
export const shadows = {
  card: {
    shadowColor: '#6B5FAE',
    shadowOpacity: 0.1,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  } as ViewStyle,
  soft: {
    shadowColor: '#6B5FAE',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  } as ViewStyle,
  cta: {
    shadowColor: '#7C6AE8',
    shadowOpacity: 0.35,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 5,
  } as ViewStyle,
} as const;
