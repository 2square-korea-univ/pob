import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';

import { PressableScale } from '@/components/common/PressableScale';
import { colors } from '@/theme/colors';
import { radius, shadows } from '@/theme/spacing';

interface Props {
  label: string;
  onPress?: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
}

/** 아이보리 배경의 보조 버튼 */
export function SecondaryButton({ label, onPress, icon, style, disabled }: Props) {
  return (
    <PressableScale onPress={onPress} disabled={disabled} style={[styles.button, disabled && { opacity: 0.55 }, style]}>
      <View style={styles.content}>
        {icon ? <Ionicons name={icon} size={17} color={colors.primaryDark} /> : null}
        <Text style={styles.label}>{label}</Text>
      </View>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  button: {
    borderRadius: radius.pill,
    backgroundColor: colors.card,
    borderWidth: 1.5,
    borderColor: colors.borderLavender,
    paddingVertical: 15,
    paddingHorizontal: 22,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.soft,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  label: {
    color: colors.primaryDark,
    fontSize: 16,
    fontWeight: '700',
  },
});
