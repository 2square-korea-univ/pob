import React, { createContext, useCallback, useContext, useRef } from 'react';
import { ScrollView, type ScrollViewProps, type View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { revealBlock } from '@/components/plaza/keyboardReveal';

type Reveal = (block: View | null) => void;
const RevealContext = createContext<Reveal | null>(null);

/**
 * 입력 칸이 든 스크롤 — 칸에 들어갈 때와, 키보드가 올라와 스크롤이 줄 때 입력 묶음을 보이는 자리로 옮긴다.
 * 묶음은 칸을 가진 쪽이 useKeepVisible로 정한다. 키보드만큼 자리를 비우는 것은 바깥의 KeyboardRoom이다.
 */
export function FormScroll({
  covered = 0,
  children,
  ...props
}: Omit<ScrollViewProps, 'onScroll' | 'onLayout'> & {
  /** 스크롤 위에 떠 있는 아래 버튼 줄의 높이 */
  covered?: number;
}) {
  const reduced = useReducedMotion();
  const scroll = useRef<ScrollView>(null);
  const offset = useRef(0);
  const block = useRef<View | null>(null);

  const show = useCallback(() => {
    const view = scroll.current?.getNativeScrollRef();
    block.current?.measureInWindow((_x, top, _w, height) =>
      view?.measureInWindow((_vx, viewTop, _vw, viewHeight) => {
        const y = revealBlock(offset.current, { top, bottom: top + height }, { top: viewTop, bottom: viewTop + viewHeight - covered });
        if (y !== null) scroll.current?.scrollTo({ y, animated: !reduced });
      }),
    );
  }, [reduced, covered]);
  const reveal = useCallback<Reveal>(
    (next) => {
      block.current = next;
      show();
    },
    [show],
  );

  return (
    <RevealContext value={reveal}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        {...props}
        ref={scroll}
        scrollEventThrottle={16}
        onScroll={(e) => (offset.current = e.nativeEvent.contentOffset.y)}
        onLayout={show}
      >
        {children}
      </ScrollView>
    </RevealContext>
  );
}

/** block은 함께 보여야 하는 입력 묶음(칸·상태 줄·버튼). 돌려받은 둘을 입력 칸에 단다. FormScroll 밖이면 아무 일도 없다 */
export function useKeepVisible(block: React.RefObject<View | null>) {
  const reveal = useContext(RevealContext);
  return { onFocus: () => reveal?.(block.current), onBlur: () => reveal?.(null) };
}
