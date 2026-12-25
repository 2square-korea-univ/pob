/**
 * 캐릭터 화면의 한 줄 "닉네임" — 다른 사람에게 보이는 내 이름. 누르면 닉네임 시트. 서버에 닿았을 때만 보인다.
 */
import React from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { LineIcon } from '@/components/f/LineIcon';
import { useAppState } from '@/state/AppState';
import { fLayout, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

import { NICKNAME_COPY } from './nicknameCopy';
import { useNicknameState } from './useNicknameState';

export function NicknameLine({ onPress }: { onPress: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const { mode, profile } = useAppState();
  const nickname = useNicknameState();
  if (mode !== 'online' || !nickname) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${NICKNAME_COPY.label} ${profile.name}`}
      onPress={onPress}
      style={({ pressed }) => [styles.line, pressed && styles.pressed]}
    >
      <Text style={styles.label}>{NICKNAME_COPY.label}</Text>
      <Text style={styles.name} numberOfLines={1}>
        {profile.name}
      </Text>
      <LineIcon name="chev" size={16} color={fColors.muted} />
    </Pressable>
  );
}

const makeStyles = ({ fColors, fType }: FLook) =>
  StyleSheet.create({
    line: {
      minHeight: fLayout.hit,
      flexDirection: 'row',
      alignItems: 'center',
      gap: fSpace['2xs'],
      alignSelf: 'flex-start',
      maxWidth: '100%',
    },
    label: {
      ...fType.label,
      color: fColors.ink2,
      marginRight: fSpace['2xs'],
    },
    name: {
      ...fType.labelBold,
      flexShrink: 1,
    },
    pressed: {
      opacity: 0.7,
    },
  });
