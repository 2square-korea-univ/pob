/**
 * 계획 — 이번 주 (시안 F planner-week.html): 요일 저녁 칸, 활동 고르기 8개.
 * 고르면 바로 저녁 계획으로 저장된다 (usePlans). 돌아보기 카드는 화면(plan.tsx)이 붙인다.
 */
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { Text } from '@/components/common/ScaledText';
import { FCard } from '@/components/f';
import { ACTS, WEEK_ACT_ORDER, WEEK_COPY } from '@/data/planActs';
import {
  getThemeText,
  PLAN_PART_TIMES,
  planActSkillLevel,
  planStatDeltas,
  questText,
  topStatGain,
  type PlanActKey,
  type Quest,
  type StatKey,
} from '../../../packages/shared/src';
import { useAppState } from '@/state/AppState';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

import { WEEKDAY, WEEKDAY_FULL, WeekDay, WeekModel, WeekTip } from './model';
import { useAppTheme, useTheme } from '@/theme/ThemeContext';
import { LineIcon } from '@/components/f/LineIcon';
import { IconTile, SecHead, toneInk, toneWash, usePop } from './parts';
import { QuestToken } from '@/components/quest/QuestArt';
import { QuestHint } from '@/components/quest/QuestHint';
import type { QuestMarks } from './TodayPlan';

// ── 이번 주 저녁 ────────────────────────────────────────────

interface WeekCardProps {
  model: WeekModel;
  day: number | null;
  pop: { day: number; n: number } | null;
  onChoose: (day: number) => void;
  onTip: (tip: WeekTip) => void;
  questMarks?: QuestMarks;
}

export function WeekCard({ model, day, pop, onChoose, onTip, questMarks }: WeekCardProps) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  // 고른 저녁이 퀘스트로 넣은 계획이면 칸 아래에 퀘스트 전체 이름과 행동 펼치기 (칸에는 표식과 짧은 이름만 들어간다)
  const picked = day !== null ? model.days[day] : null;
  const pickedQuest =
    picked?.state === 'ahead' && picked.plan?.status === 'planned' && picked.plan.questId ? (questMarks?.get(picked.plan.questId) ?? null) : null;
  return (
    <FCard>
      <SecHead title={WEEK_COPY.title} sub={WEEK_COPY.sub} />
      <View style={styles.days}>
        {model.days.map((d) => (
          <DayColumn
            key={d.index}
            day={d}
            on={d.index === day}
            popKey={pop?.day === d.index ? pop.n : null}
            onPress={() => onChoose(d.index)}
            quest={d.plan?.questId ? (questMarks?.get(d.plan.questId) ?? null) : null}
          />
        ))}
      </View>
      {picked && pickedQuest && pickedQuest.status === 'active' ? (
        <View style={styles.questRow}>
          <View style={styles.questName}>
            <QuestToken themeId={pickedQuest.themeId} size={16} />
            <Text style={[fType.labelBold, styles.flexText]} numberOfLines={1}>
              {`${WEEKDAY_FULL[picked.index]} 저녁 · ${questText(pickedQuest.slot, getThemeText(pickedQuest.themeId)).name}`}
            </Text>
          </View>
          <QuestHint key={pickedQuest.id} quest={pickedQuest} />
        </View>
      ) : null}
      {model.tip ? (
        <View style={styles.nudge}>
          <Text style={[fType.caption, styles.nudgeLabel]}>{WEEK_COPY.nudge}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityHint="그 저녁 칸을 바꿔요"
            hitSlop={{ top: 2, bottom: 2 }}
            onPress={() => model.tip && onTip(model.tip)}
            style={({ pressed }) => [styles.tip, pressed && styles.tipPressed]}
          >
            <Text style={fType.labelBold}>{model.tip.label}</Text>
          </Pressable>
        </View>
      ) : null}
    </FCard>
  );
}

/**
 * 요일 저녁 한 칸 — 이번 주 카드와 퀘스트 "계획에 넣기"(이번 주 저녁 칸 고르기)가 같이 쓴다.
 * disabled면 남은 저녁이라도 고를 수 없게 흐리게 (퀘스트 기간 밖이거나 이미 계획이 있는 저녁).
 * 퀘스트로 넣은 저녁은 의뢰서 종이 칸에 그 퀘스트 표식, 아래에 짧은 이름(3자 이하, ThemeText.quests.slots.short) —
 * 전체 이름은 칸을 고르면 카드 아래 줄에 나온다. 달성한 퀘스트는 표식 모서리에 강조색 체크.
 */
export function DayColumn({
  day,
  on,
  popKey,
  onPress,
  quest = null,
  disabled = false,
  hint = '누르면 이 저녁에 할 일을 골라요',
}: {
  day: WeekDay;
  on: boolean;
  popKey: number | null;
  onPress: () => void;
  /** 이 저녁 계획에 붙은 퀘스트 (판에 있을 때만) */
  quest?: Quest | null;
  disabled?: boolean;
  hint?: string;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const popStyle = usePop(popKey);
  const questWord = useAppTheme().text.quests.word;
  const questDone = quest?.status === 'completed';
  const questName = quest ? questText(quest.slot, getThemeText(quest.themeId)) : null;
  const questNote = quest ? `, ${questWord} ${questDone ? '달성' : '계획'}` : '';
  const today = day.state === 'today';
  const ahead = day.state === 'ahead' && !disabled;
  /** 남은 저녁의 퀘스트 계획: 종이 칸 + 짧은 이름 */
  const questAhead = !!questName && day.state === 'ahead';
  const label = questAhead ? `${WEEKDAY_FULL[day.index]} 저녁, ${questName.name}` : day.label;
  const icon = quest ? (
    <QuestToken themeId={quest.themeId} size={32} done={questDone} />
  ) : (
    <LineIcon name={day.icon} size={day.open ? 18 : 22} color={day.open ? fColors.muted : toneInk(fColors, day.tone, 72)} />
  );

  return (
    <View style={styles.day}>
      <Text style={[fType.caption, today && styles.todayText]}>{WEEKDAY[day.index]}</Text>
      <Text style={[fType.figure, styles.date]}>{Number(day.date.slice(8))}</Text>
      <View style={styles.slotWrap}>
        {today ? <View style={styles.todayRing} /> : null}
        {ahead ? (
          <Animated.View style={[styles.slotFill, popStyle]}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${label}${questNote}${day.unsent ? ', 연결되면 보내요' : ''}`}
              accessibilityHint={hint}
              hitSlop={{ top: 2, bottom: 2, left: 2, right: 2 }}
              onPress={onPress}
              style={({ pressed }) => [
                styles.slot,
                questAhead
                  ? on
                    ? { borderWidth: 2, borderStyle: 'solid', borderColor: fColors.ink, backgroundColor: fColors.note }
                    : { borderWidth: 1.5, borderStyle: 'solid', borderColor: fColors.noteEdge, backgroundColor: fColors.note }
                  : on
                  ? { borderWidth: 2, borderStyle: 'solid', borderColor: fColors.ink, backgroundColor: toneWash(fColors, day.tone, 16) }
                  : day.open
                    ? { borderWidth: 1.5, borderStyle: 'dashed', borderColor: fColors.muted, backgroundColor: fColors.paper }
                    : { borderWidth: 1.5, borderStyle: 'dashed', borderColor: toneWash(fColors, day.tone, 70), backgroundColor: fColors.card },
                pressed && !on && !questAhead && { backgroundColor: toneWash(fColors, day.tone, 10) },
                pressed && styles.slotPressed,
              ]}
            >
              {icon}
            </Pressable>
          </Animated.View>
        ) : (
          <View
            accessible
            accessibilityRole="image"
            accessibilityLabel={`${label}${questNote}`}
            accessibilityState={disabled ? { disabled: true } : undefined}
            style={[
              styles.slot,
              questAhead
                ? { borderWidth: 1.5, borderColor: fColors.noteEdge, backgroundColor: fColors.note }
                : { borderWidth: 1, borderColor: toneWash(fColors, day.tone, 45), backgroundColor: toneWash(fColors, day.tone, 22) },
              disabled && day.state === 'ahead' && styles.slotOff,
            ]}
          >
            {icon}
          </View>
        )}
      </View>
      <Text numberOfLines={1} style={[styles.mark, questAhead ? styles.markQuest : (day.state === 'past' || day.open) && styles.markPast]}>
        {questAhead ? questName.short : day.mark}
      </Text>
    </View>
  );
}

// ── 활동 고르기 ─────────────────────────────────────────────

/**
 * 칸 아래 작은 글자: 그 저녁을 "그대로 했어"로 남기면 기록이 받는 능력치 중 가장 큰 것. 기록과 같은 엔진 함수로 센다
 * (planStatDeltas) — 답한 계획 칸(TodayPlan)도 같은 하나(topStatGain)를 보인다
 */
const ACT_GAINS = Object.fromEntries(
  WEEK_ACT_ORDER.map((key) => [
    key,
    topStatGain(planStatDeltas({ act: key, title: ACTS[key].name, part: 'evening', ...PLAN_PART_TIMES.evening })),
  ]),
) as Partial<Record<PlanActKey, { key: StatKey; delta: number }>>;

export function ActPicker({
  day,
  current,
  onPick,
  onClear,
}: {
  day: number;
  current: PlanActKey | null;
  onPick: (act: PlanActKey) => void;
  /** 그 저녁 계획 지우기 (고른 것이 있을 때만) */
  onClear?: () => void;
}) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const { text } = useTheme();
  const statNames = text.stats;
  // 그 활동이 기르는 숙련도가 있으면 이름 옆에 지금 레벨 ("러닝 Lv 3")
  const { skills } = useAppState();
  const rows: PlanActKey[][] = [];
  for (let i = 0; i < WEEK_ACT_ORDER.length; i += 2) rows.push(WEEK_ACT_ORDER.slice(i, i + 2));
  return (
    <FCard>
      <SecHead title={`${WEEKDAY_FULL[day]} 저녁에 무엇을 할까요?`} />
      <View style={styles.acts}>
        {rows.map((row) => (
          <View key={row.join('-')} style={styles.actRow}>
            {row.map((key) => {
              const act = ACTS[key];
              const on = key === current;
              const gain = ACT_GAINS[key];
              const hint = gain ? `${statNames[gain.key]} +${gain.delta}` : '';
              const level = planActSkillLevel(key, skills);
              const label = [act.name, level ? `${text.words.skill} 레벨 ${level}` : '', hint].filter(Boolean).join(', ');
              return (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={label}
                  onPress={() => onPick(key)}
                  style={({ pressed }) => [styles.act, pressed && styles.actPressed, on && styles.actOn]}
                >
                  <IconTile icon={act.icon} tone={act.tone} size={36} radius={10} />
                  <View style={styles.actText}>
                    <Text style={styles.actName} numberOfLines={1}>
                      {act.name}
                      {level ? <Text style={[fType.figure, styles.actLv]}> Lv {level}</Text> : null}
                    </Text>
                    <Text style={[styles.actHint, on && styles.actHintOn]}>{hint}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>
      {onClear ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${WEEKDAY_FULL[day]} 저녁 ${WEEK_COPY.clear}`}
          accessibilityHint="이 저녁 계획을 지워요"
          onPress={onClear}
          style={styles.clear}
        >
          <Text style={[fType.label, styles.clearText]}>{WEEK_COPY.clear}</Text>
        </Pressable>
      ) : null}
    </FCard>
  );
}

const SLOT_MAX = 46;
const SLOT_RADIUS = 14;
const ACT_RADIUS = 14;

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  questRow: {
    gap: fSpace['3xs'],
    marginTop: fSpace.xs,
    paddingTop: fSpace.xs,
    borderTopWidth: 1,
    borderTopColor: fColors.rule,
  },
  questName: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
  },
  flexText: {
    flex: 1,
    minWidth: 0,
  },
  slotOff: {
    opacity: 0.4,
  },
  days: {
    flexDirection: 'row',
    gap: fSpace['2xs'],
  },
  day: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    gap: fSpace['2xs'],
  },
  todayText: {
    fontFamily: fFonts.bold,
    color: fColors.ink,
  },
  date: {
    fontSize: 15,
    lineHeight: 15,
  },
  slotWrap: {
    width: '100%',
    maxWidth: SLOT_MAX,
    aspectRatio: 1,
  },
  slotFill: {
    flex: 1,
  },
  slot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: SLOT_RADIUS,
  },
  slotPressed: {
    transform: [{ scale: 0.96 }],
  },
  todayRing: {
    pointerEvents: 'none',
    position: 'absolute',
    top: -4,
    left: -4,
    right: -4,
    bottom: -4,
    borderRadius: SLOT_RADIUS + 4,
    borderWidth: 2,
    borderColor: fColors.accent,
  },
  mark: {
    ...fType.micro,
    lineHeight: 16,
    color: fColors.ink2,
  },
  markPast: {
    color: fColors.muted,
  },
  markQuest: {
    fontFamily: fFonts.bold,
    color: fColors.ink,
  },
  nudge: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: fSpace.sm,
    marginTop: fSpace.md,
    paddingTop: fSpace.sm,
    borderTopWidth: 1,
    borderTopColor: fColors.rule,
  },
  nudgeLabel: {
    color: fColors.ink2,
  },
  tip: {
    minHeight: 40,
    paddingHorizontal: fSpace.sm,
    justifyContent: 'center',
    borderRadius: fRadius.pill,
    borderWidth: 1,
    borderColor: fColors.muted,
    backgroundColor: fColors.card,
  },
  tipPressed: {
    backgroundColor: fColors.track,
    transform: [{ translateY: 1 }],
  },
  acts: {
    gap: fSpace.xs,
  },
  actRow: {
    flexDirection: 'row',
    gap: fSpace.xs,
  },
  act: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
    minHeight: 52,
    paddingVertical: fSpace.xs,
    paddingLeft: fSpace.xs,
    paddingRight: fSpace.sm,
    borderRadius: ACT_RADIUS,
    borderWidth: 1,
    borderColor: fColors.rule,
    backgroundColor: fColors.card,
  },
  actOn: {
    borderWidth: 2,
    borderColor: fColors.ink,
    paddingVertical: fSpace.xs - 1,
    paddingLeft: fSpace.xs - 1,
    paddingRight: fSpace.sm - 1,
  },
  actPressed: {
    backgroundColor: fColors.paper,
    borderColor: fColors.muted,
    transform: [{ translateY: 1 }],
  },
  actText: {
    flex: 1,
    minWidth: 0,
  },
  actName: {
    fontFamily: fFonts.bold,
    fontSize: 15,
    lineHeight: 19,
    color: fColors.ink,
  },
  actLv: {
    fontSize: 13,
    color: fColors.ink2,
  },
  actHint: {
    ...fType.micro,
    lineHeight: 16,
  },
  actHintOn: {
    color: fColors.ink2,
  },
  clear: {
    alignSelf: 'flex-end',
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: fSpace['2xs'],
    marginTop: fSpace['2xs'],
  },
  clearText: {
    color: fColors.ink2,
    textDecorationLine: 'underline',
  },
});
