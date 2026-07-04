/**
 * 하루던전 색상 토큰.
 * 레퍼런스: 크림 배경 + 라벤더 포인트 + 스카이블루 하늘 + 웜골드 장식.
 * 밝고 다정한 코지 판타지 — 다크판타지/네온 금지.
 */
import type { ColorRole } from '../../packages/shared/src/types';

export const colors = {
  // 브랜드
  primary: '#7C6AE8',
  primaryLight: '#A99BF5',
  primarySoft: '#EFEAFB',
  primaryDark: '#4B4390',
  indigo: '#3A3560',

  // 포인트
  accentGold: '#E0A83C',
  goldSoft: '#F6E3BC',
  goldDeep: '#B07E1F',

  // 서피스
  background: '#FAF6EC',
  card: '#FFFDF6',
  cardAlt: '#FBF6E9',
  skyTop: '#BFDCF5',
  skyMid: '#D8EAF9',
  skyBottom: '#F6F4EA',

  // 파스텔 팔레트
  mint: '#BFE8D2',
  mintSoft: '#E3F5EA',
  mintDeep: '#3E8E63',
  pink: '#F6C6CF',
  pinkSoft: '#FBE7EB',
  pinkDeep: '#D96C87',
  sky: '#A8CFF0',
  skySoft: '#E4F0FB',
  skyDeep: '#4A7FB5',
  lavender: '#C8BDF4',

  // 텍스트
  textPrimary: '#3A3560',
  textSecondary: '#8B87A8',
  textFaint: '#B4B0C9',
  textOnPrimary: '#FFFFFF',

  // 보더/구분선
  border: '#EFE7D6',
  borderLavender: '#DFD8F3',

  // 상태
  success: '#5BA97C',
  streakFire: '#E8703A',
} as const;

/** 색 역할 정의는 shared 도메인 타입에 있다. 여기서는 실제 색값으로 매핑만 한다. */
export type { ColorRole };

export const roleColors: Record<ColorRole, { bg: string; fg: string }> = {
  health: { bg: colors.pinkSoft, fg: colors.pinkDeep },
  will: { bg: colors.primarySoft, fg: colors.primary },
  recovery: { bg: colors.mintSoft, fg: colors.mintDeep },
  fatigue: { bg: '#EEECF6', fg: '#8E88B8' },
  mind: { bg: colors.skySoft, fg: colors.skyDeep },
  social: { bg: '#FDF0E2', fg: '#D28A3D' },
  luck: { bg: colors.mintSoft, fg: colors.mintDeep },
  gold: { bg: colors.goldSoft, fg: colors.goldDeep },
};

/** 희귀도 별 색 */
export const rarityColor = colors.accentGold;
