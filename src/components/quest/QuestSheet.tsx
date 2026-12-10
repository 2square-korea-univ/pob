/**
 * 퀘스트 시트 — 오늘 탭의 퀘스트 알약이나 캐릭터 "지금 퀘스트" 카드에서 아래로부터 올라온다 (GAME_SYSTEM 19절).
 * 퀘스트는 권유다: 기간은 조용히 지나가고 새 것으로 바뀐다. 남은 날을 세어 조르지 않는다.
 * "계획에 넣기"를 누르면 같은 시트 안에서 언제 할지 고른다 (QuestPlanPicker). planFor로 열면 바로 그 화면.
 * 동작 줄이기면 미끄러지지 않고 바로 뜬다.
 * 내려 두면 몇 초 동안 아래에 "되돌리기" 알림이 뜬다 (QuestUndoBar, questUndo.ts).
 */
import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MODAL_COLUMN } from '@/components/common/AppColumn';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { planRange } from '@/components/plan/model';
import { SheetGrab, useSheetDrag } from '@/components/sheet/SheetGrab';
import { useAppState } from '@/state/AppState';
import { usePlans } from '@/state/Plans';
import { useQuests } from '@/state/Quests';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useAppTheme } from '@/theme/ThemeContext';
import { todayIso } from '@/utils/date';
import { questPlannedLabel, type Plan, type Quest } from '../../../packages/shared/src';

import { QuestCard } from './QuestCard';
import { questPlanFor, questPlanWhen } from './questPlan';
import { QuestPlanPicker } from './QuestPlanPicker';
import { undoDuration, undoText } from './questUndo';
import { QuestUndoBar } from './QuestUndoBar';

const SHEET_MAX = '88%';

export function QuestSheet({
  visible,
  onClose,
  planFor = null,
}: {
  visible: boolean;
  onClose: () => void;
  /** 이 퀘스트의 "언제 할지 고르기"로 바로 연다 (캐릭터 카드의 계획에 넣기) */
  planFor?: string | null;
}) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const drag = useSheetDrag({ visible, onClose, reduced });
  const { text } = useAppTheme();
  const { showToast } = useAppState();
  const { quests, stale, swapAvailable, swap, hide, unhide } = useQuests();
  const plans = usePlans();
  const words = text.quests;
  const today = todayIso();

  // 열 때마다 계획을 받아 온다 — 카드가 "계획에 있어요"를 알게
  const { load } = plans;
  useEffect(() => {
    if (!visible) return;
    const range = planRange(todayIso());
    void load(range.from, range.to);
  }, [visible, load]);

  /** 언제 할지 고르고 있는 퀘스트. 열 때 planFor로 정하고 닫으면 비운다 */
  const [planning, setPlanning] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  /** 방금 내려 둔 퀘스트 — 되돌리기 알림을 띄운다. 시트를 닫으면 사라진다 */
  const [undo, setUndo] = useState<Quest | null>(null);
  const [restoring, setRestoring] = useState(false);
  if (shown !== visible) {
    setShown(visible);
    setPlanning(visible ? planFor : null);
    setUndo(null);
  }
  const reader = useScreenReader();
  useEffect(() => {
    const ms = undo ? undoDuration(reader, restoring) : null;
    if (ms === null) return;
    const timer = setTimeout(() => setUndo(null), ms);
    return () => clearTimeout(timer);
  }, [undo, reader, restoring]);

  const hideOne = async (quest: Quest) => {
    if (!(await hide(quest.id))) return;
    setUndo(quest);
    const { line, button } = undoText(quest);
    AccessibilityInfo.announceForAccessibility(`${line}. ${button} 단추`);
  };
  // 되돌리기가 실패하면(연결 끊김 등) 알림을 남겨 다시 누를 수 있게 한다 — 성공했을 때만 닫는다
  const undoHide = async () => {
    if (!undo || restoring) return;
    const quest = undo;
    setRestoring(true);
    const ok = await unhide(quest.id);
    setRestoring(false);
    if (ok) setUndo((current) => (current?.id === quest.id ? null : current));
  };
  const picking = planning ? (quests.find((q) => q.id === planning && q.status === 'active') ?? null) : null;

  const saved = (plan: Plan) => {
    showToast(`계획에 넣었어요 · ${questPlannedLabel(text, questPlanWhen(plan, today))}`);
    if (planFor) onClose();
    else setPlanning(null);
  };

  return (
    <Modal visible={visible} transparent animationType={reduced ? 'none' : 'slide'} onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel={`${text.quests.board} 닫기`}
        >
          <View style={styles.backdrop} />
        </Pressable>
        <Animated.View style={[styles.sheet, MODAL_COLUMN, { paddingBottom: Math.max(insets.bottom, fSpace.md) }, drag.sheetStyle]} accessibilityViewIsModal>
          <SheetGrab drag={drag}>
            <View style={styles.head}>
              <Text style={fType.screenTitle} accessibilityRole="header">
                {text.quests.board}
              </Text>
              {picking ? null : (
                <Text style={styles.sub}>{words.intro}</Text>
              )}
            </View>
          </SheetGrab>

          <ScrollView style={styles.list} contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
            {picking ? (
              <QuestPlanPicker key={picking.id} quest={picking} onBack={() => setPlanning(null)} onSaved={saved} />
            ) : quests.length === 0 ? (
              <Text style={styles.empty}>{words.empty}</Text>
            ) : (
              quests.map((quest) => {
                const planned = questPlanFor(plans.plans, quest.id, today);
                return (
                  <QuestCard
                    key={quest.id}
                    quest={quest}
                    swapAvailable={swapAvailable}
                    locked={stale}
                    onSwap={() => void swap(quest.id)}
                    onHide={() => void hideOne(quest)}
                    onPlan={() => setPlanning(quest.id)}
                    plannedWhen={planned ? questPlanWhen(planned, today) : null}
                  />
                );
              })
            )}
            {picking ? null : stale ? (
              <Text style={styles.note}>{words.stale}</Text>
            ) : quests.length > 0 && !swapAvailable ? (
              <Text style={styles.note}>{words.swapUsed}</Text>
            ) : null}
          </ScrollView>
          {undo && !picking ? <QuestUndoBar quest={undo} busy={restoring} onUndo={undoHide} /> : null}
          {picking ? null : <FButton label="닫기" tone="line" onPress={onClose} />}
        </Animated.View>
      </View>
    </Modal>
  );
}

/**
 * 화면 읽기(VoiceOver·TalkBack)가 켜져 있는가 — 켜져 있으면 되돌리기 알림을 스스로 닫지 않는다.
 * 웹은 알 길이 없어(react-native-web은 늘 true라고 답한다) 꺼진 것으로 보고 몇 초 뒤 닫는다.
 */
function useScreenReader(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let alive = true;
    AccessibilityInfo.isScreenReaderEnabled()
      .then((v) => alive && setOn(v))
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', setOn);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return on;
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
    borderTopLeftRadius: fRadius.card,
    borderTopRightRadius: fRadius.card,
    backgroundColor: fColors.paper,
    gap: fSpace.sm,
  },
  head: {
    gap: fSpace['2xs'],
  },
  sub: {
    ...fType.caption,
  },
  list: {
    flexGrow: 0,
  },
  listContent: {
    gap: fSpace.sm,
    paddingBottom: fSpace.xs,
  },
  empty: {
    ...fType.bodySm,
    color: fColors.ink2,
    paddingVertical: fSpace.lg,
    textAlign: 'center',
  },
  note: {
    ...fType.caption,
    textAlign: 'center',
  },
});
