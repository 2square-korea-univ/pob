/**
 * 첫 하루의 주인공 그림 자리. 그림은 fallback 그대로다 — fallback이 useAppTheme()으로 그리는 윤슬(Hero)이면
 * 내 캐릭터가 이미 끼워져 있고, 다 그려 바뀌는 순간에는 Hero가 갈아입는 깜박임을 한다.
 * 여기서는 그리는 동안만 그림 오른쪽 위에 점 셋을 깜박인다. 크기·자리는 fallback이 정한다(무대를 줄이지 않는다).
 */
import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import type { SelfieHeroProps } from '@/components/tutorial/slots/types';
import { useAvatar } from '@/state/Avatar';
import { fRadius, fSpace } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';

/** 점 셋 알약의 너비 (자리 잡기용) */
const BADGE_W = 44;

export function SelfieHero({ size, fallback }: SelfieHeroProps) {
  const { making } = useAvatar();
  return (
    <View>
      {fallback}
      {making ? <MakingDots style={{ position: 'absolute', top: fSpace.sm, left: '50%', marginLeft: size / 2 - BADGE_W }} /> : null}
    </View>
  );
}

function MakingDots({ style }: { style: object }) {
  const styles = useFStyles(makeStyles);
  const reduced = useReducedMotion();
  const [beat] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(Animated.timing(beat, { toValue: 3, duration: 1200, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [beat, reduced]);
  return (
    <View style={[styles.badge, style]} accessible accessibilityLabel="캐릭터를 그리는 중" pointerEvents="none">
      {[0, 1, 2].map((i) => (
        <Animated.View
          key={i}
          style={[
            styles.dot,
            {
              opacity: reduced
                ? 1
                : beat.interpolate({ inputRange: [i, i + 0.5, i + 1], outputRange: [0.3, 1, 0.3], extrapolate: 'clamp' }),
            },
          ]}
        />
      ))}
    </View>
  );
}

const makeStyles = ({ fColors }: FLook) =>
  StyleSheet.create({
    badge: {
      width: BADGE_W,
      flexDirection: 'row',
      justifyContent: 'center',
      gap: 4,
      paddingVertical: 6,
      borderRadius: fRadius.pill,
      borderWidth: 2,
      borderColor: fColors.ink,
      backgroundColor: fColors.card,
    },
    dot: {
      width: 6,
      height: 6,
      backgroundColor: fColors.ink,
    },
  });
