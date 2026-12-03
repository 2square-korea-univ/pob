import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Hero } from '@/components/hero';
import { useAppState } from '@/state/AppState';
import { fColors, fSpace, fType } from '@/theme/f';

/** 아직 시안 F로 옮기지 않은 탭의 빈 자리 화면 (계획·광장 레인이 바꾼다) */
export function FPlaceholder({ title, line, sub }: { title: string; line: string; sub: string }) {
  const insets = useSafeAreaInsets();
  const { heroMood } = useAppState();
  return (
    <View style={[styles.root, { paddingTop: insets.top + fSpace.sm }]}>
      <Text style={fType.screenTitle} accessibilityRole="header">
        {title}
      </Text>
      <View style={styles.center}>
        <Hero mood={heroMood.mood} size={160} stageHeight={184} />
        <Text style={[fType.heading, styles.text]}>{line}</Text>
        <Text style={[fType.caption, styles.text]}>{sub}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: fColors.paper,
    paddingHorizontal: fSpace.md,
  },
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: fSpace.xs,
    paddingBottom: fSpace['2xl'],
  },
  text: {
    textAlign: 'center',
  },
});
