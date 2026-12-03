import { Tabs } from 'expo-router';
import React from 'react';

import { BottomNav } from '@/components/common/BottomNav';
import { fColors } from '@/theme/f';

/**
 * 시안 F 5탭: 오늘 · 계획 · 광장 · 캐릭터 · 일지.
 * feed(옛 피드)는 탭에서 뺐지만 지우지 않았다 — 공유 흐름이 광장으로 옮겨질 때까지 경로만 남긴다.
 * 가방은 탭이 아니라 캐릭터 화면에서 들어가는 쌓인 화면(src/app/bag.tsx)이다.
 */
export default function TabsLayout() {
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
      <Tabs.Screen name="feed" options={{ title: '피드', href: null }} />
    </Tabs>
  );
}
