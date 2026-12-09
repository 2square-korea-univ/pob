import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { MoodTag } from '@/components/hero';
import { LineIcon } from '@/components/f/LineIcon';
import { HERO_MOOD_COPY, HeroMood } from '@/services/heroMood';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useAppTheme } from '@/theme/ThemeContext';

import { AFTER, FadeOut, Rise } from './stage';

/** 받침이 없거나 ㄹ이면 '로', 그 밖엔 '으로' */
function toParticle(word: string): '로' | '으로' {
  const code = word.charCodeAt(word.length - 1);
  if (code < 0xac00 || code > 0xd7a3) return '로';
  const jong = (code - 0xac00) % 28;
  return jong === 0 || jong === 8 ? '로' : '으로';
}

interface MoodShiftProps {
  /** 기록 전 모습 (바뀌지 않았으면 to와 같다) */
  from: HeroMood;
  to: HeroMood;
  /** 바뀌는 연출을 보여 주는지 (아니면 끝난 모습만) */
  play: boolean;
  /** 바뀌는 순간 (ms) */
  swapAt: number;
}

/**
 * 모습 줄 (시안 .mood-was / .mood-now): 옛 모습 줄과 새 모습 줄이 한 칸을 나눠 쓴다.
 * 옛 줄은 윤슬이 깜박이는 동안(바뀌기 전 220ms) 사라지고, 바뀌는 순간 "지쳐 있음 > 개운한 회복" + 새 한 줄이
 * 올라온다 — 윤슬 그림과 같은 순간에 바뀐다.
 */
export function MoodShift({ from, to, play, swapAt }: MoodShiftProps) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const { text } = useAppTheme(); // 윤슬의 말은 지금 테마
  const changed = from !== to;
  const toName = HERO_MOOD_COPY[to].name;
  const fromName = HERO_MOOD_COPY[from].name;

  return (
    <View style={styles.mood}>
      {play && changed ? (
        <FadeOut delay={swapAt + AFTER.moodWasOut} style={[styles.cell, styles.over]}>
          <View style={styles.pill}>
            <MoodTag mood={from} regular />
          </View>
          <Text style={[styles.line, styles.wasLine]}>{text.mood[from].line}</Text>
        </FadeOut>
      ) : null}

      <Rise delay={swapAt + AFTER.moodNow} run={play && changed} style={styles.cell}>
        {changed ? (
          <View
            style={styles.shift}
            accessible
            accessibilityLabel={`${fromName}에서 ${toName}${toParticle(toName)} 바뀌었어요`}
          >
            <View style={styles.pill}>
              <Text style={[fType.pixelRegular, styles.wasName]}>{fromName}</Text>
            </View>
            <LineIcon name="chev" size={16} color={fColors.muted} />
            <View style={styles.pill}>
              <MoodTag mood={to} regular />
            </View>
          </View>
        ) : (
          <View style={styles.pill}>
            <MoodTag mood={to} regular />
          </View>
        )}
        <Text style={styles.line} accessibilityRole="header">
          {text.mood[to].line}
        </Text>
      </Rise>
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  mood: {
    alignItems: 'center',
  },
  cell: {
    alignItems: 'center',
    gap: fSpace.xs,
  },
  over: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    zIndex: 1,
  },
  /** 결과 화면의 큰 글은 번역 제목이다 — 모습 한 줄은 그 아래 둘째 크기 (상태 카드 제목 17) */
  line: {
    ...fType.subheading,
    textAlign: 'center',
  },
  wasLine: {
    color: fColors.ink2,
  },
  shift: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
  },
  /** 시안 .chip (픽셀 모드): 알약, 카드색, 한 줄 테두리, 글자 줄 높이 28 */
  pill: {
    height: 30,
    justifyContent: 'center',
    paddingHorizontal: fSpace.sm,
    borderRadius: fRadius.pill,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  wasName: {
    color: fColors.muted,
  },
});
