/**
 * 오늘 탭 윤슬 곁의 작은 퀘스트 표시 (GAME_SYSTEM 19절) — 오늘은 메인이라 글을 줄인다: 테마 표식 + 테마 말 + 남은 수.
 * 오늘 달성한 것이 있으면 강조색 체크(오늘 얻은 것). 누르면 퀘스트 시트. 장면 위에 뜨므로 종이 알약(glass).
 */
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { LineIcon } from '@/components/f/LineIcon';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useAppTheme } from '@/theme/ThemeContext';
import type { Quest } from '../../../packages/shared/src';

import { QuestToken } from './QuestArt';

export function QuestPill({ quests, onPress }: { quests: readonly Quest[]; onPress: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const { text, id } = useAppTheme();
  const open = quests.filter((q) => q.status === 'active').length;
  const done = quests.length - open;
  const label = `${text.quests.board} 열기. 진행 중 ${open}개${done > 0 ? `, 오늘 끝낸 ${done}개` : ''}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={{ top: 6, bottom: 6, left: 0, right: 0 }}
      style={({ pressed }) => [styles.pill, pressed && styles.pressed]}
    >
      <QuestToken themeId={id} size={16} />
      <Text style={styles.word}>{text.quests.word}</Text>
      {open > 0 ? <Text style={styles.count}>{open}</Text> : null}
      {done > 0 ? (
        <View style={styles.done}>
          <LineIcon name="check" size={12} color={fColors.accentInk} />
        </View>
      ) : null}
    </Pressable>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  pill: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
    paddingLeft: fSpace.xs,
    paddingRight: fSpace.sm,
    borderRadius: fRadius.pill,
    backgroundColor: fColors.glass,
  },
  pressed: {
    backgroundColor: fColors.track,
    transform: [{ translateY: 1 }],
  },
  word: {
    ...fType.labelBold,
  },
  count: {
    ...fType.figure,
    fontSize: 14,
  },
  done: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: fColors.accent,
  },
});
