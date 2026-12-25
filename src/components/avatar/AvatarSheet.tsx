/**
 * 캐릭터 화면 "내 모습" — 셀카로 다시 그리기(남은 번수만큼), 머리·옷 색 고르기, 윤슬로 돌아가기.
 * 이상한 그림 알리기(SelfieFlow 맨 아래)를 누르면 모달 위에 모달을 띄우지 않게 이 시트 안에서 이유 고르기로 바뀐다.
 */
import React, { useCallback, useState } from 'react';
import { Animated, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ReportInSheet } from '@/components/ai/ReportLink';
import { ReportForm } from '@/components/ai/ReportSheet';
import type { AiReportTarget } from '@/components/ai/reportTarget';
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
  const [reporting, setReporting] = useState<AiReportTarget | null>(null);
  const endReport = () => setReporting(null);
  /** 셀카를 묻는 중이거나 처리방침을 읽는 중이면 그 단계만 나올 일 */
  const [stepBack, setStepBack] = useState<(() => void) | null>(null);
  const onBack = useCallback((back: (() => void) | null) => setStepBack(() => back), []);
  const close = () => {
    endReport();
    onClose();
  };
  const drag = useSheetDrag({ visible, onClose: close, reduced });
  const head = (
    <SheetGrab drag={drag}>
      <View style={styles.head}>
        <Text style={fType.screenTitle} accessibilityRole="header">
          내 모습
        </Text>
      </View>
    </SheetGrab>
  );
  return (
    <Modal visible={visible} transparent animationType={reduced ? 'none' : 'slide'} onRequestClose={reporting ? endReport : (stepBack ?? close)}>
      <View style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityRole="button" accessibilityLabel="내 모습 닫기">
          <View style={styles.backdrop} />
        </Pressable>
        <Animated.View style={[styles.sheet, MODAL_COLUMN, { paddingBottom: Math.max(insets.bottom, fSpace.md) }, drag.sheetStyle]} accessibilityViewIsModal>
          {reporting ? <ReportForm target={reporting} drag={drag} onClose={endReport} /> : null}
          {/* 알리는 동안 감추기만 한다 — 그리는 중이던 셀카가 돌아왔을 때 그대로 이어지게 */}
          <View style={[styles.flow, reporting && styles.away]}>
            <ReportInSheet.Provider value={setReporting}>
              {visible ? <SelfieFlow onDone={close} sheet={{ drag, head, onBack }} /> : null}
            </ReportInSheet.Provider>
          </View>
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
    flow: {
      flexShrink: 1,
      gap: fSpace.sm,
    },
    away: {
      display: 'none',
    },
  });
