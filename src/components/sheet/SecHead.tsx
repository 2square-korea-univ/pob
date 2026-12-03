import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { fColors, fSpace, fType } from '@/theme/f';

/** 카드 머리: 왼쪽 제목, 오른쪽 작은 설명 (시안 .sec) */
export function SecHead({ title, meta }: { title: string; meta?: string }) {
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

const styles = StyleSheet.create({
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
