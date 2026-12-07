import React, { useEffect } from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

import { FLICK_LEAD_MS } from '@/components/hero/motion';
import { fMotion, fRadius } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';

/**
 * 기록 결과의 시각표 (시안 result.css). 모든 지연은 바뀌는 순간(--swap-at)에 매달려 있다.
 * 윤슬이 바뀐 뒤에 얻은 것이, 그다음에 작은 글씨(숙련도·판단 근거)가 올라온다.
 *
 * 판타지 번역(STORY)이 처음부터 와 있으면(mock·넘김) 번역 장면이 먼저 나오고 모습이 그 뒤에 바뀐다(swapAfterStory).
 * 번역이 아직이면 모습은 SWAP_AT에 먼저 바뀌고, 번역은 도착하는 대로 장면을 연다.
 * 능력치가 아직이면 모습은 능력치가 올 때까지 옛 모습으로 기다린다(moodSwapAt).
 */
export const SWAP_AT = 1500;
/** 모습이 그대로일 때 — 보낸 한 줄이 윤슬에게 닿는 즈음부터 올라온다 */
export const LAND_AT = 900;

/** 번역 장면 (StoryScene). at·bubble은 화면을 연 때부터, 나머지는 제목이 풀리기 시작한 때부터 */
export const STORY = {
  /** 보낸 한 줄이 윤슬에게 닿아, 쓴 한 줄이 이야기 자리에 작게 내려앉는다 */
  at: 1000,
  /** 번역이 아직이면 윤슬이 "이야기로 옮기는 중" 말풍선을 띄운다 (보낸 한 줄이 다 사라진 뒤) */
  bubble: 1250,
  /** 번역이 오래 걸리면 말풍선을 한 번 바꾼다 */
  bubbleLong: 7000,
  /** 쓴 한 줄이 자리 잡고 제목이 풀리기 시작할 때까지 */
  decodeAfter: 200,
  /** 제목이 뒤섞인 글자에서 한 글자씩 풀리는 시간 */
  decode: 640,
  /** 제목이 다 풀린 뒤 서사 */
  narrative: 640,
  /** 새 칭호 */
  badge: 1060,
  /** 장면이 다 끝나는 때 (뒤따르는 연출의 기준) */
  done: 1300,
} as const;

/** 번역이 처음부터 와 있을 때 모습이 바뀌는 순간 — 번역 장면이 끝난 뒤 */
export const SWAP_AFTER_STORY = STORY.at + STORY.decodeAfter + STORY.done + 100;
/**
 * 모습이 바뀌는 순간(화면을 연 때부터 ms). 윤슬 그림·모습 칩·모습 한 줄이 이 순간에 함께 바뀐다.
 * 능력치가 늦게 오면(OpenAI 결정기, 약 3초) 그때까지 셋 다 옛 모습으로 기다리고, 온 뒤 윤슬이 깜박이는 동안
 * (FLICK_LEAD_MS) 지나 바뀐다 — 얻은 것(능력치)이 늘 바뀐 모습 뒤에 올라오게.
 * statsArrived: 능력치가 도착한 때 (처음부터 와 있었으면 0)
 */
export function moodSwapAt(base: number, statsArrived: number): number {
  return Math.max(base, statsArrived + FLICK_LEAD_MS);
}

export const AFTER = {
  /** 옛 모습 줄은 윤슬이 깜박이는 동안 사라져, 바뀌는 순간 새 줄이 그 자리에 올라온다 */
  moodWasOut: -fMotion.short,
  moodNow: 0,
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
  const styles = useFStyles(makeStyles);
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
  const styles = useFStyles(makeStyles);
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

const makeStyles = ({ fColors }: FLook) => StyleSheet.create({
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
