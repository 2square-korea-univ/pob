/**
 * 시안 F(모던 + 캐릭터 중심) 디자인 토큰.
 * 원본: design/mockups/f-hero/style.css(:root) + shared/base.css. 숫자는 시안과 1:1.
 *
 * 화면 틀은 조용한 B(밝은 회색 종이, 잉크, 연두 강조)이고, 색은 윤슬과 능력치가 가진다.
 */
import type { TextStyle } from 'react-native';
import { Easing } from 'react-native-reanimated';

import type { HeroMood, StatKey } from '../../packages/shared/src';
import { mix, oklch } from './fColor';

export { mix } from './fColor';

export const fColors = {
  paper: oklch(97.2, 0.004, 255), // 화면 바탕
  card: oklch(99.6, 0.002, 255), // 카드·탭바·입력칸
  glass: oklch(99.6, 0.002, 255, 0.86), // 장면 위에 뜨는 알약 바탕 (카드색 86%)
  desk: oklch(91, 0.006, 255),
  ink: oklch(19, 0.012, 260), // 글자, 진한 버튼
  ink2: oklch(36, 0.012, 260),
  muted: oklch(50, 0.012, 260), // 보조 글자, 비활성 탭
  rule: oklch(91.5, 0.006, 260), // 테두리·구분선
  track: oklch(93.8, 0.006, 260), // 막대 바탕, 눌림
  accent: oklch(87, 0.19, 128), // 연두: 오늘 얻은 것(+XP)에만
  accentInk: oklch(28, 0.08, 135),
  focus: oklch(50, 0.16, 140),
  halo: oklch(94.5, 0.025, 235),
  haloWarm: oklch(96, 0.03, 85),
  floor: oklch(19, 0.012, 260, 0.14), // 발밑 그림자
  spark: oklch(86, 0.15, 95),
  sweat: oklch(80, 0.09, 230),
  cloud: oklch(88, 0.01, 260),
  /** 시트 뒤 가림막 (잉크 32%) */
  scrim: oklch(19, 0.012, 260, 0.32),
} as const;

/** 능력치 색 — 점, 막대, 칩에 쓴다 */
export const statColors: Record<StatKey, string> = {
  health: oklch(64, 0.17, 25),
  intellect: oklch(60, 0.14, 255),
  emotion: oklch(64, 0.15, 340),
  social: oklch(72, 0.14, 65),
  will: oklch(55, 0.17, 295),
  recovery: oklch(64, 0.12, 170),
  luck: oklch(80, 0.14, 95),
  fatigue: oklch(72, 0.01, 260),
};

export interface MoodTheme {
  /** 안쪽 빛 */
  haloA: string;
  /** 바깥 빛 */
  haloB: string;
  /** 모습 태그의 점 색 */
  dot: string;
  /** 작은 타일 바탕 (.hero--tile) */
  tile: string;
}

export const moodTheme: Record<HeroMood, MoodTheme> = {
  lively: { haloA: oklch(95.5, 0.05, 95), haloB: oklch(94.5, 0.035, 128), dot: statColors.luck, tile: fColors.track },
  rest: { haloA: oklch(94, 0.03, 270), haloB: oklch(95, 0.02, 240), dot: statColors.intellect, tile: fColors.track },
  stiff: { haloA: oklch(95.5, 0.03, 75), haloB: oklch(95, 0.015, 255), dot: statColors.social, tile: fColors.track },
  full: { haloA: oklch(96, 0.04, 85), haloB: oklch(95.5, 0.03, 60), dot: statColors.social, tile: fColors.track },
  tired: { haloA: oklch(95, 0.015, 250), haloB: oklch(95, 0.01, 260), dot: statColors.fatigue, tile: fColors.track },
  recover: {
    haloA: oklch(95.5, 0.05, 170),
    haloB: oklch(95.5, 0.04, 128),
    dot: statColors.recovery,
    tile: mix(statColors.recovery, 16, fColors.card),
  },
};

/** 간격 (base.css --space-*) */
export const fSpace = {
  '3xs': 2,
  '2xs': 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 24,
  xl: 40,
  '2xl': 64,
} as const;

export const fRadius = {
  card: 18,
  pill: 999,
  bubble: 14,
  tile: 16,
  chip: 8,
} as const;

/** 화면 틀 치수 */
export const fLayout = {
  /** 시안 기준 폭 */
  phone: 390,
  /** 탭바 높이 (아래 안전 영역 포함 전) */
  tabBar: 60,
  /** 누를 수 있는 최소 크기 */
  hit: 44,
} as const;

/**
 * 글꼴. 키 이름은 src/theme/fFonts.ts의 useFonts 키와 같다.
 * RN은 굵기마다 다른 글꼴 이름을 써야 해서, 굵은 글자는 fontWeight 대신 fontFamily를 바꾼다.
 */
export const fFonts = {
  body: 'IBMPlexSansKR_400Regular',
  bold: 'IBMPlexSansKR_700Bold',
  /** 숫자 (Archivo, 폭 112% 정적 인스턴스) */
  figure: 'ArchivoF-Bold',
  /** 윤슬의 말·모습 태그·z (갈무리11 굵게). 화면 틀 글자에는 쓰지 않는다. */
  pixel: 'Galmuri11-Bold',
  /** 지난 모습 이름표·결과 화면 모습 칩 (갈무리11 보통) */
  pixelRegular: 'Galmuri11-Regular',
} as const;

const t = (size: number, family: string, lineHeight: number, extra: TextStyle = {}): TextStyle => ({
  fontFamily: family,
  fontSize: size,
  lineHeight: Math.round(size * lineHeight),
  color: fColors.ink,
  ...extra,
});

/** 글자 크기 (시안 CSS에서 쓰인 값만) */
export const fType = {
  /** 일지·광장 화면 제목 28 */
  screenTitle: t(28, fFonts.bold, 1.15),
  /** 캐릭터 이름 26 */
  name: t(26, fFonts.bold, 1.15),
  /** 오늘·캐릭터·결과의 큰 한 줄 22 */
  moodLine: t(22, fFonts.bold, 1.35, { letterSpacing: -0.22 }),
  /** 계획 위 한 줄, 광장 카드 제목 19 */
  heading: t(19, fFonts.bold, 1.35, { letterSpacing: -0.19 }),
  /** 상태 카드 제목 17 */
  subheading: t(17, fFonts.bold, 1.35),
  /** 카드 섹션 제목 16 */
  section: t(16, fFonts.bold, 1.4),
  body: t(16, fFonts.body, 1.5),
  bodyBold: t(16, fFonts.bold, 1.5),
  bodySm: t(15, fFonts.body, 1.5),
  label: t(14, fFonts.body, 1.45),
  labelBold: t(14, fFonts.bold, 1.45),
  caption: t(13, fFonts.body, 1.45, { color: fColors.muted }),
  micro: t(12, fFonts.body, 1.2, { color: fColors.muted }),
  /** 숫자: fontSize만 덮어 쓴다 */
  figure: { fontFamily: fFonts.figure, color: fColors.ink, fontVariant: ['tabular-nums'] } as TextStyle,
  /** 픽셀 말풍선·모습 태그 12 */
  pixel: t(12, fFonts.pixel, 1.5),
  pixelRegular: t(12, fFonts.pixelRegular, 1.5),
} as const;

/** 움직임 (base.css --dur-*, --ease-*) */
export const fMotion = {
  micro: 120,
  short: 220,
  long: 420,
  easeOut: Easing.bezier(0.16, 1, 0.3, 1),
  easeIn: Easing.bezier(0.7, 0, 0.84, 0),
  easeInOut: Easing.bezier(0.65, 0, 0.35, 1),
} as const;
