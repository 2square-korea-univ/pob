import React from 'react';
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useF } from '@/theme/surface';

/**
 * 테마 장식 — 카드 묶음 머리·나눔 자리의 작은 픽셀 그림 (가운데 정렬). 테마에 장식이 없으면 그리지 않는다.
 * 그림은 1칸 = 2pt로 옮겨 둔 것(@2x·@3x 정수배)이라 그대로 그리면 격자가 번지지 않는다.
 */
export function Ornament({ style }: { style?: StyleProp<ViewStyle> }) {
  const { surface } = useF();
  const ornament = surface?.ornament;
  if (!ornament) return null;
  return (
    <View style={[styles.row, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image
        source={ornament.source}
        style={{ width: ornament.width, height: ornament.height }}
        fadeDuration={0}
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    pointerEvents: 'none',
  },
});
