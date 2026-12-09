import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { Text } from '@/components/common/ScaledText';
import { fMotion, fRadius, fSpace } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';

/**
 * 보낸 한 줄 (시안 .sent) — 위에서 나타나 잠깐 머물다 윤슬에게 떨어지며 작아진다.
 * keyframes sent 1100ms (100ms 뒤): 0~20% 나타남(ease-out), 20~64% 머묾, 64~100% 아래로 170·0.2배·사라짐(ease-in).
 * 화면 읽기 프로그램에는 숨긴다 (원문은 아래 판단 근거에 그대로 있다).
 */
const START = 100;
const APPEAR = 220;
const HOLD = 484;
const FALL = 396;

export function SentLine({ text }: { text: string }) {
  const styles = useFStyles(makeStyles);
  const opacity = useSharedValue(0);
  const y = useSharedValue(-10);
  const scale = useSharedValue(1);

  useEffect(() => {
    const appear = { duration: APPEAR, easing: fMotion.easeOut };
    const fall = { duration: FALL, easing: fMotion.easeIn };
    opacity.set(withDelay(START, withSequence(withTiming(1, appear), withDelay(HOLD, withTiming(0, fall)))));
    y.set(withDelay(START, withSequence(withTiming(0, appear), withDelay(HOLD, withTiming(170, fall)))));
    scale.set(withDelay(START + APPEAR + HOLD, withTiming(0.2, fall)));
    return () => {
      cancelAnimation(opacity);
      cancelAnimation(y);
      cancelAnimation(scale);
    };
  }, [opacity, y, scale]);

  const anim = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateY: y.get() }, { scale: scale.get() }],
  }));

  return (
    <View style={styles.row} aria-hidden>
      <Animated.View style={[styles.chip, anim]}>
        <Text style={styles.text} numberOfLines={1}>
          {text}
        </Text>
      </Animated.View>
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  row: {
    position: 'absolute',
    top: fSpace.sm,
    left: fSpace.md,
    right: fSpace.md,
    alignItems: 'center',
    zIndex: 10,
    pointerEvents: 'none',
  },
  chip: {
    maxWidth: '100%',
    paddingVertical: fSpace.xs,
    paddingHorizontal: fSpace.md,
    borderRadius: fRadius.card,
    backgroundColor: fColors.solid,
  },
  text: {
    ...fType.bodySm,
    color: fColors.onSolid,
  },
});
