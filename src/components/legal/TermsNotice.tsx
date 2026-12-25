import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { LineIcon } from '@/components/f/LineIcon';
import { useNewTerms, useNewTermsHeard } from '@/state/Features';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { koreanDay } from '../../../packages/shared/src';

/** 이 기기에서 닫거나 연 안내의 시행일. 시행일이 미뤄지면 새 날짜로 한 번 더 알린다. 서버에는 보내지 않는다 */
const SEEN_KEY = 'haru.terms.seen';

/**
 * 오늘 탭의 약관 변경 안내 한 줄 (POB-30). 시행일 전에 한 번 — 닫거나 눌러 보면 다시 뜨지 않는다.
 * 기록을 막지 않게 창이 아니라 머리말 아래 한 줄이고, 자세한 것은 /legal/changes, 다시 보는 자리는 처리방침·약관 화면 맨 위다.
 */
export function TermsNotice({ style }: { style?: StyleProp<ViewStyle> }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const router = useRouter();
  const heard = useNewTermsHeard(); // 서버가 미룬 날짜를 듣기 전에는 띄우지 않는다
  const { day, inForce } = useNewTerms();
  const [seen, setSeen] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    AsyncStorage.getItem(SEEN_KEY).then(setSeen, () => setSeen(null));
  }, []);
  if (!heard || inForce || seen === undefined || seen === day) return null;

  const see = () => {
    setSeen(day);
    AsyncStorage.setItem(SEEN_KEY, day).catch(() => {});
  };
  const when = `${koreanDay(day).replace(/^\d+년 /, '')}부터`;
  return (
    <View style={[styles.card, style]}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`${when} 약관과 처리방침이 바뀌어요. 바뀌는 내용 보기`}
        onPress={() => {
          see();
          router.push('/legal/changes');
        }}
        style={({ pressed }) => [styles.open, pressed && styles.pressed]}
      >
        <View style={styles.words}>
          <Text style={styles.title}>{`${when} 약관이 바뀌어요`}</Text>
          <Text style={styles.what}>나이 구간, 닉네임, 카카오 연결</Text>
        </View>
        <LineIcon name="chev" size={16} color={fColors.muted} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="약관 안내 닫기"
        onPress={see}
        style={({ pressed }) => [styles.close, pressed && styles.pressed]}
      >
        <LineIcon name="close" size={18} color={fColors.ink2} />
      </Pressable>
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: fRadius.tile,
      backgroundColor: fColors.glass,
    },
    open: {
      flex: 1,
      minHeight: 52,
      flexDirection: 'row',
      alignItems: 'center',
      gap: fSpace.xs,
      paddingLeft: fSpace.sm,
      paddingVertical: fSpace.xs,
      borderRadius: fRadius.tile,
    },
    words: {
      flex: 1,
    },
    title: {
      ...fType.labelBold,
      color: fColors.ink,
    },
    what: {
      ...fType.caption,
      color: fColors.ink2,
    },
    close: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pressed: {
      opacity: 0.6,
    },
  });
