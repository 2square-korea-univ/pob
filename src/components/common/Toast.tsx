import React, { useEffect, useState } from 'react';
import { Animated, StyleSheet } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/common/ScaledText';
import { useAppState } from '@/state/AppState';
import { fLayout, fRadius, fSpace } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';

/** 오늘 화면 입력줄·결과 화면 버튼 줄의 높이 — 토스트가 이 줄을 가리지 않게 그 위에 띄운다 */
const ACTION_ROW = 52;
const LIFT = fLayout.tabBar + ACTION_ROW + fSpace.sm;

/**
 * 전역 토스트 — 저장·공유 같은 짧은 안내. 시안 F 톤: 잉크 알약, 이모지 없이.
 * 화면 위쪽 제목·윤슬 말풍선을 가리지 않게 아래, 탭바와 입력줄 위에 뜬다.
 */
export function Toast() {
  const styles = useFStyles(makeStyles);
  const { toast } = useAppState();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [shown] = useState(() => new Animated.Value(0));
  // 사라지는 동안에도 글자를 남겨 둔다
  const [text, setText] = useState(toast);
  if (toast && toast !== text) setText(toast);

  useEffect(() => {
    if (reduced) {
      shown.setValue(toast ? 1 : 0);
      return;
    }
    Animated.timing(shown, { toValue: toast ? 1 : 0, duration: 220, useNativeDriver: true }).start();
  }, [toast, shown, reduced]);

  return (
    <Animated.View
      style={[
        styles.container,
        {
          bottom: insets.bottom + LIFT,
          opacity: shown,
          transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
        },
      ]}
      accessibilityLiveRegion="polite"
      accessibilityElementsHidden={!toast}
      importantForAccessibility={toast ? 'auto' : 'no-hide-descendants'}
    >
      {text ? <Text style={styles.text}>{text}</Text> : null}
    </Animated.View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  container: {
    pointerEvents: 'none',
    position: 'absolute',
    left: fSpace.md,
    right: fSpace.md,
    zIndex: 50,
    alignItems: 'center',
  },
  text: {
    ...fType.labelBold,
    color: fColors.onSolid,
    textAlign: 'center',
    backgroundColor: fColors.solid,
    borderRadius: fRadius.card,
    overflow: 'hidden',
    paddingVertical: fSpace.sm,
    paddingHorizontal: fSpace.md,
  },
});
