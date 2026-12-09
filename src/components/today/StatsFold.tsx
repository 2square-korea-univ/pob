import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import type { Stat, StatKey } from '@/types';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useTheme } from '@/theme/ThemeContext';

const BARS: readonly StatKey[] = ['health', 'intellect', 'emotion', 'social', 'will', 'recovery', 'luck'];
const TABLE: readonly StatKey[] = [...BARS, 'fatigue'];

/**
 * 접은 능력치 (시안 .stats): 접혀 있으면 막대 일곱 개 + "능력치 보기",
 * 펼치면 4열 표(피로도 포함). 피로도는 능력치가 아니라 기록으로 계산한 값이라 따로 받는다 — 아직 없으면 '—'.
 */
export function StatsFold({ stats, fatigue }: { stats: Stat[]; fatigue: number | null }) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const names = useTheme().text.stats;
  const [open, setOpen] = useState(false);
  const valueOf = (key: StatKey) =>
    key === 'fatigue' ? (fatigue ?? undefined) : stats.find((s) => s.key === key)?.value;

  return (
    <View style={styles.root}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="능력치 보기"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((o) => !o)}
        style={({ pressed }) => [styles.summary, pressed && styles.pressed]}
      >
        {({ pressed }) => (
          <>
            <View style={styles.bars}>
              {BARS.map((key) => (
                <View
                  key={key}
                  style={[
                    styles.bar,
                    {
                      height: Math.max(2, Math.round(((valueOf(key) ?? 0) / 100) * BAR_MAX)),
                      backgroundColor: fColors.stats[key],
                    },
                  ]}
                />
              ))}
            </View>
            <Text style={[styles.summaryText, pressed && { color: fColors.ink }]}>능력치 보기</Text>
          </>
        )}
      </Pressable>

      {open ? (
        <View style={styles.table}>
          {[TABLE.slice(0, 4), TABLE.slice(4)].map((row, r) => (
            <View key={r} style={styles.row}>
              {row.map((key) => {
                const v = valueOf(key);
                return (
                  <View
                    key={key}
                    style={styles.cell}
                    accessible
                    accessibilityLabel={`${names[key]} ${v ?? '아직 없음'}`}
                  >
                    <Text style={styles.cellLabel}>{names[key]}</Text>
                    <Text style={[fType.figure, styles.cellValue]}>{v ?? '—'}</Text>
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** 시안 .bars i: 높이 = 값 × 18 */
const BAR_MAX = 18;

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  root: {
    marginTop: fSpace.xs,
  },
  summary: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: fSpace.sm,
    borderRadius: fRadius.chip,
  },
  pressed: {
    transform: [{ translateY: 1 }],
  },
  bars: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: fSpace['3xs'],
    height: BAR_MAX,
  },
  bar: {
    width: 6,
    borderRadius: 2,
  },
  summaryText: {
    ...fType.caption,
  },
  table: {
    gap: fSpace.xs,
    paddingVertical: fSpace.sm,
    paddingHorizontal: fSpace.md,
  },
  row: {
    flexDirection: 'row',
    gap: fSpace.sm,
  },
  cell: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
  },
  cellLabel: {
    ...fType.caption,
    color: fColors.ink2,
  },
  cellValue: {
    fontSize: 13,
    lineHeight: 19,
    fontFamily: fFonts.figure,
  },
});
