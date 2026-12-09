import { useRouter } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { fRadius, fSpace } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';

/** 문서 열기 — 글자는 작아도 누르는 자리는 44 */
export function DocLink({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useFStyles(makeStyles);
  return (
    <Pressable accessibilityRole="link" onPress={onPress} style={({ pressed }) => [styles.link, pressed && styles.pressed]}>
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}

/** 캐릭터 화면 맨 아래 — 처리방침·약관 (쌓인 화면 legal/[doc]) */
export function LegalLinks() {
  const styles = useFStyles(makeStyles);
  const router = useRouter();
  return (
    <View style={styles.row}>
      <DocLink label="개인정보 처리방침" onPress={() => router.push('/legal/privacy')} />
      <DocLink label="이용약관" onPress={() => router.push('/legal/terms')} />
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'center',
      gap: fSpace.xs,
    },
    link: {
      minHeight: 44,
      paddingHorizontal: fSpace.sm,
      borderRadius: fRadius.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pressed: {
      backgroundColor: fColors.track,
    },
    linkText: {
      ...fType.label,
      color: fColors.ink2,
      textDecorationLine: 'underline',
    },
  });
