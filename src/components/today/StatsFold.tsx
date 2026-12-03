import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { Stat, StatKey } from '@/types';
import { fColors, fFonts, fRadius, fSpace, fType, statColors } from '@/theme/f';

const BARS: readonly StatKey[] = ['health', 'intellect', 'emotion', 'social', 'will', 'recovery', 'luck'];
const TABLE: readonly StatKey[] = [...BARS, 'fatigue'];

const NAMES: Record<StatKey, string> = {
  health: '체력',
  intellect: '지성',
  emotion: '감성',
  social: '사교',
  will: '의지',
  recovery: '회복',
  luck: '행운',
  fatigue: '피로도',
};

/**
 * 접은 능력치 (시안 .stats): 접혀 있으면 막대 일곱 개 + "능력치 보기",
 * 펼치면 4열 표(피로도 포함). 피로도가 아직 프로필에 없으면 '—'.
 */
export function StatsFold({ stats }: { stats: Stat[] }) {
  const [open, setOpen] = useState(false);
  const valueOf = (key: StatKey) => stats.find((s) => s.key === key)?.value;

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
                      backgroundColor: statColors[key],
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
                    accessibilityLabel={`${NAMES[key]} ${v ?? '아직 없음'}`}
                  >
                    <Text style={styles.cellLabel}>{NAMES[key]}</Text>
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

const styles = StyleSheet.create({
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
