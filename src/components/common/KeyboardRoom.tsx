import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, type StyleProp, type ViewStyle } from 'react-native';

import { keyboardInset } from './keyboardInset';

/**
 * 키보드가 올라오면 그만큼 아래를 비우는 바깥 상자 — 앱은 KeyboardAvoidingView, 웹은 보이는 창(visualViewport)으로 잰다.
 * onOpen은 키보드가 올라온 뒤에 부른다. 안드로이드에서는 자리를 비우기 조금 전일 수 있다 (스크롤 화면이 입력 칸과 단추를 보이는 자리로 올리게).
 */
export function KeyboardRoom({
  style,
  onOpen,
  children,
}: {
  style?: StyleProp<ViewStyle>;
  onOpen?: () => void;
  children: React.ReactNode;
}) {
  const inset = useWebKeyboardInset();
  const open = inset > 0;
  const onOpenRef = useRef(onOpen);
  useEffect(() => {
    onOpenRef.current = onOpen;
  }, [onOpen]);
  useEffect(() => {
    if (open) onOpenRef.current?.();
  }, [open]);
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidShow', () => onOpenRef.current?.());
    return () => sub.remove();
  }, []);
  return (
    <KeyboardAvoidingView behavior="padding" style={[style, open && { paddingBottom: inset }]}>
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
