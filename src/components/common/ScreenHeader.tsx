import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { PressableScale } from '@/components/common/PressableScale';
import { colors } from '@/theme/colors';
import { shadows, spacing } from '@/theme/spacing';
import { typography } from '@/theme/typography';

interface Props {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  rightIcon?: keyof typeof Ionicons.glyphMap;
  onRightPress?: () => void;
  showEmblem?: boolean;
}

/** 나침반 엠블럼이 있는 중앙 정렬 스크린 헤더 */
export function ScreenHeader({ title, subtitle, onBack, rightIcon, onRightPress, showEmblem = true }: Props) {
  return (
    <View style={styles.container}>
      <View style={styles.side}>
        {onBack ? (
          <PressableScale onPress={onBack} style={styles.roundButton}>
            <Ionicons name="chevron-back" size={20} color={colors.primaryDark} />
          </PressableScale>
        ) : null}
      </View>
      <View style={styles.center}>
        <View style={styles.titleRow}>
          {showEmblem ? (
            <View style={styles.emblem}>
              <Ionicons name="compass" size={17} color={colors.accentGold} />
            </View>
          ) : null}
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.sparkle}>✦</Text>
        </View>
        {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
      </View>
      <View style={styles.side}>
        {rightIcon ? (
          <PressableScale onPress={onRightPress} style={[styles.roundButton, styles.rightButton]}>
            <Ionicons name={rightIcon} size={18} color={colors.goldDeep} />
          </PressableScale>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.screenX,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
  },
  side: {
    width: 44,
    alignItems: 'center',
  },
  center: {
    flex: 1,
    alignItems: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  emblem: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.goldSoft,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.soft,
  },
  title: {
    ...typography.display,
    fontSize: 24,
    color: colors.indigo,
  },
  sparkle: {
    color: colors.accentGold,
    fontSize: 13,
  },
  subtitle: {
    ...typography.caption,
    color: colors.primary,
    marginTop: 3,
    fontWeight: '700',
  },
  roundButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadows.soft,
  },
  rightButton: {
    borderColor: colors.goldSoft,
  },
});
