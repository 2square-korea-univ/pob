import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AdventureHeroCard } from '@/components/adventure/AdventureHeroCard';
import { LootItemCard } from '@/components/adventure/LootItemCard';
import { StatDeltaCard } from '@/components/adventure/StatDeltaCard';
import { TitleBadge } from '@/components/adventure/TitleBadge';
import { MagicalCard } from '@/components/common/MagicalCard';
import { PrimaryButton } from '@/components/common/PrimaryButton';
import { ScreenHeader } from '@/components/common/ScreenHeader';
import { SecondaryButton } from '@/components/common/SecondaryButton';
import { SectionTitle } from '@/components/common/SectionTitle';
import { SkyBackground } from '@/components/common/SkyBackground';
import { useAppState } from '@/state/AppState';
import { colors } from '@/theme/colors';
import { radius, spacing } from '@/theme/spacing';
import { formatKoreanDate } from '@/utils/date';

export default function AdventureResultScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { findAdventure, pendingAdventure, savePrivate, shareToFeed } = useAppState();

  const adventure = findAdventure(id ?? '');
  const isPending = pendingAdventure?.id === adventure?.id;
  // 공유/저장 더블탭 방지 — 한 번 누르면 화면 전환까지 잠근다
  const [actionBusy, setActionBusy] = React.useState(false);

  if (!adventure) {
    return (
      <View style={[styles.missing, { paddingTop: insets.top + 20 }]}>
        <Text style={styles.missingEmoji}>🗺️</Text>
        <Text style={styles.missingText}>이 모험의 기록을 찾지 못했어요.</Text>
        <SecondaryButton label="돌아가기" onPress={() => router.back()} />
      </View>
    );
  }

  const handleShare = () => {
    if (actionBusy) return;
    setActionBusy(true);
    shareToFeed(adventure.id);
    router.replace('/(tabs)/feed');
  };

  const handleSavePrivate = () => {
    if (actionBusy) return;
    setActionBusy(true);
    savePrivate(adventure.id);
    router.replace('/(tabs)/journal');
  };

  return (
    <View style={styles.flex}>
      <SkyBackground height={280} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 6 }]}
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader
          title="오늘의 모험"
          subtitle={formatKoreanDate(adventure.date)}
          onBack={() => router.back()}
          rightIcon="document-text"
          showEmblem={false}
        />

        <AdventureHeroCard theme={adventure.heroTheme} title={adventure.title} />

        {/* 서사 */}
        <MagicalCard style={styles.narrativeCard}>
          {adventure.narrative.map((line) => (
            <View key={line} style={styles.narrativeRow}>
              <Text style={styles.narrativeBullet}>✦</Text>
              <Text style={styles.narrativeLine}>{line}</Text>
            </View>
          ))}
          <View style={styles.moodReadingWrap}>
            <Ionicons name="cloud-outline" size={13} color={colors.textSecondary} />
            <Text style={styles.moodReading}>{adventure.subtitle}</Text>
          </View>
        </MagicalCard>

        {/* 스탯 변화 */}
        <SectionTitle title="모험 중 변화" />
        <View style={styles.statGrid}>
          {adventure.statDeltas.map((delta) => (
            <StatDeltaCard key={delta.key} delta={delta} />
          ))}
        </View>

        {/* 전리품 */}
        <SectionTitle title="오늘의 드랍" />
        <View style={styles.lootRow}>
          {adventure.loot.map((item) => (
            <LootItemCard key={item.id} item={item} />
          ))}
        </View>

        {/* 보상 요약 */}
        <View style={styles.rewardRow}>
          <View style={styles.rewardPill}>
            <Text style={styles.rewardEmoji}>🪙</Text>
            <Text style={styles.rewardGold}>별가루 +{adventure.currencyGained}</Text>
          </View>
          <View style={styles.rewardPill}>
            <Text style={styles.rewardEmoji}>💠</Text>
            <Text style={styles.rewardExp}>EXP +{adventure.xpGained}</Text>
          </View>
        </View>

        <TitleBadge badge={adventure.titleBadge} />

        {/* 프라이버시 안내 — 겁주지 않는 다정한 카피 */}
        {isPending && adventure.privacyWarnings.length > 0 ? (
          <View style={styles.privacyCard}>
            <View style={styles.privacyHeader}>
              <Ionicons name="shield-checkmark" size={16} color={colors.primary} />
              <Text style={styles.privacyTitle}>공유 전 숨기면 좋을 수 있는 정보가 있어요</Text>
            </View>
            {adventure.privacyWarnings.map((warning) => (
              <Text key={warning.kind} style={styles.privacyLine}>
                · {warning.message}
              </Text>
            ))}
            <Text style={styles.privacyFooter}>
              피드에는 판타지로 변환된 이야기만 공유돼요. 원본 기록은 나만 볼 수 있어요.
            </Text>
          </View>
        ) : null}

        {/* 액션 */}
        {isPending ? (
          <View style={styles.actions}>
            <PrimaryButton
              label="피드에 공유"
              icon="share-social"
              disabled={actionBusy}
              onPress={handleShare}
            />
            <SecondaryButton
              label="비공개 저장"
              icon="lock-closed"
              disabled={actionBusy}
              onPress={handleSavePrivate}
            />
          </View>
        ) : (
          <View style={styles.savedChip}>
            <Ionicons
              name={adventure.visibility === 'shared' ? 'people' : 'lock-closed'}
              size={13}
              color={colors.textSecondary}
            />
            <Text style={styles.savedText}>
              {adventure.visibility === 'shared'
                ? '피드에 공유된 모험이에요'
                : '나만 볼 수 있는 모험이에요'}
            </Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    paddingHorizontal: spacing.screenX,
    paddingBottom: 48,
    gap: spacing.lg,
  },
  missing: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    padding: 30,
  },
  missingEmoji: {
    fontSize: 44,
  },
  missingText: {
    fontSize: 15.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  narrativeCard: {
    gap: 10,
  },
  narrativeRow: {
    flexDirection: 'row',
    gap: 9,
    alignItems: 'flex-start',
  },
  narrativeBullet: {
    color: colors.accentGold,
    fontSize: 11,
    lineHeight: 24,
  },
  narrativeLine: {
    flex: 1,
    fontSize: 15,
    lineHeight: 24,
    color: colors.textPrimary,
    fontWeight: '500',
  },
  moodReadingWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  moodReading: {
    flex: 1,
    fontSize: 12.5,
    color: colors.textSecondary,
    fontWeight: '600',
    lineHeight: 18,
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 9,
  },
  lootRow: {
    flexDirection: 'row',
    gap: 9,
  },
  rewardRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 10,
  },
  rewardPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.goldSoft,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  rewardEmoji: {
    fontSize: 13,
  },
  rewardGold: {
    fontSize: 13.5,
    fontWeight: '900',
    color: colors.goldDeep,
  },
  rewardExp: {
    fontSize: 13.5,
    fontWeight: '900',
    color: colors.skyDeep,
  },
  privacyCard: {
    backgroundColor: colors.primarySoft,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderLavender,
    padding: 14,
    gap: 6,
  },
  privacyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  privacyTitle: {
    flex: 1,
    fontSize: 13.5,
    fontWeight: '800',
    color: colors.primaryDark,
    lineHeight: 19,
  },
  privacyLine: {
    fontSize: 12.5,
    color: colors.textPrimary,
    lineHeight: 19,
  },
  privacyFooter: {
    fontSize: 11.5,
    color: colors.textSecondary,
    lineHeight: 17,
    marginTop: 2,
  },
  actions: {
    gap: 10,
    marginTop: 4,
  },
  savedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
  },
  savedText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.textSecondary,
  },
});
