/**
 * 오늘 탭 맨 위 한 줄 카드 — 닉네임으로 옮기면서 이름이 바뀌었고 아직 고르지 않은 사람에게만. 누르면 닉네임 시트.
 * 기록은 막지 않는다. 새 계정에는 띄우지 않는다 (친구 화면 앞에서 고른다).
 * 장면 위에 놓이므로 첫 하루 한 줄(FirstDayLine)과 같은 종이색이다.
 */
import React from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { useAppState } from '@/state/AppState';
import { fLayout, fRadius, fSpace } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';

import { NICKNAME_COPY } from './nicknameCopy';
import { useNicknameState } from './useNicknameState';

/** 카드를 보일지 — 보이는 동안 오늘 탭은 첫 하루 한 줄을 숨긴다 */
export function useNicknameNotice(): boolean {
  const { mode } = useAppState();
  const nickname = useNicknameState();
  return mode === 'online' && nickname?.pick === 'moved';
}

export function NicknameCard({ onPress, style }: { onPress: () => void; style?: StyleProp<ViewStyle> }) {
  const styles = useFStyles(makeStyles);
  const { profile } = useAppState();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${NICKNAME_COPY.pickAgain}. 지금 닉네임 ${profile.name}`}
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed, style]}
    >
      <Text style={styles.text}>{NICKNAME_COPY.pickAgain}</Text>
      <Text style={styles.action}>{NICKNAME_COPY.pickAction}</Text>
    </Pressable>
  );
}

const makeStyles = ({ fColors, fType }: FLook) =>
  StyleSheet.create({
    card: {
      minHeight: fLayout.hit,
      flexDirection: 'row',
      alignItems: 'center',
      gap: fSpace.xs,
      paddingHorizontal: fSpace.sm,
      borderRadius: fRadius.card,
      backgroundColor: fColors.glass,
    },
    pressed: {
      opacity: 0.6,
    },
    text: {
      ...fType.label,
      color: fColors.ink,
      flex: 1,
    },
    action: {
      ...fType.labelBold,
    },
  });
