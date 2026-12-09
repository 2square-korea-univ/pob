import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { LevelPill } from '@/components/f';
import { fRadius, fSpace } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';

import { LineIcon } from '@/components/f/LineIcon';

interface TodayTopProps {
  heading: string;
  level: number;
  progress: number;
  onCalendar: () => void;
  onLevel: () => void;
  /** 장면 위에 뜬다 — 날짜와 달력에 반투명 종이 알약을 깐다 */
  onScene?: boolean;
}

/** 오늘 위쪽 (시안 .top): 날짜, 달력(계획으로), 레벨 알약(캐릭터로) — 그 밖엔 없다 */
export function TodayTop({ heading, level, progress, onCalendar, onLevel, onScene = false }: TodayTopProps) {
  const styles = useFStyles(makeStyles);
  return (
    <View style={styles.top}>
      <Text style={[styles.date, onScene && styles.datePill]}>{heading}</Text>
      <View style={styles.go}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="오늘 계획 보기"
          onPress={onCalendar}
          style={({ pressed }) => [styles.cal, onScene && styles.glass, pressed && styles.calPressed]}
        >
          <LineIcon name="calendar" size={24} />
        </Pressable>
        <LevelPill level={level} progress={progress} onPress={onLevel} />
      </View>
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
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
  // 장면 위: 종이색 알약 (장면이 비쳐도 글이 읽히게)
  datePill: {
    color: fColors.ink,
    paddingHorizontal: fSpace.sm,
    paddingVertical: fSpace.xs,
    borderRadius: fRadius.pill,
    overflow: 'hidden',
    backgroundColor: fColors.glass,
  },
  glass: {
    backgroundColor: fColors.glass,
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
