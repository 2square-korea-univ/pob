/**
 * "이상한 결과 알리기" 글씨 단추 — AI가 만든 결과 곁에 놓는다. 놓을지는 reportTarget.ts가 정한다.
 */
import React, { createContext, useContext, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { fLayout, fSpace } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';

import { ReportSheet } from './ReportSheet';
import { REPORT_COPY, type AiReportTarget } from './reportTarget';

/**
 * 이미 떠 있는 시트가 넣어 주면, 그 안의 글씨 단추는 새 시트를 띄우지 않고 이것을 부른다
 * (iOS는 모달 위에 다른 모달을 띄우지 못한다 — 시트가 자기 안에서 ReportForm으로 바꾼다)
 */
export const ReportInSheet = createContext<((target: AiReportTarget) => void) | null>(null);

export function ReportLink({ target }: { target: AiReportTarget }) {
  const styles = useFStyles(makeStyles);
  const inSheet = useContext(ReportInSheet);
  const [open, setOpen] = useState(false);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        onPress={() => (inSheet ? inSheet(target) : setOpen(true))}
        style={({ pressed }) => [styles.link, pressed && styles.pressed]}
      >
        <Text style={styles.text}>{REPORT_COPY.link}</Text>
      </Pressable>
      {inSheet ? null : <ReportSheet target={open ? target : null} onClose={() => setOpen(false)} />}
    </>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  link: {
    alignSelf: 'center',
    minHeight: fLayout.hit,
    justifyContent: 'center',
    paddingHorizontal: fSpace.xs,
  },
  pressed: {
    opacity: 0.6,
  },
  text: {
    ...fType.caption,
    color: fColors.ink2,
    textDecorationLine: 'underline',
  },
});
