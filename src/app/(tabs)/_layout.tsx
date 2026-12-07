import { Tabs } from 'expo-router';
import React from 'react';

import { BottomNav } from '@/components/common/BottomNav';
import { useF } from '@/theme/surface';

/**
 * 시안 F 5탭: 오늘 · 계획 · 광장 · 캐릭터 · 일지.
 * 가방은 탭이 아니라 캐릭터 화면에서 들어가는 쌓인 화면(src/app/bag.tsx)이다 — 자리는 아직 정하는 중.
 */
export default function TabsLayout() {
  const { fColors } = useF();
  return (
    <Tabs
      tabBar={(props) => <BottomNav {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: fColors.paper },
      }}
    >
      <Tabs.Screen name="index" options={{ title: '오늘' }} />
      <Tabs.Screen name="plan" options={{ title: '계획' }} />
      <Tabs.Screen name="plaza" options={{ title: '광장' }} />
      <Tabs.Screen name="character" options={{ title: '캐릭터' }} />
      <Tabs.Screen name="journal" options={{ title: '일지' }} />
    </Tabs>
  );
}
