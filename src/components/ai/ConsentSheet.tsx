/**
 * 기록을 외부 AI로 보내기 전에 묻는 시트. 앱에 한 장만 두고(루트 _layout), useAiConsent().askBefore()가 부르면 뜬다.
 * 바깥 누르기·뒤로·끌어 내리기·닫기 단추는 답이 아니다 — 저장하지 않고 보내기도 그만둔다.
 */
import { usePathname } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Modal, Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MODAL_COLUMN } from '@/components/common/AppColumn';
import { useSheetDrag, type SheetDrag } from '@/components/sheet/SheetGrab';
import { useConsentQuestion } from '@/state/AiConsent';
import { AI_CONSENT_UI } from '@/state/aiConsentFlow';
import { fRadius, fSpace } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';

import { ConsentNotice } from './ConsentNotice';
import { usePolicyReading } from './PolicyReader';

/** 시트가 화면을 덮는 최대 비율 */
const SHEET_MAX = '88%';

export function ConsentSheet() {
  const { question, choose } = useConsentQuestion();
  const reading = usePolicyReading();
  const { reset } = reading;
  const close = useCallback(() => {
    reset();
    choose('close');
  }, [reset, choose]);
  useCloseOnLeave(question !== null, close);
  // 내려가는 동안에도 보이던 글을 그대로 그린다
  const [shown, setShown] = useState(question);
  if (question && question !== shown) setShown(question);
  return (
    <AiSheet visible={question !== null} onClose={close} onBack={reading.pages.length > 0 ? reading.back : close}>
      {(drag) =>
        shown ? (
          <ConsentNotice
            scope={shown.scope}
            busy={shown.busy}
            note={shown.note}
            onAnswer={(granted) => choose(granted ? 'agree' : 'refuse')}
            onClose={close}
            reading={reading}
            drag={drag}
          />
        ) : null
      }
    </AiSheet>
  );
}

/** 시트 틀 — 아래에서 올라오는 종이 판 (이웃 시트와 같은 모양). 설정 시트도 쓴다 */
export function AiSheet({
  visible,
  onClose,
  onBack = onClose,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  /** 안드로이드 뒤로·웹 Esc — 시트 안에서 한 단계 들어가 있으면 그 단계만 나온다 */
  onBack?: () => void;
  children: (drag: SheetDrag) => React.ReactNode;
}) {
  const styles = useFStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const drag = useSheetDrag({ visible, onClose, reduced });
  return (
    <Modal visible={visible} transparent animationType={reduced ? 'none' : 'slide'} onRequestClose={onBack}>
      <View style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel={AI_CONSENT_UI.close}>
          <View style={styles.backdrop} />
        </Pressable>
        <Animated.View style={[styles.sheet, MODAL_COLUMN, { paddingBottom: Math.max(insets.bottom, fSpace.md) }, drag.sheetStyle]} accessibilityViewIsModal>
          {children(drag)}
        </Animated.View>
      </View>
    </Modal>
  );
}

/** 시트를 띄운 화면을 벗어나면 답 없이 닫는다 (웹 뒤로 가기) */
export function useCloseOnLeave(open: boolean, onLeave: () => void): void {
  const pathname = usePathname();
  /** 시트를 띄운 화면 */
  const home = useRef<string | null>(null);
  useEffect(() => {
    if (!open) home.current = null;
    else if (home.current === null) home.current = pathname;
    else if (home.current !== pathname) onLeave();
  }, [open, pathname, onLeave]);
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
      maxHeight: SHEET_MAX,
      paddingTop: fSpace.xs,
      paddingHorizontal: fSpace.md,
      gap: fSpace.sm,
      backgroundColor: fColors.paper,
      borderTopLeftRadius: fRadius.card,
      borderTopRightRadius: fRadius.card,
    },
  });
