import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

import { colors } from '@/theme/colors';
import { radius, shadows, spacing } from '@/theme/spacing';

interface Props {
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
  padded?: boolean;
}

/** 아이보리 바탕 + 부드러운 그림자 + 큰 라운드의 기본 카드 */
export function MagicalCard({ style, children, padded = true }: Props) {
  return <View style={[styles.card, padded && styles.padded, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    ...shadows.card,
  },
  padded: {
    padding: spacing.lg,
  },
});
