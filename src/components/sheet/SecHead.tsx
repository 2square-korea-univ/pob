import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

/** 카드 머리: 왼쪽 제목, 오른쪽 작은 설명 (시안 .sec) */
export function SecHead({ title, meta }: { title: string; meta?: string }) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  return (
    <View style={styles.sec}>
      <Text style={fType.section} accessibilityRole="header">
        {title}
      </Text>
      {meta ? (
        <Text style={styles.meta} numberOfLines={1}>
          {meta}
        </Text>
      ) : null}
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  sec: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: fSpace.sm,
    marginBottom: fSpace.sm,
  },
  meta: {
    ...fType.caption,
    flexShrink: 1,
    color: fColors.muted,
  },
});
