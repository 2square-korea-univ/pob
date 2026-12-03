/**
 * 시안 F 공용 부품 — style.css의 .card / .btn / .gain / .chip / .lv.
 * 여러 화면(레인)이 같이 쓰는 것만 여기 둔다. 한 화면에서만 쓰는 부품은 그 화면 옆에 둔다.
 */
import React from 'react';
import { Pressable, StyleProp, StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import type { StatKey } from '../../../packages/shared/src';
import { fColors, fFonts, fRadius, fSpace, fType, statColors } from '@/theme/f';

/** 흰 카드 (.card): 안쪽 16, 모서리 18, 한 줄 테두리 */
export function FCard({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

interface ButtonProps {
  label: string;
  onPress?: () => void;
  /** ink: 진한 주 버튼, line: 테두리만 */
  tone?: 'ink' | 'line';
  icon?: React.ReactNode;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
}

/** 알약 버튼 (.btn--ink / .btn--line), 높이 52 */
export function FButton({ label, onPress, tone = 'ink', icon, disabled, style, accessibilityHint }: ButtonProps) {
  const ink = tone === 'ink';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      accessibilityHint={accessibilityHint}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.btn,
        ink ? styles.btnInk : styles.btnLine,
        pressed && styles.pressed,
        pressed && (ink ? { backgroundColor: fColors.ink2 } : { backgroundColor: fColors.track }),
        disabled && styles.disabled,
        style,
      ]}
    >
      {icon}
      <Text style={[styles.btnText, { color: ink ? fColors.card : fColors.ink }]}>{label}</Text>
    </Pressable>
  );
}

/**
 * 얻은 것 한 칩 (.gain). xp면 연두 바탕 — 연두는 "오늘 얻은 것"에만 쓴다.
 * 피로도 +는 실패가 아니라 "많이 움직인 흔적"이라 같은 모양으로 보여 준다.
 */
export function GainChip({
  label,
  stat,
  xp,
  style,
}: {
  label: string;
  stat?: StatKey;
  xp?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.gain, xp && styles.gainXp, style]}>
      {stat && !xp ? <View style={[styles.dot, { backgroundColor: statColors[stat] }]} /> : null}
      <Text style={[styles.gainText, xp && { color: fColors.accentInk, fontFamily: fFonts.bold }]}>{label}</Text>
    </View>
  );
}

/** 작은 알약 칩 (.chip), 점 색은 선택 */
export function FChip({
  label,
  dotColor,
  textStyle,
  style,
}: {
  label: string;
  dotColor?: string;
  textStyle?: StyleProp<TextStyle>;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.chip, style]}>
      {dotColor ? <View style={[styles.dot, { backgroundColor: dotColor }]} /> : null}
      <Text style={[styles.chipText, textStyle]}>{label}</Text>
    </View>
  );
}

/** 레벨 고리 (.ring): 다음 레벨까지 채운 비율 0~1 */
export function LevelRing({ progress, size = 28 }: { progress: number; size?: number }) {
  const r = 13;
  const length = 2 * Math.PI * r;
  const filled = Math.max(0, Math.min(1, progress)) * length;
  return (
    <Svg width={size} height={size} viewBox="0 0 32 32">
      <Circle cx={16} cy={16} r={r} fill="none" stroke={fColors.track} strokeWidth={3.5} />
      <Circle
        cx={16}
        cy={16}
        r={r}
        fill="none"
        stroke={fColors.ink}
        strokeWidth={3.5}
        strokeLinecap="round"
        strokeDasharray={`${filled} ${length}`}
        transform="rotate(-90 16 16)"
      />
    </Svg>
  );
}

/** 레벨 알약 (.lv): 고리 + "Lv 12". 누르면 보통 캐릭터로 간다. */
export function LevelPill({
  level,
  progress,
  onPress,
  style,
}: {
  level: number;
  progress: number;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : 'text'}
      accessibilityLabel={`레벨 ${level}, 다음 레벨까지 ${Math.round(progress * 100)}퍼센트${onPress ? ', 캐릭터 보기' : ''}`}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.lv, pressed && { backgroundColor: fColors.track }, pressed && styles.pressed, style]}
    >
      <LevelRing progress={progress} />
      <Text style={[fType.figure, styles.lvText]}>Lv {level}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: fSpace.md,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  btn: {
    height: 52,
    borderRadius: fRadius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: fSpace.xs,
    paddingHorizontal: fSpace.md,
  },
  btnInk: {
    backgroundColor: fColors.ink,
  },
  btnLine: {
    borderWidth: 1,
    borderColor: fColors.muted,
  },
  btnText: {
    fontFamily: fFonts.bold,
    fontSize: 16,
  },
  pressed: {
    transform: [{ translateY: 1 }],
  },
  disabled: {
    opacity: 0.55,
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
  gainXp: {
    backgroundColor: fColors.accent,
    borderColor: fColors.accent,
  },
  gainText: {
    ...fType.label,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
    height: 30,
    paddingHorizontal: fSpace.sm,
    borderRadius: fRadius.pill,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  chipText: {
    ...fType.caption,
    color: fColors.ink2,
  },
  lv: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
    minHeight: 36,
    paddingVertical: fSpace['2xs'],
    paddingLeft: fSpace['2xs'],
    paddingRight: fSpace.sm,
    borderRadius: fRadius.pill,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  lvText: {
    fontSize: 13,
  },
});
