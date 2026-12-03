/**
 * 광장 제목 줄 (connect.css .plaza-top): 왼쪽 "광장" + 위치, 오른쪽 끝에 작은 윤슬과 말풍선.
 * 윤슬은 화면 가운데를 지나는 카드마다 한마디씩 하고(말풍선 톡 + 폴짝), 누르면 인사한다.
 * 광고에는 말을 붙이지 않는다 — 윤슬은 광고를 거들지 않는다.
 */
import React, { useMemo } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { HeroMood } from '../../../packages/shared/src';
import { Hero, PixelBubble } from '@/components/hero';
import { POP_TRACK, hopTrack, useTrackStyle } from '@/components/hero/motion';
import { fColors, fSpace, fType } from '@/theme/f';

import { PlazaIcon } from './parts';

/** 작은 윤슬 크기 (640 / 8 — 2배 화면에서 그림을 4분의 1로 딱 나눠 줄인다) */
const MINI = 80;
/** 작은 윤슬의 움직임 크기 (.hero--mini --u) */
const MINI_U = 0.3;

interface Props {
  area: string;
  mood: HeroMood;
  /** 지금 말풍선 글 */
  line: string;
  /** 바뀔 때마다 윤슬이 한 번 폴짝 (0이면 아직 안 뜀) */
  hopKey: number;
  onGreet: (line: string) => void;
  onLocation: () => void;
  onLayout?: (e: LayoutChangeEvent) => void;
  /** 개발 때만: 제목을 길게 누르면 목록 상태를 바꾼다 */
  onDevCycle?: () => void;
}

export function PlazaHeader({ area, mood, line, hopKey, onGreet, onLocation, onLayout, onDevCycle }: Props) {
  const insets = useSafeAreaInsets();
  const moving = !useReducedMotion();
  const hop = useMemo(() => hopTrack(MINI_U), []);
  // 동작 줄이기면 트랙을 넘기지 않는다 — 멈춘 첫 칸(투명)에 걸리지 않게
  const popStyle = useTrackStyle(moving ? POP_TRACK : null, moving, line);
  const hopStyle = useTrackStyle(moving && hopKey > 0 ? hop : null, moving, hopKey);

  return (
    <View style={[styles.top, { paddingTop: Math.max(insets.top, fSpace.md) }]} onLayout={onLayout}>
      <View style={styles.title}>
        <Text
          style={fType.screenTitle}
          accessibilityRole="header"
          onLongPress={onDevCycle}
          suppressHighlighting
        >
          광장
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`위치: ${area}`}
          accessibilityHint="동네 바꾸기 안내를 보여 줘요"
          hitSlop={LOC_HIT}
          onPress={onLocation}
          style={({ pressed }) => [styles.loc, pressed && styles.locPressed]}
        >
          {({ pressed }) => (
            <>
              <PlazaIcon name="pin" size={16} color={pressed ? fColors.ink : fColors.muted} />
              <Text style={[fType.caption, pressed && { color: fColors.ink }]}>{area}</Text>
            </>
          )}
        </Pressable>
      </View>
      <View style={styles.buddy}>
        <Animated.View style={[styles.quip, popStyle]} accessibilityLiveRegion="polite">
          <PixelBubble tail>{line}</PixelBubble>
        </Animated.View>
        <Animated.View style={[styles.hero, hopStyle]}>
          <Hero mood={mood} variant="mini" size={MINI} onGreet={onGreet} />
        </Animated.View>
      </View>
    </View>
  );
}

/** 위치 버튼은 보이는 높이 32 → 누르는 높이 44 */
const LOC_HIT = { top: 6, bottom: 6, left: 4, right: 4 } as const;
// 시안에만 있는 치수 (connect.css)
const LOC_H = 32;
const QUIP_MAX_W = 196;

const styles = StyleSheet.create({
  top: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: fSpace.sm,
    paddingHorizontal: fSpace.md,
    backgroundColor: fColors.paper,
    borderBottomWidth: 1,
    borderBottomColor: fColors.rule,
    zIndex: 2,
  },
  title: {
    alignItems: 'flex-start',
    gap: fSpace['3xs'],
    paddingBottom: fSpace.sm,
  },
  loc: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
    minHeight: LOC_H,
  },
  locPressed: {
    transform: [{ translateY: 1 }],
  },
  buddy: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'flex-end',
    gap: fSpace['3xs'],
  },
  quip: {
    flexShrink: 1,
    maxWidth: QUIP_MAX_W,
    marginBottom: fSpace.lg + fSpace['2xs'],
  },
  hero: {
    flexShrink: 0,
    marginLeft: -fSpace.sm,
  },
});
