import { isRunningInExpoGo, requireOptionalNativeModule } from 'expo';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, useColorScheme, View } from 'react-native';

import { SPLASH_HERO_PT } from '@/theme/firstPaint';
import { getThemePack } from '@/theme/packs';
import { lookOf, useSurfaceMode } from '@/theme/surface';
import type { ThemeId } from '../../../packages/shared/src';

/**
 * 첫 화면 이어받기 (iOS·Android, 2026-12-08). 웹은 HTML 머리가 첫 색을 칠한다 (src/app/+html.tsx).
 *
 * 네이티브 스플래시(app.json)는 그림 한 장이라 기기 모드만 안다 — 노말 낮·밤 바탕 + 가운데 노말 윤슬.
 * iOS는 밤이면 네이티브가 앱을 여는 확대 애니메이션 직후 그 그림을 다크 모습(노말 밤 바탕)으로 겹쳐 옮긴다
 * (modules/night-splash). JS가 뜨자마자 이 그림이 지금 네이티브와 같은 모양으로 그 자리를 이어받고(네이티브를
 * 겹쳐 내린다), 고른 테마 × 지금 때의 바탕(앱 첫 그림과 같은 색)으로 옮긴 뒤, 앱이 그려지면 걷힌다.
 * 그동안 앱은 뒤에서 글꼴·장면을 푼다.
 *
 * - 낮, 노말: 처음부터 같은 색이라 옮길 것 없이 그대로 앱으로 이어진다.
 * - 밝은 기기의 밤: 시스템 확대 애니메이션(시스템이 그리는 종이색 스플래시) 뒤 곧바로 밤 바탕으로 낮아진다.
 *   네이티브 모듈이 없으면(Android·Expo Go) JS가 뜬 뒤 이 그림이 종이색에서 밤 바탕으로 낮춘다.
 * - 다른 테마: 바탕이 그 테마 색으로, 윤슬이 그 테마 윤슬로 함께 옮겨 간다.
 */

/** 네이티브 스플래시 → 이 그림. 같은 그림이라 보이지 않지만, 그림 다듬기가 조금 달라도 묻히게 겹쳐 넘긴다 */
const HANDOFF_MS = 200;
/** 노말 바탕 → 고른 테마 × 지금 때 바탕 */
const TONE_MS = 520;
/** 스플래시 → 앱 첫 그림 */
const VEIL_MS = 280;
/** 윤슬 그림이 이보다 늦게 풀리면 기다리지 않는다 */
const IMAGE_WAIT_MS = 600;

if (!isRunningInExpoGo()) SplashScreen.setOptions({ fade: true, duration: HANDOFF_MS });

/** 네이티브가 밤이라 스플래시를 다크 모습으로 옮겼는지 (iOS 정식·개발 빌드에만 있다) */
const NightSplash = requireOptionalNativeModule<{ isDimmed(): boolean }>('NightSplash');

export function BootSplash({
  themeId,
  appReady,
}: {
  /** 기기에 적어 둔 마지막 테마 (undefined = 아직 읽는 중, null = 없음 → 노말) */
  themeId: ThemeId | null | undefined;
  /** 앱 첫 그림을 그렸다 (글꼴·테마·장면이 다 왔다) */
  appReady: boolean;
}) {
  const scheme = useColorScheme();
  const { mode, light } = useSurfaceMode();
  const [nativeDimmed] = useState(() => NightSplash?.isDimmed() ?? false);
  // 지금 네이티브 스플래시와 같은 그림: 노말 바탕(기기가 다크 모드거나 네이티브가 밤으로 옮겼으면 밤) + 노말 윤슬
  const normal = getThemePack(null);
  const start = lookOf(normal.look, scheme === 'dark' || nativeDimmed ? 'night' : 'day', 'day');
  const startHero = normal.look.hero.lively;
  // 앱 첫 그림의 바탕: 고른 테마 × 지금 때 (SurfaceProvider와 같은 규칙)
  const known = themeId !== undefined;
  const pack = getThemePack(themeId);
  const end = lookOf(pack.look, mode, light);
  const endHero = pack.look.hero.lively;
  const swapHero = endHero !== startHero;

  const [tone] = useState(() => new Animated.Value(0));
  const [veil] = useState(() => new Animated.Value(1));
  const [laidOut, setLaidOut] = useState(false);
  const [startShown, setStartShown] = useState(false);
  const [endShown, setEndShown] = useState(false);
  const [handedOff, setHandedOff] = useState(false);
  const [toneDone, setToneDone] = useState(false);
  const [appShown, setAppShown] = useState(false);
  const [gone, setGone] = useState(false);
  const toneStarted = useRef(false);

  // 1. 같은 그림이 그려지면 네이티브 스플래시를 내린다
  useEffect(() => {
    if (handedOff || !laidOut) return;
    const handOff = () => {
      void SplashScreen.hideAsync();
      setHandedOff(true);
    };
    if (startShown) {
      const frame = requestAnimationFrame(handOff);
      return () => cancelAnimationFrame(frame);
    }
    const timer = setTimeout(handOff, IMAGE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [laidOut, startShown, handedOff]);

  // 2. 테마를 알면 그 바탕·윤슬로 옮긴다 (같은 색·같은 윤슬이면 옮길 것 없음)
  const same = !swapHero && start.fColors.paper === end.fColors.paper;
  const endReady = !swapHero || endShown;
  const toned = handedOff && known && (same || toneDone);
  useEffect(() => {
    if (!handedOff || !known || same || toneStarted.current) return;
    const begin = () => {
      if (toneStarted.current) return;
      toneStarted.current = true;
      Animated.timing(tone, {
        toValue: 1,
        duration: TONE_MS,
        easing: Easing.inOut(Easing.quad),
        useNativeDriver: true,
      }).start(() => setToneDone(true));
    };
    // 테마 윤슬 그림이 풀리기를 잠깐 기다린다
    const timer = setTimeout(begin, endReady ? 0 : IMAGE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [handedOff, known, same, endReady, tone]);

  // 3. 앱이 뒤에서 첫 그림을 그릴 두 프레임을 기다린다
  useEffect(() => {
    if (!appReady) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => setAppShown(true));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [appReady]);

  // 4. 다 옮겼고 앱이 그려졌으면 걷힌다
  useEffect(() => {
    if (!toned || !appShown) return;
    Animated.timing(veil, { toValue: 0, duration: VEIL_MS, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(
      () => setGone(true),
    );
  }, [toned, appShown, veil]);

  // 화면 뒤 바탕도 처음부터 앱 바탕으로 (스플래시가 걷히는 사이 비치지 않게)
  const endPaper = end.fColors.paper;
  useEffect(() => {
    if (known) SystemUI.setBackgroundColorAsync(endPaper).catch(() => {});
  }, [known, endPaper]);

  if (gone) return null;
  const toning = handedOff && known;
  return (
    <Animated.View
      style={[styles.cover, { opacity: veil }]}
      onLayout={() => setLaidOut(true)}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <StatusBar style={toning ? end.statusBar : start.statusBar} animated />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: start.fColors.paper }]} />
      {known && !same ? (
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: endPaper, opacity: tone }]} />
      ) : null}
      <View style={styles.hero}>
        <Animated.Image
          source={startHero}
          style={[styles.heroArt, swapHero ? { opacity: tone.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) } : null]}
          resizeMode="contain"
          fadeDuration={0}
          onLoad={() => setStartShown(true)}
        />
        {known && swapHero ? (
          <Animated.Image
            source={endHero}
            style={[styles.heroArt, styles.over, { opacity: tone }]}
            resizeMode="contain"
            fadeDuration={0}
            onLoad={() => setEndShown(true)}
          />
        ) : null}
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cover: {
    ...StyleSheet.absoluteFill,
    pointerEvents: 'none',
    alignItems: 'center',
    justifyContent: 'center',
  },
  // 네이티브 스플래시처럼 화면 한가운데 (안전 영역이 아니라 화면 전체의 가운데)
  hero: { width: SPLASH_HERO_PT, height: SPLASH_HERO_PT },
  heroArt: { width: SPLASH_HERO_PT, height: SPLASH_HERO_PT },
  over: { position: 'absolute', left: 0, top: 0 },
});
