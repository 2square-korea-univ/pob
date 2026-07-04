import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { SparkleDecor } from '@/components/common/SparkleDecor';
import { colors } from '@/theme/colors';
import { radius, shadows } from '@/theme/spacing';

interface Props {
  badge: string;
  caption?: string;
}

/** "오늘의 칭호" 배지 카드 */
export function TitleBadge({ badge, caption = '오늘의 칭호' }: Props) {
  return (
    <LinearGradient
      colors={[colors.primarySoft, '#E3DBFA']}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={styles.card}
    >
      <View style={styles.emblem}>
        <LinearGradient colors={[colors.primary, colors.primaryDark]} style={styles.emblemInner}>
          <Ionicons name="ribbon" size={22} color={colors.goldSoft} />
        </LinearGradient>
      </View>
      <View style={styles.textArea}>
        <Text style={styles.caption}>{caption}</Text>
        <Text style={styles.badge}>{badge}</Text>
      </View>
      <SparkleDecor style={{ top: 10, right: 14 }} size={12} />
      <SparkleDecor style={{ bottom: 12, right: 44 }} size={8} delay={800} />
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderLavender,
    padding: 16,
    ...shadows.soft,
  },
  emblem: {
    ...shadows.soft,
  },
  emblemInner: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.goldSoft,
  },
  textArea: {
    flex: 1,
  },
  caption: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
    marginBottom: 3,
  },
  badge: {
    fontSize: 18,
    fontWeight: '900',
    color: colors.primaryDark,
  },
});
