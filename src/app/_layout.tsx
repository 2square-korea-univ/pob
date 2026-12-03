import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';

import { Toast } from '@/components/common/Toast';
import { AppStateProvider } from '@/state/AppState';
import { fColors } from '@/theme/f';
import { useFFonts } from '@/theme/fFonts';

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
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: fColors.paper },
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="adventure/[id]" />
        <Stack.Screen name="bag" />
        <Stack.Screen name="dev/hero" />
      </Stack>
      <Toast />
    </AppStateProvider>
  );
}
