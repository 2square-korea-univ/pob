import React, { useEffect, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { acceptFreshStart, FRESH_START_COPY, listenFreshStart } from '@/api/freshStart';
import { MODAL_COLUMN } from '@/components/common/AppColumn';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

/**
 * "이 기기에서 새로 시작" 안내 시트 — 다른 기기가 이 계정을 이어 쓰고 있어(백업으로 옮긴 기기) 새 익명 계정을 만들기
 * 직전에 뜬다. "새로 시작"을 눌러야 세션이 새 계정을 만든다(src/api/freshStart.ts). 바깥을 눌러 닫지 않는다.
 * 문구는 테마와 상관없이 같다(안전에 닿는 말).
 */
export function FreshStartNotice() {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  useEffect(() => listenFreshStart(setOpen), []);

  return (
    <Modal visible={open} transparent animationType={reduced ? 'none' : 'slide'} onRequestClose={acceptFreshStart}>
      <View style={styles.root}>
        <View style={styles.backdrop} />
        <View style={[styles.sheet, MODAL_COLUMN, { paddingBottom: Math.max(insets.bottom, fSpace.md) }]} accessibilityViewIsModal>
          <Text style={fType.subheading} accessibilityRole="header">
            {FRESH_START_COPY.title}
          </Text>
          <View style={styles.lines}>
            {FRESH_START_COPY.lines.map((line) => (
              <Text key={line} style={styles.line}>
                {line}
              </Text>
            ))}
          </View>
          <FButton label={FRESH_START_COPY.button} onPress={acceptFreshStart} />
        </View>
      </View>
    </Modal>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: fColors.scrim,
  },
  sheet: {
    paddingTop: fSpace.lg,
    paddingHorizontal: fSpace.md,
    gap: fSpace.md,
    backgroundColor: fColors.card,
    borderTopLeftRadius: fRadius.card,
    borderTopRightRadius: fRadius.card,
  },
  lines: {
    gap: fSpace['2xs'],
  },
  line: {
    ...fType.body,
    color: fColors.ink2,
  },
});
