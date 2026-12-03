/**
 * 떨어진 전리품 줍기 — 모습이 바뀐 뒤, 이 기록으로 얻은 전리품과 별가루가 윤슬 발밑에 툭 떨어진다.
 * 눌러서 주우면 위로 날아가며 "커피의 성배를 주웠어요". 별가루는 반짝이 한 무더기를 한 번에 줍는다.
 *
 * 줍는 것은 연출이다 — 보상은 저장할 때(닫기·뒤로 포함) 그대로 가방에 들어간다. 안 주워도 잃지 않는다.
 * 동작 줄이기면 떨어지는 연출 없이 놓여 있고, 누르면 바로 들어간다.
 */
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { PixelSprite } from '@/components/hero';
import { objectParticle } from '@/components/bag/bagData';
import { LootIcon } from '@/components/bag/LootIcon';
import type { LootItem } from '@/types';
import { fColors, fLayout, statColors } from '@/theme/f';

// 반짝이 (sprites.ts의 spark와 같은 모양, 3×3)
const SPARK = {
  cols: 3,
  rows: 3,
  rects: [
    [1, 0, 1, 3],
    [0, 1, 3, 1],
  ] as [number, number, number, number][],
};

/** 무대 가운데에서 좌우로 얼마나 떨어진 곳에 놓는지 — 윤슬 발을 피해 바깥쪽부터 */
const SLOTS = [-116, 116, -158, 158, -74, 74];
const ITEM = 40;
const DROP_FROM = -150;
const STEP_MS = 140;
const FLY_MS = 420;

export interface Drop {
  key: string;
  kind: 'loot' | 'stardust';
  /** 토스트·화면 읽기: "커피의 성배", "별가루 160" */
  name: string;
  item?: LootItem;
}

export function dropsFor(loot: readonly LootItem[], stardust: number): Drop[] {
  const drops: Drop[] = loot.map((item, i) => ({
    key: `${item.id}-${i}`,
    kind: 'loot',
    name: item.name,
    item,
  }));
  if (stardust > 0)
    drops.push({
      key: 'stardust',
      kind: 'stardust',
      name: `별가루 ${stardust}개`,
    });
  return drops.slice(0, SLOTS.length);
}

export function LootDrop({
  drops,
  at,
  run,
  floorY,
  onPick,
}: {
  drops: Drop[];
  /** 떨어지기 시작하는 시각 (ms) */
  at: number;
  /** false면 연출 없이 놓여 있다 (동작 줄이기, 다시 연 기록) */
  run: boolean;
  /** 무대 위에서 바닥까지 (pt) */
  floorY: number;
  onPick: (line: string) => void;
}) {
  return (
    <View style={[styles.layer, { top: floorY - ITEM }]}>
      {drops.map((d, i) => (
        <DropItem key={d.key} drop={d} x={SLOTS[i]} delay={at + i * STEP_MS} run={run} onPick={onPick} />
      ))}
    </View>
  );
}

function DropItem({
  drop,
  x,
  delay,
  run,
  onPick,
}: {
  drop: Drop;
  x: number;
  delay: number;
  run: boolean;
  onPick: (line: string) => void;
}) {
  const [picked, setPicked] = useState(false);
  const [gone, setGone] = useState(false);
  const flyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (flyTimer.current) clearTimeout(flyTimer.current);
    },
    [],
  );
  const y = useSharedValue(run ? DROP_FROM : 0);
  const shown = useSharedValue(run ? 0 : 1);
  const fly = useSharedValue(0);
  const twinkle = useSharedValue(0);

  useEffect(() => {
    if (!run) return;
    shown.set(withDelay(delay, withTiming(1, { duration: 80 })));
    y.set(
      withDelay(
        delay,
        withSequence(
          withTiming(0, { duration: 360, easing: Easing.in(Easing.quad) }),
          withTiming(-14, { duration: 150, easing: Easing.out(Easing.quad) }),
          withTiming(0, { duration: 150, easing: Easing.in(Easing.quad) }),
          withTiming(-4, { duration: 90 }),
          withTiming(0, { duration: 90 }),
        ),
      ),
    );
    twinkle.set(withDelay(delay + 700, withRepeat(withTiming(1, { duration: 1200 }), -1, true)));
  }, [run, delay, y, shown, twinkle]);

  const pick = () => {
    if (picked) return;
    setPicked(true);
    const particle = drop.kind === 'loot' ? objectParticle(drop.name) : '을';
    onPick(`${drop.name}${particle} 주웠어요`);
    if (!run) {
      setGone(true);
      return;
    }
    fly.set(withTiming(1, { duration: FLY_MS, easing: Easing.in(Easing.quad) }));
    flyTimer.current = setTimeout(() => setGone(true), FLY_MS);
  };

  const body = useAnimatedStyle(() => ({
    opacity: shown.get() * (1 - fly.get()),
    transform: [
      { translateY: y.get() - fly.get() * 240 },
      { translateX: fly.get() * (x < 0 ? 60 : 30) },
      { scale: 1 - fly.get() * 0.4 },
    ],
  }));
  const sparkle = useAnimatedStyle(() => ({
    opacity: twinkle.get() * (1 - fly.get()),
  }));
  // 바닥 그림자: 떨어지는 동안 옅다가 닿으면 진해진다
  const shadow = useAnimatedStyle(() => ({
    opacity: shown.get() * (1 - fly.get()) * Math.max(0, 1 + y.get() / -DROP_FROM),
  }));

  if (gone) return null;
  return (
    <View style={[styles.item, { marginLeft: x - ITEM / 2 }]}>
      <Animated.View style={[styles.shadow, shadow]} />
      <Animated.View style={body}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${drop.name} 줍기`}
          accessibilityHint="눌러서 가방에 넣어요. 안 주워도 저장할 때 가방에 들어가요"
          disabled={picked}
          hitSlop={(fLayout.hit - ITEM) / 2}
          onPress={pick}
          style={styles.press}
        >
          {drop.kind === 'loot' && drop.item ? (
            <LootIcon item={drop.item} size={ITEM} tile={false} />
          ) : (
            <View style={styles.dust}>
              <Ionicons name="star" size={18} color={statColors.luck} style={styles.dust1} />
              <Ionicons name="star" size={12} color={statColors.luck} style={styles.dust2} />
              <Ionicons name="star" size={10} color={statColors.luck} style={styles.dust3} />
            </View>
          )}
        </Pressable>
        <Animated.View style={[styles.spark, sparkle]}>
          <PixelSprite sprite={SPARK} color={fColors.spark} cellW={2} />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  layer: {
    position: 'absolute',
    left: '50%',
    width: 0,
    height: ITEM,
  },
  item: {
    position: 'absolute',
    width: ITEM,
    height: ITEM,
  },
  press: {
    width: ITEM,
    height: ITEM,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dust: {
    width: ITEM,
    height: ITEM,
  },
  dust1: {
    position: 'absolute',
    left: 11,
    top: 14,
  },
  dust2: {
    position: 'absolute',
    left: 2,
    top: 6,
  },
  dust3: {
    position: 'absolute',
    right: 2,
    top: 2,
  },
  spark: {
    pointerEvents: 'none',
    position: 'absolute',
    right: -4,
    top: -4,
  },
  shadow: {
    pointerEvents: 'none',
    position: 'absolute',
    left: 8,
    right: 8,
    bottom: -4,
    height: 4,
    backgroundColor: fColors.floor,
  },
});
