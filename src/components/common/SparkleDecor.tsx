import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Animated, StyleProp, ViewStyle } from 'react-native';

import { colors } from '@/theme/colors';

interface Props {
  style?: StyleProp<ViewStyle>;
  size?: number;
  color?: string;
  delay?: number;
}

/** 잔잔하게 깜빡이는 스파클 장식 ✦ */
export function SparkleDecor({ style, size = 12, color = colors.accentGold, delay = 0 }: Props) {
  const [opacity] = useState(() => new Animated.Value(0.35));

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(opacity, { toValue: 1, duration: 1100, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.35, duration: 1100, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [opacity, delay]);

  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', opacity }, style]}>
      <Ionicons name="sparkles" size={size} color={color} />
    </Animated.View>
  );
}
