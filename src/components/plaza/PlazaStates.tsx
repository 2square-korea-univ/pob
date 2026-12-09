/**
 * 광장 목록 상태 셋 (connect.css .state): 불러오는 중(카드 모양 유령 줄), 소식이 없을 때, 불러오지 못했을 때.
 * 윤슬은 상태마다 한마디씩 한다(제목 줄 말풍선, plazaText.ts plazaViewLine — 소식이 없을 때는 모습마다 다르다).
 */
import React, { useEffect } from 'react';
import { DimensionValue, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';

import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { LineIcon } from '@/components/f/LineIcon';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';


/** 유령 카드가 숨 쉬듯 흐려졌다 돌아온다 (breathe-ghost 1400ms, 동작 줄이기면 멈춤) */
function useBreathe() {
  const reduced = useReducedMotion();
  const opacity = useSharedValue(1);
  useEffect(() => {
    if (reduced) return;
    opacity.set(withRepeat(withTiming(0.55, { duration: 1400, easing: Easing.inOut(Easing.ease) }), -1, true));
    return () => cancelAnimation(opacity);
  }, [reduced, opacity]);
  return useAnimatedStyle(() => ({ opacity: opacity.get() }));
}

function GhostLine({ width, inset }: { width: DimensionValue; inset?: boolean }) {
  const styles = useFStyles(makeStyles);
  return <View style={[styles.ghostLine, { width }, inset && styles.ghostLineInset]} />;
}

export function PlazaLoading() {
  const styles = useFStyles(makeStyles);
  const breathe = useBreathe();
  return (
    <View
      style={styles.loading}
      accessible
      accessibilityLabel="소식을 불러오는 중"
      accessibilityState={{ busy: true }}
    >
      <Animated.View style={[styles.ghost, styles.ghostCard, breathe]}>
        <View style={styles.ghostPhoto} />
        <GhostLine width="72%" inset />
        <GhostLine width="44%" inset />
      </Animated.View>
      <Animated.View style={[styles.ghost, styles.ghostRow, breathe]}>
        <View style={styles.ghostTile} />
        <View style={styles.ghostLines}>
          <GhostLine width="72%" />
          <GhostLine width="44%" />
        </View>
      </Animated.View>
    </View>
  );
}

export function PlazaEmpty({
  areaName,
  onAddHobby,
  onWrite,
}: {
  areaName: string;
  onAddHobby: () => void;
  /** 없으면(정지 중) 글 올리기 단추를 숨긴다 */
  onWrite?: () => void;
}) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  return (
    <View style={styles.message}>
      <Text style={fType.subheading} accessibilityRole="header">
        {areaName} 근처 소식은 아직 없어요
      </Text>
      <Text style={styles.messageText}>
        첫 모임이나 나눔을 올려 봐도 좋아요. 취미를 하나 더 알려 주면 그 취미 소식도 찾아 볼게요.
      </Text>
      <View style={styles.messageBtns}>
        {onWrite ? <FButton size="sm" label="글 올리기" onPress={onWrite} /> : null}
        <FButton size="sm" tone="line" label="취미 더하기" icon={<LineIcon name="plus" />} onPress={onAddHobby} />
      </View>
    </View>
  );
}

export function PlazaError({ onRetry }: { onRetry: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  return (
    <View style={styles.message} accessibilityRole="alert">
      <Text style={fType.subheading} accessibilityRole="header">
        소식을 불러오지 못했어요
      </Text>
      <Text style={styles.messageText}>인터넷 연결이 잠깐 끊긴 것 같아요. 기록은 그대로 남아 있어요.</Text>
      <FButton size="sm" tone="line" label="다시 불러오기" onPress={onRetry} style={styles.messageBtn} />
    </View>
  );
}

// 시안에만 있는 치수 (connect.css)
const GHOST_LINE_H = 12;
const GHOST_TILE = 76;
const GHOST_TILE_RADIUS = 14;

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  loading: {
    gap: fSpace.md,
    marginTop: fSpace.md,
  },
  ghost: {
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
    overflow: 'hidden',
  },
  ghostCard: {
    gap: fSpace.sm,
    paddingBottom: fSpace.md,
  },
  ghostRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.sm,
    padding: fSpace.md,
  },
  ghostPhoto: {
    aspectRatio: 16 / 10,
    backgroundColor: fColors.track,
  },
  ghostTile: {
    width: GHOST_TILE,
    height: GHOST_TILE,
    borderRadius: GHOST_TILE_RADIUS,
    backgroundColor: fColors.track,
  },
  ghostLines: {
    flex: 1,
    gap: fSpace.xs,
  },
  ghostLine: {
    height: GHOST_LINE_H,
    borderRadius: fRadius.pill,
    backgroundColor: fColors.track,
  },
  ghostLineInset: {
    marginHorizontal: fSpace.md,
  },
  message: {
    alignItems: 'flex-start',
    gap: fSpace.xs,
    marginTop: fSpace.md,
    paddingVertical: fSpace.lg,
    paddingHorizontal: fSpace.md,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  messageText: {
    ...fType.label,
    color: fColors.ink2,
  },
  messageBtn: {
    marginTop: fSpace.xs,
  },
  messageBtns: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: fSpace.xs,
    marginTop: fSpace.xs,
  },
});
