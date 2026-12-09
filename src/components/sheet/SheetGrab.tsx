/**
 * 시트 손잡이와 아래로 밀어 닫기 (규칙은 sheetDrag.ts). 퀘스트·광장·가방·옷장·모습 규칙 시트가 쓴다.
 *
 *   const drag = useSheetDrag({ visible, onClose, reduced });
 *   <Animated.View style={[styles.sheet, drag.sheetStyle]}>
 *     <SheetGrab drag={drag}>{제목 줄}</SheetGrab>
 *
 * 손잡이와 제목 줄(SheetGrab 안)만 잡는다 — 목록은 그대로 스크롤된다. 손가락을 따라 시트가 내려오고, 놓으면 닫거나
 * 제자리로 돌아간다. 움직임 줄이기면 돌아갈 때 튕기지 않고 바로 놓이고, 닫을 때는 Modal이 그 자리에서 지운다.
 */
import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { Animated, type GestureResponderHandlers, PanResponder, Platform, StyleSheet, View } from 'react-native';

import { fSpace } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';

import { DRAG_RESET_AFTER_CLOSE_MS, dragCloses, dragOffset, dragStarts, settleMotion } from './sheetDrag';

export interface SheetDrag {
  handlers: GestureResponderHandlers;
  /** 시트(Animated.View)에 붙이는 내림 */
  sheetStyle: { transform: { translateY: Animated.Value }[] };
}

export function useSheetDrag({ visible, onClose, reduced }: { visible: boolean; onClose: () => void; reduced: boolean }): SheetDrag {
  const [y] = useState(() => new Animated.Value(0));
  // 밀어서 닫은 시트는 사라진 뒤 0으로 — 다시 열면 시트가 처음부터 제자리에 그려진다
  useEffect(() => {
    if (visible) return;
    const timer = setTimeout(() => y.setValue(0), DRAG_RESET_AFTER_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [visible, y]);
  // 닫자마자 다시 열었을 때 — 그리기 전에 되돌린다
  useLayoutEffect(() => {
    if (visible) y.setValue(0);
  }, [visible, y]);

  // onClose·reduced가 바뀔 때만 새로 만든다 (React Compiler가 부르는 쪽의 함수를 기억해 두어 밀던 중에는 그대로다)
  const handlers = useMemo(() => {
    const settle = () => {
      if (settleMotion(reduced) === 'jump') y.setValue(0);
      else Animated.spring(y, { toValue: 0, bounciness: 0, useNativeDriver: Platform.OS !== 'web' }).start();
    };
    return PanResponder.create({
      // 닿는 순간 잡는다 — 앱(iOS)에서는 응답자를 React 나무로 정해, 시작을 놓치면 Modal 바깥 부모가 가져가고
      // 이동 물음이 여기까지 오지 않았다. 제목 줄 안의 단추는 더 깊어서 먼저 잡고, 그 단추에서 아래로 밀면 이동 물음으로 넘겨받는다.
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_e, g) => dragStarts(g.dx, g.dy),
      onPanResponderMove: (_e, g) => y.setValue(dragOffset(g.dy)),
      onPanResponderRelease: (_e, g) => {
        if (dragCloses(g.dy, g.vy)) onClose();
        else settle();
      },
      onPanResponderTerminate: settle,
    }).panHandlers;
  }, [y, onClose, reduced]);

  return useMemo(() => ({ handlers, sheetStyle: { transform: [{ translateY: y }] } }), [handlers, y]);
}

/** 손잡이 막대 + 그 아래 제목 줄. 시트 위 여백까지 잡히게 위로 넓혀 두고, 자리는 전과 같다 */
export function SheetGrab({ drag, gap = fSpace.sm, children }: { drag: SheetDrag; gap?: number; children?: React.ReactNode }) {
  const styles = useFStyles(makeStyles);
  return (
    <View {...drag.handlers} style={[styles.grab, { gap }]}>
      <View style={styles.grip} />
      {children}
    </View>
  );
}

const makeStyles = ({ fColors }: FLook) => StyleSheet.create({
  grab: {
    marginTop: -fSpace.xs,
    paddingTop: fSpace.xs,
  },
  grip: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: fColors.rule,
  },
});
