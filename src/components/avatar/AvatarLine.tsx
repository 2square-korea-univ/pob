/**
 * 캐릭터 화면의 한 줄 "내 모습 바꾸기" — 누르면 내 모습 시트(AvatarSheet).
 */
import React from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { LineIcon } from '@/components/f/LineIcon';
import { useAvatar } from '@/state/Avatar';
import { fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

export function AvatarLine({ onPress, style }: { onPress: () => void; style?: StyleProp<ViewStyle> }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const { online, making } = useAvatar();
  if (!online) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={making ? '내 모습 바꾸기, 그리는 중' : '내 모습 바꾸기'}
      onPress={onPress}
      style={({ pressed }) => [styles.line, pressed && styles.pressed, style]}
    >
      <Text style={styles.text}>내 모습 바꾸기{making ? <Text style={styles.making}> · 그리는 중</Text> : null}</Text>
      <LineIcon name="chev" size={16} color={fColors.muted} />
    </Pressable>
  );
}

const makeStyles = ({ fColors, fType }: FLook) =>
  StyleSheet.create({
    line: {
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      gap: fSpace['2xs'],
      alignSelf: 'flex-start',
    },
    text: {
      ...fType.label,
      color: fColors.ink2,
    },
    making: {
      ...fType.label,
      color: fColors.muted,
    },
    pressed: {
      opacity: 0.7,
    },
  });
