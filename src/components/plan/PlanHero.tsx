/**
 * 계획 위쪽에 고정된 윤슬 (.plan-hero) — 160 상자, 계획 칸을 고르면 그 뒤 모습으로 깜박이며 바뀐다.
 * 아래 내용은 이 밑으로 스크롤된다 (ScrollView stickyHeaderIndices).
 */
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';

import { Hero, MoodTag } from '@/components/hero';
import { HERO_MOOD_COPY, HeroMood } from '@/services/heroMood';
import { fColors, fSpace, fType } from '@/theme/f';

import { WeekGain } from './model';
import { PlanGain, SayBubble } from './parts';

interface Props {
  mood: HeroMood;
  line: string;
  /** 오늘: 모습 태그 옆 "지금 모습" / "23시 예상" */
  when?: string;
  /** 이번 주: 능력치 변화 칩 */
  gains?: WeekGain[];
  /** 윤슬이 하는 말 (key가 바뀌면 다시 떠오른다) */
  say: { text: string; key: number } | null;
  onGreet: () => void;
  label: string;
}

export function PlanHero({ mood, line, when, gains, say, onGreet, label }: Props) {
  // 한 줄이 바뀌면 화면 읽기 프로그램에도 알려 준다 (시안 aria-live)
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    AccessibilityInfo.announceForAccessibility(`${line}. ${HERO_MOOD_COPY[mood].name}`);
  }, [line, mood]);

  return (
    <View style={styles.root} accessibilityLabel={label}>
      <View>
        <Hero mood={mood} size={160} stageHeight={184} onGreet={onGreet} />
        {say ? (
          <View pointerEvents="none" style={styles.sayRow}>
            <SayBubble key={say.key} text={say.text} />
          </View>
        ) : null}
      </View>
      <View style={styles.line}>
        <Text style={[fType.heading, styles.center]} accessibilityRole="header">
          {line}
        </Text>
        {when ? (
          <View style={styles.next}>
            <MoodTag mood={mood} />
            <Text style={styles.when}>{when}</Text>
          </View>
        ) : null}
        {gains && gains.length > 0 ? (
          <View style={styles.gains}>
            {gains.map((g) => (
              <PlanGain key={g.stat} stat={g.stat} value={g.value} small />
            ))}
          </View>
        ) : null}
      </View>
      <LinearGradient pointerEvents="none" colors={[fColors.paper, `${fColors.paper}00`]} style={styles.fade} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    backgroundColor: fColors.paper,
    paddingBottom: fSpace.sm,
    zIndex: 2,
  },
  sayRow: {
    position: 'absolute',
    top: 2,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 10,
  },
  line: {
    alignItems: 'center',
    gap: fSpace['2xs'],
    paddingHorizontal: fSpace.md,
  },
  center: {
    textAlign: 'center',
  },
  next: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  when: {
    ...fType.label,
    color: fColors.muted,
  },
  gains: {
    flexDirection: 'row',
    gap: fSpace['2xs'],
    marginTop: fSpace['2xs'],
  },
  fade: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '100%',
    height: fSpace.md,
  },
});
