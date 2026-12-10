import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Easing, StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { Text } from '@/components/common/ScaledText';
import { GainChip, LevelRing } from '@/components/f';
import { Rise } from '@/components/result/stage';
import { fMotion, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

/** 첫 하루 레벨업 한 번의 값 — 첫 하루 경험치를 넣기 전과 뒤 */
export interface LevelLift {
  /** 넣기 전 레벨과 그 칸을 채운 비율 */
  from: number;
  fromProgress: number;
  /** 넣은 경험치 (TUTORIAL_LEVEL_XP) */
  xp: number;
  /** 넣은 뒤 레벨 (오르지 않았으면 from과 같다) */
  to: number;
}

/** 고리가 차오르기 시작하는 때·차오르는 시간·레벨이 바뀌는 때 (ms) */
const FILL_AT = 450;
const FILL_MS = 700;
export const LEVEL_FLIP_AT = FILL_AT + FILL_MS;
const RING = 96;
/** 고리 차오름 (GrowingLevelPill과 같은 곡선) — 프레임마다 JS에서 부르므로 react-native의 Easing */
const easeOut = Easing.bezier(0.16, 1, 0.3, 1);
/** 반짝이 여덟 — 고리 가운데에서 바깥으로 */
const SPARKS = Array.from({ length: 8 }, (_, i) => (i * Math.PI) / 4);

function useTween(target: number, from: number, delay: number, ms: number, run: boolean): number {
  const [value, setValue] = useState(from);
  useEffect(() => {
    if (!run) return;
    let frame = 0;
    let start = 0;
    const tick = (t: number) => {
      if (!start) start = t;
      const k = Math.min(1, (t - start) / ms);
      setValue(from + (target - from) * easeOut(k));
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    const timer = setTimeout(() => {
      frame = requestAnimationFrame(tick);
    }, delay);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [target, from, delay, ms, run]);
  return run ? value : target;
}

/**
 * 첫 하루를 마친 레벨업 — 고리가 가득 차면 레벨 숫자가 바뀌며 반짝이가 터지고(onFlip, 윤슬이 폴짝), 새 칸이 다시 차오른다.
 * 새 칸의 비율(afterProgress)은 서버에서 새로 받은 프로필 값이고, 아직이면 빈 고리로 둔다.
 * 동작 줄이기면 끝 모습만.
 */
export function LevelUp({
  lift,
  afterProgress,
  onFlip,
}: {
  lift: LevelLift;
  afterProgress: number | null;
  onFlip: () => void;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const reduced = useReducedMotion();
  const run = !reduced;
  const leveled = lift.to > lift.from;
  const [flipped, setFlipped] = useState(!run);

  useEffect(() => {
    if (!leveled) return;
    const timer = setTimeout(
      () => {
        setFlipped(true);
        onFlip();
        AccessibilityInfo.announceForAccessibility(`레벨이 올랐어요. 이제 Lv ${lift.to}`);
      },
      run ? LEVEL_FLIP_AT : 0,
    );
    return () => clearTimeout(timer);
    // 한 번만 — onFlip이 바뀌어도 다시 하지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fillTo = leveled ? 1 : Math.min(1, lift.fromProgress);
  const filling = useTween(fillTo, lift.fromProgress, FILL_AT, FILL_MS, run);
  const after = useTween(afterProgress ?? 0, 0, fMotion.short, FILL_MS, run && flipped);
  const progress = leveled && flipped ? after : filling;
  const level = leveled && flipped ? lift.to : lift.from;

  // 레벨 숫자: 바뀌는 순간 톡 커졌다 돌아온다
  const pop = useSharedValue(1);
  useEffect(() => {
    if (!flipped || !run) return;
    pop.set(withSequence(withTiming(1.25, { duration: 140 }), withTiming(1, { duration: 260, easing: fMotion.easeOut })));
    return () => cancelAnimation(pop);
  }, [flipped, run, pop]);
  const popStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.get() }] }));

  return (
    <View style={styles.wrap}>
      <View style={styles.ringBox}>
        {leveled && run ? SPARKS.map((angle) => <Spark key={angle} angle={angle} go={flipped} color={fColors.accent} />) : null}
        <LevelRing progress={progress} size={RING} shape="card" />
        <Animated.View style={[styles.levelBox, popStyle]}>
          <Text style={[fType.figure, styles.level]} accessibilityLabel={`레벨 ${level}`}>
            Lv {level}
          </Text>
        </Animated.View>
      </View>
      <Rise delay={fMotion.short} run={run}>
        <GainChip label={`+${lift.xp} XP`} xp />
      </Rise>
    </View>
  );
}

/** 반짝이 한 점 — go가 되면 가운데에서 바깥으로 날아가며 사라진다 */
function Spark({ angle, go, color }: { angle: number; go: boolean; color: string }) {
  const styles = useFStyles(makeStyles);
  const p = useSharedValue(0);
  useEffect(() => {
    if (!go) return;
    p.set(withTiming(1, { duration: 620, easing: fMotion.easeOut }));
    return () => cancelAnimation(p);
  }, [go, p]);
  const anim = useAnimatedStyle(() => {
    const d = 30 + p.get() * 44;
    return {
      opacity: p.get() === 0 ? 0 : 1 - p.get(),
      transform: [{ translateX: Math.cos(angle) * d }, { translateY: Math.sin(angle) * d }],
    };
  });
  return <Animated.View style={[styles.spark, { backgroundColor: color }, anim]} />;
}

const SPARK = 6;

const makeStyles = ({ fColors }: FLook) => StyleSheet.create({
  wrap: {
    alignItems: 'center',
    gap: fSpace.sm,
  },
  ringBox: {
    width: RING,
    height: RING,
    alignItems: 'center',
    justifyContent: 'center',
  },
  levelBox: {
    position: 'absolute',
  },
  level: {
    fontSize: 24,
    color: fColors.ink,
  },
  spark: {
    position: 'absolute',
    width: SPARK,
    height: SPARK,
    pointerEvents: 'none',
  },
});
