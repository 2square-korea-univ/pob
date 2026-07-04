import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';

import { RarityStars } from '@/components/adventure/LootItemCard';
import { SparkleDecor } from '@/components/common/SparkleDecor';
import { colors, roleColors } from '@/theme/colors';
import { radius, shadows, spacing } from '@/theme/spacing';
import { LootItem } from '@/types';

const CATEGORY_LABELS: Record<LootItem['category'], string> = {
  equipment: '장비',
  consumable: '소모품',
  memory: '기억',
  title: '칭호',
};

interface Props {
  item: LootItem | null;
  onClose: () => void;
}

/** 아이템 상세 바텀 시트 — 플레이버 텍스트와 획득 조건을 보여준다 */
export function ItemDetailSheet({ item, onClose }: Props) {
  return (
    <Modal visible={!!item} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      {item ? (
        <View style={styles.sheet}>
          <View style={styles.handle} />

          <View style={[styles.iconFrame, { backgroundColor: roleColors[item.colorRole].bg }]}>
            <Text style={styles.icon}>{item.icon}</Text>
            <SparkleDecor style={{ top: 6, right: 8 }} size={11} />
            <SparkleDecor style={{ bottom: 10, left: 8 }} size={8} delay={700} />
          </View>

          <View style={styles.categoryChip}>
            <Text style={styles.categoryText}>{CATEGORY_LABELS[item.category]}</Text>
          </View>
          <Text style={styles.name}>{item.name}</Text>
          <RarityStars rarity={item.rarity} />

          <Text style={styles.flavor}>“{item.flavorText}”</Text>

          <View style={styles.metaCard}>
            <View style={styles.metaRow}>
              <Ionicons name="trail-sign" size={15} color={colors.primary} />
              <Text style={styles.metaLabel}>획득 조건</Text>
              <Text style={styles.metaValue}>{item.source}</Text>
            </View>
            <View style={styles.metaDivider} />
            <View style={styles.metaRow}>
              <Ionicons name="cube" size={15} color={colors.goldDeep} />
              <Text style={styles.metaLabel}>보유 수량</Text>
              <Text style={styles.metaValue}>×{item.quantity}</Text>
            </View>
          </View>

          <Pressable style={styles.closeButton} onPress={onClose}>
            <Text style={styles.closeLabel}>가방에 넣어두기</Text>
          </Pressable>
        </View>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(43,38,80,0.35)',
  },
  sheet: {
    backgroundColor: colors.card,
    borderTopLeftRadius: radius.xl + 4,
    borderTopRightRadius: radius.xl + 4,
    paddingHorizontal: spacing.xl,
    paddingTop: 10,
    paddingBottom: 40,
    alignItems: 'center',
    gap: 8,
    ...shadows.card,
  },
  handle: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.border,
    marginBottom: 10,
  },
  iconFrame: {
    width: 92,
    height: 92,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.goldSoft,
    marginBottom: 4,
  },
  icon: {
    fontSize: 46,
  },
  categoryChip: {
    backgroundColor: colors.primarySoft,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  categoryText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.primary,
  },
  name: {
    fontSize: 21,
    fontWeight: '900',
    color: colors.indigo,
  },
  flavor: {
    fontSize: 14.5,
    color: colors.textPrimary,
    textAlign: 'center',
    lineHeight: 23,
    marginTop: 6,
    marginBottom: 4,
    paddingHorizontal: 8,
    fontStyle: 'italic',
  },
  metaCard: {
    alignSelf: 'stretch',
    backgroundColor: colors.cardAlt,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 10,
    marginTop: 6,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  metaDivider: {
    height: 1,
    backgroundColor: colors.border,
  },
  metaLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
    width: 62,
  },
  metaValue: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: colors.textPrimary,
    lineHeight: 19,
  },
  closeButton: {
    alignSelf: 'stretch',
    marginTop: 14,
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingVertical: 14,
    alignItems: 'center',
    ...shadows.cta,
  },
  closeLabel: {
    color: '#FFF9EC',
    fontSize: 15.5,
    fontWeight: '800',
  },
});
