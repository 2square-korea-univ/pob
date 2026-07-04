import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { PressableScale } from '@/components/common/PressableScale';
import { colors, ColorRole, roleColors } from '@/theme/colors';

interface Props {
  name: string;
  avatar: string;
  colorRole: ColorRole;
  isMe?: boolean;
  online?: boolean;
  onPress?: () => void;
}

/** 피드 상단 스토리 아바타 — 그라디언트 링 + 이모지 아바타 */
export function StoryAvatar({ name, avatar, colorRole, isMe, online, onPress }: Props) {
  const palette = roleColors[colorRole];
  return (
    <PressableScale onPress={onPress} style={styles.container}>
      <LinearGradient
        colors={isMe ? [colors.primaryLight, colors.primary] : [palette.fg, palette.bg]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={styles.ring}
      >
        <View style={[styles.inner, { backgroundColor: palette.bg }]}>
          <Text style={styles.avatar}>{avatar}</Text>
        </View>
      </LinearGradient>
      {isMe ? (
        <View style={styles.plusBadge}>
          <Text style={styles.plusText}>＋</Text>
        </View>
      ) : null}
      {online ? <View style={styles.onlineDot} /> : null}
      <Text style={[styles.name, isMe && { color: colors.primary }]} numberOfLines={1}>
        {name}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    width: 68,
  },
  ring: {
    width: 62,
    height: 62,
    borderRadius: 31,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inner: {
    width: 55,
    height: 55,
    borderRadius: 27.5,
    borderWidth: 2.5,
    borderColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: {
    fontSize: 26,
  },
  plusBadge: {
    position: 'absolute',
    top: -2,
    right: 3,
    width: 19,
    height: 19,
    borderRadius: 10,
    backgroundColor: colors.primary,
    borderWidth: 1.5,
    borderColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plusText: {
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
    lineHeight: 13,
  },
  onlineDot: {
    position: 'absolute',
    right: 8,
    top: 46,
    width: 11,
    height: 11,
    borderRadius: 6,
    backgroundColor: colors.success,
    borderWidth: 2,
    borderColor: colors.card,
  },
  name: {
    marginTop: 5,
    fontSize: 12,
    fontWeight: '600',
    color: colors.textSecondary,
  },
});
