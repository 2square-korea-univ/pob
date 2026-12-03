import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { LevelPill } from '@/components/f';
import { fColors, fSpace, fType } from '@/theme/f';

import { LineIcon } from '@/components/f/LineIcon';

interface TodayTopProps {
  heading: string;
  level: number;
  progress: number;
  onCalendar: () => void;
  onLevel: () => void;
}

/** 오늘 위쪽 (시안 .top): 날짜, 달력(계획으로), 레벨 알약(캐릭터로) — 그 밖엔 없다 */
export function TodayTop({ heading, level, progress, onCalendar, onLevel }: TodayTopProps) {
  return (
    <View style={styles.top}>
      <Text style={styles.date}>{heading}</Text>
      <View style={styles.go}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="오늘 계획 보기"
          onPress={onCalendar}
          style={({ pressed }) => [styles.cal, pressed && styles.calPressed]}
        >
          <LineIcon name="calendar" size={24} />
        </Pressable>
        <LevelPill level={level} progress={progress} onPress={onLevel} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  top: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: fSpace.sm,
  },
  date: {
    ...fType.label,
    color: fColors.ink2,
  },
  go: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
  },
  cal: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calPressed: {
    backgroundColor: fColors.track,
    transform: [{ translateY: 1 }],
  },
});
