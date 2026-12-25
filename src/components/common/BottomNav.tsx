import { Ionicons } from '@expo/vector-icons';
// SDK 57의 expo-router는 react-navigation을 내장(vendored)하므로 여기서 타입을 가져온다
import type { BottomTabBarProps } from 'expo-router/build/react-navigation/bottom-tabs';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/common/ScaledText';
import { usePlazaOpen } from '@/components/plaza/PlazaDoor';
import { fFonts, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

const TABS: Record<string, { label: string; icon: keyof typeof Ionicons.glyphMap }> = {
  index: { label: '오늘', icon: 'home-outline' },
  plan: { label: '계획', icon: 'calendar-outline' },
  plaza: { label: '광장', icon: 'people-outline' },
  character: { label: '캐릭터', icon: 'person-outline' },
  journal: { label: '일지', icon: 'journal-outline' },
};

/** 시안 F 탭바: 테마 탭바 색 바닥, 위 한 줄, 선 아이콘. 지금 탭은 잉크색 굵게, 나머지는 흐리게. */
export function BottomNav({ state, navigation }: BottomTabBarProps) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const insets = useSafeAreaInsets();
  const plazaOpen = usePlazaOpen();

  return (
    <View style={[styles.container, { paddingBottom: Math.max(insets.bottom, fSpace.xs) }]}>
      {state.routes.map((route, index) => {
        const def = TABS[route.name];
        if (!def || (route.name === 'plaza' && !plazaOpen)) return null; // 숨긴 경로 (feed), 광장이 닫힌 나이
        const focused = state.index === index;
        const color = focused ? fColors.ink : fColors.muted;

        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={def.label}
            style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
            onPress={() => {
              const event = navigation.emit({
                type: 'tabPress',
                target: route.key,
                canPreventDefault: true,
              });
              if (!focused && !event.defaultPrevented) {
                navigation.navigate(route.name);
              }
            }}
          >
            <Ionicons name={def.icon} size={24} color={color} />
            <Text style={[styles.label, { color, fontFamily: focused ? fFonts.bold : fFonts.body }]}>
              {def.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const makeStyles = ({ fColors }: FLook) => StyleSheet.create({
  container: {
    flexDirection: 'row',
    backgroundColor: fColors.tabBar,
    borderTopWidth: 1,
    borderTopColor: fColors.rule,
    paddingTop: fSpace.xs,
    paddingHorizontal: fSpace.xs,
  },
  tab: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    gap: fSpace['3xs'],
  },
  pressed: {
    transform: [{ translateY: 1 }],
  },
  label: {
    fontSize: 12,
    lineHeight: 14,
  },
});
