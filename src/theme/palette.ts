/**
 * 화면 바탕 색 (테마 바탕 꾸러미, 2026-12-07) — 흰 바탕을 테마 색으로.
 *
 * 테마마다 assets/themes/<테마>/surface/surface.json이 낮·밤 여덟 색(SurfaceColors)을 준다.
 * 앱이 쓰는 나머지 색(보조 잉크·막대 바탕·알약·가림막 …)은 여기서 그 여덟 색으로 만든다 —
 * 그림 워커는 여덟 색만 고르면 되고, 화면 부품은 늘 같은 이름(FPalette)을 쓴다.
 *
 * 순수 TS다 (RN을 부르지 않는다). 서버 테스트가 이 파일로 대비를 검사한다 (server/tests/surfaces.test.ts).
 */
import type { StatKey } from '../../packages/shared/src';
import { mix, oklch } from './fColor';
import type { QuestPaperColors } from './questPaper';

export type SurfaceMode = 'day' | 'night';

/** surface.json의 낮·밤 한 벌. 모두 '#rrggbb' */
export interface SurfaceColors {
  /** 화면 바탕 (장면 아래 흐림이 끝나는 색) */
  page: string;
  /** 화면 아래쪽(입력창·탭 근처)으로 갈수록 짙어지는 색 */
  pageDeep: string;
  card: string;
  cardBorder: string;
  /** 글 — page·card 위 4.5:1 이상 */
  ink: string;
  /** 보조 글 — page·card 위 3:1 이상 */
  inkMuted: string;
  /** 연두: 오늘 얻은 것에만 */
  accent: string;
  tabBar: string;
}

export const SURFACE_KEYS: readonly (keyof SurfaceColors)[] = [
  'page',
  'pageDeep',
  'card',
  'cardBorder',
  'ink',
  'inkMuted',
  'accent',
  'tabBar',
];

/** 화면 부품이 쓰는 색 전부. 이름은 시안 F 토큰 그대로 */
export interface FPalette {
  mode: SurfaceMode;
  /** 화면 바탕 (= page) */
  paper: string;
  pageDeep: string;
  /** 카드·입력칸·시트 */
  card: string;
  /** 장면 위에 뜨는 알약 바탕 (카드색 86%) */
  glass: string;
  /** 선반 바탕 */
  desk: string;
  ink: string;
  ink2: string;
  /** 보조 글자, 비활성 탭 */
  muted: string;
  /** 테두리·구분선 (= cardBorder) */
  rule: string;
  /** 막대 바탕, 눌림 */
  track: string;
  accent: string;
  /** 연두 위 글자 */
  accentInk: string;
  /** 주된 단추·알림·고른 칩의 꽉 찬 바탕 — 잉크. 밤에는 밝은 잉크 판이라 주된 동작이 화면에서 가장 또렷하다 */
  solid: string;
  /** solid 위 글자 */
  onSolid: string;
  /** solid 위에 쓰는 강조 글자 — 강조 빛깔을 지키며 읽히게 옮긴 값 */
  accentOnSolid: string;
  focus: string;
  tabBar: string;
  /** 시트 뒤 가림막 */
  scrim: string;
  /** 발밑 그림자 */
  floor: string;
  /** 능력치 색 — 점·막대·칩. 밤에는 어두운 바탕 위에서 보이게 밝힌 값 */
  stats: Record<StatKey, string>;
  /** 전리품 ★4의 반짝임 (LootIcon). 글에는 쓰지 않는다 */
  gold: string;
  /** 퀘스트 의뢰서 종이 바탕 (src/theme/questPaper.ts) — 종이 카드·계획 칸·저녁 칸 */
  note: string;
  /** 종이 테두리·점선 */
  noteEdge: string;
  /** 종이 위 글 (이름·보상 숫자·짧은 이름) */
  noteInk: string;
  /** 창 띠 (헌터 상태창) 바탕과 글 */
  noteBand: string;
  noteBandInk: string;
  /** 두루마리 축 (하루강호) */
  noteRod: string;
  // 윤슬 그림 둘레의 색 (빛 무대·땀·구름·반짝). 바탕과 상관없이 같다
  halo: string;
  haloWarm: string;
  spark: string;
  sweat: string;
  cloud: string;
}

/** 능력치 색 (시안 F) */
export const STAT_DAY: Record<StatKey, string> = {
  health: oklch(64, 0.17, 25),
  intellect: oklch(60, 0.14, 255),
  emotion: oklch(64, 0.15, 340),
  social: oklch(72, 0.14, 65),
  will: oklch(55, 0.17, 295),
  recovery: oklch(64, 0.12, 170),
  luck: oklch(80, 0.14, 95),
  fatigue: oklch(72, 0.01, 260),
};

/**
 * 밤 능력치 색 — 같은 빛깔(색상각)을 밝혀 밤 카드·바탕 위 3:1 이상 (대비 검사가 본다).
 * 채도는 살짝 줄여 어두운 바탕에서 형광처럼 뜨지 않게.
 */
export const STAT_NIGHT: Record<StatKey, string> = {
  health: oklch(74, 0.14, 25),
  intellect: oklch(74, 0.11, 255),
  emotion: oklch(75, 0.12, 340),
  social: oklch(80, 0.12, 65),
  will: oklch(72, 0.13, 295),
  recovery: oklch(76, 0.1, 170),
  luck: oklch(86, 0.12, 95),
  fatigue: oklch(74, 0.01, 260),
};

const GOLD = { day: oklch(59, 0.13, 78), night: oklch(84, 0.13, 88) } as const;

const ART = {
  halo: oklch(94.5, 0.025, 235),
  haloWarm: oklch(96, 0.03, 85),
  spark: oklch(86, 0.15, 95),
  sweat: oklch(80, 0.09, 230),
  cloud: oklch(88, 0.01, 260),
} as const;

/**
 * 시안 F 낮 색 그대로 — 바탕 꾸러미가 없는 테마는 이 흰 바탕으로 그린다 (낮·밤 모두).
 * 값은 design/mockups/f-hero/style.css(:root)와 1:1.
 */
export const F_DAY: FPalette = {
  mode: 'day',
  paper: oklch(97.2, 0.004, 255),
  pageDeep: oklch(97.2, 0.004, 255),
  card: oklch(99.6, 0.002, 255),
  glass: oklch(99.6, 0.002, 255, 0.86),
  desk: oklch(91, 0.006, 255),
  ink: oklch(19, 0.012, 260),
  ink2: oklch(36, 0.012, 260),
  muted: oklch(50, 0.012, 260),
  rule: oklch(91.5, 0.006, 260),
  track: oklch(93.8, 0.006, 260),
  accent: oklch(87, 0.19, 128),
  accentInk: oklch(28, 0.08, 135),
  solid: oklch(19, 0.012, 260),
  onSolid: oklch(99.6, 0.002, 255),
  accentOnSolid: oklch(87, 0.19, 128),
  focus: oklch(50, 0.16, 140),
  tabBar: oklch(99.6, 0.002, 255),
  scrim: oklch(19, 0.012, 260, 0.32),
  floor: oklch(19, 0.012, 260, 0.14),
  stats: STAT_DAY,
  gold: GOLD.day,
  note: oklch(99.6, 0.002, 255),
  noteEdge: oklch(91.5, 0.006, 260),
  noteInk: oklch(36, 0.012, 260),
  noteBand: oklch(19, 0.012, 260),
  noteBandInk: oklch(99.6, 0.002, 255),
  noteRod: oklch(36, 0.012, 260),
  ...ART,
};

/** 알약(glass)의 카드색 비율 — 장면이 비쳐도 글이 읽히게 */
export const GLASS_ALPHA = 0.86;
const DARK_ACCENT_INK = oklch(28, 0.08, 135);

/** candidates 중 bg 위에서 min 이상인 첫 색 (없으면 가장 대비가 큰 색) */
function firstReadable(bg: string, candidates: readonly string[], min = CONTRAST_TEXT): string {
  let best = candidates[0];
  let bestRatio = 0;
  for (const c of candidates) {
    const ratio = contrastRatio(c, bg);
    if (ratio >= min) return c;
    if (ratio > bestRatio) {
      best = c;
      bestRatio = ratio;
    }
  }
  return best;
}

/** color 빛깔을 지키며 toward 쪽으로 조금씩 옮겨 bg 위에서 min 이상이 되는 첫 값 */
function shiftUntilReadable(color: string, bg: string, toward: string, min = CONTRAST_TEXT): string {
  for (let pct = 100; pct >= 0; pct -= 5) {
    const c = mix(color, pct, toward);
    if (contrastRatio(c, bg) >= min) return c;
  }
  return toward;
}

function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1, 7), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/**
 * 꾸러미 여덟 색 → 화면 색 전부. quest는 그 테마의 의뢰서 종이 색(questPaper.ts) —
 * 없으면 종이를 카드처럼 그린다 (바탕 = 카드, 테두리 = 구분선, 글 = 보조 잉크)
 */
export function paletteOf(s: SurfaceColors, mode: SurfaceMode, quest?: QuestPaperColors): FPalette {
  const night = mode === 'night';
  const ink2 = mix(s.ink, 55, s.inkMuted);
  // 주된 단추는 밤에도 잉크로 칠한다 (밤 잉크는 밝은 크림 → 밝은 판에 바탕색 글자).
  // 중간 밝기로 누르면 꺼진 단추처럼 보여서, 주된 동작이 또렷한 쪽을 골랐다.
  const solid = s.ink;
  const onSolid = night ? s.page : s.card;
  return {
    mode,
    paper: s.page,
    pageDeep: s.pageDeep,
    card: s.card,
    glass: rgba(s.card, GLASS_ALPHA),
    desk: mix(s.cardBorder, 80, s.ink),
    ink: s.ink,
    ink2,
    muted: s.inkMuted,
    rule: s.cardBorder,
    track: mix(s.cardBorder, 60, s.page),
    accent: s.accent,
    // 강조색 위 글자: 낮은 짙은 풀색(시안 F)이 읽히면 그것, 아니면(짙은 강조색) 카드색.
    // 밤은 바탕색 (밤 잉크는 밝아서 밝은 강조색 위에서 안 읽힌다)
    accentInk: night
      ? firstReadable(s.accent, [s.page, s.ink])
      : firstReadable(s.accent, [DARK_ACCENT_INK, s.card, s.ink]),
    solid,
    onSolid,
    accentOnSolid: shiftUntilReadable(s.accent, solid, onSolid),
    focus: night ? oklch(78, 0.15, 140) : oklch(50, 0.16, 140),
    tabBar: s.tabBar,
    scrim: night ? 'rgba(0, 0, 0, 0.56)' : rgba(s.ink, 0.32),
    floor: night ? 'rgba(0, 0, 0, 0.34)' : rgba(s.ink, 0.14),
    stats: night ? STAT_NIGHT : STAT_DAY,
    gold: night ? GOLD.night : GOLD.day,
    note: quest?.note ?? s.card,
    noteEdge: quest?.edge ?? s.cardBorder,
    noteInk: quest?.ink ?? ink2,
    noteBand: quest?.band ?? solid,
    noteBandInk: quest?.bandInk ?? onSolid,
    noteRod: quest?.rod ?? ink2,
    ...ART,
  };
}

// ── 대비 (WCAG 2) ──

function channel(x: number): number {
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

/** '#rrggbb' 또는 'rgba(r, g, b, a)' → [r, g, b, a] (0–255, a 0–1) */
export function parseColor(color: string): [number, number, number, number] {
  if (color.startsWith('#')) {
    const n = parseInt(color.slice(1, 7), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const m = color.match(/rgba?\(([^)]+)\)/);
  if (!m) throw new Error(`색을 읽지 못했어요: ${color}`);
  const [r, g, b, a = '1'] = m[1].split(',').map((p) => p.trim());
  return [Number(r), Number(g), Number(b), Number(a)];
}

/** 반투명 색을 바탕 위에 얹은 결과 '#rrggbb' */
export function over(top: string, under: string): string {
  const [r, g, b, a] = parseColor(top);
  const [ur, ug, ub] = parseColor(under);
  const hex = (x: number) => Math.round(x).toString(16).padStart(2, '0');
  return `#${hex(r * a + ur * (1 - a))}${hex(g * a + ug * (1 - a))}${hex(b * a + ub * (1 - a))}`;
}

export function luminance(color: string): number {
  const [r, g, b] = parseColor(color);
  return 0.2126 * channel(r / 255) + 0.7152 * channel(g / 255) + 0.0722 * channel(b / 255);
}

/** 두 색의 대비 (1–21). 반투명이면 서로 얹지 않고 불투명 값으로 본다 — 얹을 바탕은 부르는 쪽이 정한다 */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** 대비 검사 기준 */
export const CONTRAST_TEXT = 4.5;
export const CONTRAST_MUTED = 3;

type ColorKey = Exclude<keyof FPalette, 'mode' | 'stats'>;

export interface ContrastRule {
  /** 글 색 */
  fg: ColorKey;
  /** 바탕 색. glassOverWhite·glassOverBlack은 장면 위 알약 (가장 밝은·어두운 장면에 얹은 값) */
  bg: ColorKey | 'glassOverWhite' | 'glassOverBlack';
  min: number;
  /** 어디에 쓰는 짝인지 (실패 메시지) */
  where: string;
}

/**
 * 화면에 실제로 있는 글·바탕 짝. 새 글 색·바탕을 쓰면 여기 한 줄 더한다.
 * 광장 광고 표시("광고" 표·광고주)처럼 꼭 보여야 하는 글도 여기 들어 있다.
 */
export const CONTRAST_RULES: readonly ContrastRule[] = [
  { fg: 'ink', bg: 'paper', min: CONTRAST_TEXT, where: '화면 글' },
  { fg: 'ink', bg: 'pageDeep', min: CONTRAST_TEXT, where: '입력창 둘레 글 · 광장 올리기 줄 오류 글' },
  { fg: 'ink', bg: 'card', min: CONTRAST_TEXT, where: '카드 글 · 광장 "광고" 표 · 광장 글쓰기 입력칸·사진 위 분류 표' },
  { fg: 'ink', bg: 'track', min: CONTRAST_TEXT, where: '고른 칩·눌린 칸 글 · 퀘스트 결 표 · 계획 칸·저녁 칸의 퀘스트 깃발 · 광장 분류 표·잠긴 입력칸 · 계획 더하기 칩의 숙련 Lv' },
  { fg: 'ink', bg: 'tabBar', min: CONTRAST_TEXT, where: '지금 탭' },
  { fg: 'ink', bg: 'glassOverWhite', min: CONTRAST_TEXT, where: '장면 위 알약 (밝은 장면) · 퀘스트 알약' },
  { fg: 'ink', bg: 'glassOverBlack', min: CONTRAST_TEXT, where: '장면 위 알약 (어두운 장면) · 퀘스트 알약' },
  { fg: 'ink2', bg: 'paper', min: CONTRAST_TEXT, where: '화면 보조 본문 · 퀘스트 시트 안내 · 계획에 넣기(언제 해 볼까요) 안내' },
  { fg: 'ink2', bg: 'card', min: CONTRAST_TEXT, where: '카드 보조 본문 · 광고주 이름 · 퀘스트 까닭·보너스·"계획에 있어요" · 피로도 한 줄 · 숙련도 빈 상태·숙련도 줄 이름·계획 고르기 칸의 숙련 Lv' },
  { fg: 'ink2', bg: 'card', min: CONTRAST_TEXT, where: '퀘스트 행동 설명 펼치기 단추("어떻게 하면 될까?"·"공략 보기"·"요결 보기")와 펼친 한 줄 — 퀘스트 카드·계획 칸·묻기 카드·이번 주 저녁' },
  { fg: 'ink2', bg: 'paper', min: CONTRAST_TEXT, where: '계획에 넣기(언제 해 볼까요) 화면의 행동 설명 펼치기 단추와 펼친 한 줄' },
  { fg: 'ink2', bg: 'track', min: CONTRAST_TEXT, where: '행동 설명 펼치기 단추를 누르는 동안' },
  { fg: 'ink2', bg: 'glassOverWhite', min: CONTRAST_TEXT, where: '장면 위 알약 보조 글' },
  { fg: 'ink2', bg: 'glassOverBlack', min: CONTRAST_TEXT, where: '장면 위 알약 보조 글' },
  { fg: 'muted', bg: 'paper', min: CONTRAST_MUTED, where: '화면 설명 글' },
  { fg: 'muted', bg: 'pageDeep', min: CONTRAST_MUTED, where: '입력창 안내 글 · 광장 올리기 줄 빈칸 안내' },
  { fg: 'muted', bg: 'card', min: CONTRAST_MUTED, where: '카드 설명 글 · 광고 이유 · 피로도 이름·구간 말 · 광장 입력칸 placeholder·지난 날짜·글 정보 아이콘 · 숙련도 "쉬는 중"·빈 상태 안내 · 퀘스트 까닭(러닝 Lv 3에서 이어지는 길)' },
  { fg: 'muted', bg: 'track', min: CONTRAST_MUTED, where: '막대 위 설명 글' },
  { fg: 'muted', bg: 'tabBar', min: CONTRAST_MUTED, where: '다른 탭' },
  { fg: 'muted', bg: 'glassOverWhite', min: CONTRAST_MUTED, where: '장면 위 알약 설명 글' },
  { fg: 'muted', bg: 'glassOverBlack', min: CONTRAST_MUTED, where: '장면 위 알약 설명 글' },
  { fg: 'gold', bg: 'card', min: CONTRAST_MUTED, where: '선반·가방 카드 위 전리품 ★4 반짝임' },
  { fg: 'gold', bg: 'track', min: CONTRAST_MUTED, where: '가방 칸 바탕 위 전리품 ★4 반짝임' },
  { fg: 'onSolid', bg: 'solid', min: CONTRAST_TEXT, where: '주된 단추·알림·고른 칩·광고주 표시 글 · 광장 마감·검토 중 알약·달력 고른 날' },
  { fg: 'solid', bg: 'paper', min: CONTRAST_MUTED, where: '주된 단추가 바탕에서 또렷하다' },
  { fg: 'solid', bg: 'pageDeep', min: CONTRAST_MUTED, where: '아래 단추(저장·보내기)가 바탕에서 또렷하다' },
  { fg: 'accentInk', bg: 'accent', min: CONTRAST_TEXT, where: '오늘 얻은 것 칩 · 퀘스트 달성 표·칩 · 계획 칸의 퀘스트 달성 표 · 숙련도 "새 취미"·"레벨 업" 표 · 숙련도 표 "오늘 레벨 업"' },
  { fg: 'accentOnSolid', bg: 'solid', min: CONTRAST_TEXT, where: '고른 광장 칩 개수 · 대회 날짜' },
  { fg: 'focus', bg: 'card', min: CONTRAST_MUTED, where: '체크·반짝 아이콘, 입력칸 테두리 · 광장 안전 안내 방패' },
  { fg: 'focus', bg: 'paper', min: CONTRAST_MUTED, where: '입력칸 테두리' },
  { fg: 'muted', bg: 'card', min: CONTRAST_MUTED, where: '"광고" 표 테두리' },
  // 퀘스트 의뢰서 종이 (questPaper.ts) — 종이 카드·캐릭터 "지금 의뢰" 표식 칸·계획 칸·이번 주 저녁 칸
  { fg: 'noteInk', bg: 'note', min: CONTRAST_TEXT, where: '퀘스트 종이 이름·보상 숫자 · 저녁 칸 짧은 이름 · 계획 칸 퀘스트 이름' },
  { fg: 'ink', bg: 'note', min: CONTRAST_TEXT, where: '종이 위 "계획에 넣기" 점선 도장 · 고른 저녁 칸 글' },
  { fg: 'ink2', bg: 'note', min: CONTRAST_TEXT, where: '종이 위 계획 도장("목 19시 출발"·"예약"·"수련")' },
  { fg: 'muted', bg: 'note', min: CONTRAST_MUTED, where: '종이 보상 줄 이름("보수"·"보상"·"사례")' },
  { fg: 'noteInk', bg: 'card', min: CONTRAST_TEXT, where: '종이 위 까닭 꼬리표 (카드색 도장)' },
  { fg: 'noteBandInk', bg: 'noteBand', min: CONTRAST_TEXT, where: '헌터 상태창 띠 "[주간 퀘스트] 단련 연속"' },
];

/** 밤 능력치 색(점·막대·칩)이 서야 하는 바탕. 그림 요소라 3:1 */
export const STAT_NIGHT_BACKGROUNDS: readonly ColorKey[] = ['paper', 'pageDeep', 'card', 'track'];

/**
 * 계획 활동 칸 (src/components/plan/parts.tsx toneWash·toneInk와 같은 섞음):
 * 칸 바탕 = 능력치 색 22%(아이콘 타일 18%) + 카드, 아이콘 = 능력치 색 72% + 잉크, 칸 글 = 잉크.
 */
export const TONE_TILE = { slotWash: 22, tileWash: 18, icon: 72 } as const;

/** 활동 칸 바탕: 능력치 색 pct% + 카드 */
export function toneWashOf(c: FPalette, color: string, pct: number): string {
  return mix(color, pct, c.card);
}

const toneInks = new WeakMap<FPalette, Map<string, string>>();

/**
 * 활동 칸 아이콘: 능력치 색 pct% + 잉크. 가장 짙은 칸 바탕(22%) 위에서 3:1이 안 되면 잉크 쪽으로 더 옮긴다
 * (밝은 행운 노랑은 72%로는 낮 칸에서 흐리다).
 */
export function toneInkOf(c: FPalette, color: string, pct: number): string {
  let byPalette = toneInks.get(c);
  if (!byPalette) {
    byPalette = new Map();
    toneInks.set(c, byPalette);
  }
  const key = `${color}|${pct}`;
  let ink = byPalette.get(key);
  if (!ink) {
    const under = toneWashOf(c, color, TONE_TILE.slotWash);
    ink = c.ink;
    for (let p = pct; p >= 0; p -= 4) {
      const candidate = mix(color, p, c.ink);
      if (contrastRatio(candidate, under) >= CONTRAST_MUTED) {
        ink = candidate;
        break;
      }
    }
    byPalette.set(key, ink);
  }
  return ink;
}

/** 밤 윤슬 빛무리: 낮 빛을 바탕에 이만큼만 섞는다 (Hero.tsx와 같은 값) */
export const NIGHT_HALO_MIX = { inner: 20, outer: 12 } as const;
/** 밤 빛무리는 바탕과 이 대비 안에 있어야 한다 — 보이되 어두운 바탕에서 눈부시지 않게 */
export const NIGHT_HALO_RANGE = [1.04, 1.8] as const;
/** 테마 빛무리 중 가장 밝은 값 (시안 F '든든하고 느긋' 안쪽 빛, 테마 빛은 모두 L 94–96) */
const BRIGHTEST_HALO = oklch(96, 0.04, 85);
const DIMMEST_HALO = oklch(94, 0.012, 220);

/** 밤 바탕 위 빛무리 (Hero가 쓴다) */
export function nightHalo(halo: { haloA: string; haloB: string }, page: string): { haloA: string; haloB: string } {
  return { haloA: mix(halo.haloA, NIGHT_HALO_MIX.inner, page), haloB: mix(halo.haloB, NIGHT_HALO_MIX.outer, page) };
}

export interface ContrastResult {
  fg: string;
  bg: string;
  min: number;
  where: string;
  ratio: number;
  ok: boolean;
}

function bgOf(p: FPalette, bg: ContrastRule['bg']): string {
  if (bg === 'glassOverWhite') return over(p.glass, '#ffffff');
  if (bg === 'glassOverBlack') return over(p.glass, '#000000');
  return p[bg];
}

/** 한 벌의 모든 짝을 잰다 (밤이면 능력치 색도) */
export function checkContrast(p: FPalette): ContrastResult[] {
  const results: ContrastResult[] = CONTRAST_RULES.map((rule) => {
    const ratio = contrastRatio(p[rule.fg], bgOf(p, rule.bg));
    return { ...rule, ratio, ok: ratio >= rule.min };
  });
  for (const [stat, color] of Object.entries(p.stats)) {
    if (p.mode === 'night') {
      for (const bg of STAT_NIGHT_BACKGROUNDS) {
        const ratio = contrastRatio(color, p[bg]);
        results.push({ fg: `stats.${stat}`, bg, min: CONTRAST_MUTED, where: '밤 능력치 점·막대·칩', ratio, ok: ratio >= CONTRAST_MUTED });
      }
    }
    const slot = toneWashOf(p, color, TONE_TILE.slotWash);
    const tile = toneWashOf(p, color, TONE_TILE.tileWash);
    const icon = toneInkOf(p, color, TONE_TILE.icon);
    const text = contrastRatio(p.ink, slot);
    results.push({ fg: 'ink', bg: `계획 칸(${stat})`, min: CONTRAST_TEXT, where: '계획 활동 칸 글', ratio: text, ok: text >= CONTRAST_TEXT });
    const glyph = contrastRatio(icon, tile);
    results.push({ fg: `아이콘(${stat})`, bg: `타일(${stat})`, min: CONTRAST_MUTED, where: '계획 활동 아이콘', ratio: glyph, ok: glyph >= CONTRAST_MUTED });
  }
  // 흐린 회색 칸 — 식사·그 밖 계획, 못 했어의 "쉰 시간", 계획과 상관없는 기록 (src/components/plan/parts.tsx toneColor 'muted')
  {
    const slot = toneWashOf(p, p.muted, TONE_TILE.slotWash);
    const text = contrastRatio(p.ink, slot);
    results.push({ fg: 'ink', bg: '계획 칸(흐림)', min: CONTRAST_TEXT, where: '쉰 시간·식사 칸 글', ratio: text, ok: text >= CONTRAST_TEXT });
    const glyph = contrastRatio(toneInkOf(p, p.muted, TONE_TILE.icon), toneWashOf(p, p.muted, TONE_TILE.tileWash));
    results.push({ fg: '아이콘(흐림)', bg: '타일(흐림)', min: CONTRAST_MUTED, where: '쉰 시간·식사 아이콘', ratio: glyph, ok: glyph >= CONTRAST_MUTED });
  }
  if (p.mode === 'night') {
    const [low, high] = NIGHT_HALO_RANGE;
    const bright = contrastRatio(nightHalo({ haloA: BRIGHTEST_HALO, haloB: BRIGHTEST_HALO }, p.paper).haloA, p.paper);
    results.push({ fg: '빛무리(가장 밝은 안쪽)', bg: 'paper', min: low, where: `밤 윤슬 빛무리 ≤ ${high}`, ratio: bright, ok: bright <= high });
    const dim = contrastRatio(nightHalo({ haloA: DIMMEST_HALO, haloB: DIMMEST_HALO }, p.paper).haloB, p.paper);
    results.push({ fg: '빛무리(가장 옅은 바깥)', bg: 'paper', min: low, where: '밤 윤슬 빛무리가 보인다', ratio: dim, ok: dim >= low });
  }
  return results;
}
