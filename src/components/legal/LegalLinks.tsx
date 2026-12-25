import { useRouter } from 'expo-router';
import React from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { fRadius, fSpace } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';
import { CONTACT_EMAIL } from './legalDocs';

/** 문서 열기 — 글자는 작아도 누르는 자리는 44 */
export function DocLink({
  label,
  onPress,
  role = 'link',
  spoken,
}: {
  label: string;
  onPress: () => void;
  role?: 'link' | 'button';
  /** 화면 읽기 프로그램이 읽을 말 — 같은 글자의 단추가 여럿일 때 */
  spoken?: string;
}) {
  const styles = useFStyles(makeStyles);
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={spoken}
      onPress={onPress}
      style={({ pressed }) => [styles.link, pressed && styles.pressed]}
    >
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}

/** 문의처 — 메일 앱이 없어도 적어 둘 수 있게 주소를 그대로 보인다 */
export function ContactLink() {
  return (
    <DocLink
      label={`문의 ${CONTACT_EMAIL}`}
      onPress={() => {
        Linking.openURL(`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('하루던전 문의')}`).catch(() => {});
      }}
    />
  );
}

/** 캐릭터 화면 맨 아래 — 처리방침·약관 (쌓인 화면 legal/[doc]). children은 같은 줄 끝에 (계정 지우기) */
export function LegalLinks({ children }: { children?: React.ReactNode }) {
  const styles = useFStyles(makeStyles);
  const router = useRouter();
  return (
    <View style={styles.row}>
      <DocLink label="개인정보 처리방침" onPress={() => router.push('/legal/privacy')} />
      <DocLink label="이용약관" onPress={() => router.push('/legal/terms')} />
      {children}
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
