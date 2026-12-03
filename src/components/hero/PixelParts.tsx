import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';

import type { HeroMood } from '../../../packages/shared/src';
import { HERO_MOOD_COPY } from '../../../packages/shared/src';
import { fColors, fSpace, fType, moodTheme } from '@/theme/f';

import { Sprite, tail } from './sprites';

interface SpriteProps {
  sprite: Sprite;
  color: string;
  /** 한 칸 가로·세로 크기(pt). 칸이 정수 pt면 2배·3배 화면에서 경계가 번지지 않는다. */
  cellW: number;
  cellH?: number;
  style?: StyleProp<ViewStyle>;
}

/** 칸 단위 픽셀 도형 (빛, 바닥 그림자, 반짝이, 땀방울, 구름, 말풍선 꼬리) */
export const PixelSprite = React.memo(function PixelSprite({ sprite, color, cellW, cellH = cellW, style }: SpriteProps) {
  return (
    <View
      pointerEvents="none"
      style={[{ width: sprite.cols * cellW, height: sprite.rows * cellH }, style]}
    >
      {sprite.rects.map(([x, y, w, h]) => (
        <View
          key={`${x}-${y}`}
          style={{
            position: 'absolute',
            left: x * cellW,
            top: y * cellH,
            width: w * cellW,
            height: h * cellH,
            backgroundColor: color,
          }}
        />
      ))}
    </View>
  );
});

interface BubbleProps {
  children: React.ReactNode;
  /** 오른쪽 윤슬을 가리키는 꼬리 (.bubble--tail) */
  tail?: boolean;
  style?: StyleProp<ViewStyle>;
}

/**
 * 픽셀 말풍선 — 시안의 .say / :root[data-art="pixel"] .bubble.
 * 2px 잉크 테두리를 네 변에만 둘러 모서리가 한 칸 파인 모양.
 */
export function PixelBubble({ children, tail: withTail, style }: BubbleProps) {
  return (
    <View style={[styles.bubble, style]}>
      <View style={styles.frameV} />
      <View style={styles.frameH} />
      <View style={styles.face}>
        <Text style={styles.bubbleText}>{children}</Text>
      </View>
      {withTail ? <PixelSprite sprite={tail} color={fColors.ink} cellW={2} style={styles.tail} /> : null}
    </View>
  );
}

/** 모습 태그: 네모 점 + 모습 이름 (시안의 .next b, 픽셀 글꼴) */
export function MoodTag({ mood, style }: { mood: HeroMood; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.tag, style]}>
      <View style={[styles.tagDot, { backgroundColor: moodTheme[mood].dot }]} />
      <Text style={styles.tagText}>{HERO_MOOD_COPY[mood].name}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: {
    margin: 2,
  },
  frameV: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: -2,
    bottom: -2,
    backgroundColor: fColors.ink,
  },
  frameH: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: -2,
    right: -2,
    backgroundColor: fColors.ink,
  },
  face: {
    backgroundColor: fColors.card,
    paddingVertical: fSpace['2xs'],
    paddingHorizontal: fSpace.sm,
  },
  bubbleText: {
    ...fType.pixel,
  },
  tail: {
    position: 'absolute',
    right: -10,
    bottom: 4,
  },
  tag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
  },
  tagDot: {
    width: 8,
    height: 8,
  },
  tagText: {
    ...fType.pixel,
    color: fColors.ink2,
  },
});
