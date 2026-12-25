/**
 * 광장 시트 틀 — 아래에서 올라오는 종이 판 (가방 시트와 같은 모양). 지역·취미·연락·신고·확인이 이 틀을 쓴다.
 */
import React from 'react';
import { Animated, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MODAL_COLUMN } from '@/components/common/AppColumn';
import { Text } from '@/components/common/ScaledText';
import { SheetGrab, useSheetDrag } from '@/components/sheet/SheetGrab';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

const SHEET_MAX = '88%';

export function PlazaSheet({
  visible,
  title,
  onClose,
  closeLabel = '닫기',
  footer,
  problem,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  closeLabel?: string;
  /** 스크롤 밖 아래에 붙는 단추 줄 */
  footer?: React.ReactNode;
  /** 보내지 못한 까닭 — 단추 줄 바로 위. 토스트는 시트 뒤에 가려 보이지 않는다 */
  problem?: string | null;
  children: React.ReactNode;
}) {
  const styles = useFStyles(makeStyles);
  const reduced = useReducedMotion();
  const drag = useSheetDrag({ visible, onClose, reduced });
  const { fType } = useF();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType={reduced ? 'none' : 'slide'} onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel={closeLabel}>
          <View style={styles.backdrop} />
        </Pressable>
        <Animated.View style={[styles.sheet, MODAL_COLUMN, { paddingBottom: Math.max(insets.bottom, fSpace.md) }, drag.sheetStyle]} accessibilityViewIsModal>
          <SheetGrab drag={drag}>
            <Text style={fType.subheading} accessibilityRole="header">
              {title}
            </Text>
          </SheetGrab>
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent} keyboardShouldPersistTaps="handled">
            {children}
          </ScrollView>
          {problem ? (
            <Text style={styles.problem} role="alert" accessibilityLiveRegion="polite">
              {problem}
            </Text>
          ) : null}
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </Animated.View>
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
    flex: 1,
    backgroundColor: fColors.scrim,
  },
  sheet: {
    maxHeight: SHEET_MAX,
    paddingTop: fSpace.xs,
    paddingHorizontal: fSpace.md,
    gap: fSpace.sm,
    backgroundColor: fColors.paper,
    borderTopLeftRadius: fRadius.card,
    borderTopRightRadius: fRadius.card,
  },
  list: {
    flexGrow: 0,
  },
  listContent: {
    gap: fSpace.sm,
    paddingBottom: fSpace.xs,
  },
  problem: {
    ...fType.label,
    color: fColors.ink,
  },
  footer: {
    gap: fSpace.xs,
  },
});
