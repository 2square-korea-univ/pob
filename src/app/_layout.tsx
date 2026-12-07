import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';

import { Toast } from '@/components/common/Toast';
import { AppStateProvider, useAppState } from '@/state/AppState';
import { TutorialProvider } from '@/state/Tutorial';
import { fColors } from '@/theme/f';
import { useFFonts } from '@/theme/fFonts';
import { readLastThemeId, ThemeProvider } from '@/theme/ThemeContext';
import type { ThemeId } from '../../packages/shared/src';

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFFonts();
  // 기기에 적어 둔 마지막 테마를 스플래시 동안 읽는다 — 첫 그림부터 그 테마 윤슬 (undefined = 아직 읽는 중)
  const [lastTheme, setLastTheme] = useState<ThemeId | null | undefined>(undefined);
  useEffect(() => {
    void readLastThemeId().then(setLastTheme);
  }, []);
  const ready = (fontsLoaded || !!fontError) && lastTheme !== undefined; // 글꼴을 못 불러와도 시스템 글꼴로 뜬다

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  return (
    <AppStateProvider initialThemeId={lastTheme}>
      <TutorialProvider>
        <AppTheme>
          <StatusBar style="dark" />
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
          <Toast />
        </AppTheme>
      </TutorialProvider>
    </AppStateProvider>
  );
}

/** 프로필의 테마 → 화면 전체. 서버 프로필이 오기 전에는 기기에 적어 둔 마지막 테마로 시작한 프로필 */
function AppTheme({ children }: { children: React.ReactNode }) {
  const { profile } = useAppState();
  return <ThemeProvider themeId={profile.themeId}>{children}</ThemeProvider>;
}
