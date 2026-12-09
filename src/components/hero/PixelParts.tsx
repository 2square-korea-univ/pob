import React from 'react';
import { Platform, StyleProp, StyleSheet, TextStyle, View, ViewStyle } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import type { HeroMood } from '../../../packages/shared/src';
import { HERO_MOOD_COPY } from '../../../packages/shared/src';
import { Text } from '@/components/common/ScaledText';
import { fSpace, moodTheme } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

import { POP_TRACK, useTrackStyle } from './motion';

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
    <View style={[{ width: sprite.cols * cellW, height: sprite.rows * cellH, pointerEvents: 'none' }, style]}>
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
  /** 값이 바뀔 때마다(처음 그릴 때도) 톡 떠오른다 (px-pop). 동작 줄이기면 가만히 */
  popKey?: string | number;
  style?: StyleProp<ViewStyle>;
}

/**
 * 픽셀 말풍선 — 시안의 .say / :root[data-art="pixel"] .bubble.
 * 2px 잉크 테두리를 네 변에만 둘러 모서리가 한 칸 파인 모양.
 */
export function PixelBubble({ children, tail: withTail, popKey, style }: BubbleProps) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const moving = !useReducedMotion();
  const pop = useTrackStyle(popKey !== undefined && moving ? POP_TRACK : null, moving, popKey);
  const bubble = (
    <View style={[styles.bubble, popKey === undefined && style]}>
      <View style={styles.frameV} />
      <View style={styles.frameH} />
      <View style={styles.face}>
        <Text style={styles.bubbleText} lineBreakStrategyIOS="hangul-word">
          {children}
        </Text>
      </View>
      {withTail ? <PixelSprite sprite={tail} color={fColors.ink} cellW={2} style={styles.tail} /> : null}
    </View>
  );
  if (popKey === undefined) return bubble;
  return (
    <Animated.View style={[style, pop]} accessibilityLiveRegion="polite">
      {bubble}
    </Animated.View>
  );
}

/**
 * 모습 태그: 네모 점 + 모습 이름 (시안의 .next b, 픽셀 글꼴).
 * regular: 결과 화면 모습 칩처럼 보통 굵기 (시안 result.css .chip)
 */
export function MoodTag({ mood, regular, style }: { mood: HeroMood; regular?: boolean; style?: StyleProp<ViewStyle> }) {
  const { fColors } = useF();
  const styles = useFStyles(makeStyles);
  return (
    <View style={[styles.tag, style]}>
      <View style={[styles.tagDot, { backgroundColor: fColors.stats[moodTheme[mood].dot] }]} />
      <Text style={[styles.tagText, regular && styles.regular]}>{HERO_MOOD_COPY[mood].name}</Text>
    </View>
  );
}

/**
 * 기록 옆 모습 이름표 (시안 character.css .was, journal.css .tag): 픽셀 글꼴, 네모 모서리.
 * now(오늘 기록이 남긴 모습)만 연두·굵게 — 연두는 오늘 것에만 쓴다. 나머지는 회색·보통 굵기.
 */
export function MoodBadge({
  mood,
  now,
  label,
  style,
}: {
  mood: HeroMood;
  now?: boolean;
  /** 모습 이름 대신 쓸 말 (일지의 "예시 기록") */
  label?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useFStyles(makeStyles);
  return (
    <View style={[styles.badge, now && styles.badgeNow, style]}>
      <Text style={[styles.badgeText, now && styles.badgeNowText]} numberOfLines={1}>
        {label ?? HERO_MOOD_COPY[mood].name}
      </Text>
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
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
    // 좁은 말풍선에서 한글을 낱말 가운데서 끊지 않는다 ("볼 / 까?") — iOS는 Text의 hangul-word
    ...(Platform.OS === 'web' ? ({ wordBreak: 'keep-all' } as TextStyle) : null),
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
  regular: {
    fontFamily: fType.pixelRegular.fontFamily,
  },
  badge: {
    height: 24,
    justifyContent: 'center',
    paddingHorizontal: fSpace.xs,
    backgroundColor: fColors.track,
    alignSelf: 'flex-start',
  },
  badgeNow: {
    backgroundColor: fColors.accent,
  },
  badgeText: {
    ...fType.pixelRegular,
    lineHeight: 16,
    color: fColors.ink2,
  },
  badgeNowText: {
    fontFamily: fType.pixel.fontFamily,
    color: fColors.accentInk,
  },
});
