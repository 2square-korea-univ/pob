import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { colors, roleColors } from '@/theme/colors';
import { radius, shadows } from '@/theme/spacing';

interface Props {
  name: string;
  effect: string;
  icon: keyof typeof Ionicons.glyphMap;
  tint: 'will' | 'mind' | 'recovery';
}

/** 최근 해금된 칭호 카드 */
export function UnlockCard({ name, effect, icon, tint }: Props) {
  const palette = roleColors[tint];
  return (
    <View style={[styles.card, { backgroundColor: palette.bg }]}>
      <Ionicons name={icon} size={20} color={palette.fg} />
      <Text style={[styles.name, { color: colors.textPrimary }]} numberOfLines={2}>
        {name}
      </Text>
      <Text style={[styles.effect, { color: palette.fg }]}>{effect}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.7)',
    paddingVertical: 13,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 5,
    ...shadows.soft,
  },
  name: {
    fontSize: 12.5,
    fontWeight: '800',
    textAlign: 'center',
    lineHeight: 17,
  },
  effect: {
    fontSize: 11,
    fontWeight: '700',
  },
});
