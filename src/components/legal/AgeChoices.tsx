import React from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { LineIcon } from '@/components/f/LineIcon';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import type { AgeBand } from '../../../packages/shared/src';
import { AGE_ASK, AGE_LABELS, AGE_SPOKEN } from './ageLabels';

/** 웹의 라디오는 스페이스로도 골라야 한다 — react-native-web은 단추 역할일 때만 스페이스를 누름으로 본다 */
export const spacePicks = (pick: () => void) =>
  Platform.OS === 'web'
    ? {
        onKeyDown: (e: { key: string; preventDefault: () => void }) => {
          if (e.key !== ' ') return;
          e.preventDefault();
          pick();
        },
      }
    : null;

/** 나이 구간 고르기 (하나만). 고른 뒤 확인은 부르는 쪽이 받는다 — 나중에는 위로만 바꿀 수 있어서 */
export function AgeChoices({
  bands,
  value,
  onChange,
  disabled,
}: {
  bands: readonly AgeBand[];
  value: AgeBand | null;
  onChange: (band: AgeBand) => void;
  disabled?: boolean;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  return (
    <View role="radiogroup" aria-label={AGE_ASK.title} style={styles.group}>
      {bands.map((band) => {
        const on = band === value;
        const pick = () => onChange(band);
        return (
          <Pressable
            key={band}
            role="radio"
            aria-checked={on}
            aria-label={AGE_SPOKEN[band]}
            disabled={disabled}
            onPress={pick}
            {...spacePicks(pick)}
            style={({ pressed }) => [styles.row, on && styles.rowOn, pressed && styles.pressed]}
          >
            <Text style={[styles.label, on && styles.labelOn]}>{AGE_LABELS[band]}</Text>
            <View style={[styles.mark, on && styles.markOn]}>
              {on ? <LineIcon name="check" size={16} color={fColors.onSolid} /> : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) =>
  StyleSheet.create({
    group: {
      alignSelf: 'stretch',
      gap: fSpace.xs,
    },
    row: {
      minHeight: 56,
      flexDirection: 'row',
      alignItems: 'center',
      gap: fSpace.sm,
      paddingVertical: fSpace.xs,
      paddingHorizontal: fSpace.md,
      borderRadius: fRadius.tile,
      borderWidth: 1,
      borderColor: fColors.rule,
      backgroundColor: fColors.card,
    },
    rowOn: {
      borderColor: fColors.ink,
    },
    pressed: {
      backgroundColor: fColors.track,
    },
    label: {
      ...fType.body,
      flex: 1,
    },
    labelOn: {
      fontFamily: fFonts.bold,
    },
    mark: {
      width: 24,
      height: 24,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: fColors.muted,
      alignItems: 'center',
      justifyContent: 'center',
    },
    markOn: {
      borderColor: fColors.ink,
      backgroundColor: fColors.solid,
    },
  });
