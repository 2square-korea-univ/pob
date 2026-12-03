import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LootItemCard } from '@/components/adventure/LootItemCard';
import { PressableScale } from '@/components/common/PressableScale';
import { ScreenHeader } from '@/components/common/ScreenHeader';
import { SkyBackground } from '@/components/common/SkyBackground';
import { CurrencyRow } from '@/components/inventory/CurrencyRow';
import { ItemDetailSheet } from '@/components/inventory/ItemDetailSheet';
import { useAppState } from '@/state/AppState';
import { colors } from '@/theme/colors';
import { radius, shadows, spacing } from '@/theme/spacing';
import { LootItem } from '@/types';

const FILTERS: { id: 'all' | LootItem['category']; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'equipment', label: '장비' },
  { id: 'consumable', label: '소모품' },
  { id: 'memory', label: '기억' },
  { id: 'title', label: '칭호' },
];

/**
 * 가방(전리품). 시안 F에서 어디에 둘지 아직 정하지 않아 탭에서 빼고, 캐릭터 화면에서 들어오는 쌓인 화면으로 둔다.
 * 모양은 옛 코지 테마 그대로 — 자리가 정해지면 그때 옮긴다.
 */
export default function BagScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { profile, refreshInventory } = useAppState();

  const [filter, setFilter] = useState<'all' | LootItem['category']>('all');
  const [selectedItem, setSelectedItem] = useState<LootItem | null>(null);

  useFocusEffect(
    useCallback(() => {
      void refreshInventory();
    }, [refreshInventory]),
  );

  /** 보유 칭호를 가방에서 볼 수 있는 아이템 형태로 변환 */
  const titleItems: LootItem[] = useMemo(
    () =>
      profile.titles.map((title, index) => ({
        id: `title-${index}`,
        name: title,
        description: '모험으로 얻은 칭호',
        rarity: 2,
        icon: '🎖️',
        quantity: 1,
        source: '특별한 하루를 기록하면 해금',
        flavorText: `“${title}” — 그날의 당신을 기억하는 이름.`,
        category: 'title',
        colorRole: 'will',
      })),
    [profile.titles],
  );

  const items = useMemo(() => {
    const all = [...profile.inventory, ...titleItems];
    if (filter === 'all') return all;
    return all.filter((item) => item.category === filter);
  }, [profile.inventory, titleItems, filter]);

  return (
    <View style={styles.flex}>
      <SkyBackground height={230} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 6 }]}
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader title="가방" onBack={() => router.back()} />

        <CurrencyRow stardust={profile.stardust} memoryStones={profile.memoryStones} />

        {/* 필터 칩 */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {FILTERS.map((option) => {
            const active = option.id === filter;
            return (
              <PressableScale
                key={option.id}
                onPress={() => setFilter(option.id)}
                style={[styles.filterChip, active && styles.filterChipActive]}
              >
                <Text style={[styles.filterLabel, active && styles.filterLabelActive]}>
                  {option.label}
                </Text>
              </PressableScale>
            );
          })}
        </ScrollView>

        {/* 아이템 그리드 */}
        {items.length === 0 ? (
          <View style={styles.emptyBox}>
            <Text style={styles.emptyEmoji}>🕯️</Text>
            <Text style={styles.emptyText}>이 칸은 아직 비어 있어요.{'\n'}내일의 모험이 채워줄 거예요.</Text>
          </View>
        ) : (
          <View style={styles.grid}>
            {items.map((item) => (
              <View key={item.id} style={styles.gridCell}>
                <LootItemCard item={item} showQuantity onPress={() => setSelectedItem(item)} />
              </View>
            ))}
          </View>
        )}

        <Text style={styles.footerCopy}>모든 아이템에는 당신의 하루가 깃들어 있어요 ✦</Text>
      </ScrollView>

      <ItemDetailSheet item={selectedItem} onClose={() => setSelectedItem(null)} />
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
    paddingBottom: 40,
    gap: spacing.md,
  },
  filterRow: {
    gap: 8,
    paddingVertical: 2,
  },
  filterChip: {
    borderRadius: radius.pill,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 8,
    ...shadows.soft,
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterLabel: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  filterLabelActive: {
    color: '#FFF9EC',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  gridCell: {
    // 3열 그리드 — 3×30.5% + 갭 2×10px가 모든 일반 기기 폭에서 한 줄에 들어가도록
    width: '30.5%',
    flexGrow: 1,
    maxWidth: '32%',
  },
  emptyBox: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 40,
  },
  emptyEmoji: {
    fontSize: 36,
  },
  emptyText: {
    textAlign: 'center',
    fontSize: 14,
    lineHeight: 22,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  footerCopy: {
    textAlign: 'center',
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 6,
  },
});
