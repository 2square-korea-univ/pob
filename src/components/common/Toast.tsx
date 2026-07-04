import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAppState } from '@/state/AppState';
import { colors } from '@/theme/colors';
import { radius, shadows } from '@/theme/spacing';

/** 전역 토스트 — 공유/저장 성공 등의 다정한 피드백 */
export function Toast() {
  const { toast } = useAppState();
  const insets = useSafeAreaInsets();
  const [translateY] = useState(() => new Animated.Value(-80));

  useEffect(() => {
    Animated.spring(translateY, {
      toValue: toast ? 0 : -110,
      useNativeDriver: true,
      speed: 16,
      bounciness: 7,
    }).start();
  }, [toast, translateY]);

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.container, { top: insets.top + 8, transform: [{ translateY }] }]}
    >
      {toast ? <Text style={styles.text}>{toast}</Text> : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    left: 24,
    right: 24,
    zIndex: 50,
    backgroundColor: colors.indigo,
    borderRadius: radius.pill,
    paddingVertical: 13,
    paddingHorizontal: 20,
    alignItems: 'center',
    ...shadows.card,
  },
  text: {
    color: '#FFF9EC',
    fontSize: 14.5,
    fontWeight: '700',
  },
});
