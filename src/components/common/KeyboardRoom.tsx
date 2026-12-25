import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, type StyleProp, type ViewStyle } from 'react-native';

import { keyboardInset } from './keyboardInset';

/**
 * 키보드가 올라오면 그만큼 아래를 비우는 바깥 상자 — 앱은 KeyboardAvoidingView, 웹은 보이는 창(visualViewport)으로 잰다.
 * 줄어든 스크롤 안에서 입력 칸을 보이는 자리로 옮기는 것은 FormScroll이다.
 */
export function KeyboardRoom({ style, children }: { style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
  const inset = useWebKeyboardInset();
  return (
    <KeyboardAvoidingView behavior="padding" style={[style, inset > 0 && { paddingBottom: inset }]}>
      {children}
    </KeyboardAvoidingView>
  );
}

/** 앱에서는 늘 0 */
function useWebKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const view = Platform.OS === 'web' ? window.visualViewport : null;
    if (!view) return;
    const measure = () =>
      setInset(
        keyboardInset({
          layoutHeight: document.documentElement.clientHeight,
          height: view.height,
          offsetTop: view.offsetTop,
          scale: view.scale,
        }),
      );
    measure();
    view.addEventListener('resize', measure);
    view.addEventListener('scroll', measure);
    return () => {
      view.removeEventListener('resize', measure);
      view.removeEventListener('scroll', measure);
    };
  }, []);
  return inset;
}
