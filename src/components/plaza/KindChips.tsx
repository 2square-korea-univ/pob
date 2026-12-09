/**
 * 분류 칩 (connect.css .chips): 전체·모임·대회·중고·과외와 개수. 고른 칩은 잉크 바탕, 개수는 연두.
 * 개수는 목록을 다 불러왔을 때만 붙인다 — 불러오는 중·오류일 때 지어낸 숫자를 보이지 않게.
 */
import React from 'react';
import { Pressable, ScrollView, StyleSheet } from 'react-native';

import { PLAZA_KINDS, PLAZA_KIND_LABEL } from '../../../packages/shared/src';
import { Text } from '@/components/common/ScaledText';
import { fRadius, fSpace } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';

import type { PlazaFilter } from './usePlazaFeed';

const FILTERS: readonly PlazaFilter[] = ['all', ...PLAZA_KINDS];

function labelOf(f: PlazaFilter): string {
  return f === 'all' ? '전체' : PLAZA_KIND_LABEL[f];
}

export function KindChips({
  value,
  counts,
  onChange,
}: {
  value: PlazaFilter;
  counts: Record<PlazaFilter, number> | null;
  onChange: (f: PlazaFilter) => void;
}) {
  const styles = useFStyles(makeStyles);
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.row}
      contentContainerStyle={styles.rowContent}
      accessibilityLabel="종류"
    >
      {FILTERS.map((f) => {
        const on = f === value;
        const count = counts?.[f];
        return (
          <Pressable
            key={f}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            accessibilityLabel={count === undefined ? labelOf(f) : `${labelOf(f)} ${count}개`}
            hitSlop={CHIP_HIT}
            onPress={() => onChange(f)}
            style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && !on && styles.chipPressed]}
          >
            <Text style={[styles.label, on && styles.labelOn]}>{labelOf(f)}</Text>
            {count === undefined ? null : <Text style={[styles.count, on && styles.countOn]}>{count}</Text>}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** 보이는 높이 36 → 누르는 높이 44 */
const CHIP_HIT = { top: 4, bottom: 4, left: 0, right: 0 } as const;
const CHIP_H = 36;

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  // 위아래 4씩 누르는 자리를 더 두고(가로 스크롤 밖은 눌리지 않는다) 그만큼 바깥 여백을 줄여 시안 자리를 지킨다
  row: {
    marginTop: fSpace.sm - fSpace['2xs'],
    marginBottom: -fSpace['2xs'],
    marginHorizontal: -fSpace.md,
    flexGrow: 0,
  },
  rowContent: {
    gap: fSpace['2xs'],
    paddingHorizontal: fSpace.md,
    paddingVertical: fSpace['2xs'],
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
    minHeight: CHIP_H,
    paddingHorizontal: fSpace.sm,
    borderRadius: fRadius.pill,
    borderWidth: 1,
    borderColor: fColors.rule,
    backgroundColor: fColors.card,
  },
  chipOn: {
    backgroundColor: fColors.solid,
    borderColor: fColors.ink,
  },
  chipPressed: {
    backgroundColor: fColors.track,
  },
  label: {
    ...fType.label,
    color: fColors.ink2,
  },
  labelOn: {
    color: fColors.onSolid,
  },
  count: {
    ...fType.figure,
    fontSize: 13,
    color: fColors.muted,
  },
  countOn: {
    color: fColors.accentOnSolid,
  },
});
