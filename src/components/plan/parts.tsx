/**
 * 계획 화면 부품 — planner.css의 .scope / .sec-head / .gain / .btn(46) / .tile / .face / .say.
 * 공용 부품(FCard·FButton·GainChip)과 크기가 다른 것만 여기 둔다.
 */
import React, { useEffect, useRef } from 'react';
import { Pressable, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { Hero, PixelBubble } from '@/components/hero';
import { Track, useTrackStyle } from '@/components/hero/motion';
import type { PlanIconName, PlanScope, PlanTone } from '@/data/planMock';
import type { HeroMood } from '@/services/heroMood';
import type { StatKey } from '@/types';
import { fColors, fFonts, fMotion, fRadius, fSpace, fType, mix, statColors } from '@/theme/f';

import { PlanIcon } from './PlanIcon';
import { STAT_LABEL } from './model';

export function toneColor(tone: PlanTone): string {
  return tone === 'muted' ? fColors.muted : statColors[tone];
}

/** 시안 color-mix(in oklab, var(--c) p%, var(--color-ink)) — 아이콘 색 */
export function toneInk(tone: PlanTone, pct: number): string {
  return mix(toneColor(tone), pct, fColors.ink);
}

/** 시안 color-mix(in oklab, var(--c) p%, var(--color-card)) — 칸 바탕·테두리 */
export function toneWash(tone: PlanTone, pct: number): string {
  return mix(toneColor(tone), pct, fColors.card);
}

// ── 오늘 | 이번 주 ──────────────────────────────────────────

export function ScopeSwitch({ scope, onChange }: { scope: PlanScope; onChange: (s: PlanScope) => void }) {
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
  return (
    <View style={styles.secHead}>
      <Text style={fType.section} accessibilityRole="header">
        {title}
      </Text>
      {sub ? <Text style={fType.caption}>{sub}</Text> : null}
    </View>
  );
}

// ── 얻은 것 칩 (.gain, 숫자는 Archivo) ────────────────────────

export function PlanGain({ stat, value, xp, small }: { stat?: StatKey; value: number; xp?: boolean; small?: boolean }) {
  const sign = value > 0 ? '+' : '';
  const size = small ? styles.gainTextSm : styles.gainText;
  return (
    <View
      style={[styles.gain, small && styles.gainSm, xp && styles.gainXp]}
      accessibilityLabel={xp ? `경험치 ${sign}${value}` : `${STAT_LABEL[stat ?? 'health']} ${sign}${value}`}
    >
      {xp ? (
        <Text style={[size, styles.gainXpText]}>
          <Text style={[size, fType.figure, styles.gainXpText]}>{`${sign}${value}`}</Text> XP
        </Text>
      ) : (
        <>
          <View style={[styles.dot, { backgroundColor: statColors[stat ?? 'health'] }]} />
          <Text style={size}>
            {STAT_LABEL[stat ?? 'health']} <Text style={[size, fType.figure]}>{`${sign}${value}`}</Text>
          </Text>
        </>
      )}
    </View>
  );
}

// ── 46 높이 버튼 (.ask-btns .btn, .retro .btn) ────────────────

export function PlanButton({
  label,
  onPress,
  tone = 'line',
  expanded,
  done,
  wide,
  style,
  accessibilityHint,
}: {
  label: string;
  onPress: () => void;
  tone?: 'ink' | 'line';
  /** 펼친 상태 (바꿔서 했어) */
  expanded?: boolean;
  /** 이미 누른 상태 (내일로 옮겼어요) */
  done?: boolean;
  /** 돌아보기 카드의 넓은 버튼 (글자 15) */
  wide?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
}) {
  const ink = tone === 'ink';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded, selected: done }}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      style={({ pressed }) => [
        styles.btn,
        ink ? styles.btnInk : styles.btnLine,
        expanded && styles.btnExpanded,
        done && styles.btnDone,
        pressed && styles.btnPressed,
        pressed && (ink ? { backgroundColor: fColors.ink2 } : { backgroundColor: fColors.track }),
        style,
      ]}
    >
      <Text
        numberOfLines={1}
        style={[styles.btnText, wide && styles.btnTextWide, { color: ink ? fColors.card : done ? fColors.ink2 : fColors.ink }]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

// ── 색 타일 (.tile) ─────────────────────────────────────────

export function IconTile({ icon, tone, size = 40, radius = 12, iconSize = 20 }: { icon: PlanIconName; tone: PlanTone; size?: number; radius?: number; iconSize?: number }) {
  return (
    <View style={[styles.tile, { width: size, height: size, borderRadius: radius, backgroundColor: toneWash(tone, 18) }]}>
      <PlanIcon name={icon} size={iconSize} color={toneInk(tone, 70)} />
    </View>
  );
}

// ── 윤슬 얼굴 (.face): 52 동그라미 안에 타일 윤슬을 위쪽만 ───────────

const FACE = 52;
/** 640을 나누어떨어지는 크기 (시안 118에 가장 가까운 128) */
const FACE_ART = 128;

export function HeroFace({ mood }: { mood: HeroMood }) {
  return (
    <View style={styles.face} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Hero mood={mood} variant="tile" size={FACE_ART} style={styles.faceArt} />
    </View>
  );
}

// ── 윤슬이 계획에 맞춰 하는 말 (.plan-hero .say, 2.6초) ───────────

/** px-say-life: 떠오르고, 머물고, 사라진다 — 한 칸씩 */
const SAY_LIFE: Track = {
  duration: 2600,
  loop: false,
  y: [
    [0, 6],
    [0.04, -2],
    [0.08, 0],
    [1, 0],
  ],
  opacity: [
    [0, 0],
    [0.04, 1],
    [0.9, 1],
    [0.92, 0],
    [1, 0],
  ],
};
export const SAY_MS = SAY_LIFE.duration;

export function SayBubble({ text }: { text: string }) {
  const reduced = useReducedMotion();
  const life = useTrackStyle(SAY_LIFE, !reduced);
  return (
    <Animated.View style={life} accessibilityLiveRegion="polite" accessibilityRole="text">
      <PixelBubble>{text}</PixelBubble>
    </Animated.View>
  );
}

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

const styles = StyleSheet.create({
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
  gain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
    height: 34,
    paddingHorizontal: fSpace.sm,
    borderRadius: fRadius.pill,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  gainSm: {
    height: 30,
    paddingHorizontal: fSpace.xs,
  },
  gainXp: {
    backgroundColor: fColors.accent,
    borderColor: fColors.accent,
  },
  gainText: {
    ...fType.label,
  },
  gainTextSm: {
    ...fType.caption,
    color: fColors.ink,
  },
  gainXpText: {
    color: fColors.accentInk,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  btn: {
    height: 46,
    borderRadius: fRadius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: fSpace['2xs'],
  },
  btnInk: {
    backgroundColor: fColors.ink,
  },
  btnLine: {
    borderWidth: 1,
    borderColor: fColors.muted,
  },
  btnExpanded: {
    backgroundColor: fColors.track,
    borderColor: fColors.ink,
  },
  btnDone: {
    borderColor: fColors.rule,
  },
  btnPressed: {
    transform: [{ translateY: 1 }],
  },
  btnText: {
    ...fType.labelBold,
  },
  btnTextWide: {
    fontSize: 15,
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
