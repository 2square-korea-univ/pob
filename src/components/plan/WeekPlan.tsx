/**
 * 계획 — 이번 주 (시안 F planner-week.html): 요일 저녁 칸, 활동 고르기 8개.
 * 고르면 바로 저녁 계획으로 저장된다 (usePlans). 돌아보기 카드는 화면(plan.tsx)이 붙인다.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated from 'react-native-reanimated';

import { FCard } from '@/components/f';
import { ACTS, WEEK_ACT_ORDER, WEEK_COPY } from '@/data/planActs';
import { planActSkillLevel, type PlanActKey } from '../../../packages/shared/src';
import { useAppState } from '@/state/AppState';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

import { WEEKDAY, WEEKDAY_FULL, WeekDay, WeekModel, WeekTip } from './model';
import { useAppTheme, useTheme } from '@/theme/ThemeContext';
import { LineIcon } from '@/components/f/LineIcon';
import { IconTile, SecHead, toneInk, toneWash, usePop } from './parts';
import { QuestHint } from '@/components/quest/QuestHint';
import { getThemeText, questText } from '../../../packages/shared/src';
import { QuestMark, questMarkOf, type QuestMarks } from './TodayPlan';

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
  // 고른 저녁이 퀘스트로 넣은 계획이면 칸 아래에 퀘스트 이름과 행동 펼치기 (칸에는 활동 그림만 들어간다)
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
            quest={questMarkOf(questMarks, d.plan?.questId)}
          />
        ))}
      </View>
      {picked && pickedQuest && pickedQuest.status === 'active' ? (
        <View style={styles.questRow}>
          <View style={styles.questName}>
            <QuestMark done={false} />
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
  quest?: 'active' | 'done' | null;
  disabled?: boolean;
  hint?: string;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const popStyle = usePop(popKey);
  const questWord = useAppTheme().text.quests.word;
  const questNote = quest === 'active' ? `, ${questWord} 계획` : quest === 'done' ? `, ${questWord} 달성` : '';
  const today = day.state === 'today';
  const ahead = day.state === 'ahead' && !disabled;
  const icon = <LineIcon name={day.icon} size={day.open ? 18 : 22} color={day.open ? fColors.muted : toneInk(fColors, day.tone, 72)} />;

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
              accessibilityLabel={`${day.label}${questNote}${day.unsent ? ', 연결되면 보내요' : ''}`}
              accessibilityHint={hint}
              hitSlop={{ top: 2, bottom: 2, left: 2, right: 2 }}
              onPress={onPress}
              style={({ pressed }) => [
                styles.slot,
                on
                  ? { borderWidth: 2, borderStyle: 'solid', borderColor: fColors.ink, backgroundColor: toneWash(fColors, day.tone, 16) }
                  : day.open
                    ? { borderWidth: 1.5, borderStyle: 'dashed', borderColor: fColors.muted, backgroundColor: fColors.paper }
                    : { borderWidth: 1.5, borderStyle: 'dashed', borderColor: toneWash(fColors, day.tone, 70), backgroundColor: fColors.card },
                pressed && !on && { backgroundColor: toneWash(fColors, day.tone, 10) },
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
            accessibilityLabel={`${day.label}${questNote}`}
            accessibilityState={disabled ? { disabled: true } : undefined}
            style={[
              styles.slot,
              { borderWidth: 1, borderColor: toneWash(fColors, day.tone, 45), backgroundColor: toneWash(fColors, day.tone, 22) },
              disabled && day.state === 'ahead' && styles.slotOff,
            ]}
          >
            {icon}
          </View>
        )}
        {quest ? (
          <View style={styles.questBadge} pointerEvents="none">
            <QuestMark done={quest === 'done'} size={10} />
          </View>
        ) : null}
      </View>
      <Text numberOfLines={1} style={[styles.mark, (day.state === 'past' || day.open) && styles.markPast]}>
        {day.mark}
      </Text>
    </View>
  );
}

// ── 활동 고르기 ─────────────────────────────────────────────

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
              const sign = act.hint && act.hint.value > 0 ? '+' : '';
              const hint = act.hint ? `${statNames[act.hint.stat]} ${sign}${act.hint.value}` : '';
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
  questBadge: {
    position: 'absolute',
    top: -4,
    right: -4,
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
