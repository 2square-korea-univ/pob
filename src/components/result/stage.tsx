import React, { useEffect } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

import { fColors, fMotion, fRadius } from '@/theme/f';

/**
 * 기록 결과의 시각표 (시안 result.css). 모든 지연은 바뀌는 순간(--swap-at)에 매달려 있다.
 * 윤슬이 바뀐 뒤에 얻은 것이, 그다음에 작은 글씨(숙련도·판단 근거)가 올라온다.
 */
export const SWAP_AT = 1500;
/** 모습이 그대로일 때 — 보낸 한 줄이 윤슬에게 닿는 즈음부터 올라온다 */
export const LAND_AT = 900;
export const AFTER = {
  moodWasOut: 0,
  moodNow: 220,
  gains: 500,
  gainStep: 50,
  ring: 500,
  /** 떨어진 전리품: 바뀌고 폴짝(260ms) 뒤 */
  loot: 320,
  small: 700,
  track: 820,
} as const;

/** rise: 아래 8에서 올라오며 나타남 (420ms, ease-out). run이 false면 처음부터 보인다. */
export function Rise({
  delay,
  run,
  style,
  children,
}: {
  delay: number;
  run: boolean;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const p = useSharedValue(run ? 0 : 1);
  useEffect(() => {
    if (!run) return;
    p.set(withDelay(delay, withTiming(1, { duration: fMotion.long, easing: fMotion.easeOut })));
    return () => cancelAnimation(p);
  }, [delay, run, p]);
  const anim = useAnimatedStyle(() => ({
    opacity: p.get(),
    transform: [{ translateY: (1 - p.get()) * 8 }],
  }));
  return <Animated.View style={[style, anim]}>{children}</Animated.View>;
}

/** was-out: 바뀌는 순간 위로 6 밀리며 사라짐 (220ms, ease-in). 꾸밈이라 화면 읽기 프로그램에는 숨긴다. */
export function FadeOut({
  delay,
  style,
  children,
}: {
  delay: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const p = useSharedValue(1);
  useEffect(() => {
    p.set(withDelay(delay, withTiming(0, { duration: fMotion.short, easing: fMotion.easeIn })));
    return () => cancelAnimation(p);
  }, [delay, p]);
  const anim = useAnimatedStyle(() => ({
    opacity: p.get(),
    transform: [{ translateY: (1 - p.get()) * -6 }],
  }));
  return (
    <Animated.View style={[style, styles.passThrough, anim]} aria-hidden>
      {children}
    </Animated.View>
  );
}

/** 숙련도 막대 (시안 .track): 6 높이 알약, 연두로 채움. run이면 delay 뒤 600ms 동안 차오른다. */
export function SkillTrack({ value, delay, run, label }: { value: number; delay: number; run: boolean; label: string }) {
  const p = useSharedValue(run ? 0 : 1);
  useEffect(() => {
    if (!run) return;
    p.set(withDelay(delay, withTiming(1, { duration: 600, easing: fMotion.easeOut })));
    return () => cancelAnimation(p);
  }, [delay, run, p]);
  const pct = Math.max(0, Math.min(1, value)) * 100;
  const anim = useAnimatedStyle(() => ({ width: `${pct * p.get()}%` }));
  return (
    <View style={styles.track} accessibilityRole="progressbar" accessibilityLabel={label}>
      <Animated.View style={[styles.fill, anim]} />
    </View>
  );
}

const styles = StyleSheet.create({
  passThrough: {
    pointerEvents: 'none',
  },
  track: {
    height: 6,
    borderRadius: fRadius.pill,
    backgroundColor: fColors.track,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: fRadius.pill,
    backgroundColor: fColors.accent,
  },
});
