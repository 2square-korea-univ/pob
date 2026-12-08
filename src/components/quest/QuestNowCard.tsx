/**
 * 캐릭터 화면 "지금 의뢰" 카드 (GAME_SYSTEM 19절) — 판의 퀘스트를 한 줄씩(종이 조각 위 표식 · 이름 · 까닭 · 작은 보상).
 * 머리나 줄을 누르면 퀘스트 시트, 줄 끝 "계획에 넣기"는 시트를 언제 할지 고르기로 연다.
 * 이미 넣었으면 둘째 줄이 계획 도장 글("목 19시 출발"). 제목·머리 말은 지금 테마(ThemeText.quests.now).
 * 판이 없으면(튜토리얼 전, 아직 받지 못함) 그리지 않는다.
 */
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { FCard } from '@/components/f';
import { LineIcon } from '@/components/f/LineIcon';
import { SecHead } from '@/components/sheet/SecHead';
import { usePlans } from '@/state/Plans';
import { fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useAppTheme } from '@/theme/ThemeContext';
import { todayIso } from '@/utils/date';
import { fillQuestText, josa, type Quest } from '../../../packages/shared/src';

import { QuestCard } from './QuestCard';
import { questPlanFor, questPlanWhen } from './questPlan';

export function QuestNowCard({
  quests,
  locked = false,
  onOpen,
  onPlan,
}: {
  quests: readonly Quest[];
  /** 서버에 닿지 못했다 — 계획에 넣기를 잠근다 */
  locked?: boolean;
  onOpen: () => void;
  onPlan: (questId: string) => void;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const { text } = useAppTheme();
  const { plans } = usePlans();
  const today = todayIso();
  const done = quests.filter((q) => q.status === 'completed').length;
  const { now } = text.quests;
  const title = now.title;
  const meta = done > 0 ? fillQuestText(now.doneMeta, { n: done }) : now.meta;
  return (
    <FCard>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${meta}`}
        accessibilityHint={`${josa(text.quests.board, '을', '를')} 펼쳐요`}
        onPress={onOpen}
        style={({ pressed }) => [styles.headRow, pressed && styles.pressed]}
      >
        <View style={styles.head}>
          <SecHead title={title} meta={meta} />
        </View>
        <LineIcon name="chev" size={16} color={fColors.ink2} />
      </Pressable>
      {quests.length === 0 ? null : (
        <View style={styles.list}>
          {quests.map((q) => {
            const planned = questPlanFor(plans, q.id, today);
            return (
              <QuestCard
                key={q.id}
                quest={q}
                compact
                locked={locked}
                onOpen={onOpen}
                onPlan={() => onPlan(q.id)}
                plannedWhen={planned ? questPlanWhen(planned, today) : null}
              />
            );
          })}
        </View>
      )}
    </FCard>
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
