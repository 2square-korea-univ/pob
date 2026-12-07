/**
 * 시안 F(모던 + 캐릭터 중심) 디자인 토큰.
 * 원본: design/mockups/f-hero/style.css(:root) + shared/base.css. 숫자는 시안과 1:1.
 *
 * 화면 틀은 조용한 B(밝은 회색 종이, 잉크, 연두 강조)이고, 색은 윤슬과 능력치가 가진다.
 */
import type { TextStyle } from 'react-native';
import { Easing } from 'react-native-reanimated';

import type { HeroMood, StatKey } from '../../packages/shared/src';
import { oklch } from './fColor';
import { STAT_DAY, type FPalette } from './palette';

export { mix } from './fColor';

/**
 * 화면 색은 테마 바탕을 따라 바뀐다 (낮·밤·테마) — 부품은 useF()·useFStyles()로 받는다 (src/theme/surface.tsx).
 * 색 이름과 만드는 법은 src/theme/palette.ts. 여기에는 바탕과 상관없는 색만 둔다.
 */
export type { FPalette } from './palette';

/**
 * 능력치 색 (낮). 바탕을 따르는 자리(점·막대·칩)는 useF().fColors.stats를 쓴다 — 밤에는 밝힌 값이다.
 * 이 값은 그림처럼 바탕과 상관없는 자리(옷장 나무색, 윤슬 반짝)에만 쓴다.
 */
export const statColors: Record<StatKey, string> = STAT_DAY;

export interface MoodTheme {
  /** 안쪽 빛 */
  haloA: string;
  /** 바깥 빛 */
  haloB: string;
  /** 모습 태그의 점 색 (능력치 색 — 밤에는 밤 값) */
  dot: StatKey;
}

export const moodTheme: Record<HeroMood, MoodTheme> = {
  lively: { haloA: oklch(95.5, 0.05, 95), haloB: oklch(94.5, 0.035, 128), dot: 'luck' },
  rest: { haloA: oklch(94, 0.03, 270), haloB: oklch(95, 0.02, 240), dot: 'intellect' },
  stiff: { haloA: oklch(95.5, 0.03, 75), haloB: oklch(95, 0.015, 255), dot: 'social' },
  full: { haloA: oklch(96, 0.04, 85), haloB: oklch(95.5, 0.03, 60), dot: 'social' },
  tired: { haloA: oklch(95, 0.015, 250), haloB: oklch(95, 0.01, 260), dot: 'fatigue' },
  recover: { haloA: oklch(95.5, 0.05, 170), haloB: oklch(95.5, 0.04, 128), dot: 'recovery' },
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

/** 글자 크기 (시안 CSS에서 쓰인 값만). 색은 그 자리 바탕의 잉크 — useF().fType */
export function fTypeOf(c: Pick<FPalette, 'ink' | 'muted'>) {
  const t = (size: number, family: string, lineHeight: number, extra: TextStyle = {}): TextStyle => ({
    fontFamily: family,
    fontSize: size,
    lineHeight: Math.round(size * lineHeight),
    color: c.ink,
    ...extra,
  });
  return {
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
    caption: t(13, fFonts.body, 1.45, { color: c.muted }),
    micro: t(12, fFonts.body, 1.2, { color: c.muted }),
    /** 숫자: fontSize만 덮어 쓴다 */
    figure: { fontFamily: fFonts.figure, color: c.ink, fontVariant: ['tabular-nums'] } as TextStyle,
    /** 픽셀 말풍선·모습 태그 12 */
    pixel: t(12, fFonts.pixel, 1.5),
    pixelRegular: t(12, fFonts.pixelRegular, 1.5),
  } as const;
}

export type FTypeSet = ReturnType<typeof fTypeOf>;

/** 움직임 (base.css --dur-*, --ease-*) */
export const fMotion = {
  micro: 120,
  short: 220,
  long: 420,
  easeOut: Easing.bezier(0.16, 1, 0.3, 1),
  easeIn: Easing.bezier(0.7, 0, 0.84, 0),
  easeInOut: Easing.bezier(0.65, 0, 0.35, 1),
} as const;
