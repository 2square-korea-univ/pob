/**
 * 이상한 결과 알리기 — 이유 하나를 고르고 "알리기"를 누르면 앱 안에서 끝난다. 자유 글은 받지 않는다.
 *
 * 내용(ReportForm)을 시트 틀에서 떼어 둔다: iOS는 떠 있는 모달 위에 다른 모달을 띄우지 못해서, 이미 시트인
 * "내 모습"(AvatarSheet)은 같은 시트 안에서 이 내용으로 바꾼다.
 */
import React, { useState } from 'react';
import { AccessibilityInfo, Animated, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { aiReportsApi } from '@/api/aiReports';
import { userMessage } from '@/api/http';
import { MODAL_COLUMN } from '@/components/common/AppColumn';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { LineIcon } from '@/components/f/LineIcon';
import { spacePicks } from '@/components/legal/AgeChoices';
import { SheetGrab, useSheetDrag, type SheetDrag } from '@/components/sheet/SheetGrab';
import { fFonts, fLayout, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { AI_REPORT_REASON_TEXT, aiReportReasonsFor, type AiReportReason } from '../../../packages/shared/src';

import { KEEP_WORDS } from './ConsentNotice';
import { MoreScroll } from './MoreScroll';
import { NO_OUTLINE, useTitleFocus } from './useTitleFocus';
import { REPORT_COPY, REPORT_SENDS, reportTargetId, type AiReportTarget } from './reportTarget';

/** 시트가 화면을 덮는 최대 비율 */
const SHEET_MAX = '88%';

/** target이 있으면 열린다 */
export function ReportSheet({ target, onClose }: { target: AiReportTarget | null; onClose: () => void }) {
  const styles = useFStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const visible = target !== null;
  const drag = useSheetDrag({ visible, onClose, reduced });
  // 내려가는 동안에도 보이던 내용을 그대로 그린다
  const [shown, setShown] = useState(target);
  if (target && target !== shown) setShown(target);
  return (
    <Modal visible={visible} transparent animationType={reduced ? 'none' : 'slide'} onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel={`${REPORT_COPY.link} 닫기`}>
          <View style={styles.backdrop} />
        </Pressable>
        <Animated.View style={[styles.sheet, MODAL_COLUMN, { paddingBottom: Math.max(insets.bottom, fSpace.md) }, drag.sheetStyle]} accessibilityViewIsModal>
          {shown ? <ReportForm key={reportTargetId(shown)} target={shown} drag={drag} onClose={onClose} /> : null}
        </Animated.View>
      </View>
    </Modal>
  );
}

/** 시트 안쪽: 손잡이와 제목, 이유 고르기, 아래에 붙는 단추. 이유 목록만 스크롤되어 단추는 늘 보인다 */
export function ReportForm({ target, drag, onClose }: { target: AiReportTarget; drag: SheetDrag; onClose: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const titleRef = useTitleFocus();
  const [reason, setReason] = useState<AiReportReason | null>(null);
  const [step, setStep] = useState<'pick' | 'sending' | 'sent'>('pick');
  const [error, setError] = useState<string | null>(null);
  const sending = step === 'sending';
  const sent = step === 'sent';

  const send = async () => {
    if (!reason) return;
    setStep('sending');
    setError(null);
    try {
      await aiReportsApi.send(target, reason);
      setStep('sent');
      announce(REPORT_COPY.sent);
    } catch (e) {
      const message = userMessage(e, REPORT_COPY.failed);
      setStep('pick');
      setError(message);
      announce(message);
    }
  };

  return (
    <>
      <SheetGrab drag={drag}>
        <Text ref={titleRef} tabIndex={-1} style={[fType.subheading, NO_OUTLINE]} accessibilityRole="header" accessibilityLiveRegion="polite">
          {sent ? REPORT_COPY.sent : REPORT_COPY.link}
        </Text>
      </SheetGrab>
      {sent ? null : (
        <MoreScroll contentContainerStyle={styles.listContent}>
          {target.kind === 'story' ? (
            <Text style={styles.about} numberOfLines={2} lineBreakStrategyIOS="hangul-word">
              {target.title}
            </Text>
          ) : null}
          <Text style={styles.note} lineBreakStrategyIOS="hangul-word">
            {REPORT_SENDS[target.kind]}
          </Text>
          <View style={styles.reasons} accessibilityRole="radiogroup" accessibilityLabel="이유">
            {aiReportReasonsFor(target.kind).map((r) => (
              <Reason
                key={r}
                label={AI_REPORT_REASON_TEXT[target.kind][r] ?? ''}
                on={r === reason}
                disabled={sending}
                onPress={() => setReason(r)}
              />
            ))}
          </View>
        </MoreScroll>
      )}
      <View style={styles.footer}>
        {error ? (
          <Text style={styles.error} accessibilityLiveRegion="polite" lineBreakStrategyIOS="hangul-word">
            {error}
          </Text>
        ) : null}
        {sent ? (
          <FButton label="닫기" onPress={onClose} />
        ) : (
          <>
            <FButton label={sending ? REPORT_COPY.sending : REPORT_COPY.send} disabled={!reason || sending} onPress={() => void send()} />
            <FButton label="그만두기" tone="line" onPress={onClose} />
          </>
        )}
      </View>
    </>
  );
}

function Reason({ label, on, disabled, onPress }: { label: string; on: boolean; disabled: boolean; onPress: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  return (
    <Pressable
      accessibilityRole="radio"
      aria-checked={on}
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      {...spacePicks(onPress)}
      style={({ pressed }) => [styles.reason, on && styles.reasonOn, pressed && !on && styles.reasonPressed]}
    >
      {on ? <LineIcon name="check" size={14} color={fColors.onSolid} /> : null}
      <Text style={[styles.reasonText, on && styles.reasonTextOn]}>{label}</Text>
    </Pressable>
  );
}

/** accessibilityLiveRegion은 안드로이드와 웹만 읽는다 */
function announce(text: string) {
  if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(text);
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
  listContent: {
    gap: fSpace.sm,
    paddingBottom: fSpace.xs,
  },
  about: {
    ...fType.bodyBold,
    ...KEEP_WORDS,
  },
  note: {
    ...fType.label,
    ...KEEP_WORDS,
    color: fColors.ink2,
  },
  reasons: {
    alignItems: 'flex-start',
    gap: fSpace.xs,
  },
  // 광장 신고의 고르는 알약과 같은 모양, 높이만 누르는 크기로
  reason: {
    minHeight: fLayout.hit,
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
    paddingHorizontal: fSpace.md,
    paddingVertical: fSpace['2xs'],
    borderRadius: fRadius.pill,
    borderWidth: 1,
    borderColor: fColors.rule,
    backgroundColor: fColors.card,
  },
  reasonOn: {
    backgroundColor: fColors.solid,
    borderColor: fColors.ink,
  },
  reasonPressed: {
    backgroundColor: fColors.track,
  },
  reasonText: {
    ...fType.label,
    flexShrink: 1,
  },
  reasonTextOn: {
    color: fColors.onSolid,
    fontFamily: fFonts.bold,
  },
  footer: {
    gap: fSpace.xs,
  },
  error: {
    ...fType.label,
    ...KEEP_WORDS,
  },
});
