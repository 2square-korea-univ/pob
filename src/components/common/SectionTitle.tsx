import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors } from '@/theme/colors';
import { typography } from '@/theme/typography';

/** "─── ✦ 제목 ✦ ───" 형태의 섹션 구분 타이틀 */
export function SectionTitle({ title }: { title: string }) {
  return (
    <View style={styles.row}>
      <View style={styles.line} />
      <Text style={styles.sparkle}>✦</Text>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.sparkle}>✦</Text>
      <View style={styles.line} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginVertical: 6,
  },
  line: {
    flex: 1,
    height: 1,
    backgroundColor: colors.borderLavender,
  },
  sparkle: {
    color: colors.accentGold,
    fontSize: 10,
  },
  title: {
    ...typography.heading,
    color: colors.primaryDark,
    fontSize: 16,
  },
});
