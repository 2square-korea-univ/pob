/**
 * 광장 제목 줄 (connect.css .plaza-top): 왼쪽 "광장" + 위치, 오른쪽 끝에 작은 윤슬과 말풍선.
 * 윤슬은 화면 가운데를 지나는 카드마다 한마디씩 하고(말풍선 톡 + 폴짝), 누르면 인사한다.
 * 광고에는 말을 붙이지 않는다 — 윤슬은 광고를 거들지 않는다.
 */
import React from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { HeroMood } from '../../../packages/shared/src';
import { Text } from '@/components/common/ScaledText';
import { BandPill, Hero, PixelBubble, SceneBand, sceneBandHeight, useBanded } from '@/components/hero';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

import { LineIcon } from '@/components/f/LineIcon';

/** 작은 윤슬 크기 (640 / 8 — 2배 화면에서 그림을 4분의 1로 딱 나눠 줄인다) */
const MINI = 80;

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
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const insets = useSafeAreaInsets();
  const banded = useBanded();

  // 제목 줄 뒤에 지금 장면 띠 (제목 줄은 고정이라 띠도 그대로 있다). 그 위 글은 알약에
  return (
    <View style={[styles.top, { paddingTop: Math.max(insets.top, fSpace.md) }]} onLayout={onLayout}>
      <SceneBand height={sceneBandHeight(insets.top)} />
      <View style={styles.title}>
        <BandPill on={banded}>
          <Text
            style={fType.screenTitle}
            accessibilityRole="header"
            onLongPress={onDevCycle}
            suppressHighlighting
          >
            광장
          </Text>
        </BandPill>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`위치: ${area}`}
          accessibilityHint="내 동네(시·구)를 골라요"
          hitSlop={LOC_HIT}
          onPress={onLocation}
          style={({ pressed }) => [styles.loc, banded && styles.locGlass, pressed && styles.locPressed]}
        >
          {({ pressed }) => (
            <>
              <LineIcon name="pin" size={16} color={pressed ? fColors.ink : fColors.muted} />
              <Text style={[fType.caption, pressed && { color: fColors.ink }]}>{area}</Text>
            </>
          )}
        </Pressable>
      </View>
      <View style={styles.buddy}>
        <PixelBubble tail popKey={line} style={styles.quip}>
          {line}
        </PixelBubble>
        <Hero mood={mood} variant="mini" size={MINI} hopKey={hopKey} onGreet={onGreet} style={styles.hero} />
      </View>
    </View>
  );
}

/** 위치 버튼은 보이는 높이 32 → 누르는 높이 44 */
const LOC_HIT = { top: 6, bottom: 6, left: 4, right: 4 } as const;
// 시안에만 있는 치수 (connect.css)
const LOC_H = 32;
const QUIP_MAX_W = 196;

const makeStyles = ({ fColors }: FLook) => StyleSheet.create({
  top: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: fSpace.sm,
    paddingHorizontal: fSpace.md,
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
  locGlass: {
    paddingHorizontal: fSpace.sm,
    borderRadius: fRadius.pill,
    backgroundColor: fColors.glass,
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
