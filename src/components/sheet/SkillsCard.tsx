import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { FCard } from '@/components/f';
import type { SkillMock } from '@/data/fMock';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

import { SecHead } from './SecHead';

/** 표 칸 폭 (시안 .skills 2·4번째 칸) */
const LEVEL_W = 44;
const WEEK_W = 60;

/** 숙련도 표 (시안 .skills): 취미 · 레벨 · 다음 레벨까지 · 이번 주. 오늘 레벨 업한 줄만 연두 막대. */
export function SkillsCard({ skills }: { skills: SkillMock[] }) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  return (
    <FCard>
      <SecHead title="숙련도" meta={`기록에서 자란 취미 ${skills.length}개`} />
      <View style={styles.head} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Text style={[styles.th, styles.nameCol]}>취미</Text>
        <Text style={[styles.th, styles.levelCol]}>레벨</Text>
        <Text style={[styles.th, styles.barCol]}>다음 레벨까지</Text>
        <Text style={[styles.th, styles.weekCol, styles.right]}>이번 주</Text>
      </View>
      {skills.map((s) => (
        <View
          key={s.id}
          style={styles.row}
          accessible
          accessibilityLabel={`${s.name}, 레벨 ${s.level}${s.leveledUpToday ? ', 오늘 레벨 업' : ''}, 다음 레벨까지 ${Math.round(s.progress * 100)}퍼센트, 이번 주 ${s.weekGain > 0 ? `${s.weekGain} 올랐어요` : '쉬는 중'}`}
        >
          <View style={styles.nameCol}>
            <Text style={styles.name}>{s.name}</Text>
            {s.leveledUpToday ? <Text style={styles.leveled}>오늘 레벨 업</Text> : null}
          </View>
          <Text style={[fType.figure, styles.fig, styles.levelCol]}>{s.level}</Text>
          <View style={styles.barCol}>
            <View style={styles.track}>
              <View
                style={[
                  styles.trackFill,
                  { width: `${Math.round(Math.max(0, Math.min(1, s.progress)) * 100)}%` },
                  s.leveledUpToday && styles.trackToday,
                ]}
              />
            </View>
          </View>
          {s.weekGain > 0 ? (
            <Text style={[fType.figure, styles.fig, styles.weekCol, styles.right]}>+{s.weekGain}</Text>
          ) : (
            <Text style={[styles.muted, styles.weekCol, styles.right]}>쉬는 중</Text>
          )}
        </View>
      ))}
    </FCard>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingBottom: fSpace.xs,
  },
  th: {
    ...fType.micro,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: fSpace.xs,
    borderTopWidth: 1,
    borderTopColor: fColors.rule,
    minHeight: 44,
  },
  nameCol: {
    flex: 1.15,
  },
  levelCol: {
    width: LEVEL_W,
  },
  barCol: {
    flex: 1,
    paddingRight: fSpace.md,
  },
  weekCol: {
    width: WEEK_W,
  },
  right: {
    textAlign: 'right',
  },
  name: {
    fontFamily: fFonts.bold,
    fontSize: 14,
    lineHeight: 20,
    color: fColors.ink,
  },
  leveled: {
    fontFamily: fFonts.bold,
    fontSize: 11,
    lineHeight: 14,
    color: fColors.accentInk,
  },
  fig: {
    fontSize: 15,
  },
  track: {
    height: 6,
    borderRadius: fRadius.pill,
    backgroundColor: fColors.track,
    overflow: 'hidden',
  },
  trackFill: {
    height: '100%',
    borderRadius: fRadius.pill,
    backgroundColor: fColors.ink,
  },
  trackToday: {
    backgroundColor: fColors.accent,
  },
  muted: {
    ...fType.caption,
  },
});
