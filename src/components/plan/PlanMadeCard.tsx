/**
 * 할 일 기록이 넣은 계획 (기록 결과 화면, docs/GAME_SYSTEM.md 20절) — "계획에 넣었어" + 끝내면 받을 보너스.
 * ask면 언제부터 언제까지를 묻는다 (서버가 글의 시각이나 쓴 때로 미리 채워 둔 것을 바꿔 저장한다).
 */
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { LineIcon } from '@/components/f/LineIcon';
import { usePlans } from '@/state/Plans';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { shiftIsoDate, todayIso, type RecordPlanLink } from '../../../packages/shared/src';

import { PlanBonusChip } from './PlanBonus';
import { PlanWhenFields } from './TodayPlan';

/** 계획 날짜를 짧게 — 오늘이면 없음 */
function dayWord(date: string): string | null {
  const today = todayIso();
  if (date === today) return null;
  if (date === shiftIsoDate(today, 1)) return '내일';
  if (date === shiftIsoDate(today, 2)) return '모레';
  const [, m, d] = date.split('-').map(Number);
  return `${m}월 ${d}일`;
}

type Made = NonNullable<RecordPlanLink['made']>;

export function PlanMadeCard({ made, ask }: { made: Made; ask: boolean }) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const { update } = usePlans();
  const [time, setTime] = useState({ start: made.startMin, end: made.endMin });
  const [saved, setSaved] = useState(time);
  const dirty = time.start !== saved.start || time.end !== saved.end;
  const day = dayWord(made.date);
  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <View style={styles.made} accessible accessibilityLabel={`${made.title}, ${day ? `${day} ` : ''}계획에 넣었어`}>
          <LineIcon name="calendar" size={16} color={fColors.ink} />
          <Text style={fType.labelBold}>계획에 넣었어{day ? ` · ${day}` : ''}</Text>
        </View>
        {made.bonusXp > 0 ? <PlanBonusChip xp={made.bonusXp} /> : null}
      </View>
      {ask ? (
        <>
          <PlanWhenFields start={time.start} end={time.end} onChange={setTime} />
          <FButton
            size="md"
            tone={dirty ? 'ink' : 'line'}
            label={dirty ? '이 시각으로' : '저장했어'}
            disabled={!dirty}
            onPress={() => {
              update(made.id, { startMin: time.start, endMin: time.end, part: null });
              setSaved(time);
            }}
            style={styles.save}
          />
        </>
      ) : null}
    </View>
  );
}

const makeStyles = ({ fColors }: FLook) =>
  StyleSheet.create({
    card: {
      marginTop: fSpace.sm,
      padding: fSpace.sm,
      borderRadius: fRadius.card,
      borderWidth: 1,
      borderColor: fColors.rule,
      backgroundColor: fColors.card,
    },
    head: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: fSpace.xs,
    },
    made: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: fSpace['2xs'],
    },
    save: {
      marginTop: fSpace.sm,
    },
  });
