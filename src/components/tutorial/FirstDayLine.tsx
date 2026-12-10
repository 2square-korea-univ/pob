import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { LineIcon } from '@/components/f/LineIcon';
import { useTutorial } from '@/state/Tutorial';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

import { StepPips } from './StepPips';
import { TUTORIAL_TITLE } from './tutorialCopy';

/**
 * "윤슬과 첫 하루" 이어 하기 한 줄 (오늘 탭 맨 위, 캐릭터 화면 아래) — 첫 하루를 마치기 전에만.
 * 누르면 접은 것을 펴고 첫 하루 화면을 연다. 단계는 글 대신 칸 셋으로 보인다.
 * 오늘 탭에서는 장면 위에 놓이므로 종이색 알약(glass)이다 — 장면이 비쳐도 글이 읽히게.
 */
export function FirstDayLine({ style }: { style?: StyleProp<ViewStyle> }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const tutorial = useTutorial();
  const router = useRouter();
  if (!tutorial.ready || tutorial.completed) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${TUTORIAL_TITLE} 이어 하기`}
      onPress={() => {
        tutorial.unfold();
        router.push('/first-day');
      }}
      style={({ pressed }) => [styles.line, pressed && styles.pressed, style]}
    >
      <Text style={styles.text}>{TUTORIAL_TITLE}</Text>
      <View style={styles.pips}>
        <StepPips state={tutorial.state} />
      </View>
      <LineIcon name="chev" size={16} color={fColors.muted} />
    </Pressable>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  line: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
    alignSelf: 'flex-start',
    paddingLeft: fSpace.sm,
    paddingRight: fSpace.xs,
    borderRadius: fRadius.pill,
    backgroundColor: fColors.glass,
  },
  pressed: {
    opacity: 0.6,
  },
  text: {
    ...fType.label,
    color: fColors.ink2,
  },
  pips: {
    paddingTop: 1,
  },
});
