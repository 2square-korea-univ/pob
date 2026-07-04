import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { PressableScale } from '@/components/common/PressableScale';
import { colors, rarityColor, roleColors } from '@/theme/colors';
import { radius, shadows } from '@/theme/spacing';
import { LootItem } from '@/types';

interface Props {
  item: LootItem;
  onPress?: () => void;
  showQuantity?: boolean;
}

export function RarityStars({ rarity }: { rarity: number }) {
  return (
    <Text style={styles.stars}>
      {'★'.repeat(rarity)}
      <Text style={styles.starsDim}>{'★'.repeat(Math.max(0, 3 - rarity))}</Text>
    </Text>
  );
}

/** 수집형 카드 프레임의 전리품 카드 */
export function LootItemCard({ item, onPress, showQuantity = false }: Props) {
  const palette = roleColors[item.colorRole];
  return (
    <PressableScale onPress={onPress} style={styles.card}>
      <View style={[styles.iconFrame, { backgroundColor: palette.bg }]}>
        <Text style={styles.icon}>{item.icon}</Text>
        {showQuantity && item.quantity > 1 ? (
          <View style={styles.quantityBadge}>
            <Text style={styles.quantityText}>×{item.quantity}</Text>
          </View>
        ) : null}
      </View>
      <Text style={styles.name} numberOfLines={2}>
        {item.name}
      </Text>
      <RarityStars rarity={item.rarity} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.goldSoft,
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 6,
    gap: 6,
    ...shadows.soft,
  },
  iconFrame: {
    width: 52,
    height: 52,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: {
    fontSize: 27,
  },
  quantityBadge: {
    position: 'absolute',
    right: -7,
    bottom: -5,
    backgroundColor: colors.indigo,
    borderRadius: radius.pill,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
  },
  quantityText: {
    color: '#FFF7E6',
    fontSize: 10.5,
    fontWeight: '800',
  },
  name: {
    fontSize: 12.5,
    fontWeight: '700',
    color: colors.textPrimary,
    textAlign: 'center',
    lineHeight: 17,
  },
  stars: {
    fontSize: 11,
    color: rarityColor,
    letterSpacing: 1,
  },
  starsDim: {
    color: colors.border,
  },
});
