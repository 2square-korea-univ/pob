import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { ActivityIndicator, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';

import { PressableScale } from '@/components/common/PressableScale';
import { colors } from '@/theme/colors';
import { radius, shadows } from '@/theme/spacing';

interface Props {
  label: string;
  onPress?: () => void;
  icon?: keyof typeof Ionicons.glyphMap;
  style?: StyleProp<ViewStyle>;
  sparkles?: boolean;
  loading?: boolean;
  disabled?: boolean;
}

/** 라벤더 그라디언트의 메인 CTA 버튼 */
export function PrimaryButton({ label, onPress, icon, style, sparkles = true, loading, disabled }: Props) {
  const inactive = loading || disabled;
  return (
    <PressableScale onPress={onPress} disabled={inactive} style={[styles.wrapper, style]}>
      <LinearGradient
        colors={inactive ? [colors.primaryLight, colors.primaryLight] : [colors.primaryLight, colors.primary]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.gradient}
      >
        {sparkles && !loading ? <Text style={[styles.deco, { left: 16 }]}>✦ ⋆</Text> : null}
        <View style={styles.content}>
          {loading ? (
            <ActivityIndicator size="small" color="#fff" />
          ) : icon ? (
            <Ionicons name={icon} size={19} color="#fff" />
          ) : null}
          <Text style={styles.label}>{label}</Text>
        </View>
        {sparkles && !loading ? <Text style={[styles.deco, { right: 16 }]}>⋆ ✦</Text> : null}
      </LinearGradient>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    borderRadius: radius.pill,
    ...shadows.cta,
  },
  gradient: {
    borderRadius: radius.pill,
    paddingVertical: 16,
    paddingHorizontal: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  label: {
    color: colors.textOnPrimary,
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  deco: {
    position: 'absolute',
    color: 'rgba(255,255,255,0.65)',
    fontSize: 12,
    top: '50%',
  },
});
