/**
 * 전리품 그림 한 칸 — 그리는 자리 테마(useTheme)의 칸 그림(assets/themes/<테마>/loot/<칸>.png).
 * 칸이 아닌 옛 항목(칸이 생기기 전 지어낸 전리품)은 이모지(LootItem.icon)로 그린다.
 *
 * 아이콘은 64칸 격자를 4배로 키운 256px 그림이다. 64의 배수(64·128) 크기로 그려야 픽셀이 고르게 남는다
 * — iOS는 그림을 부드럽게 줄이므로 그 밖의 크기에서는 조금 흐려진다.
 */
import { Image } from 'expo-image';
import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import type { LootItem } from '@/types';
import { fRadius } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';
import { useTheme } from '@/theme/ThemeContext';
import { type CurrencyKey, toLootSlot } from '../../../packages/shared/src';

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
  const styles = useFStyles(makeStyles);
  const { look } = useTheme();
  const slot = toLootSlot(item.id);
  const source = slot ? look.loot[slot] : undefined;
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

/** 별가루·기억석 픽셀 아이콘 (그리는 자리 테마) */
export function CurrencyIcon({ kind, size }: { kind: CurrencyKey; size: number }) {
  const { look } = useTheme();
  return (
    <Image
      source={look.currency[kind]}
      style={{ width: size, height: size }}
      contentFit="contain"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}

const makeStyles = ({ fColors }: FLook) => StyleSheet.create({
  box: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  tile: {
    borderRadius: fRadius.tile,
    backgroundColor: fColors.track,
  },
});
