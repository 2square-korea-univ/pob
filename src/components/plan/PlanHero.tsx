/**
 * 계획 위쪽에 고정된 윤슬 (.plan-hero) — 160 상자, 계획 칸을 고르면 그 뒤 모습으로 깜박이며 바뀐다.
 * 아래 내용은 이 밑으로 스크롤된다 (ScrollView stickyHeaderIndices).
 */
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useRef } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { GainChip } from '@/components/f';
import { Hero, MoodTag, SceneBand, useBanded } from '@/components/hero';
import { HERO_MOOD_COPY, HeroMood } from '@/services/heroMood';
import { fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

import { WeekGain } from './model';
import { useGainLabel } from './parts';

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
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const gainLabel = useGainLabel();
  const banded = useBanded();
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
      {/* 윤슬 뒤에 지금 장면 띠 (빛 무대 대신). 발밑에서 바탕색이 된다 */}
      <SceneBand height={STAGE_H} />
      <Hero mood={mood} size={160} stageHeight={STAGE_H} say={say} onGreet={onGreet} halo={!banded} />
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
              <GainChip key={g.stat} size="sm" label={gainLabel(g.value, g.stat)} stat={g.stat} />
            ))}
          </View>
        ) : null}
      </View>
      <LinearGradient colors={[fColors.paper, `${fColors.paper}00`]} style={styles.fade} />
    </View>
  );
}

/** 윤슬 무대 높이 */
const STAGE_H = 184;

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  root: {
    backgroundColor: fColors.paper,
    paddingBottom: fSpace.sm,
    zIndex: 2,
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
    pointerEvents: 'none',
    position: 'absolute',
    left: 0,
    right: 0,
    top: '100%',
    height: fSpace.md,
  },
});
