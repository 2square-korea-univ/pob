import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Platform, type TextStyle } from 'react-native';

import type { Text } from '@/components/common/ScaledText';

/**
 * 같은 화면 안에서 내용만 바뀌면 화면 읽기는 모른다. 그래서 새 내용이 뜰 때 그 제목으로 초점을 옮긴다.
 * 제목에는 tabIndex={-1}과 NO_OUTLINE을 함께 단다
 */
export function useTitleFocus() {
  const ref = useRef<React.ComponentRef<typeof Text>>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (Platform.OS === 'web') node.focus();
    else AccessibilityInfo.sendAccessibilityEvent(node, 'focus');
  }, []);
  return ref;
}

/** 초점을 옮긴 제목은 누르는 것이 아니다 — 웹의 테두리를 그리지 않는다 */
export const NO_OUTLINE = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as unknown as TextStyle) : null;
