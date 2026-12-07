import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';

import { Toast } from '@/components/common/Toast';
import { AppStateProvider, useAppState } from '@/state/AppState';
import { TutorialProvider } from '@/state/Tutorial';
import { fColors } from '@/theme/f';
import { useFFonts } from '@/theme/fFonts';
import { ThemeProvider } from '@/theme/ThemeContext';

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFFonts();
  const ready = fontsLoaded || !!fontError; // 글꼴을 못 불러와도 시스템 글꼴로 뜬다

  useEffect(() => {
    if (ready) void SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;

  return (
    <AppStateProvider>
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

/** 프로필의 테마 → 화면 전체. 서버에 닿기 전·오프라인이면 기기에 적어 둔 마지막 테마 */
function AppTheme({ children }: { children: React.ReactNode }) {
  const { profile, mode } = useAppState();
  return (
    <ThemeProvider themeId={profile.themeId} confirmed={mode === 'online'}>
      {children}
    </ThemeProvider>
  );
}
