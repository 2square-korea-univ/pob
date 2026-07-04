import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors } from '@/theme/colors';
import { radius, shadows } from '@/theme/spacing';

interface Props {
  stardust: number;
  memoryStones: number;
}

/** 별가루 · 기억석 재화 표시 */
export function CurrencyRow({ stardust, memoryStones }: Props) {
  return (
    <View style={styles.row}>
      <View style={[styles.pill, { borderColor: colors.goldSoft }]}>
        <Text style={styles.emoji}>✨</Text>
        <Text style={styles.label}>별가루</Text>
        <Text style={[styles.value, { color: colors.goldDeep }]}>{stardust.toLocaleString()}</Text>
      </View>
      <View style={[styles.pill, { borderColor: colors.borderLavender }]}>
        <Text style={styles.emoji}>🔮</Text>
        <Text style={styles.label}>기억석</Text>
        <Text style={[styles.value, { color: colors.primary }]}>{memoryStones.toLocaleString()}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 10,
  },
  pill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingVertical: 10,
    ...shadows.soft,
  },
  emoji: {
    fontSize: 14,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  value: {
    fontSize: 15,
    fontWeight: '900',
  },
});
