import { Ionicons } from '@expo/vector-icons';
// SDK 57의 expo-router는 react-navigation을 내장(vendored)하므로 여기서 타입을 가져온다
import type { BottomTabBarProps } from 'expo-router/build/react-navigation/bottom-tabs';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/common/ScaledText';
import { useTutorial } from '@/state/Tutorial';
import { fFonts, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import type { TutorialStep } from '../../../packages/shared/src';

const TABS: Record<string, { label: string; icon: keyof typeof Ionicons.glyphMap }> = {
  index: { label: '오늘', icon: 'home-outline' },
  plan: { label: '계획', icon: 'calendar-outline' },
  plaza: { label: '광장', icon: 'people-outline' },
  character: { label: '캐릭터', icon: 'person-outline' },
  journal: { label: '일지', icon: 'journal-outline' },
};

/** 튜토리얼 단계를 하는 탭 — 안내 중인 단계가 남았으면 작은 잉크 점 */
const TAB_STEP: Partial<Record<string, TutorialStep>> = {
  plan: 'plan',
  plaza: 'plaza',
  journal: 'journal',
  character: 'shelf',
};

/** 시안 F 탭바: 테마 탭바 색 바닥, 위 한 줄, 선 아이콘. 지금 탭은 잉크색 굵게, 나머지는 흐리게. */
export function BottomNav({ state, navigation }: BottomTabBarProps) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const insets = useSafeAreaInsets();
  const tutorial = useTutorial();

  return (
    <View style={[styles.container, { paddingBottom: Math.max(insets.bottom, fSpace.xs) }]}>
      {state.routes.map((route, index) => {
        const def = TABS[route.name];
        if (!def) return null; // 숨긴 경로 (feed)
        const focused = state.index === index;
        const color = focused ? fColors.ink : fColors.muted;
        const step = TAB_STEP[route.name];
        const todo = !!step && tutorial.hint(step);

        return (
          <Pressable
            key={route.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={todo ? `${def.label}, 해 볼 것 있음` : def.label}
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
            <View>
              <Ionicons name={def.icon} size={24} color={color} />
              {todo ? <View style={styles.todo} /> : null}
            </View>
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
  // 튜토리얼에서 해 볼 것이 남은 탭: 아이콘 오른쪽 위 작은 잉크 네모 (연두는 오늘 얻은 것에만)
  todo: {
    position: 'absolute',
    top: 0,
    right: -4,
    width: 6,
    height: 6,
    backgroundColor: fColors.ink,
  },
});
