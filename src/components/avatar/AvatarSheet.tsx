/**
 * 캐릭터 화면 "내 모습" — 셀카로 다시 그리기(남은 번수만큼), 머리·옷 색 고르기, 윤슬로 돌아가기.
 */
import React from 'react';
import { Animated, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MODAL_COLUMN } from '@/components/common/AppColumn';
import { Text } from '@/components/common/ScaledText';
import { SheetGrab, useSheetDrag } from '@/components/sheet/SheetGrab';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

import { SelfieFlow } from './SelfieFlow';

export function AvatarSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const drag = useSheetDrag({ visible, onClose, reduced });
  return (
    <Modal visible={visible} transparent animationType={reduced ? 'none' : 'slide'} onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="내 모습 닫기">
          <View style={styles.backdrop} />
        </Pressable>
        <Animated.View style={[styles.sheet, MODAL_COLUMN, { paddingBottom: Math.max(insets.bottom, fSpace.md) }, drag.sheetStyle]} accessibilityViewIsModal>
          <SheetGrab drag={drag}>
            <View style={styles.head}>
              <Text style={fType.screenTitle} accessibilityRole="header">
                내 모습
              </Text>
            </View>
          </SheetGrab>
          {visible ? <SelfieFlow onDone={onClose} again /> : null}
        </Animated.View>
      </View>
    </Modal>
  );
}

const makeStyles = ({ fColors }: FLook) =>
  StyleSheet.create({
    root: {
      flex: 1,
      justifyContent: 'flex-end',
    },
    backdrop: {
      flex: 1,
      backgroundColor: fColors.scrim,
    },
    sheet: {
      maxHeight: '92%',
      paddingTop: fSpace.xs,
      paddingHorizontal: fSpace.md,
      gap: fSpace.sm,
      backgroundColor: fColors.paper,
      borderTopLeftRadius: fRadius.card,
      borderTopRightRadius: fRadius.card,
    },
    head: {
      paddingTop: fSpace.xs,
    },
  });
