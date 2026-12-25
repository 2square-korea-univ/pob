/**
 * 닉네임 시트 — 오늘 탭 카드(옮기면서 이름이 바뀐 사람)와 캐릭터 화면 한 줄에서 연다. 모양은 내 모습 시트와 같다.
 */
import React, { useState } from 'react';
import { Animated, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MODAL_COLUMN } from '@/components/common/AppColumn';
import { KeyboardRoom } from '@/components/common/KeyboardRoom';
import { Text } from '@/components/common/ScaledText';
import { SheetGrab, type SheetDrag, useSheetDrag } from '@/components/sheet/SheetGrab';
import { useAppState } from '@/state/AppState';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

import { doneToast, movedLine, sheetTitle } from './nicknameCopy';
import { NicknameEditor, useNicknameStart } from './NicknameEditor';

export function NicknameSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const styles = useFStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const drag = useSheetDrag({ visible, onClose, reduced });
  // 열 때마다 새 내용 — 닫히는 동안에는 쓰던 내용이 그대로 내려간다
  const [opens, setOpens] = useState(0);
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) setOpens((n) => n + 1);
  }
  return (
    <Modal visible={visible} transparent animationType={reduced ? 'none' : 'slide'} onRequestClose={onClose}>
      <KeyboardRoom style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="닉네임 닫기">
          <View style={styles.backdrop} />
        </Pressable>
        <Animated.View style={[styles.sheet, MODAL_COLUMN, { paddingBottom: Math.max(insets.bottom, fSpace.md) }, drag.sheetStyle]} accessibilityViewIsModal>
          <SheetContent key={opens} drag={drag} onClose={onClose} />
        </Animated.View>
      </KeyboardRoom>
    </Modal>
  );
}

function SheetContent({ drag, onClose }: { drag: SheetDrag; onClose: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const { showToast } = useAppState();
  const { start } = useNicknameStart();
  return (
    <>
      <SheetGrab drag={drag}>
        <View style={styles.head}>
          <Text style={fType.screenTitle} accessibilityRole="header">
            {sheetTitle(start)}
          </Text>
          {start.mode === 'pick' && start.reason === 'moved' ? <Text style={styles.why}>{movedLine(start.name)}</Text> : null}
        </View>
      </SheetGrab>
      {/* 작은 화면에서 키보드가 올라오거나 글자가 커도 버튼까지 닿게 */}
      <ScrollView style={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        <NicknameEditor
          onDone={() => {
            onClose();
            showToast(doneToast(start.mode === 'pick'));
          }}
        />
      </ScrollView>
    </>
  );
}

const makeStyles = ({ fColors, fType }: FLook) =>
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
      gap: fSpace.md,
      backgroundColor: fColors.paper,
      borderTopLeftRadius: fRadius.card,
      borderTopRightRadius: fRadius.card,
    },
    head: {
      paddingTop: fSpace.xs,
      gap: fSpace.xs,
    },
    why: {
      ...fType.label,
      color: fColors.ink2,
    },
    body: {
      flexGrow: 0,
    },
  });
