import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { FCard } from '@/components/f';
import { Hero, MoodBadge } from '@/components/hero';
import { HERO_MOOD_COPY, HeroMood } from '@/services/heroMood';
import { fFonts, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

import { quote, TrailStep } from './recordText';
import { SecHead } from './SecHead';

/** 타일 크기 (시안 --mini) */
const MINI = 64;

/** 돌아오는 길 앞 아이콘 — 잠으로 돌아오는 모습은 달, 걸어서 풀리는 모습은 걷기, 활기는 해 */
const WAY_ICON: Record<HeroMood, keyof typeof Ionicons.glyphMap> = {
  lively: 'sunny-outline',
  rest: 'moon-outline',
  stiff: 'walk-outline',
  full: 'walk-outline',
  tired: 'moon-outline',
  recover: 'moon-outline',
};

/**
 * "이렇게 된 이유" (시안 character.html .why): 모습을 바꾼 기록을 작은 윤슬 타일과 함께 세로 선으로 잇는다.
 * 마지막 줄이 지금 모습. 원문은 소유자 화면인 여기서만 따옴표로 그대로 보여 준다.
 */
export function WhyCard({
  mood,
  steps,
  onMore,
  style,
}: {
  mood: HeroMood;
  steps: TrailStep[];
  onMore: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  return (
    <FCard style={style}>
      <SecHead title="이렇게 된 이유" meta="최근 기록에서 찾았어요" />
      <View style={styles.trail}>
        {steps.length > 1 ? <View style={styles.line} /> : null}
        {steps.map((step) => (
          <View
            key={step.key}
            style={styles.step}
            accessible
            accessibilityLabel={`${step.when ? `${step.when}, ` : ''}${step.text}, ${HERO_MOOD_COPY[step.mood].name}${step.now ? ', 지금 모습' : ''}`}
          >
            <Hero mood={step.mood} variant="tile" size={MINI} />
            <View style={styles.cause}>
              {step.when ? <Text style={fType.micro}>{step.when}</Text> : null}
              <Text style={[styles.text, step.now && styles.textNow]}>{step.quoted ? quote(step.text) : step.text}</Text>
            </View>
            <MoodBadge mood={step.mood} now={step.today} style={styles.badge} />
          </View>
        ))}
      </View>
      <View style={styles.then}>
        <Ionicons name={WAY_ICON[mood]} size={16} color={fColors.stats.intellect} />
        <Text style={styles.thenText}>{HERO_MOOD_COPY[mood].wayBack}</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityHint="여섯 모습이 언제 되는지 안내를 열어요"
        onPress={onMore}
        style={({ pressed }) => [styles.more, pressed && styles.morePressed]}
      >
        {({ pressed }) => (
          <>
            <Text style={[fType.caption, pressed && { color: fColors.ink }]}>여섯 가지 모습과 바뀌는 조건</Text>
            <Ionicons name="chevron-forward" size={16} color={pressed ? fColors.ink : fColors.muted} />
          </>
        )}
      </Pressable>
    </FCard>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  trail: {
    gap: fSpace.xs,
  },
  // 타일과 타일을 잇는 세로 선 (시안 .trail::before)
  line: {
    position: 'absolute',
    left: MINI / 2 - 1,
    top: MINI - 6,
    bottom: MINI - 6,
    width: 2,
    borderRadius: 2,
    backgroundColor: fColors.rule,
  },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.sm,
  },
  cause: {
    flex: 1,
    gap: fSpace['3xs'],
  },
  text: {
    ...fType.label,
    lineHeight: 20,
    color: fColors.ink2,
  },
  textNow: {
    fontFamily: fFonts.bold,
    color: fColors.ink,
  },
  badge: {
    alignSelf: 'center',
  },
  then: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
    marginTop: fSpace.sm,
    paddingTop: fSpace.sm,
    borderTopWidth: 1,
    borderTopColor: fColors.rule,
  },
  thenText: {
    ...fType.label,
    color: fColors.ink2,
    flexShrink: 1,
  },
  more: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: fSpace['3xs'],
    minHeight: 44,
  },
  morePressed: {
    opacity: 0.85,
  },
});
