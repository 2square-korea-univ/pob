import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { FCard } from '@/components/f';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useTheme } from '@/theme/ThemeContext';
import type { Skill } from '../../../packages/shared/src';

import { SecHead } from './SecHead';

/** 표 칸 폭 (시안 .skills 2·4번째 칸) */
const LEVEL_W = 44;
const WEEK_W = 60;

const progressOf = (s: Skill) => (s.nextLevelXp > 0 ? s.levelXp / s.nextLevelXp : 0);

/**
 * 숙련도 표 (시안 .skills): 취미 · 레벨 · 다음 레벨까지 · 이번 주. 오늘 레벨 업한 줄만 연두 막대.
 * 이번 주에 자라지 않은 취미는 "쉬는 중" — 레벨은 깎이지 않는다. 제목은 테마의 부르는 말, 취미 이름은 그대로.
 * 숙련도가 없으면 빈 상태 한 줄 (GAME_SYSTEM 21절).
 */
export function SkillsCard({ skills }: { skills: readonly Skill[] }) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const { text } = useTheme();
  if (skills.length === 0) {
    return (
      <FCard>
        <SecHead title={text.words.skill} />
        <Text style={styles.empty}>기록에서 취미가 자라면 여기 보여요</Text>
        <Text style={fType.caption}>러닝·통기타·요리처럼 해 본 취미를 한 줄에 적으면 돼요</Text>
      </FCard>
    );
  }
  return (
    <FCard>
      <SecHead title={text.words.skill} meta={`기록에서 자란 취미 ${skills.length}개`} />
      <View style={styles.head} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <Text style={[styles.th, styles.nameCol]}>취미</Text>
        <Text style={[styles.th, styles.levelCol]}>레벨</Text>
        <Text style={[styles.th, styles.barCol]}>다음 레벨까지</Text>
        <Text style={[styles.th, styles.weekCol, styles.right]}>이번 주</Text>
      </View>
      {skills.map((s) => (
        <View
          key={s.hobbyId}
          style={styles.row}
          accessible
          accessibilityLabel={`${s.name}, 레벨 ${s.level}${s.leveledUpToday ? ', 오늘 레벨 업' : ''}, 다음 레벨까지 ${Math.round(progressOf(s) * 100)}퍼센트, 이번 주 ${s.weekXp > 0 ? `${s.weekXp} 올랐어요` : '쉬는 중'}`}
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
                  { width: `${Math.round(Math.max(0, Math.min(1, progressOf(s))) * 100)}%` },
                  s.leveledUpToday && styles.trackToday,
                ]}
              />
            </View>
          </View>
          {s.weekXp > 0 ? (
            <Text style={[fType.figure, styles.fig, styles.weekCol, styles.right]}>+{s.weekXp}</Text>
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
  // 오늘 얻은 것 — 강조색 바탕 알약 (accentInk는 accent 위에서만 읽힌다)
  leveled: {
    alignSelf: 'flex-start',
    marginTop: 2,
    paddingHorizontal: 6,
    borderRadius: fRadius.pill,
    overflow: 'hidden',
    backgroundColor: fColors.accent,
    fontFamily: fFonts.bold,
    fontSize: 11,
    lineHeight: 16,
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
  empty: {
    ...fType.body,
    color: fColors.ink2,
  },
});
