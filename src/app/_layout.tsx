import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React from 'react';

import { Toast } from '@/components/common/Toast';
import { AppStateProvider } from '@/state/AppState';
import { colors } from '@/theme/colors';

export default function RootLayout() {
  return (
    <AppStateProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="adventure/[id]" />
      </Stack>
      <Toast />
    </AppStateProvider>
  );
}
