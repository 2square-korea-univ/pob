import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { colors, roleColors } from '@/theme/colors';
import { Stat } from '@/types';

/** 능력치 한 줄 — 아이콘 + 라벨 + 진행바 + 수치 */
export function StatBar({ stat, delay = 0 }: { stat: Stat; delay?: number }) {
  const palette = roleColors[stat.colorRole];
  const [width] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.timing(width, {
      toValue: stat.value / 100,
      duration: 700,
      delay,
      useNativeDriver: false,
    }).start();
  }, [stat.value, width, delay]);

  return (
    <View style={styles.row}>
      <View style={[styles.iconCircle, { backgroundColor: palette.bg }]}>
        <Ionicons name={stat.icon as keyof typeof Ionicons.glyphMap} size={14} color={palette.fg} />
      </View>
      <Text style={styles.label}>{stat.label}</Text>
      <View style={styles.track}>
        <Animated.View
          style={[
            styles.fill,
            {
              backgroundColor: colors.primaryLight,
              width: width.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
            },
          ]}
        />
      </View>
      <Text style={styles.value}>{stat.value} / 100</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconCircle: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    width: 34,
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  track: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primarySoft,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 4,
  },
  value: {
    width: 58,
    textAlign: 'right',
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
});
