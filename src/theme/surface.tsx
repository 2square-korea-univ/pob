import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import React, { createContext, useContext, useEffect } from 'react';
import { Platform, useColorScheme } from 'react-native';

import { sceneLightOf, type SceneLight, type ThemeId } from '../../packages/shared/src';
import { fTypeOf, type FTypeSet } from './f';
import type { ThemeLook, ThemeSurface } from './packs';
import { F_DAY, paletteOf, type FPalette, type SurfaceMode } from './palette';
import { QUEST_PAPER } from './questPaper';
import { useSceneTime } from './sceneClock';

/**
 * 화면 바탕 (2026-12-07) — 테마마다 낮·밤 바탕 색, 옅은 무늬, 장면 띠.
 *
 * - 때는 장면과 같은 때 고르기(sceneClock)를 쓴다: 밤(20–05시)이면 밤 바탕. 기기가 다크 모드면 늘 밤 바탕.
 * - 바탕 꾸러미가 없는 테마는 시안 F 흰 바탕 그대로 (낮·밤 모두).
 * - 부품은 useFStyles(makeStyles)로 스타일을, useF()로 색·글자를 받는다. 스타일은 (만드는 함수 × 바탕) 하나에
 *   한 번만 만든다 — 테마를 갈아입거나 밤이 와도 그 순간 한 번 고른다.
 *
 * 윤슬과 장면 그림은 바탕과 따로다: 장면은 기기 시각만 본다. 다크 모드의 낮에는 낮 장면을 어둡게 눌러
 * 밤 바탕과 잇는다 (dimScene).
 */

export interface FLook {
  themeId: ThemeId;
  mode: SurfaceMode;
  fColors: FPalette;
  fType: FTypeSet;
  /** 무늬·장식·장면 띠 (꾸러미가 없으면 null) */
  surface: ThemeSurface | null;
  /** 낮 장면 그림을 밤 바탕 위에 그린다 (기기 다크 모드의 낮) — 장면을 어둡게 눌러 바탕과 잇는다 */
  dimScene: boolean;
  /** 장면이 없는 화면의 상태 막대 글자 */
  statusBar: 'light' | 'dark';
}

const looks = new Map<string, FLook>();

/** 테마 × 바탕 때 → 바탕 하나 (같은 값이면 같은 객체 — 스타일을 다시 만들지 않게) */
export function lookOf(look: ThemeLook, mode: SurfaceMode, light: SceneLight): FLook {
  const surface = look.surface ?? null;
  const dimScene = !!surface && mode === 'night' && light === 'day';
  const key = `${look.id}|${mode}|${dimScene ? 'dim' : ''}`;
  let found = looks.get(key);
  if (!found) {
    const fColors = surface ? paletteOf(surface[mode], mode, QUEST_PAPER[look.id]?.[mode]) : F_DAY;
    found = {
      themeId: look.id,
      mode: surface ? mode : 'day',
      fColors,
      fType: fTypeOf(fColors),
      surface,
      dimScene,
      statusBar: surface && mode === 'night' ? 'light' : 'dark',
    };
    looks.set(key, found);
  }
  return found;
}

const FALLBACK: FLook = {
  themeId: 'normal',
  mode: 'day',
  fColors: F_DAY,
  fType: fTypeOf(F_DAY),
  surface: null,
  dimScene: false,
  statusBar: 'dark',
};

const SurfaceContext = createContext<FLook>(FALLBACK);

/** 바탕 때: 밤이거나 기기가 다크 모드면 밤 */
export function useSurfaceMode(): { mode: SurfaceMode; light: SceneLight } {
  const light = sceneLightOf(useSceneTime());
  const scheme = useColorScheme();
  return { mode: light === 'night' || scheme === 'dark' ? 'night' : 'day', light };
}

/** 이 안의 화면은 look 테마 바탕으로 그린다 (지금 테마, 옷장 미리보기) */
export function SurfaceProvider({ look, root = false, children }: { look: ThemeLook; root?: boolean; children: React.ReactNode }) {
  const { mode, light } = useSurfaceMode();
  const value = lookOf(look, mode, light);
  const page = value.fColors.paper;
  useEffect(() => {
    if (!root) return;
    // 화면 뒤 바탕(키보드가 올라올 때·화면이 바뀔 때 잠깐 비치는 자리)도 바탕 색으로
    SystemUI.setBackgroundColorAsync(page).catch(() => {});
    // 웹: 홈 화면 웹 앱(iOS)의 상태 막대·브라우저 테두리도 바탕 색으로 (처음 색은 +html.tsx 첫 칠 스크립트)
    if (Platform.OS === 'web') document.querySelector('meta[name="theme-color"]')?.setAttribute('content', page);
  }, [root, page]);
  return (
    <SurfaceContext.Provider value={value}>
      {root ? <StatusBar style={value.statusBar} /> : null}
      {children}
    </SurfaceContext.Provider>
  );
}

/** 지금 자리의 바탕: 색(fColors)·글자(fType)·무늬·띠 */
export function useF(): FLook {
  return useContext(SurfaceContext);
}

const sheets = new WeakMap<object, WeakMap<FLook, unknown>>();

/**
 * 바탕을 따르는 스타일. makeStyles는 파일 맨 아래 한 번 정의한다:
 *   const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({ ... });
 * (만드는 함수 × 바탕)마다 한 번만 만든다.
 */
export function useFStyles<T>(make: (look: FLook) => T): T {
  const look = useF();
  let byLook = sheets.get(make);
  if (!byLook) {
    byLook = new WeakMap();
    sheets.set(make, byLook);
  }
  let styles = byLook.get(look) as T | undefined;
  if (styles === undefined) {
    styles = make(look);
    byLook.set(look, styles);
  }
  return styles;
}
