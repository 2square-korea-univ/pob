import React, { useState } from 'react';
import { Animated, Pressable, StyleProp, ViewStyle } from 'react-native';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface Props {
  onPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

/**
 * 살짝 눌리는 촉감을 주는 공용 프레스 래퍼.
 * style은 Pressable 자체에 적용된다 — flex/width 같은 레이아웃 속성이
 * 부모 row/grid에서 그대로 동작해야 하기 때문 (내부 래퍼에 두면 무시된다).
 */
export function PressableScale({ onPress, disabled, style, children }: Props) {
  const [scale] = useState(() => new Animated.Value(1));

  const animateTo = (value: number) => {
    Animated.spring(scale, { toValue: value, useNativeDriver: true, speed: 40, bounciness: 6 }).start();
  };

  return (
    <AnimatedPressable
      onPress={onPress}
      disabled={disabled}
      onPressIn={() => animateTo(0.97)}
      onPressOut={() => animateTo(1)}
      style={[style, { transform: [{ scale }] }]}
    >
      {children}
    </AnimatedPressable>
  );
}
