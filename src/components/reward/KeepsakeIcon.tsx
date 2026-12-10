import { Image } from 'expo-image';
import React from 'react';

import { useTheme } from '@/theme/ThemeContext';
import type { PouchItem } from '../../../packages/shared/src';

/**
 * 아공간 주머니의 물건 그림 (주머니·코트·버프권) — 그리는 자리 테마의 keepsakes/<물건>.png.
 * 64칸 격자 ×4 그림이라 64의 배수(64·128)로 그린다.
 */
export function KeepsakeIcon({ item, size = 64 }: { item: PouchItem; size?: number }) {
  const { look } = useTheme();
  return (
    <Image
      source={look.keepsakes[item]}
      style={{ width: size, height: size }}
      contentFit="contain"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}
