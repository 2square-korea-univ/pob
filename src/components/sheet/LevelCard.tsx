import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { FCard, LevelRing } from '@/components/f';
import { fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useTheme } from '@/theme/ThemeContext';

import { formatNumber } from './recordText';

const RING = 64;

/** 레벨 고리 (시안 .lvring): 잉크 = 어제까지, 연두 = 오늘 얻은 몫 */
function LevelRing64({ level, before, now }: { level: number; before: number; now: number }) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  return (
    <View style={styles.ring}>
      <LevelRing shape="card" size={RING} progress={before} today={Math.max(0, now - before)} />
      <View style={StyleSheet.absoluteFill}>
        <Text style={[fType.figure, styles.ringNum]}>{level}</Text>
      </View>
    </View>
  );
}

/**
 * 레벨 카드 (시안 .level): 고리, 경험치·연속 기록·별가루, 오늘 얻은 경험치와 다음 레벨까지 남은 값.
 */
export function LevelCard({
  level,
  xp,
  nextLevelXp,
  todayXp,
  streakDays,
  stardust,
}: {
  level: number;
  xp: number;
  nextLevelXp: number;
  todayXp: number;
  streakDays: number;
  stardust: number;
}) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const { currency } = useTheme().text.words;
  const now = nextLevelXp > 0 ? xp / nextLevelXp : 0;
  // 오늘 레벨이 올랐으면 xp가 오늘 몫보다 작다 — 그때는 고리 전체가 오늘 몫
  const before = nextLevelXp > 0 ? Math.max(0, xp - todayXp) / nextLevelXp : 0;
  const left = Math.max(0, nextLevelXp - xp);
  const pct = Math.round(Math.min(1, now) * 100);

  return (
    <FCard>
      <View style={styles.row}>
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={`레벨 ${level}, 다음 레벨까지 경험치 ${pct}퍼센트${todayXp > 0 ? ', 그중 오늘 얻은 몫은 연두색' : ''}`}
        >
          <LevelRing64 level={level} before={before} now={now} />
        </View>
        <View style={styles.tiles}>
          <View style={[styles.tile, styles.tileFirst]}>
            <Text style={styles.dt}>경험치</Text>
            <Text style={[fType.figure, styles.dd]}>{formatNumber(xp)}</Text>
            <Text style={styles.small}>/ {formatNumber(nextLevelXp)}</Text>
          </View>
          <View style={styles.tile}>
            <Text style={styles.dt}>연속 기록</Text>
            <Text style={[fType.figure, styles.dd]}>{streakDays}일</Text>
          </View>
          <View style={styles.tile}>
            <Text style={styles.dt}>{currency.stardust}</Text>
            <Text style={[fType.figure, styles.dd]}>{formatNumber(stardust)}</Text>
          </View>
        </View>
      </View>
      <Text style={styles.note}>
        {todayXp > 0 ? (
          <>
            오늘 기록으로 경험치 <Text style={[fType.figure, styles.noteFig]}>+{formatNumber(todayXp)}</Text>,{' '}
          </>
        ) : null}
        Lv {level + 1}까지 <Text style={[fType.figure, styles.noteFig]}>{formatNumber(left)}</Text> 남았어요
      </Text>
    </FCard>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.md,
  },
  ring: {
    width: RING,
    height: RING,
  },
  ringNum: {
    fontSize: 22,
    lineHeight: RING,
    textAlign: 'center',
  },
  tiles: {
    flex: 1,
    flexDirection: 'row',
  },
  tile: {
    flex: 1,
    paddingHorizontal: fSpace.sm,
    borderLeftWidth: 1,
    borderLeftColor: fColors.rule,
  },
  tileFirst: {
    paddingLeft: 0,
    borderLeftWidth: 0,
  },
  dt: {
    ...fType.caption,
  },
  dd: {
    marginTop: fSpace['2xs'],
    fontSize: 20,
    lineHeight: 22,
  },
  small: {
    ...fType.micro,
    marginTop: fSpace['2xs'],
  },
  note: {
    ...fType.caption,
    color: fColors.ink2,
    marginTop: fSpace.sm,
    paddingTop: fSpace.sm,
    borderTopWidth: 1,
    borderTopColor: fColors.rule,
  },
  noteFig: {
    fontSize: 14,
  },
});
