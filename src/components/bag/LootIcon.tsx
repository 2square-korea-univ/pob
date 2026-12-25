/**
 * 전리품 그림 한 칸 — 그리는 자리 테마(useTheme)의 변형 그림(assets/themes/<테마>/loot/<변형>.png).
 * 이름표에 없는 옛 항목(칸이 생기기 전 지어낸 전리품)은 이모지(LootItem.icon)로 그린다.
 *
 * 아이콘은 64칸 격자를 4배로 키운 256px 그림이다. 64의 배수(64·128) 크기로 그려야 픽셀이 고르게 남는다
 * — iOS는 그림을 부드럽게 줄이므로 그 밖의 크기에서는 조금 흐려진다.
 *
 * 희귀도는 글 없이 그림으로만 보인다: ★2 발밑의 금빛 고리, ★3 금빛 둘레, ★4 둘레 + 반짝임. ★1은 아무것도 없다.
 */
import { Image } from 'expo-image';
import React, { useEffect } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Animated, { type SharedValue, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';

import { Text } from '@/components/common/ScaledText';
import { PixelSprite } from '@/components/hero/PixelParts';
import { spark } from '@/components/hero/sprites';
import type { LootItem } from '@/types';
import { fRadius } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useTheme } from '@/theme/ThemeContext';
import { type CurrencyKey, lootRarity, toLootId } from '../../../packages/shared/src';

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
  const id = toLootId(item.id);
  const source = id ? look.loot[id] : undefined;
  const mark = id ? look.lootMarks[id] : undefined;
  const fit = { width: size, height: size };
  return (
    <View
      style={[styles.box, fit, tile && styles.tile, style]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {mark ? <Image source={mark} style={[styles.mark, fit]} contentFit="contain" /> : null}
      {source ? (
        <Image source={source} style={fit} contentFit="contain" />
      ) : (
        <Text style={{ fontSize: Math.round(size * 0.62), lineHeight: Math.round(size * 0.8) }}>{item.icon}</Text>
      )}
      {id && lootRarity(id) === 4 ? <Twinkle size={size} /> : null}
    </View>
  );
}

/** 반짝이 셋이 번갈아 밝아진다. 동작 줄이기면 셋 다 켜진 채 멈춘다. 자리는 그림 상자 대비 비율 */
const TWINKLES = [
  { x: 0.02, y: 0.1 },
  { x: 0.84, y: 0.28 },
  { x: 0.1, y: 0.74 },
];
const TWINKLE_MS = 2400;

function Twinkle({ size }: { size: number }) {
  const reduced = useReducedMotion();
  const turn = useSharedValue(0);
  useEffect(() => {
    if (!reduced) turn.set(withRepeat(withTiming(1, { duration: TWINKLE_MS }), -1));
  }, [reduced, turn]);
  return TWINKLES.map(({ x, y }, i) => (
    <TwinkleSpark key={i} turn={turn} phase={i / TWINKLES.length} still={reduced} left={x * size} top={y * size} />
  ));
}

function TwinkleSpark({ turn, phase, still, left, top }: { turn: SharedValue<number>; phase: number; still: boolean; left: number; top: number }) {
  const { fColors } = useF();
  const lit = useAnimatedStyle(() => ({
    opacity: still ? 1 : 0.5 + 0.5 * Math.cos(2 * Math.PI * (turn.get() - phase)),
  }));
  return (
    <Animated.View style={[{ position: 'absolute', left, top }, lit]}>
      <PixelSprite sprite={spark} color={fColors.gold} cellW={1} />
    </Animated.View>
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
  mark: {
    position: 'absolute',
  },
});
