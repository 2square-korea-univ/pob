/**
 * 전리품 그림 한 칸 — 픽셀 아이콘(assets/loot/, 전리품 id로 찾는 표 src/data/lootIcons.ts).
 * 아이콘이 없는 id(서버·LLM이 카탈로그 밖 이름을 준 경우)는 카탈로그 이모지(LootItem.icon)로 그린다.
 *
 * 아이콘은 64칸 격자를 4배로 키운 256px 그림이다. 64의 배수(64·128) 크기로 그려야 픽셀이 고르게 남는다
 * — iOS는 그림을 부드럽게 줄이므로 그 밖의 크기에서는 조금 흐려진다.
 */
import { Image } from 'expo-image';
import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';

import { CURRENCY_ICONS, lootIconFor } from '@/data/lootIcons';
import type { LootItem } from '@/types';
import { fColors, fRadius } from '@/theme/f';

/** 픽셀이 고르게 남는 그림 크기 */
export const LOOT_ICON_SIZE = 64;

export function LootIcon({
  item,
  size = LOOT_ICON_SIZE,
  tile = true,
  style,
}: {
  item: Pick<LootItem, 'id' | 'icon'>;
  /** 그림 상자 크기(pt) */
  size?: number;
  /** 회색 네모 바탕을 깔지 (가방 칸). 바닥에 떨어진 아이템·선반은 바탕 없이 */
  tile?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const source = lootIconFor(item.id);
  return (
    <View
      style={[styles.box, { width: size, height: size }, tile && styles.tile, style]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {source ? (
        <Image source={source} style={{ width: size, height: size }} contentFit="contain" />
      ) : (
        <Text style={{ fontSize: Math.round(size * 0.62), lineHeight: Math.round(size * 0.8) }}>{item.icon}</Text>
      )}
    </View>
  );
}

/** 별가루·기억석 픽셀 아이콘 */
export function CurrencyIcon({ kind, size }: { kind: keyof typeof CURRENCY_ICONS; size: number }) {
  return (
    <Image
      source={CURRENCY_ICONS[kind]}
      style={{ width: size, height: size }}
      contentFit="contain"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}

const styles = StyleSheet.create({
  box: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  tile: {
    borderRadius: fRadius.tile,
    backgroundColor: fColors.track,
  },
});
