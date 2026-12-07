/**
 * 픽셀 옷장 — 튜토리얼을 마치면 윤슬 옆에 툭 놓이고(오늘), 캐릭터 화면 이름 줄 옆 옷장 버튼이 된다.
 * 테마와 무관한 한 장이라 그림 파일 대신 칸 그림(PixelSprite)을 겹쳐 그린다. 15×19칸.
 */
import React, { useMemo } from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { PixelSprite } from '@/components/hero';
import { type Track, useTrackStyle } from '@/components/hero/motion';
import type { Sprite } from '@/components/hero/sprites';
import { mix, statColors } from '@/theme/f';
import { F_DAY } from '@/theme/palette';

const COLS = 15;
const ROWS = 19;

const OUTLINE: Sprite = {
  cols: COLS,
  rows: ROWS,
  // prettier-ignore
  rects: [[2, 0, 11, 1], [1, 1, 1, 1], [13, 1, 1, 1], [0, 2, 15, 1], [0, 3, 1, 14], [14, 3, 1, 14], [7, 3, 1, 14], [0, 17, 15, 1], [1, 18, 2, 1], [12, 18, 2, 1]],
};
const WOOD: Sprite = {
  cols: COLS,
  rows: ROWS,
  // prettier-ignore
  rects: [[2, 1, 11, 1], [2, 3, 5, 14], [9, 3, 5, 14]],
};
const SHADE: Sprite = {
  cols: COLS,
  rows: ROWS,
  // prettier-ignore
  rects: [[1, 3, 1, 14], [8, 3, 1, 14]],
};
const KNOBS: Sprite = {
  cols: COLS,
  rows: ROWS,
  // prettier-ignore
  rects: [[5, 9, 1, 2], [9, 9, 1, 2]],
};

/**
 * 나무색은 사교 능력치의 따뜻한 주황을 종이에 풀어 쓴다 (새 색을 만들지 않는다).
 * 옷장은 장면 안에 놓이는 그림이라 바탕(낮·밤)을 따르지 않고 늘 낮 종이·잉크로 그린다.
 */
const WOOD_COLOR = mix(statColors.social, 42, F_DAY.card);
const SHADE_COLOR = mix(statColors.social, 70, F_DAY.card);

/** 위에서 툭 떨어져 한 번 통통 (2px 단위 계단, 픽셀 그림이 번지지 않게) */
function dropTrack(delay: number): Track {
  return {
    duration: 560,
    delay,
    loop: false,
    y: [[0, -64], [0.14, -48], [0.28, -28], [0.42, -8], [0.52, 0], [0.64, -8], [0.76, 0], [1, 0]],
    opacity: [[0, 0], [0.08, 1], [1, 1]],
  };
}

export function wardrobeSize(cell: number) {
  return { width: COLS * cell, height: ROWS * cell };
}

export function WardrobeProp({
  cell = 4,
  dropDelay,
  style,
}: {
  /** 한 칸 크기(pt). 정수라야 2배·3배 화면에서 경계가 번지지 않는다 */
  cell?: number;
  /** 주면 그만큼 뒤에 위에서 떨어진다. 동작 줄이기면 그 자리에 그냥 있다 */
  dropDelay?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const moving = !useReducedMotion();
  const track = useMemo(() => (dropDelay === undefined ? null : dropTrack(dropDelay)), [dropDelay]);
  const drop = useTrackStyle(track, moving);
  const size = wardrobeSize(cell);
  return (
    <Animated.View
      style={[size, dropDelay !== undefined && moving ? drop : null, style]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View style={[size, { position: 'absolute' }]}>
        <PixelSprite sprite={WOOD} color={WOOD_COLOR} cellW={cell} style={{ position: 'absolute' }} />
        <PixelSprite sprite={SHADE} color={SHADE_COLOR} cellW={cell} style={{ position: 'absolute' }} />
        <PixelSprite sprite={KNOBS} color={F_DAY.spark} cellW={cell} style={{ position: 'absolute' }} />
        <PixelSprite sprite={OUTLINE} color={F_DAY.ink} cellW={cell} style={{ position: 'absolute' }} />
      </View>
    </Animated.View>
  );
}
