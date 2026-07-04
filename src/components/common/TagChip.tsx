import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ColorRole, roleColors } from '@/theme/colors';
import { radius } from '@/theme/spacing';

interface Props {
  label: string;
  colorRole?: ColorRole;
  icon?: string; // 이모지
}

/** 스탯/전리품 등을 표시하는 작은 파스텔 태그 */
export function TagChip({ label, colorRole = 'will', icon }: Props) {
  const palette = roleColors[colorRole];
  return (
    <View style={[styles.chip, { backgroundColor: palette.bg }]}>
      {icon ? <Text style={styles.icon}>{icon}</Text> : null}
      <Text style={[styles.label, { color: palette.fg }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radius.pill,
  },
  icon: {
    fontSize: 12,
  },
  label: {
    fontSize: 12.5,
    fontWeight: '700',
  },
});
