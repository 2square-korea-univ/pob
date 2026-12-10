/**
 * 시안 F 공용 부품 — style.css의 .card / .btn / .gain / .chip / .lv.
 * 여러 화면(레인)이 같이 쓰는 것만 여기 둔다. 한 화면에서만 쓰는 부품은 그 화면 옆에 둔다.
 */
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleProp, StyleSheet, TextStyle, View, ViewStyle } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import type { StatKey } from '../../../packages/shared/src';
import { Text } from '@/components/common/ScaledText';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

import { LineIcon, type LineIconName } from './LineIcon';

/** 흰 카드 (.card): 안쪽 16, 모서리 18, 한 줄 테두리 */
export function FCard({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const styles = useFStyles(makeStyles);
  return <View style={[styles.card, style]}>{children}</View>;
}

/** 버튼 크기: lg 52 (.btn), md 46 (계획 .ask-btns·.retro), sm 40 (광장 카드 .post .btn) */
const BUTTON_SIZE = {
  lg: { height: 52, fontSize: 16, paddingHorizontal: fSpace.md },
  md: { height: 46, fontSize: 14, paddingHorizontal: fSpace['2xs'] },
  sm: { height: 40, fontSize: 14, paddingHorizontal: fSpace.md },
} as const;

/** 40 높이 버튼도 누르는 자리는 44 */
const HIT_SM = { top: 2, bottom: 2, left: 0, right: 0 } as const;

interface ButtonProps {
  label: string;
  onPress?: () => void;
  /** ink: 진한 주 버튼, line: 테두리만 */
  tone?: 'ink' | 'line';
  size?: keyof typeof BUTTON_SIZE;
  /** 글자 크기만 바꿀 때 (결과 화면·돌아보기 15) */
  textSize?: number;
  icon?: React.ReactNode;
  disabled?: boolean;
  /** 펼친 상태 (계획 "바꿔서 했어") */
  expanded?: boolean;
  /** 이미 누른 상태 (계획 "내일로 옮겼어요") */
  done?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}

/** 알약 버튼 (.btn--ink / .btn--line) */
export function FButton({
  label,
  onPress,
  tone = 'ink',
  size = 'lg',
  textSize,
  icon,
  disabled,
  expanded,
  done,
  style,
  accessibilityLabel,
  accessibilityHint,
}: ButtonProps) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const ink = tone === 'ink';
  const dims = BUTTON_SIZE[size];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled, expanded, selected: done }}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      disabled={disabled}
      onPress={onPress}
      hitSlop={dims.height < 44 ? HIT_SM : undefined}
      style={({ pressed }) => [
        styles.btn,
        { height: dims.height, paddingHorizontal: dims.paddingHorizontal },
        ink ? styles.btnInk : styles.btnLine,
        expanded && styles.btnExpanded,
        done && styles.btnDone,
        pressed && styles.pressed,
        pressed && (ink ? { backgroundColor: fColors.ink2 } : { backgroundColor: fColors.track }),
        disabled && styles.disabled,
        style,
      ]}
    >
      {icon}
      <Text
        numberOfLines={1}
        style={[
          styles.btnText,
          { fontSize: textSize ?? dims.fontSize, color: ink ? fColors.onSolid : done ? fColors.ink2 : fColors.ink },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

/** "+139 XP", "체력 +3"에서 숫자 부분만 Archivo로 (시안 .gain .fig) */
const FIGURE = /([+\-−]?\d[\d,.]*)/;

/**
 * 얻은 것 한 칩 (.gain). xp면 연두 바탕 — 연두는 "오늘 얻은 것"에만 쓴다.
 * 피로도 +는 실패가 아니라 "많이 움직인 흔적"이라 같은 모양으로 보여 준다.
 * label 안의 숫자는 Archivo 굵게, 나머지(단위·능력치 이름)는 본문 글꼴.
 * size: md 34·글자 14 (.gain), sm 30·글자 13 (결과·계획·광장 줄 안)
 * streakBonus: 경험치 안에 든 연속 기록 보너스 — 글은 늘리지 않고 일지 "N일째 이어 쓰는 중"과 같은 불꽃만 숫자 앞에 둔다
 * boostBonus: 경험치 안에 든 버프권 경험치 (첫 레벨업 선물, GAME_SYSTEM 24절) — 표 그림 하나만 숫자 앞에 둔다
 */
export function GainChip({
  label,
  stat,
  xp,
  streakBonus,
  boostBonus,
  icon,
  a11yLabel,
  size = 'md',
  style,
}: {
  label: string;
  stat?: StatKey;
  xp?: boolean;
  streakBonus?: number;
  boostBonus?: number;
  /** 글 앞 선 아이콘 (계획 완수 보너스의 달력) */
  icon?: LineIconName;
  /** 읽어 주는 말이 칩 글과 다를 때 */
  a11yLabel?: string;
  size?: 'md' | 'sm';
  style?: StyleProp<ViewStyle>;
}) {
  const { fColors } = useF();
  const styles = useFStyles(makeStyles);
  const textStyle = [size === 'sm' ? styles.gainTextSm : styles.gainText, xp && styles.gainXpText];
  const parts = label.split(FIGURE).filter((p) => p !== '');
  return (
    <View
      style={[styles.gain, size === 'sm' && styles.gainSm, xp && styles.gainXp, style]}
      accessible
      accessibilityLabel={
        a11yLabel ??
        [
          label,
          streakBonus ? `이어 쓴 날 보너스 +${streakBonus} 포함` : null,
          boostBonus ? `버프 +${boostBonus} 포함` : null,
        ]
          .filter(Boolean)
          .join(', ')
      }
    >
      {stat && !xp ? <View style={[styles.dot, { backgroundColor: fColors.stats[stat] }]} /> : null}
      {icon ? <LineIcon name={icon} size={size === 'sm' ? 14 : 16} color={xp ? fColors.accentInk : fColors.ink} /> : null}
      {streakBonus ? (
        <Ionicons name="flame-outline" size={size === 'sm' ? 14 : 16} color={xp ? fColors.accentInk : fColors.ink} />
      ) : null}
      {boostBonus ? (
        <Ionicons name="ticket-outline" size={size === 'sm' ? 14 : 16} color={xp ? fColors.accentInk : fColors.ink} />
      ) : null}
      <Text style={textStyle}>
        {parts.map((part, i) =>
          FIGURE.test(part) ? (
            <Text key={i} style={[textStyle, styles.gainFigure]}>
              {part}
            </Text>
          ) : (
            part
          ),
        )}
      </Text>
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
  const styles = useFStyles(makeStyles);
  return (
    <View style={[styles.chip, style]}>
      {dotColor ? <View style={[styles.dot, { backgroundColor: dotColor }]} /> : null}
      <Text style={[styles.chipText, textStyle]}>{label}</Text>
    </View>
  );
}

/** 고리 모양: 레벨 알약(.ring, 32 상자) / 캐릭터 레벨 카드(.lvring, 52 상자) */
const RING_GEOMETRY = {
  pill: { box: 32, r: 13, stroke: 3.5 },
  card: { box: 52, r: 22, stroke: 5 },
} as const;

/**
 * 레벨 고리. progress = 다음 레벨까지 채운 비율(0~1, 잉크).
 * today를 주면 그중 오늘 얻은 몫을 연두로 잇는다 — progress는 어제까지, progress+today가 지금.
 */
export function LevelRing({
  progress,
  today = 0,
  size = 28,
  shape = 'pill',
}: {
  progress: number;
  today?: number;
  size?: number;
  shape?: keyof typeof RING_GEOMETRY;
}) {
  const { fColors } = useF();
  const { box, r, stroke } = RING_GEOMETRY[shape];
  const c = box / 2;
  const length = 2 * Math.PI * r;
  const clamp = (p: number) => Math.max(0, Math.min(1, p));
  const arc = (p: number) => `${clamp(p) * length} ${length}`;
  const ring = (color: string, p: number) =>
    p > 0 ? (
      <Circle
        cx={c}
        cy={c}
        r={r}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={arc(p)}
        transform={`rotate(-90 ${c} ${c})`}
      />
    ) : null;
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${box} ${box}`}>
      <Circle cx={c} cy={c} r={r} fill="none" stroke={fColors.track} strokeWidth={stroke} />
      {ring(fColors.accent, today > 0 ? progress + today : 0)}
      {ring(fColors.ink, progress)}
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
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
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

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  card: {
    padding: fSpace.md,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  btn: {
    borderRadius: fRadius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: fSpace.xs,
  },
  btnInk: {
    backgroundColor: fColors.solid,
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
  btnText: {
    fontFamily: fFonts.bold,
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
  gainSm: {
    height: 30,
    paddingHorizontal: fSpace.xs,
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
  gainFigure: {
    fontFamily: fFonts.figure,
    fontVariant: ['tabular-nums'],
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
