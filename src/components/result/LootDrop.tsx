/**
 * 떨어진 전리품 줍기 — 모습이 바뀐 뒤, 이 기록으로 얻은 전리품과 별가루가 윤슬 발밑에 툭 떨어진다.
 * 눌러서 주우면 위로 날아가며 "커피의 성배를 주웠어요". 별가루는 반짝이 한 무더기를 한 번에 줍는다.
 *
 * 줍는 것은 연출이다 — 보상은 저장할 때(닫기·뒤로 포함) 그대로 가방에 들어간다. 안 주워도 잃지 않는다.
 * 동작 줄이기면 떨어지는 연출 없이 놓여 있고, 누르면 바로 들어간다.
 */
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

import { useAppWidth } from '@/components/common/AppColumn';
import { PixelSprite } from '@/components/hero';
import { objectParticle, rarityLabel } from '@/components/bag/bagData';
import { CurrencyIcon, LOOT_ICON_SIZE, LootIcon } from '@/components/bag/LootIcon';
import { KeepsakeIcon } from '@/components/reward/KeepsakeIcon';
import type { LootItem } from '@/types';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { lootInTheme, type PouchItem, type ThemeText } from '../../../packages/shared/src';

// 반짝이 (sprites.ts의 spark와 같은 모양, 3×3)
const SPARK = {
  cols: 3,
  rows: 3,
  rects: [
    [1, 0, 1, 3],
    [0, 1, 3, 1],
  ] as [number, number, number, number][],
};

const ITEM = LOOT_ICON_SIZE;
const DROPS_MAX = 4;

/** 무대 가운데에서 좌우로 얼마나 떨어진 곳에 놓는지 — 윤슬 발을 피해, 좁은 화면(폭 320)에서도 끝이 잘리지 않게 */
function slotsFor(width: number): number[] {
  const far = Math.min(152, width / 2 - ITEM / 2);
  const near = Math.min(88, far - 60);
  return [-near, near, -far, far];
}

const DROP_FROM = -150;
const STEP_MS = 140;
const FLY_MS = 420;

/** 떨어지기 시작해서 마지막 것까지 바닥에 닿아 통통 튀기를 마칠 때까지 (DropItem의 떨어짐 840ms) */
export function dropsLandMs(count: number): number {
  return (count - 1) * STEP_MS + 840;
}

export interface Drop {
  key: string;
  /** keepsake는 첫 레벨업 선물 (주머니·코트·버프권, GAME_SYSTEM 24절) */
  kind: 'loot' | 'stardust' | 'keepsake';
  /** 토스트·화면 읽기: "커피의 성배", "별가루 160" */
  name: string;
  item?: LootItem;
  keepsake?: PouchItem;
}

/**
 * 바닥에 놓을 것: 전리품 앞에서부터, 별가루가 있으면 한 자리는 별가루. 자리가 모자라 못 놓은 것도 가방에는 들어간다.
 * 이름은 그 기록 테마(theme)에서 찾는다.
 */
export function dropsFor(loot: readonly LootItem[], stardust: number, theme: ThemeText): Drop[] {
  const room = stardust > 0 ? DROPS_MAX - 1 : DROPS_MAX;
  const drops: Drop[] = loot.slice(0, room).map((raw, i) => {
    const item = lootInTheme(raw, theme);
    return { key: `${item.id}-${i}`, kind: 'loot', name: item.name, item };
  });
  if (stardust > 0)
    drops.push({
      key: 'stardust',
      kind: 'stardust',
      name: `${theme.words.currency.stardust} ${stardust}개`,
    });
  return drops;
}

export function LootDrop({
  drops,
  at,
  run,
  floorY,
  onPick,
  hint = '눌러서 가방에 넣어요. 안 주워도 저장할 때 가방에 들어가요',
}: {
  drops: Drop[];
  /** 떨어지기 시작하는 시각 (ms) */
  at: number;
  /** false면 연출 없이 놓여 있다 (동작 줄이기, 다시 연 기록) */
  run: boolean;
  /** 무대 위에서 바닥까지 (pt) */
  floorY: number;
  /** 주운 것의 한 줄 ("커피의 성배를 주웠어요")과 주운 것 */
  onPick: (line: string, drop: Drop) => void;
  /** 화면 읽기 도움말 */
  hint?: string;
}) {
  const styles = useFStyles(makeStyles);
  const slots = slotsFor(useAppWidth());
  return (
    <View style={[styles.layer, { top: floorY - ITEM }]}>
      {drops.map((d, i) => (
        <DropItem key={d.key} drop={d} x={slots[i]} delay={at + i * STEP_MS} run={run} onPick={onPick} hint={hint} />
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
  hint,
}: {
  drop: Drop;
  x: number;
  delay: number;
  run: boolean;
  onPick: (line: string, drop: Drop) => void;
  hint: string;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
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
    onPick(`${drop.name}${objectParticle(drop.name)} 주웠어요`, drop);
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
          accessibilityLabel={`${drop.name}${drop.item ? rarityLabel(drop.item) : ''} 줍기`}
          accessibilityHint={hint}
          disabled={picked}
          onPress={pick}
          style={styles.press}
        >
          {drop.kind === 'loot' && drop.item ? (
            <LootIcon item={drop.item} size={ITEM} tile={false} />
          ) : drop.kind === 'keepsake' && drop.keepsake ? (
            <KeepsakeIcon item={drop.keepsake} size={ITEM} />
          ) : (
            <CurrencyIcon kind="stardust" size={ITEM} />
          )}
        </Pressable>
        <Animated.View style={[styles.spark, sparkle]}>
          <PixelSprite sprite={SPARK} color={fColors.spark} cellW={2} />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const makeStyles = ({ fColors }: FLook) => StyleSheet.create({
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
  spark: {
    pointerEvents: 'none',
    position: 'absolute',
    right: 4,
    top: 4,
  },
  shadow: {
    pointerEvents: 'none',
    position: 'absolute',
    left: 14,
    right: 14,
    bottom: 2,
    height: 4,
    backgroundColor: fColors.floor,
  },
});
