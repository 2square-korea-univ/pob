/**
 * 퀘스트 시트 — 오늘 탭의 퀘스트 알약이나 캐릭터 "지금 퀘스트" 카드에서 아래로부터 올라온다 (GAME_SYSTEM 19절).
 * 퀘스트는 권유다: 기간은 조용히 지나가고 새 것으로 바뀐다. 남은 날을 세어 조르지 않는다.
 * 동작 줄이기면 미끄러지지 않고 바로 뜬다.
 */
import React from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FButton } from '@/components/f';
import { useQuests } from '@/state/Quests';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useAppTheme } from '@/theme/ThemeContext';
import { josa } from '../../../packages/shared/src';

import { QuestCard } from './QuestCard';

const SHEET_MAX = '88%';

export function QuestSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { text } = useAppTheme();
  const { quests, stale, swapAvailable, swap, hide } = useQuests();
  const word = text.quests.word;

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
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, fSpace.md) }]} accessibilityViewIsModal>
          <View style={styles.grip} />
          <View style={styles.head}>
            <Text style={fType.screenTitle} accessibilityRole="header">
              {text.quests.board}
            </Text>
            <Text style={styles.sub}>
              일주일 안에 천천히 해 봐요. 지나면 조용히 새 {josa(word, '으로', '로')} 바뀌어요. 맞는 기록을 남기면 저절로 끝나요.
            </Text>
          </View>

          <ScrollView style={styles.list} contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
            {quests.length === 0 ? (
              <Text style={styles.empty}>오늘은 비워 둔 자리예요. 내일 새 {josa(word, '이', '가')} 와요.</Text>
            ) : (
              quests.map((quest) => (
                <QuestCard
                  key={quest.id}
                  quest={quest}
                  swapAvailable={swapAvailable}
                  locked={stale}
                  onSwap={() => void swap(quest.id)}
                  onHide={() => void hide(quest.id)}
                />
              ))
            )}
            {stale ? <Text style={styles.note}>연결되면 바꿀 수 있어요. 지금은 마지막으로 받은 {josa(word, '을', '를')} 보여 줘요.</Text> : null}
            {!stale && quests.length > 0 && !swapAvailable ? (
              <Text style={styles.note}>다른 걸로는 하루에 한 번이에요. 내일 또 바꿀 수 있어요.</Text>
            ) : null}
          </ScrollView>
          <FButton label="닫기" tone="line" onPress={onClose} />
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
  grip: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: fColors.rule,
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
