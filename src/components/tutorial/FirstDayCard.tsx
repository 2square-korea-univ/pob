import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { LineIcon } from '@/components/f/LineIcon';
import { useTutorial } from '@/state/Tutorial';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useAppTheme } from '@/theme/ThemeContext';
import { tutorialDoneCount, TUTORIAL_STEPS, type TutorialStep } from '../../../packages/shared/src';

import { STEP_TAB, stepLabel, TUTORIAL_TITLE } from './tutorialCopy';

/**
 * 오늘 탭 맨 위 "윤슬과 첫 하루" 카드 — 여섯 단계 체크 목록 (두 줄 세 칸).
 * 끝낸 줄은 잉크 체크(연두는 오늘 얻은 것에만 쓴다). 다른 탭에서 하는 줄을 누르면 그 탭으로 간다.
 * "나중에"를 누르면 한 줄(FirstDayLine)로 접히고 안내를 멈춘다. 다 끝내면 사라진다.
 */
export function FirstDayCard({ style }: { style?: StyleProp<ViewStyle> }) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const tutorial = useTutorial();
  const router = useRouter();
  const { text } = useAppTheme();
  if (!tutorial.ready || tutorial.completed) return null;
  if (tutorial.folded) return <FirstDayLine onPress={tutorial.unfold} style={style} />;

  const done = tutorialDoneCount(tutorial.state);
  const columns = [TUTORIAL_STEPS.slice(0, 3), TUTORIAL_STEPS.slice(3)];
  const row = (step: TutorialStep) => {
    const finished = !!tutorial.state.steps[step];
    const tab = finished ? undefined : STEP_TAB[step];
    const label = stepLabel(step, text);
    return (
      <Pressable
        key={step}
        accessibilityRole={tab ? 'button' : 'text'}
        accessibilityLabel={`${label}, ${finished ? '했어요' : '아직'}`}
        accessibilityHint={tab ? '그 탭으로 가요' : undefined}
        disabled={!tab}
        onPress={tab ? () => router.navigate(tab) : undefined}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <View style={[styles.box, finished && styles.boxDone]}>
          {finished ? <LineIcon name="check" size={14} color={fColors.onSolid} /> : null}
        </View>
        <Text style={[styles.label, finished && styles.labelDone]} numberOfLines={1}>
          {label}
        </Text>
      </Pressable>
    );
  };

  return (
    <View style={[styles.card, style]}>
      <View style={styles.head}>
        <Text style={fType.section} accessibilityRole="header">
          {TUTORIAL_TITLE}
        </Text>
        <Text style={styles.count} accessibilityLabel={`여섯 중 ${done} 했어요`}>
          {done}/{TUTORIAL_STEPS.length}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityHint="한 줄로 접어요. 캐릭터 화면에서도 다시 펼 수 있어요"
          onPress={tutorial.fold}
          hitSlop={8}
          style={({ pressed }) => [styles.later, pressed && styles.pressed]}
        >
          <Text style={styles.laterText}>나중에</Text>
        </Pressable>
      </View>
      <View style={styles.grid}>
        {columns.map((steps, i) => (
          <View key={i} style={styles.column}>
            {steps.map(row)}
          </View>
        ))}
      </View>
    </View>
  );
}

/** 접은 "첫 하루" — 한 줄 (오늘 탭 맨 위, 캐릭터 화면 아래). 누르면 다시 펼친다 */
export function FirstDayLine({ onPress, style }: { onPress: () => void; style?: StyleProp<ViewStyle> }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const { state } = useTutorial();
  const done = tutorialDoneCount(state);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${TUTORIAL_TITLE}, 여섯 중 ${done} 했어요`}
      accessibilityHint="목록을 다시 펼쳐요"
      onPress={onPress}
      style={({ pressed }) => [styles.line, pressed && styles.pressed, style]}
    >
      <Text style={styles.lineText}>
        {TUTORIAL_TITLE} <Text style={styles.lineCount}>{done}/{TUTORIAL_STEPS.length}</Text>
      </Text>
      <LineIcon name="chev" size={16} color={fColors.muted} />
    </Pressable>
  );
}

const BOX = 16;

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  card: {
    paddingTop: fSpace.xs,
    paddingBottom: fSpace.sm,
    paddingHorizontal: fSpace.md,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  head: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  count: {
    ...fType.figure,
    fontSize: 15,
    color: fColors.ink2,
    flex: 1,
  },
  later: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: fSpace['2xs'],
    marginRight: -fSpace['2xs'],
  },
  laterText: {
    ...fType.label,
    color: fColors.muted,
  },
  grid: {
    flexDirection: 'row',
    gap: fSpace.xs,
  },
  column: {
    flex: 1,
  },
  row: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  pressed: {
    opacity: 0.6,
  },
  // 픽셀 느낌의 네모 칸: 모서리 없이 잉크 2px
  box: {
    width: BOX,
    height: BOX,
    borderWidth: 2,
    borderColor: fColors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxDone: {
    backgroundColor: fColors.solid,
  },
  label: {
    ...fType.label,
    color: fColors.ink,
    flexShrink: 1,
  },
  labelDone: {
    color: fColors.muted,
  },
  line: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
    alignSelf: 'flex-start',
  },
  lineText: {
    ...fType.label,
    color: fColors.ink2,
  },
  lineCount: {
    ...fType.figure,
    fontSize: 14,
    color: fColors.ink2,
  },
});
