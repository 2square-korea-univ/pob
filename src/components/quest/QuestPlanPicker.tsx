/**
 * 퀘스트 "계획에 넣기" — 언제 해 볼지 고른다 (docs/GAME_SYSTEM.md 19절 "계획에 넣기").
 * 오늘 남은 시간(계획 더하기의 시작·길이 고르기)이나 이번 주 저녁 칸(이번 주 카드의 요일 칸) 중에서.
 * 고르면 questId가 붙은 보통 계획으로 저장된다 — 이름·활동은 그 퀘스트의 계획 모양(questPlanOf).
 * 저녁 칸은 남은 요일 중 아직 비어 있고 퀘스트 기간 안인 것만 고를 수 있다.
 */
import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { FButton } from '@/components/f';
import { clockLabel, makeBase, makeWeek, minuteNow, WEEKDAY_FULL } from '@/components/plan/model';
import { ScopeSwitch } from '@/components/plan/parts';
import { PlanTimeFields } from '@/components/plan/TodayPlan';
import { DayColumn } from '@/components/plan/WeekPlan';
import type { PlanScope } from '@/data/planActs';
import { useAppState } from '@/state/AppState';
import { usePlans } from '@/state/Plans';
import { useTutorial } from '@/state/Tutorial';
import { fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { todayIso } from '@/utils/date';
import { getThemeText, josa, PLAN_PART_TIMES, questPlanOf, questText, type Plan, type Quest } from '../../../packages/shared/src';

const DAY_END = 24 * 60;

/** 따옴표로 감싼 낱말 뒤에 붙일 조사만 ("‘푹 쉬기’로") */
function particle(word: string, withBatchim: string, without: string): string {
  return josa(word, withBatchim, without).slice(word.length);
}

export function QuestPlanPicker({ quest, onBack, onSaved }: { quest: Quest; onBack: () => void; onSaved: (plan: Plan) => void }) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const { heroRecords, heroMood } = useAppState();
  const plans = usePlans();
  const tutorial = useTutorial();
  const theme = getThemeText(quest.themeId);
  const { name } = questText(quest.slot, theme);
  const shape = questPlanOf(quest.slot);

  const today = todayIso();
  const [nowMin] = useState(() => minuteNow());
  /** 오늘 넣을 수 있는 가장 이른 시작 (다음 30분 칸) */
  const earliest = Math.ceil((nowMin + 1) / 30) * 30;
  const todayFits = earliest + 30 <= DAY_END;

  const week = useMemo(
    () => makeWeek(makeBase({ plans: plans.plans, records: heroRecords, today, nowMin, now: heroMood, unsent: plans.unsent })),
    [plans.plans, plans.unsent, heroRecords, today, nowMin, heroMood],
  );
  /** 고를 수 있는 저녁: 남은 요일, 아직 저녁 계획이 없고, 퀘스트 기간 안 */
  const open = (i: number) => {
    const d = week.days[i];
    return d.state === 'ahead' && !d.plan && d.date <= quest.endsOn;
  };
  const firstOpen = week.days.findIndex((d) => open(d.index));

  const [scope, setScope] = useState<PlanScope>(todayFits || firstOpen < 0 ? 'today' : 'week');
  const [time, setTime] = useState(() => {
    const dur = shape && earliest + shape.minutes <= DAY_END ? shape.minutes : 30;
    // 기본은 오늘 저녁 7시 (이미 지났으면 다음 30분 칸)
    return { start: Math.min(Math.max(earliest, PLAN_PART_TIMES.evening.startMin), DAY_END - dur), dur };
  });
  const [day, setDay] = useState<number | null>(firstOpen >= 0 ? firstOpen : null);

  if (!shape) return null;

  const isWeek = scope === 'week';
  const canSave = isWeek ? day !== null && open(day) : todayFits && time.start + time.dur <= DAY_END;
  const saveLabel = isWeek
    ? day !== null
      ? `${WEEKDAY_FULL[day]} 저녁에 넣기`
      : '저녁을 골라 주세요'
    : `오늘 ${clockLabel(time.start)}에 넣기`;

  const save = () => {
    if (!canSave) return;
    const plan = plans.add(
      isWeek && day !== null
        ? { date: week.days[day].date, ...PLAN_PART_TIMES.evening, part: 'evening', act: shape.act, title: shape.title, questId: quest.id }
        : { date: today, startMin: time.start, endMin: time.start + time.dur, part: null, act: shape.act, title: shape.title, questId: quest.id },
    );
    tutorial.complete('plan');
    onSaved(plan);
  };

  return (
    <View style={styles.root}>
      <View style={styles.head}>
        <Text style={fType.section} accessibilityRole="header">
          언제 해 볼까요?
        </Text>
        <Text style={styles.sub}>
          {name} · 계획에는 ‘{shape.title}’{particle(shape.title, '으로', '로')} 들어가요. 하고 나서 그대로 했다고 답하면 이{' '}
          {theme.quests.word}도 끝나요.
        </Text>
      </View>

      <ScopeSwitch scope={scope} onChange={setScope} />

      {isWeek ? (
        <View style={styles.block}>
          <View style={styles.days}>
            {week.days.map((d) => (
              <DayColumn
                key={d.date}
                day={d}
                on={d.index === day}
                popKey={null}
                onPress={() => open(d.index) && setDay(d.index)}
                disabled={!open(d.index)}
                hint={`누르면 이 저녁에 ${josa(shape.title, '을', '를')} 넣어요`}
              />
            ))}
          </View>
          <Text style={styles.note}>
            {firstOpen < 0 ? '이번 주에 남은 빈 저녁이 없어요. 오늘 남은 시간에 넣어 볼까요?' : '저녁 7시부터 9시까지, 비어 있는 저녁만 고를 수 있어요.'}
          </Text>
        </View>
      ) : todayFits ? (
        <View style={styles.block}>
          <PlanTimeFields start={time.start} dur={time.dur} minStart={earliest} onChange={setTime} />
        </View>
      ) : (
        <Text style={styles.note}>오늘은 남은 시간이 거의 없어요. 이번 주 저녁에 넣어 볼까요?</Text>
      )}

      <View style={styles.row}>
        <FButton size="md" tone="line" label="돌아가기" onPress={onBack} style={styles.flex} />
        <FButton size="md" label={saveLabel} disabled={!canSave} onPress={save} style={styles.grow} />
      </View>
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  root: {
    gap: fSpace.sm,
  },
  head: {
    gap: fSpace['2xs'],
  },
  sub: {
    ...fType.caption,
    color: fColors.ink2,
  },
  block: {
    gap: fSpace.xs,
  },
  days: {
    flexDirection: 'row',
    gap: fSpace['2xs'],
  },
  note: {
    ...fType.caption,
    color: fColors.ink2,
  },
  row: {
    flexDirection: 'row',
    gap: fSpace.xs,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  grow: {
    flex: 2,
    minWidth: 0,
  },
});
