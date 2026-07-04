import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';

import { MagicalCard } from '@/components/common/MagicalCard';
import { SparkleDecor } from '@/components/common/SparkleDecor';
import { colors } from '@/theme/colors';
import { radius } from '@/theme/spacing';
import { UserProfile } from '@/types';

/** 캐릭터 화면 상단의 프로필 카드 — XP 진행바가 부드럽게 차오른다 */
export function CharacterProfileCard({ profile }: { profile: UserProfile }) {
  const ratio = Math.min(profile.xp / profile.nextLevelXp, 1);
  const [barWidth] = useState(() => new Animated.Value(0));

  useEffect(() => {
    Animated.timing(barWidth, { toValue: ratio, duration: 900, useNativeDriver: false }).start();
  }, [ratio, barWidth]);

  return (
    <MagicalCard style={styles.card}>
      <View style={styles.topRow}>
        {/* 아바타 — 골드 링 안의 모험가 */}
        <LinearGradient colors={[colors.goldSoft, colors.accentGold]} style={styles.avatarRing}>
          <View style={styles.avatarInner}>
            <Text style={styles.avatarEmoji}>{profile.avatar}</Text>
          </View>
        </LinearGradient>

        <View style={styles.info}>
          <View style={styles.nameRow}>
            <Text style={styles.name}>{profile.name}</Text>
            <Ionicons name="pencil" size={13} color={colors.textFaint} />
          </View>
          <View style={styles.classRow}>
            <Ionicons name="shield-half" size={14} color={colors.primary} />
            <Text style={styles.className}>
              Lv.{profile.level} {profile.className}
            </Text>
          </View>
          <Text style={styles.subtitle}>
            오늘도 잘 버텼어요 <Text style={styles.sparkleText}>✦</Text>
          </Text>
        </View>

        <View style={styles.streakChip}>
          <Text style={styles.streakFire}>🔥</Text>
          <View>
            <Text style={styles.streakDays}>{profile.streakDays}일 연속</Text>
            <Text style={styles.streakCaption}>연속 기록 중!</Text>
          </View>
        </View>
      </View>

      {/* XP 진행바 */}
      <View style={styles.xpSection}>
        <View style={styles.xpLabels}>
          <Text style={styles.xpLevel}>Lv.{profile.level}</Text>
          <Text style={styles.xpLevel}>Lv.{profile.level + 1}</Text>
        </View>
        <View style={styles.xpTrack}>
          <Animated.View
            style={[
              styles.xpFill,
              {
                width: barWidth.interpolate({
                  inputRange: [0, 1],
                  outputRange: ['0%', '100%'],
                }),
              },
            ]}
          >
            <LinearGradient
              colors={[colors.primaryLight, colors.primary]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        </View>
        <Text style={styles.xpText}>
          {profile.xp.toLocaleString()} / {profile.nextLevelXp.toLocaleString()} XP
        </Text>
      </View>
      <SparkleDecor style={{ top: 8, right: 10 }} size={10} />
    </MagicalCard>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 14,
  },
  topRow: {
    flexDirection: 'row',
    gap: 12,
  },
  avatarRing: {
    width: 74,
    height: 74,
    borderRadius: 37,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInner: {
    width: 66,
    height: 66,
    borderRadius: 33,
    backgroundColor: colors.skySoft,
    borderWidth: 2,
    borderColor: colors.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarEmoji: {
    fontSize: 32,
  },
  info: {
    flex: 1,
    justifyContent: 'center',
    gap: 3,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  name: {
    fontSize: 20,
    fontWeight: '900',
    color: colors.indigo,
  },
  classRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  className: {
    fontSize: 14,
    fontWeight: '800',
    color: colors.primary,
  },
  subtitle: {
    fontSize: 13,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  sparkleText: {
    color: colors.accentGold,
  },
  streakChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: '#FDF3E3',
    borderWidth: 1,
    borderColor: colors.goldSoft,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  streakFire: {
    fontSize: 16,
  },
  streakDays: {
    fontSize: 12.5,
    fontWeight: '900',
    color: colors.streakFire,
  },
  streakCaption: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.goldDeep,
  },
  xpSection: {
    gap: 5,
  },
  xpLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  xpLevel: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.textSecondary,
  },
  xpTrack: {
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.primarySoft,
    overflow: 'hidden',
  },
  xpFill: {
    height: '100%',
    borderRadius: 5,
    overflow: 'hidden',
  },
  xpText: {
    textAlign: 'center',
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
});
