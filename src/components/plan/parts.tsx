/**
 * 계획 화면 부품 — planner.css의 .scope / .sec-head / .gain / .btn(46) / .tile / .face / .say.
 * 공용 부품(FCard·FButton·GainChip)에 없는 것만 여기 둔다.
 */
import React, { useEffect, useRef } from 'react';
import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { Text } from '@/components/common/ScaledText';
import { Hero } from '@/components/hero';
import type { PlanIconName, PlanScope, PlanTone } from '@/data/planActs';
import type { HeroMood } from '@/services/heroMood';
import type { StatKey } from '@/types';
import { fFonts, fMotion, fRadius, fSpace, type FPalette } from '@/theme/f';
import { toneInkOf, toneWashOf } from '@/theme/palette';
import { useF, useFStyles, type FLook } from '@/theme/surface';

import { LineIcon } from '@/components/f/LineIcon';
import { useTheme } from '@/theme/ThemeContext';

export function toneColor(c: FPalette, tone: PlanTone): string {
  return tone === 'muted' ? c.muted : c.stats[tone];
}

/** 시안 color-mix(in oklab, var(--c) p%, var(--color-ink)) — 아이콘 색 (칸 위 3:1 보장, src/theme/palette.ts) */
export function toneInk(c: FPalette, tone: PlanTone, pct: number): string {
  return toneInkOf(c, toneColor(c, tone), pct);
}

/** 시안 color-mix(in oklab, var(--c) p%, var(--color-card)) — 칸 바탕·테두리 */
export function toneWash(c: FPalette, tone: PlanTone, pct: number): string {
  return toneWashOf(c, toneColor(c, tone), pct);
}

// ── 오늘 | 이번 주 ──────────────────────────────────────────

export function ScopeSwitch({ scope, onChange }: { scope: PlanScope; onChange: (s: PlanScope) => void }) {
  const styles = useFStyles(makeStyles);
  const items: { key: PlanScope; label: string }[] = [
    { key: 'today', label: '오늘' },
    { key: 'week', label: '이번 주' },
  ];
  return (
    <View style={styles.scope} accessibilityRole="tablist" accessibilityLabel="계획 범위">
      {items.map((it) => {
        const on = it.key === scope;
        return (
          <Pressable
            key={it.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={it.label}
            hitSlop={{ top: 4, bottom: 4 }}
            onPress={() => onChange(it.key)}
            style={({ pressed }) => [styles.scopeItem, on && styles.scopeOn, pressed && styles.scopePressed]}
          >
            <Text style={[styles.scopeText, on && styles.scopeTextOn]}>{it.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// ── 카드 머리 ───────────────────────────────────────────────

export function SecHead({ title, sub }: { title: string; sub?: string }) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  return (
    <View style={styles.secHead}>
      <Text style={fType.section} accessibilityRole="header">
        {title}
      </Text>
      {sub ? <Text style={fType.caption}>{sub}</Text> : null}
    </View>
  );
}

// ── 얻은 것 칩 글 ("+10 XP", "체력 +3") ─────────────────────────

/** 능력치 이름은 지금 테마에서 찾는다 */
export function useGainLabel(): (value: number, stat?: StatKey) => string {
  const names = useTheme().text.stats;
  return (value, stat) => {
    const n = `${value > 0 ? '+' : ''}${value}`;
    return stat ? `${names[stat]} ${n}` : `${n} XP`;
  };
}

// ── 색 타일 (.tile) ─────────────────────────────────────────

export function IconTile({ icon, tone, size = 40, radius = 12, iconSize = 20 }: { icon: PlanIconName; tone: PlanTone; size?: number; radius?: number; iconSize?: number }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  return (
    <View style={[styles.tile, { width: size, height: size, borderRadius: radius, backgroundColor: toneWash(fColors, tone, 18) }]}>
      <LineIcon name={icon} size={iconSize} color={toneInk(fColors, tone, 70)} />
    </View>
  );
}

// ── 윤슬 얼굴 (.face): 52 동그라미 안에 타일 윤슬을 위쪽만 ───────────

const FACE = 52;
/** 640을 나누어떨어지는 크기 (시안 118에 가장 가까운 128) */
const FACE_ART = 128;

export function HeroFace({ mood }: { mood: HeroMood }) {
  const styles = useFStyles(makeStyles);
  return (
    <View style={styles.face} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Hero mood={mood} variant="tile" size={FACE_ART} style={styles.faceArt} />
    </View>
  );
}

// ── 윤슬이 계획에 맞춰 하는 말 (.plan-hero .say): 2.4초 떠 있다가 사라진다 ──
export const SAY_MS = 2400;

// ── 새 칸 (.blk.fresh 520ms, .slot.pop 460ms) ──────────────────

/** 위에서 아래로 펴지며 나타난다 (blk-in) */
export function Unfold({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const reduced = useReducedMotion();
  const p = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!reduced) p.set(withTiming(1, { duration: 520, easing: fMotion.easeOut }));
  }, [p, reduced]);
  const anim = useAnimatedStyle(() => ({
    opacity: p.get(),
    transform: [{ scaleY: 0.4 + 0.6 * p.get() }],
  }));
  return <Animated.View style={[{ transformOrigin: 'top' }, style, anim]}>{children}</Animated.View>;
}

/** 톡 튄다 (pop-in): 처음 그릴 때는 가만히, popKey가 바뀔 때마다 한 번 */
export function usePop(popKey: number | null) {
  const reduced = useReducedMotion();
  const s = useSharedValue(1);
  const seen = useRef(popKey);
  useEffect(() => {
    if (popKey === seen.current || popKey === null || reduced) return;
    seen.current = popKey;
    s.set(
      withSequence(
        withTiming(0.8, { duration: 0 }),
        withTiming(1.08, { duration: 253, easing: fMotion.easeOut }),
        withTiming(1, { duration: 207, easing: Easing.out(Easing.quad) }),
      ),
    );
  }, [popKey, reduced, s]);
  return useAnimatedStyle(() => ({ transform: [{ scale: s.get() }] }));
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  scope: {
    flexDirection: 'row',
    gap: fSpace['3xs'],
    padding: fSpace['3xs'],
    borderRadius: fRadius.pill,
    backgroundColor: fColors.track,
  },
  scopeItem: {
    minWidth: 68,
    height: 36,
    paddingHorizontal: fSpace.sm,
    borderRadius: fRadius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scopeOn: {
    backgroundColor: fColors.card,
    shadowColor: fColors.ink,
    shadowOpacity: 0.14,
    shadowRadius: 1,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  scopePressed: {
    transform: [{ scale: 0.97 }],
  },
  scopeText: {
    ...fType.label,
    color: fColors.ink2,
  },
  scopeTextOn: {
    fontFamily: fFonts.bold,
    color: fColors.ink,
  },
  secHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: fSpace.sm,
    marginBottom: fSpace.sm,
  },
  tile: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  face: {
    width: FACE,
    height: FACE,
    borderRadius: FACE / 2,
    overflow: 'hidden',
  },
  faceArt: {
    position: 'absolute',
    left: (FACE - FACE_ART) / 2,
    top: -6,
  },
});
