import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { LineIcon } from '@/components/f/LineIcon';
import type { PrivacyWarning } from '@/types';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

/**
 * 공유 전 안내 — 시안에는 없지만 원문에 숨기면 좋을 정보가 보이면 공유 버튼 위에 작게 띄운다.
 * 막지 않고 알려만 준다 (docs/PRIVACY_AND_SAFETY.md 경고 카피 규칙). 실제 걸러내기는 서버가 한다.
 */
export function PrivacyNote({ warnings }: { warnings: PrivacyWarning[] }) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  return (
    <View style={styles.note} accessibilityRole="summary">
      <View style={styles.head}>
        <LineIcon name="shield" size={16} color={fColors.ink2} />
        <Text style={fType.labelBold}>공유 전 숨기면 좋을 수 있는 정보가 있어요</Text>
      </View>
      {warnings.map((w) => (
        <Text key={w.kind} style={styles.line}>
          {w.message}
        </Text>
      ))}
      <Text style={fType.caption}>공유 카드에는 판타지 요약만 담겨요. 쓴 문장은 나만 봐요.</Text>
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  note: {
    gap: fSpace['2xs'],
    padding: fSpace.md,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  line: {
    ...fType.label,
    color: fColors.ink2,
  },
});
