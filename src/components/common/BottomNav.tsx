import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
// SDK 57의 expo-router는 react-navigation을 내장(vendored)하므로 여기서 타입을 가져온다
import type { BottomTabBarProps } from 'expo-router/build/react-navigation/bottom-tabs';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors } from '@/theme/colors';
import { radius, shadows } from '@/theme/spacing';

interface TabDef {
  label: string;
  icon: (color: string) => React.ReactNode;
}

const TABS: Record<string, TabDef> = {
  index: {
    label: '오늘',
    icon: (color) => <Ionicons name="compass" size={23} color={color} />,
  },
  journal: {
    label: '모험일지',
    icon: (color) => <Ionicons name="book" size={22} color={color} />,
  },
  feed: {
    label: '피드',
    icon: (color) => <Ionicons name="chatbubble-ellipses" size={22} color={color} />,
  },
  character: {
    label: '캐릭터',
    icon: (color) => <MaterialCommunityIcons name="account-star" size={23} color={color} />,
  },
  bag: {
    label: '가방',
    icon: (color) => <MaterialCommunityIcons name="bag-personal" size={22} color={color} />,
  },
};

/** 아이보리 바닥판 + 활성 탭 필 강조의 커스텀 하단 내비게이션 */
export function BottomNav({ state, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.container, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      {state.routes.map((route, index) => {
        const def = TABS[route.name];
        if (!def) return null;
        const focused = state.index === index;
        const color = focused ? colors.primary : colors.textFaint;

        return (
          <Pressable
            key={route.key}
            style={[styles.tab, focused && styles.tabActive]}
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
            {def.icon(color)}
            <Text style={[styles.label, { color: focused ? colors.primary : colors.textSecondary }]}>
              {def.label}
            </Text>
            <Text style={[styles.diamond, { opacity: focused ? 1 : 0 }]}>◆</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 8,
    paddingHorizontal: 10,
    gap: 4,
    ...shadows.card,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingVertical: 7,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: 'transparent',
  },
  tabActive: {
    borderColor: colors.borderLavender,
    backgroundColor: colors.primarySoft,
  },
  label: {
    fontSize: 11,
    fontWeight: '700',
  },
  diamond: {
    fontSize: 6,
    color: colors.primary,
    lineHeight: 7,
  },
});
