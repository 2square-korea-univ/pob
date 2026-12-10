import React from 'react';
import { StyleSheet, View } from 'react-native';

import { useFStyles, type FLook } from '@/theme/surface';
import { TUTORIAL_STEPS, type TutorialState, type TutorialStep } from '../../../packages/shared/src';

/**
 * 첫 하루 세 단계 — 픽셀 네모 칸 셋 (모서리 없이 잉크 2px). 끝낸 칸은 잉크로 채우고, 지금 칸(current)은 굵게.
 * 연두는 오늘 얻은 것에만 쓰므로 여기서는 쓰지 않는다.
 */
export function StepPips({ state, current }: { state: TutorialState; current?: TutorialStep | null }) {
  const styles = useFStyles(makeStyles);
  const done = TUTORIAL_STEPS.filter((step) => state.steps[step]).length;
  return (
    <View
      style={styles.row}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`첫 하루 ${TUTORIAL_STEPS.length}단계 중 ${done}단계`}
    >
      {TUTORIAL_STEPS.map((step) => (
        <View
          key={step}
          style={[styles.pip, state.steps[step] && styles.done, step === current && !state.steps[step] && styles.now]}
        />
      ))}
    </View>
  );
}

const PIP = 10;

const makeStyles = ({ fColors }: FLook) => StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 4,
  },
  pip: {
    width: PIP,
    height: PIP,
    borderWidth: 2,
    borderColor: fColors.muted,
  },
  done: {
    borderColor: fColors.ink,
    backgroundColor: fColors.ink,
  },
  now: {
    width: PIP * 2,
    borderColor: fColors.ink,
  },
});
