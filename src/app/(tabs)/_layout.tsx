import { Tabs } from 'expo-router';
import React from 'react';

import { BottomNav } from '@/components/common/BottomNav';
import { colors } from '@/theme/colors';

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <BottomNav {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen name="index" options={{ title: '오늘' }} />
      <Tabs.Screen name="journal" options={{ title: '모험일지' }} />
      <Tabs.Screen name="feed" options={{ title: '피드' }} />
      <Tabs.Screen name="character" options={{ title: '캐릭터' }} />
      <Tabs.Screen name="bag" options={{ title: '가방' }} />
    </Tabs>
  );
}
