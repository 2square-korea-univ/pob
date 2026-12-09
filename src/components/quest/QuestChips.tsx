/**
 * 기록 결과의 퀘스트 칩 (GAME_SYSTEM 19절) — 이 기록이 움직인 퀘스트.
 * 달성: 강조색 칩 "[표식] 의뢰 완수 · 이름" 아래에 보상 그림 줄(경험치 +20 · 재화 +30, 오늘 얻은 것).
 * 진행: 테두리 칩 "[표식] 이름 1/2". 이름·표식·재화 그림은 그 퀘스트를 받은 때의 테마.
 * 보너스는 저장할 때 기록 보상과 함께 들어간다.
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { getThemeText, questText, type QuestTouch } from '../../../packages/shared/src';

import { QuestReward, QuestToken } from './QuestArt';

export function QuestChips({ touches }: { touches: readonly QuestTouch[] }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  if (touches.length === 0) return null;
  // 달성한 것을 앞에
  const ordered = [...touches].sort((a, b) => Number(b.completed) - Number(a.completed));
  return (
    <View style={styles.wrap}>
      {ordered.map((t) => {
        const theme = getThemeText(t.themeId);
        const { name } = questText(t.slot, theme);
        if (t.completed) {
          return (
            <View key={t.questId} style={styles.doneBlock}>
              <View style={[styles.chip, styles.done]} accessible accessibilityLabel={`${theme.quests.done}, ${name}`}>
                <QuestToken themeId={t.themeId} size={16} />
                <Text style={styles.doneText}>
                  <Text style={styles.doneStrong}>{theme.quests.done}</Text> · {name}
                </Text>
              </View>
              <QuestReward quest={t} size="md" signed color={fColors.ink} />
            </View>
          );
        }
        return (
          <View
            key={t.questId}
            style={[styles.chip, styles.step]}
            accessible
            accessibilityLabel={`${theme.quests.word} ${name}, ${t.target}번 중 ${t.progress}번`}
          >
            <QuestToken themeId={t.themeId} size={16} />
            <Text style={styles.stepText}>{name}</Text>
            <Text style={styles.stepCount}>
              {t.progress}/{t.target}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  wrap: {
    marginTop: fSpace.sm,
    alignItems: 'center',
    gap: fSpace.xs,
  },
  doneBlock: {
    alignItems: 'center',
    gap: fSpace.xs,
  },
  chip: {
    maxWidth: '100%',
    minHeight: 32,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    columnGap: fSpace['2xs'],
    paddingHorizontal: fSpace.sm,
    paddingVertical: fSpace['2xs'],
    borderRadius: fRadius.pill,
  },
  done: {
    backgroundColor: fColors.accent,
  },
  doneText: {
    ...fType.label,
    color: fColors.accentInk,
    flexShrink: 1,
  },
  doneStrong: {
    fontFamily: fType.labelBold.fontFamily,
  },
  step: {
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  stepText: {
    ...fType.label,
    flexShrink: 1,
  },
  stepCount: {
    ...fType.figure,
    fontSize: 13,
  },
});
