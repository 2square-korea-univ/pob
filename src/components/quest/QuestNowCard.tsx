/**
 * 캐릭터 화면 "지금 퀘스트" 카드 (GAME_SYSTEM 19절) — 판의 퀘스트를 한 줄씩. 누르면 퀘스트 시트.
 * 판이 없으면(튜토리얼 전, 아직 받지 못함) 그리지 않는다.
 */
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { FCard } from '@/components/f';
import { LineIcon } from '@/components/f/LineIcon';
import { SecHead } from '@/components/sheet/SecHead';
import { fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useAppTheme } from '@/theme/ThemeContext';
import { josa, type Quest } from '../../../packages/shared/src';

import { QuestCard } from './QuestCard';

export function QuestNowCard({ quests, onOpen }: { quests: readonly Quest[]; onOpen: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const { text } = useAppTheme();
  const done = quests.filter((q) => q.status === 'completed').length;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={`${josa(text.quests.board, '을', '를')} 펼쳐요`}
      onPress={onOpen}
      style={({ pressed }) => pressed && styles.pressed}
    >
      <FCard>
        <View style={styles.headRow}>
          <View style={styles.head}>
            <SecHead title={`지금 ${text.quests.word}`} meta={done > 0 ? `오늘 ${done}개 끝냈어요` : '일주일 안에 천천히'} />
          </View>
          <LineIcon name="chev" size={16} color={fColors.ink2} />
        </View>
        {quests.length === 0 ? null : (
          <View style={styles.list}>
            {quests.map((q) => (
              <QuestCard key={q.id} quest={q} compact />
            ))}
          </View>
        )}
      </FCard>
    </Pressable>
  );
}

const makeStyles = ({ fColors }: FLook) => StyleSheet.create({
  pressed: {
    opacity: 0.85,
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: fSpace.xs,
  },
  head: {
    flex: 1,
  },
  list: {
    gap: fSpace['2xs'],
    borderTopWidth: 1,
    borderTopColor: fColors.rule,
    paddingTop: fSpace.xs,
  },
});
