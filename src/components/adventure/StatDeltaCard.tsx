import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { STAT_VISUALS } from '@/components/adventure/statVisuals';
import { colors, roleColors } from '@/theme/colors';
import { radius, shadows } from '@/theme/spacing';
import { StatDelta } from '@/types';

/** 결과 화면의 스탯 변화 카드 — 피로도(effort)도 다정하게 표현한다 */
export function StatDeltaCard({ delta }: { delta: StatDelta }) {
  const visual = STAT_VISUALS[delta.key];
  const palette = roleColors[visual.role];
  return (
    <View style={styles.card}>
      <View style={[styles.iconCircle, { backgroundColor: palette.bg }]}>
        <Ionicons name={visual.icon as keyof typeof Ionicons.glyphMap} size={19} color={palette.fg} />
      </View>
      <Text style={styles.label}>{delta.label}</Text>
      <Text style={[styles.value, { color: palette.fg }]}>+{delta.delta}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    minWidth: 72,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    paddingVertical: 14,
    gap: 5,
    ...shadows.soft,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  value: {
    fontSize: 19,
    fontWeight: '900',
  },
});
