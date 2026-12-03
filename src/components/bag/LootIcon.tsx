/**
 * 전리품 그림 한 칸. 지금은 카탈로그의 이모지(LootItem.icon)를 쓴다.
 * 픽셀 아이콘(assets/loot/, 전리품 id로 찾는 표)이 들어오면 여기만 바꾼다 — 부르는 쪽은 그대로.
 */
import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';

import type { LootItem } from '@/types';
import { fColors, fRadius } from '@/theme/f';

export function LootIcon({
  item,
  size = 48,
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
  return (
    <View
      style={[styles.box, { width: size, height: size }, tile && styles.tile, style]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Text style={{ fontSize: Math.round(size * 0.62), lineHeight: Math.round(size * 0.8) }}>{item.icon}</Text>
    </View>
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
