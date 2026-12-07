import { Stack, useGlobalSearchParams } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import React, { useEffect, useState } from 'react';

import { Toast } from '@/components/common/Toast';
import { AppStateProvider, useAppState } from '@/state/AppState';
import { TutorialProvider } from '@/state/Tutorial';
import { useF } from '@/theme/surface';
import { useFFonts } from '@/theme/fFonts';
import { getThemePack } from '@/theme/packs';
import { preloadScenes, readLastScenePlace } from '@/theme/sceneArt';
import { parseDevHour, sceneTimeNow, setSceneHourForDev } from '@/theme/sceneClock';
import { readLastThemeId, ThemeProvider } from '@/theme/ThemeContext';
import { sceneLightOf, type ThemeId } from '../../packages/shared/src';

void SplashScreen.preventAutoHideAsync();

/** 장면 그림 풀기를 스플래시가 기다리는 최대 시간 (그 뒤에도 풀기는 이어진다) */
const SCENE_PRELOAD_LIMIT_MS = 1200;

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFFonts();
  // 기기에 적어 둔 마지막 테마를 스플래시 동안 읽는다 — 첫 그림부터 그 테마 윤슬 (undefined = 아직 읽는 중).
  // 같은 자리에서 마지막 장소를 읽고, 그 테마의 두 장소 장면을 지금 때 그림으로 풀어 둔다 — 첫 그림부터 장면
  const [lastTheme, setLastTheme] = useState<ThemeId | null | undefined>(undefined);
  useEffect(() => {
    void (async () => {
      const [theme] = await Promise.all([readLastThemeId(), readLastScenePlace()]);
      await preloadScenes(getThemePack(theme).look, sceneLightOf(sceneTimeNow()), SCENE_PRELOAD_LIMIT_MS);
      setLastTheme(theme);
    })();
  }, []);
  useDevSceneHour();
  const ready = (fontsLoaded || !!fontError) && lastTheme !== undefined; // 글꼴을 못 불러와도 시스템 글꼴로 뜬다

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  return (
    <AppStateProvider initialThemeId={lastTheme}>
      <TutorialProvider>
        <AppTheme>
          <Screens />
          <Toast />
        </AppTheme>
      </TutorialProvider>
    </AppStateProvider>
  );
}

/** 쌓인 화면. 화면 뒤 바탕은 테마 바탕 (상태 막대 글자는 SurfaceProvider가 맞춘다) */
function Screens() {
  const { fColors } = useF();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: fColors.paper },
      }}
    >
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="adventure/[id]" />
      <Stack.Screen name="dev/hero" />
    </Stack>
  );
}

/** 개발용: 어느 화면 주소에나 ?hour=7 (또는 hour=off)을 붙이면 장면 시각을 고정한다 */
function useDevSceneHour() {
  const { hour } = useGlobalSearchParams<{ hour?: string }>();
  useEffect(() => {
    if (!__DEV__) return;
    const parsed = parseDevHour(hour);
    if (parsed !== undefined) setSceneHourForDev(parsed);
  }, [hour]);
}

/** 프로필의 테마 → 화면 전체. 서버 프로필이 오기 전에는 기기에 적어 둔 마지막 테마로 시작한 프로필 */
function AppTheme({ children }: { children: React.ReactNode }) {
  const { profile } = useAppState();
  return <ThemeProvider themeId={profile.themeId}>{children}</ThemeProvider>;
}
