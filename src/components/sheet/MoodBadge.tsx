import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';

import { HERO_MOOD_COPY, HeroMood } from '@/services/heroMood';
import { fColors, fSpace, fType } from '@/theme/f';

/**
 * 기록 옆 모습 이름표 (시안 character.css .was, journal.css .tag).
 * 윤슬의 말이라 픽셀 글꼴·네모 모서리. now(오늘 기록이 남긴 모습)만 연두 — 연두는 오늘 것에만 쓴다.
 */
export function MoodBadge({ mood, now, style }: { mood: HeroMood; now?: boolean; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.badge, now && styles.now, style]}>
      <Text style={[styles.text, now && styles.nowText]} numberOfLines={1}>
        {HERO_MOOD_COPY[mood].name}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    height: 24,
    justifyContent: 'center',
    paddingHorizontal: fSpace.xs,
    backgroundColor: fColors.track,
    alignSelf: 'flex-start',
  },
  now: {
    backgroundColor: fColors.accent,
  },
  text: {
    ...fType.pixel,
    lineHeight: 16,
    color: fColors.ink2,
  },
  nowText: {
    color: fColors.accentInk,
  },
});
