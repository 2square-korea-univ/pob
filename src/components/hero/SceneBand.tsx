import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useMemo } from 'react';
import { StyleSheet, View, type ViewProps } from 'react-native';

import { useAppWidth } from '@/components/common/AppColumn';
import { useAppState } from '@/state/AppState';
import { lastScenePlace, sceneArtSource } from '@/theme/sceneArt';
import { useSceneTime } from '@/theme/sceneClock';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useAppTheme } from '@/theme/ThemeContext';
import { SCENE_ASPECT, sceneLightOf, scenePlaceFor } from '../../../packages/shared/src';

import { SCENE_DIM, TIME_LIGHT } from './SceneLayer';

/** 띠 높이 (pt, 화면 맨 위부터): 상태 막대 자리 + 96, 적어도 140 */
export function sceneBandHeight(insetTop: number): number {
  return Math.max(insetTop, 44) + 96;
}
/** 띠 아래쪽 이 비율부터 바탕색으로 흐린다 */
const FADE_FROM = 0.42;

/**
 * 장면 띠 — 오늘·캐릭터가 아닌 큰 화면(계획·광장·일지·기록 결과) 위쪽에 지금 장면을 짧게 잘라 깐다.
 * 장소·때는 오늘 장면과 같다(윤슬 지금 모습·기기 시각). 어디를 자를지는 테마 바탕의 band (띠 가운데 줄),
 * 아래는 바탕색으로 흐린다. 그 위 글은 알약(glass)에 올린다 — 장면이 비쳐도 읽히게.
 *
 * 부모 맨 앞에 두면 부모 위쪽을 채운다 (position absolute). 장면이 없는 테마면 아무것도 그리지 않는다.
 */
export function SceneBand({ height, top = 0, bleed = 0 }: { height: number; top?: number; bleed?: number }) {
  const { look } = useAppTheme();
  const { fColors, surface, dimScene } = useF();
  const { heroMood, heroRecordsStatus } = useAppState();
  const time = useSceneTime();
  const width = useAppWidth();
  const light = sceneLightOf(time);
  const place = heroRecordsStatus === 'loading' ? lastScenePlace() : scenePlaceFor(heroMood.mood);
  const source = useMemo(() => sceneArtSource(look, place, light), [look, place, light]);
  if (!look.scenes || source === null) return null;

  const artH = width / SCENE_ASPECT;
  const center = surface?.band[place] ?? 0.5;
  const artTop = Math.min(0, Math.max(height - artH, height / 2 - center * artH));
  const tint = TIME_LIGHT[time];
  const fadeTop = Math.round(height * FADE_FROM);

  return (
    <View
      style={[styles.band, { top, height, left: -bleed, right: -bleed }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Image
        source={source}
        style={{ position: 'absolute', left: 0, top: artTop, width, height: artH }}
        contentFit="fill"
        accessibilityIgnoresInvertColors
      />
      {tint ? <LinearGradient colors={tint.colors} locations={tint.locations} style={StyleSheet.absoluteFill} /> : null}
      {dimScene ? <View style={[StyleSheet.absoluteFill, { backgroundColor: SCENE_DIM }]} /> : null}
      <LinearGradient
        colors={[`${fColors.paper}00`, `${fColors.paper}c0`, fColors.paper]}
        locations={[0, 0.6, 1]}
        style={{ position: 'absolute', left: 0, right: 0, top: fadeTop, height: height - fadeTop }}
      />
    </View>
  );
}

/** 이 화면 위쪽에 장면 띠가 깔리는지 (테마에 장면이 있으면) */
export function useBanded(): boolean {
  return !!useAppTheme().look.scenes;
}

/**
 * 띠 위 글 받침: 종이색 알약 (오늘 장면 위 날짜 알약과 같은 모양). on이 아니면 받침 없이 그대로.
 */
export function BandPill({ on, style, children, ...rest }: ViewProps & { on: boolean; children: React.ReactNode }) {
  const pill = useFStyles(makePillStyles);
  return (
    <View style={[on && pill.glass, style]} {...rest}>
      {children}
    </View>
  );
}

const makePillStyles = ({ fColors }: FLook) =>
  StyleSheet.create({
    glass: {
      alignSelf: 'flex-start',
      paddingHorizontal: fSpace.sm,
      paddingVertical: fSpace['3xs'],
      borderRadius: fRadius.pill,
      backgroundColor: fColors.glass,
    },
  });

const styles = StyleSheet.create({
  band: {
    position: 'absolute',
    overflow: 'hidden',
    pointerEvents: 'none',
  },
});

/**
 * 장면(띠)이 화면 맨 위에 있을 때 상태 막대 글자: 밤 그림이면 밝게, 낮 그림이면 어둡게.
 * 바탕 때(다크 모드면 늘 밤)와 따로 — 다크 모드의 낮에도 맨 위는 (눌린) 낮 그림이다.
 */
export function SceneStatusBar() {
  const focused = useIsFocused();
  const time = useSceneTime();
  const { look } = useAppTheme();
  if (!focused || !look.scenes) return null;
  return <StatusBar style={sceneLightOf(time) === 'night' ? 'light' : 'dark'} />;
}
