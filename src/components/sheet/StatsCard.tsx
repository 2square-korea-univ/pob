import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { FCard } from '@/components/f';
import { fFonts, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useTheme } from '@/theme/ThemeContext';
import { josa } from '../../../packages/shared/src';
import type { Stat, StatKey } from '@/types';

import { SecHead } from './SecHead';
import { fatigueCopy } from './sheetData';

/** 세로 막대 칸 높이 (시안 .columns height) */
const COLUMNS_H = 188;

/**
 * 능력치 일곱 개 세로 막대 + 이번 주 오른 값(연두) + 피로도 줄 (시안 .stat7).
 * 피로도는 높아도 경고색 없이 같은 회색 — "많이 움직였다"는 흔적이다.
 */
export function StatsCard({
  stats,
  gains,
  fatigue,
}: {
  /** 피로도를 뺀 일곱 개 */
  stats: Stat[];
  gains: Partial<Record<StatKey, number>>;
  /** 프로필에 피로도 값이 없으면 null */
  fatigue: number | null;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const names = useTheme().text.stats;
  const grew = stats.filter((s) => (gains[s.key] ?? 0) > 0);
  const label =
    stats.map((s) => `${names[s.key]} ${s.value}`).join(', ') +
    (grew.length > 0 ? `. 이번 주 ${grew.map((s) => `${names[s.key]} ${gains[s.key]}`).join(', ')} 올랐어요` : '');
  const fat = fatigue === null ? null : fatigueCopy(fatigue);

  return (
    <FCard>
      <SecHead title="능력치" meta="최대 100, 연두는 이번 주 오른 값" />
      <View style={styles.columns} accessible accessibilityRole="image" accessibilityLabel={label}>
        {stats.map((s) => {
          const up = gains[s.key] ?? 0;
          const v = Math.max(0, Math.min(100, s.value));
          return (
            <View key={s.key} style={styles.col}>
              <Text style={[fType.figure, styles.value]}>{s.value}</Text>
              <View style={styles.stem}>
                <View style={[styles.fill, { height: `${v}%`, backgroundColor: fColors.stats[s.key] }]} />
              </View>
              <Text style={styles.key}>{names[s.key]}</Text>
              {up > 0 ? (
                <View style={styles.up}>
                  <Text style={[fType.figure, styles.upText]}>+{up}</Text>
                </View>
              ) : (
                <Text style={styles.same}>그대로</Text>
              )}
            </View>
          );
        })}
      </View>

      <View style={styles.fat}>
        <View style={styles.fatRow}>
          <Text style={[fType.figure, styles.fatNum]}>{fatigue === null ? '–' : fatigue}</Text>
          <View style={styles.fatBody}>
            <View style={styles.fatHead}>
              <Text style={fType.caption}>{names.fatigue}</Text>
              <Text style={fType.caption}>{fat ? fat.level : '아직 없음'}</Text>
            </View>
            <View
              style={styles.track}
              accessible
              accessibilityRole="image"
              accessibilityLabel={fatigue === null ? `${names.fatigue} 아직 없음` : `${names.fatigue} ${fatigue}, 100 중`}
            >
              {fatigue !== null && fatigue > 0 ? (
                <View style={[styles.trackFill, { width: `${Math.min(100, fatigue)}%` }]} />
              ) : null}
            </View>
          </View>
        </View>
        <Text style={styles.fatNote}>{fat ? fat.note : `기록이 쌓이면 여기에 ${josa(names.fatigue, '이', '가')} 보여요.`}</Text>
      </View>
    </FCard>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  columns: {
    flexDirection: 'row',
    gap: fSpace.xs,
    height: COLUMNS_H,
  },
  col: {
    flex: 1,
    alignItems: 'center',
    gap: fSpace['2xs'],
  },
  value: {
    fontSize: 17,
    lineHeight: 18,
  },
  stem: {
    flex: 1,
    alignSelf: 'stretch',
    borderRadius: 8,
    backgroundColor: fColors.track,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  fill: {
    borderRadius: 8,
  },
  key: {
    fontFamily: fFonts.bold,
    fontSize: 13,
    lineHeight: 18,
    color: fColors.ink,
  },
  up: {
    height: 20,
    justifyContent: 'center',
    paddingHorizontal: fSpace['2xs'],
    borderRadius: 4,
    backgroundColor: fColors.accent,
  },
  upText: {
    fontSize: 12,
    lineHeight: 14,
    color: fColors.accentInk,
  },
  same: {
    fontFamily: fFonts.body,
    fontSize: 11,
    lineHeight: 20,
    color: fColors.muted,
  },
  fat: {
    marginTop: fSpace.md,
    paddingTop: fSpace.md,
    borderTopWidth: 1,
    borderTopColor: fColors.rule,
    gap: fSpace['2xs'],
  },
  fatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.md,
  },
  fatNum: {
    fontSize: 30,
    lineHeight: 32,
  },
  fatBody: {
    flex: 1,
  },
  fatHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: fSpace['2xs'],
  },
  track: {
    height: 8,
    borderRadius: 999,
    backgroundColor: fColors.track,
    overflow: 'hidden',
  },
  trackFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: fColors.stats.fatigue,
  },
  fatNote: {
    ...fType.caption,
    color: fColors.ink2,
  },
});
