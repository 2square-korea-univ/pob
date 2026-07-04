import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LootItemCard } from '@/components/adventure/LootItemCard';
import { MagicalCard } from '@/components/common/MagicalCard';
import { PressableScale } from '@/components/common/PressableScale';
import { ScreenHeader } from '@/components/common/ScreenHeader';
import { SkyBackground } from '@/components/common/SkyBackground';
import { CharacterProfileCard } from '@/components/character/CharacterProfileCard';
import { StatBar } from '@/components/character/StatBar';
import { UnlockCard } from '@/components/character/UnlockCard';
import { WorldMapPreviewCard } from '@/components/character/WorldMapPreviewCard';
import { TITLE_UNLOCKS } from '@/data/mockData';
import { useAppState } from '@/state/AppState';
import { colors } from '@/theme/colors';
import { spacing } from '@/theme/spacing';

export default function CharacterScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { profile, showToast } = useAppState();

  const totalStats = profile.stats.reduce((sum, s) => sum + s.value, 0);
  const inventoryPreview = profile.inventory.slice(0, 4);

  return (
    <View style={styles.flex}>
      <SkyBackground height={250} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 6 }]}
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader
          title="캐릭터"
          rightIcon="musical-notes"
          onRightPress={() => showToast('모험가의 노래는 준비 중이에요 🎵')}
        />

        <CharacterProfileCard profile={profile} />

        {/* 능력치 */}
        <MagicalCard style={styles.statsCard}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>
              능력치 <Text style={styles.sectionSparkle}>✦</Text>
            </Text>
            <Text style={styles.sectionMeta}>
              총 능력치 <Text style={styles.sectionMetaStrong}>⭐ {totalStats.toLocaleString()}</Text>
            </Text>
          </View>
          <View style={styles.statList}>
            {profile.stats.map((stat, index) => (
              <StatBar key={stat.key} stat={stat} delay={index * 70} />
            ))}
          </View>
        </MagicalCard>

        {/* 최근 해금 */}
        <MagicalCard style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>
              최근 해금 <Text style={styles.sectionSparkle}>✦</Text>
            </Text>
            <PressableScale onPress={() => showToast('칭호 도감은 준비 중이에요 🎖️')}>
              <View style={styles.moreLink}>
                <Text style={styles.moreLinkText}>더보기</Text>
                <Ionicons name="chevron-forward" size={12} color={colors.primary} />
              </View>
            </PressableScale>
          </View>
          <View style={styles.unlockRow}>
            {TITLE_UNLOCKS.map((unlock) => (
              <UnlockCard
                key={unlock.name}
                name={unlock.name}
                effect={unlock.effect}
                icon={unlock.icon}
                tint={unlock.tint}
              />
            ))}
          </View>
        </MagicalCard>

        {/* 가방 미리보기 */}
        <MagicalCard style={styles.sectionCard}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionTitleRow}>
              <Ionicons name="bag-handle" size={15} color={colors.goldDeep} />
              <Text style={styles.sectionTitle}>가방</Text>
            </View>
            <PressableScale onPress={() => router.push('/(tabs)/bag')}>
              <View style={styles.moreLink}>
                <Text style={styles.moreLinkText}>전체 보기</Text>
                <Ionicons name="chevron-forward" size={12} color={colors.primary} />
              </View>
            </PressableScale>
          </View>
          <View style={styles.inventoryRow}>
            {inventoryPreview.map((item) => (
              <LootItemCard
                key={item.id}
                item={item}
                showQuantity
                onPress={() => router.push('/(tabs)/bag')}
              />
            ))}
          </View>
        </MagicalCard>

        <WorldMapPreviewCard areas={profile.worldAreas} />

        <Text style={styles.footerCopy}>오늘도 잘 버텼어요 — 그게 가장 큰 성장이에요 ✦</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  content: {
    paddingHorizontal: spacing.screenX,
    paddingBottom: 40,
    gap: spacing.lg,
  },
  statsCard: {
    gap: 14,
  },
  sectionCard: {
    gap: 12,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionTitle: {
    fontSize: 16.5,
    fontWeight: '900',
    color: colors.indigo,
  },
  sectionSparkle: {
    color: colors.accentGold,
    fontSize: 12,
  },
  sectionMeta: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  sectionMetaStrong: {
    color: colors.goldDeep,
    fontWeight: '900',
    fontSize: 13.5,
  },
  statList: {
    gap: 11,
  },
  moreLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  moreLinkText: {
    fontSize: 12.5,
    fontWeight: '800',
    color: colors.primary,
  },
  unlockRow: {
    flexDirection: 'row',
    gap: 9,
  },
  inventoryRow: {
    flexDirection: 'row',
    gap: 9,
  },
  footerCopy: {
    textAlign: 'center',
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 2,
  },
});
