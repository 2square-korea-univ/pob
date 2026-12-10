/**
 * 계획 — 오늘 (시안 F planner.html): 끝난 계획 묻기 카드, 계획과 실제 시간표, 계획 더하기, 오늘 돌아보기.
 */
import React, { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, StyleSheet, View } from 'react-native';

import { Text, TextInput } from '@/components/common/ScaledText';
import { FButton, FCard, GainChip } from '@/components/f';
import { LineIcon } from '@/components/f/LineIcon';
import { QuestToken } from '@/components/quest/QuestArt';
import { QuestChips } from '@/components/quest/QuestChips';
import { QuestHint } from '@/components/quest/QuestHint';
import { ACTS, ASK_COPY, DURATIONS, PlanIconName } from '@/data/planActs';
import type { HeroMood } from '@/services/heroMood';
import type { AdventureResult } from '@/types';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { josa, PLAN_BONUS_RULES, PLAN_TITLE_MAX, planActSkillLevel, planBonusOf, planFromRecordText, topStatGain, type NewPlan, type Plan, type PlanActKey, type Quest, type QuestTouch } from '../../../packages/shared/src';
import { useAppState } from '@/state/AppState';

import { ActualBlock, clockDigits, clockLabel, durationLabel, Lane, PlanSlot, TimeBlock, TodayModel } from './model';
import { HOUR_HEIGHT, HOUR_LABEL, hourHiddenByNow, NOW_TAG } from './nowLine';
import { HeroFace, IconTile, SecHead, toneInk, toneWash, Unfold, useGainLabel } from './parts';
import { PlanBonusChip } from './PlanBonus';

// ── 묻기 카드 ───────────────────────────────────────────────

/** "21시부터 30분 계획" / "어제 저녁 계획" */
function askSub(plan: Plan, today: string): string {
  const day = plan.date === today ? '' : '어제 ';
  const when = plan.part === 'evening' ? `${day}저녁 계획` : `${day}${clockLabel(plan.startMin)}부터 ${durationLabel(plan.endMin - plan.startMin)} 계획`;
  return `${when}, 어떻게 보냈어요?`;
}

interface AskProps {
  plan: Plan;
  /** 화면에 쓰는 계획 이름 (퀘스트 계획이면 퀘스트 이름, model planName) */
  name: string;
  /** 이 계획을 넣은 퀘스트 (판에 있을 때만) — 무엇을 하기로 했는지 펼쳐 볼 수 있게 */
  quest: Quest | null;
  today: string;
  altOpen: boolean;
  busy: boolean;
  /** 하나 더 물을 계획이 있으면 그 수 */
  more: number;
  onAnswer: (result: 'kept' | 'skipped') => void;
  onChanged: (text: string) => void;
  onToggleAlt: () => void;
}

export function AskCard({ plan, name, quest, today, altOpen, busy, more, onAnswer, onChanged, onToggleAlt }: AskProps) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const [text, setText] = useState('');
  const act = ACTS[plan.act];
  const line = text.trim();
  const title = `${name} 시간이 끝났어요`;

  return (
    <FCard>
      <View style={styles.askHead}>
        {quest ? (
          <View style={styles.questTile}>
            <QuestToken themeId={quest.themeId} size={32} />
          </View>
        ) : (
          <IconTile icon={act.icon} tone={act.tone} />
        )}
        <View style={styles.flex}>
          <Text style={styles.askTitle} accessibilityRole="header">
            {title}
          </Text>
          <Text style={styles.askSub}>{askSub(plan, today)}</Text>
          {quest ? <QuestHint quest={quest} /> : null}
        </View>
      </View>
      <View style={styles.askBtns} accessibilityLabel={title}>
        <FButton size="md" label="그대로 했어" tone="ink" disabled={busy} onPress={() => onAnswer('kept')} style={styles.flex} />
        <FButton size="md" tone="line" label="바꿔서 했어" disabled={busy} expanded={altOpen} onPress={onToggleAlt} style={styles.flex} />
        <FButton size="md" tone="line" label="못 했어" disabled={busy} onPress={() => onAnswer('skipped')} style={styles.flex} />
      </View>
      {altOpen ? (
        <View style={styles.alt}>
          <Text style={styles.altQ}>{ASK_COPY.altQ}</Text>
          <View style={styles.pills}>
            {ASK_COPY.altChoices.map((c) => (
              <Pill key={c.label} label={c.label} icon={c.icon} color={toneInk(fColors, c.tone, 70)} onPress={() => setText(c.text)} hint="한 줄 칸에 채워요" />
            ))}
          </View>
          <View style={styles.altRow}>
            <Field
              value={text}
              onChangeText={setText}
              placeholder={ASK_COPY.altPlaceholder}
              accessibilityLabel="대신 한 일 한 줄"
              onSubmitEditing={() => line && !busy && onChanged(line)}
              style={styles.flex}
            />
            <FButton
              size="sm"
              tone="ink"
              label="남기기"
              disabled={!line || busy}
              onPress={() => onChanged(line)}
              accessibilityHint="이 한 줄로 기록을 남겨요"
            />
          </View>
        </View>
      ) : null}
      {busy ? (
        <View style={styles.busy}>
          <ActivityIndicator color={fColors.ink2} />
          <Text style={styles.hintText}>기록으로 옮기는 중이에요</Text>
        </View>
      ) : (
        <Text style={styles.hint}>{more > 0 ? `${ASK_COPY.hint} 물어볼 계획이 ${more}개 더 있어요.` : ASK_COPY.hint}</Text>
      )}
    </FCard>
  );
}

/** 방금 답한 것 (시안 "기록했어요" 줄) */
export type LastAnswer =
  | { kind: 'generated'; plan: Plan; line: string; adventure: AdventureResult }
  | { kind: 'linked'; plan: Plan; quests: readonly QuestTouch[]; bonusXp: number }
  | { kind: 'skipped'; plan: Plan }
  | { kind: 'queued'; plan: Plan; result: 'kept' | 'changed' };

export function DoneCard({ answer, name, onUndo }: { answer: LastAnswer; /** 화면에 쓰는 계획 이름 (model planName) */ name: string; onUndo?: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const gainLabel = useGainLabel();
  const text =
    answer.kind === 'generated'
      ? `${josa(answer.line, '을', '를')} 기록으로 남겼어요`
      : answer.kind === 'linked'
        ? `${josa(name, '은', '는')} 이미 남긴 기록에 함께 담았어요`
        : answer.kind === 'skipped'
          ? `${name} 시간은 쉰 시간으로 남겼어요`
          : '연결되면 기록으로 남길게요';
  const top = answer.kind === 'generated' ? topStatGain(answer.adventure.statDeltas) : undefined;
  // 계획 완수 보너스는 경험치 칩 옆에 따로
  const bonusXp = answer.kind === 'generated' ? planBonusOf(answer.adventure) : answer.kind === 'linked' ? answer.bonusXp : 0;
  const recordXp = answer.kind === 'generated' ? answer.adventure.xpGained - bonusXp : 0;
  return (
    <FCard style={styles.doneCard}>
      <View style={styles.done} accessibilityLiveRegion="polite">
        <View style={styles.doneLine}>
          <LineIcon name={answer.kind === 'queued' ? 'clock' : 'check'} color={fColors.focus} />
          <Text style={[fType.bodyBold, styles.flex]}>{text}</Text>
        </View>
        {answer.kind === 'generated' || onUndo || bonusXp > 0 ? (
          <View style={styles.doneFoot}>
            <View style={styles.gainsRow}>
              {top ? <GainChip label={gainLabel(top.delta, top.key)} stat={top.key} /> : null}
              {recordXp > 0 ? <GainChip label={gainLabel(recordXp)} xp /> : null}
              {bonusXp > 0 ? <PlanBonusChip xp={bonusXp} got size="md" /> : null}
            </View>
            {onUndo ? (
              <Pressable accessibilityRole="button" accessibilityLabel="되돌리기" accessibilityHint="답하기 전으로 돌아가요" onPress={onUndo} style={styles.link}>
                <Text style={styles.linkText}>되돌리기</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {answer.kind === 'linked' ? <QuestChips touches={answer.quests} /> : null}
        {answer.kind === 'generated' && answer.adventure.quests?.length ? <QuestChips touches={answer.adventure.quests} /> : null}
      </View>
    </FCard>
  );
}

function Pill({
  label,
  icon,
  color,
  onPress,
  hint,
  on,
}: {
  label: string;
  icon?: PlanIconName;
  color?: string;
  onPress: () => void;
  hint?: string;
  on?: boolean;
}) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={on === undefined ? undefined : { selected: on }}
      hitSlop={{ top: 2, bottom: 2 }}
      onPress={onPress}
      style={({ pressed }) => [styles.pill, on && styles.pillOn, pressed && styles.pillPressed]}
    >
      {icon ? <LineIcon name={icon} size={16} color={color} /> : null}
      <Text style={on ? fType.labelBold : fType.label}>{label}</Text>
    </Pressable>
  );
}

/** 한 줄 입력칸 (카드 위) */
function Field({
  style,
  ...props
}: React.ComponentProps<typeof TextInput> & { style?: React.ComponentProps<typeof View>['style'] }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.field, focused && styles.fieldOn, style]}>
      <TextInput
        {...props}
        placeholderTextColor={fColors.muted}
        maxLength={props.maxLength ?? 200}
        returnKeyType="done"
        autoComplete="off"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={styles.input}
      />
    </View>
  );
}

// ── 계획과 실제 ─────────────────────────────────────────────

/** 1시간 칸 높이 (planner.css --hour) — 30분이 25로 그려진다 */
const HOUR = HOUR_HEIGHT;

/** 판에 있는 퀘스트 (계획의 questId → 퀘스트). 퀘스트가 지나가면 빠져 표시도 조용히 빠진다 */
export type QuestMarks = ReadonlyMap<string, Quest>;

/** 계획의 퀘스트 (판에 있을 때만) */
export function questOf(marks: QuestMarks | undefined, questId: string | null | undefined): Quest | null {
  return (questId ? marks?.get(questId) : undefined) ?? null;
}

interface TimelineProps {
  model: TodayModel;
  questMarks?: QuestMarks;
  /** 퀘스트 표시의 읽어 주는 말 ("의뢰") */
  questWord?: string;
  pressed: string | null;
  onPress: (slot: PlanSlot) => void;
  onAdd: () => void;
  onRemove: (slot: PlanSlot) => void;
  adding: boolean;
}

export function Timeline({ model, pressed, onPress, onAdd, onRemove, adding, questMarks, questWord = '퀘스트' }: TimelineProps) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const top = (min: number) => ((min - model.dayStart) * HOUR) / 60;
  // 겹친 칸은 나란히 (cols칸 중 col번째)
  const box = (b: TimeBlock & Lane) => ({
    top: top(b.start) + 1,
    height: Math.max(20, (b.dur * HOUR) / 60 - 3),
    ...(b.cols > 1 && { left: `${(100 * b.col) / b.cols}%` as const, right: undefined, width: `${100 / b.cols - 1}%` as const }),
  });
  const chosen = model.slots.find((s) => s.id === pressed && s.plan.status === 'planned');
  // 퀘스트로 넣은 칸을 고르면 그 아래에서 무엇을 하기로 했는지 펼쳐 볼 수 있다 (칸마다 새로 접힌 채)
  const chosenQuest = chosen?.plan.questId ? (questMarks?.get(chosen.plan.questId) ?? null) : null;
  const showNow = model.nowMin >= model.dayStart && model.nowMin <= model.dayStart + model.hours * 60;
  const hiddenHour = showNow ? hourHiddenByNow(model.nowMin, model.dayStart, model.hours) : null;

  return (
    <FCard>
      <SecHead title="계획과 실제" sub={model.slots.length ? '계획 칸을 눌러 미리 보기' : undefined} />
      {model.empty ? (
        <View style={styles.empty}>
          <Text style={fType.body}>오늘 계획이 아직 없어요.</Text>
          <Text style={styles.hintText}>한 칸 넣으면 윤슬이 그 뒤 모습을 미리 보여 줘요.</Text>
        </View>
      ) : (
        <>
          <View style={styles.cols} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <View style={styles.hourCol} />
            <Text style={[fType.caption, styles.flex]}>계획</Text>
            <Text style={[fType.caption, styles.flex]}>실제</Text>
          </View>
          <View style={[styles.grid, { height: HOUR * model.hours }]}>
            {Array.from({ length: model.hours }, (_, h) => (
              <View key={h} style={[styles.hourLine, { top: h * HOUR }]}>
                {h === hiddenHour ? null : <Text style={[fType.micro, styles.hourText]}>{`${model.dayStart / 60 + h}시`}</Text>}
              </View>
            ))}
            <View style={styles.hourCol} />
            <View style={styles.lane} accessibilityLabel="계획">
              {model.slots.map((slot) => (
                <PlanBlock
                  key={slot.id}
                  slot={slot}
                  box={box(slot)}
                  on={pressed === slot.id}
                  onPress={() => onPress(slot)}
                  quest={questOf(questMarks, slot.plan.questId)}
                  questWord={questWord}
                />
              ))}
            </View>
            <View style={styles.lane} accessibilityLabel="실제로 한 일">
              {model.actuals.map((b) =>
                b.kind === 'wait' ? (
                  <View key={b.id} style={[styles.blkBox, box(b)]}>
                    <View style={[styles.blk, styles.wait]} accessibilityLabel={`${clockLabel(b.start)}, 아직 답하지 않았어요`}>
                      <Text style={[styles.blkText, styles.waitText]}>{b.label}</Text>
                    </View>
                  </View>
                ) : (
                  <Unfold key={b.id} style={[styles.blkBox, box(b)]}>
                    <RealBlock block={b} />
                  </Unfold>
                ),
              )}
            </View>
            {showNow ? (
              <View style={[styles.now, { top: top(model.nowMin) }]}>
                <View style={styles.nowTag}>
                  <Text style={styles.nowText}>{clockDigits(model.nowMin)}</Text>
                </View>
              </View>
            ) : null}
          </View>
        </>
      )}
      {chosen ? (
        <View style={styles.chosenWrap}>
          <View style={styles.chosen}>
            {chosenQuest ? <QuestToken themeId={chosenQuest.themeId} size={16} done={chosenQuest.status === 'completed'} /> : null}
            <Text style={[fType.label, styles.flex]} numberOfLines={1}>
              {`${chosen.label} · ${clockDigits(chosen.start)}–${clockDigits(chosen.start + chosen.dur)}`}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${chosen.label} 계획 지우기`}
              onPress={() => onRemove(chosen)}
              style={styles.link}
            >
              <Text style={styles.linkText}>지우기</Text>
            </Pressable>
          </View>
          {chosenQuest && chosenQuest.status === 'active' ? <QuestHint key={chosen.id} quest={chosenQuest} /> : null}
        </View>
      ) : null}
      {adding ? null : (
        <FButton
          size="md"
          tone="line"
          textSize={15}
          label="계획 더하기"
          icon={<LineIcon name="plus" size={18} />}
          onPress={onAdd}
          style={styles.addBtn}
          accessibilityHint="오늘 할 일을 시간표에 넣어요"
        />
      )}
    </FCard>
  );
}

function PlanBlock({
  slot,
  box,
  on,
  onPress,
  quest,
  questWord,
}: {
  slot: PlanSlot;
  box: object;
  on: boolean;
  onPress: () => void;
  /** 이 계획을 넣은 퀘스트 (판에 있을 때만) — 종이 칸에 표식 */
  quest: Quest | null;
  questWord: string;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const status =
    slot.plan.status === 'kept'
      ? '그대로 했어요'
      : slot.plan.status === 'changed'
        ? '바꿔서 했어요'
        : slot.plan.status === 'skipped'
          ? '쉰 시간으로 남았어요'
          : slot.ask
            ? '아직 답하지 않았어요'
            : '';
  const questDone = quest?.status === 'completed';
  const questNote = quest ? `, ${questWord} ${questDone ? '달성' : '계획'}` : '';
  const bonus =
    slot.plan.status === 'planned'
      ? { xp: PLAN_BONUS_RULES.xp, got: false }
      : (slot.plan.bonusXp ?? 0) > 0
        ? { xp: slot.plan.bonusXp!, got: true }
        : null;
  const bonusNote = bonus ? (bonus.got ? `, 완수 보너스 +${bonus.xp}` : `, 끝내면 +${bonus.xp}`) : '';
  const label = `계획 ${clockLabel(slot.start)} ${slot.label} ${durationLabel(slot.dur)}${questNote}${status ? `, ${status}` : ''}${bonusNote}${slot.unsent ? ', 연결되면 보내요' : ''}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={label}
      accessibilityHint={on ? '다시 누르면 지금 모습으로 돌아와요' : '누르면 이 계획 뒤 윤슬 모습을 미리 봐요'}
      hitSlop={{ top: 4, bottom: 4 }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.blkBox,
        box,
        styles.blk,
        quest
          ? { borderWidth: on ? 2 : 1.5, borderStyle: 'solid', borderColor: on ? fColors.ink : fColors.noteEdge, backgroundColor: fColors.note }
          : on
            ? { borderWidth: 2, borderStyle: 'solid', borderColor: fColors.ink, backgroundColor: toneWash(fColors, slot.tone, 16) }
            : { borderWidth: 1.5, borderStyle: 'dashed', borderColor: toneWash(fColors, slot.tone, 70), backgroundColor: fColors.card },
        pressed && !on && !quest && { backgroundColor: toneWash(fColors, slot.tone, 10) },
        pressed && styles.blkPressed,
      ]}
    >
      {/* 퀘스트 계획은 그 표식 (종이 칸). 나란히 놓인 좁은 칸은 활동 그림을 빼서 글자 자리를 넓힌다 */}
      {quest ? (
        <QuestToken themeId={quest.themeId} size={16} done={questDone} />
      ) : slot.cols > 1 ? null : (
        <LineIcon name={slot.icon} size={14} color={toneInk(fColors, slot.tone, 72)} />
      )}
      <Text numberOfLines={1} style={[styles.blkText, on ? styles.blkTextOn : quest ? styles.blkTextQuest : styles.blkTextPlan]}>
        {slot.label}
      </Text>
      {/* 끝내면 받는 완수 보너스 (열린 계획) · 받은 보너스 (끝낸 계획) — 좁은 칸에는 빼고 읽어 주는 말에만 */}
      {bonus && slot.cols === 1 ? (
        <Text style={styles.blkBonus}>
          {bonus.got ? '✓' : ''}+{bonus.xp}
        </Text>
      ) : null}
      {slot.unsent ? <LineIcon name="clock" size={12} color={fColors.muted} /> : null}
    </Pressable>
  );
}

function RealBlock({ block }: { block: ActualBlock }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  return (
    <View
      accessibilityLabel={`실제 ${clockLabel(block.start)}부터 ${durationLabel(block.dur)}, ${block.label}`}
      style={[
        styles.blk,
        styles.fill,
        { borderWidth: 1, borderColor: toneWash(fColors, block.tone, 45), backgroundColor: toneWash(fColors, block.tone, 22) },
      ]}
    >
      {block.cols > 1 ? null : <LineIcon name={block.icon} size={14} color={toneInk(fColors, block.tone, 72)} />}
      <Text numberOfLines={1} style={styles.blkText}>
        {block.label}
      </Text>
    </View>
  );
}

// ── 계획 더하기 ─────────────────────────────────────────────

/** 지금 다음 30분 칸 (끝이 자정을 넘지 않게) */
function nextHalfHour(nowMin: number, dur: number): number {
  return Math.min(Math.ceil((nowMin + 1) / 30) * 30, 24 * 60 - dur);
}

/**
 * 시작(30분씩 앞뒤로)과 길이 고르기 — 계획 더하기와 퀘스트 "계획에 넣기"(오늘 남은 시간)가 같이 쓴다.
 * minStart가 있으면 그보다 앞으로는 못 간다 (지난 시각에 넣지 않게).
 */
export function PlanTimeFields({
  start,
  dur,
  minStart = 0,
  onChange,
}: {
  start: number;
  dur: number;
  minStart?: number;
  onChange: (next: { start: number; dur: number }) => void;
}) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const clamp = (s: number, d: number) => Math.max(minStart, Math.min(24 * 60 - d, s));
  const move = (by: number) => onChange({ start: clamp(start + by, dur), dur });
  const chooseDur = (d: number) => onChange({ start: clamp(start, d), dur: d });
  return (
    <>
      <View style={styles.timeRow}>
        <Text style={[styles.label, styles.timeLabel]}>시작</Text>
        <Step label="30분 앞으로" glyph="−" onPress={() => move(-30)} />
        <Text style={[fType.figure, styles.clock]} accessibilityLabel={`시작 ${clockLabel(start)}`}>
          {clockDigits(start)}
        </Text>
        <Step label="30분 뒤로" glyph="+" onPress={() => move(30)} />
      </View>
      <Text style={styles.label}>얼마나</Text>
      <View style={styles.pills}>
        {DURATIONS.map((d) => (
          <Pill key={d} label={durationLabel(d)} on={d === dur} onPress={() => chooseDur(d)} />
        ))}
      </View>
    </>
  );
}

/** 시작·끝을 30분씩 — 끝은 시작보다 30분 이상 뒤, 자정까지 */
const WHEN_STEP = 30;
const DAY_END = 24 * 60;

/**
 * "언제부터 언제까지 할 거야?" — 시작과 끝 (계획 더하기와 할 일 기록의 결과 화면이 같이 쓴다).
 * 시작을 옮기면 길이를 지킨 채 함께 옮기고, 끝은 끝만 옮긴다.
 */
export function PlanWhenFields({
  start,
  end,
  onChange,
}: {
  start: number;
  end: number;
  onChange: (next: { start: number; end: number }) => void;
}) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const moveStart = (by: number) => {
    const s = Math.max(0, Math.min(DAY_END - WHEN_STEP, start + by));
    const e = Math.min(DAY_END, s + (end - start));
    onChange({ start: s, end: Math.max(e, s + WHEN_STEP) });
  };
  const moveEnd = (by: number) => onChange({ start, end: Math.max(start + WHEN_STEP, Math.min(DAY_END, end + by)) });
  return (
    <>
      <Text style={styles.label}>언제부터 언제까지 할 거야?</Text>
      <View style={styles.timeRow}>
        <Text style={[styles.label, styles.timeLabel]}>시작</Text>
        <Step label="시작 30분 앞으로" glyph="−" onPress={() => moveStart(-WHEN_STEP)} />
        <Text style={[fType.figure, styles.clock]} accessibilityLabel={`시작 ${clockLabel(start)}`}>
          {clockDigits(start)}
        </Text>
        <Step label="시작 30분 뒤로" glyph="+" onPress={() => moveStart(WHEN_STEP)} />
      </View>
      <View style={styles.timeRow}>
        <Text style={[styles.label, styles.timeLabel]}>끝</Text>
        <Step label="끝 30분 앞으로" glyph="−" onPress={() => moveEnd(-WHEN_STEP)} />
        <Text style={[fType.figure, styles.clock]} accessibilityLabel={`끝 ${clockLabel(end % DAY_END)}`}>
          {clockDigits(end)}
        </Text>
        <Step label="끝 30분 뒤로" glyph="+" onPress={() => moveEnd(WHEN_STEP)} />
      </View>
    </>
  );
}

/**
 * 계획 더하기 — 할 일을 한 줄로 쓰고 언제부터 언제까지만 고른다. 활동은 고르지 않고 글에서 알아본다
 * (할 일 기록과 같은 planFromRecordText — 알아본 활동은 그림·숙련도 레벨로만 보인다).
 */
export function AddPlanCard({
  today,
  nowMin,
  onSave,
  onClose,
}: {
  today: string;
  nowMin: number;
  onSave: (plan: Omit<NewPlan, 'id'>) => void;
  onClose: () => void;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const { skills } = useAppState();
  const [title, setTitle] = useState('');
  const [time, setTime] = useState(() => {
    const start = nextHalfHour(nowMin, 60);
    return { start, end: start + 60 };
  });
  const name = title.trim();
  const act: PlanActKey = name ? planFromRecordText(name, today).act : 'other';
  const level = planActSkillLevel(act, skills);

  return (
    <Unfold>
      <FCard>
        <SecHead title="계획 더하기" sub="오늘" />
        <Text style={styles.label}>뭘 할 거야?</Text>
        <Field value={title} onChangeText={setTitle} placeholder="스쿼시" maxLength={PLAN_TITLE_MAX} accessibilityLabel="할 일" />
        {act !== 'other' ? (
          <View style={styles.actSeen} accessibilityLabel={`알아본 활동 ${ACTS[act].name}${level ? ` 레벨 ${level}` : ''}`}>
            <LineIcon name={ACTS[act].icon} size={14} color={toneInk(fColors, ACTS[act].tone, 72)} />
            <Text style={styles.hintText}>{level ? `${ACTS[act].name} Lv ${level}` : ACTS[act].name}</Text>
          </View>
        ) : null}
        <PlanWhenFields start={time.start} end={time.end} onChange={setTime} />
        <View style={styles.bonusRow}>
          <PlanBonusChip xp={PLAN_BONUS_RULES.xp} />
        </View>
        <View style={styles.addRow}>
          <FButton size="md" tone="line" label="닫기" onPress={onClose} style={styles.flex} />
          <FButton
            size="md"
            tone="ink"
            label="계획 넣기"
            disabled={!name}
            onPress={() => onSave({ date: today, startMin: time.start, endMin: time.end, part: null, act, title: name })}
            style={styles.flex}
            accessibilityHint={`${clockLabel(time.start)}부터 ${durationLabel(time.end - time.start)} 계획을 저장해요`}
          />
        </View>
      </FCard>
    </Unfold>
  );
}

function Step({ label, glyph, onPress }: { label: string; glyph: string; onPress: () => void }) {
  const styles = useFStyles(makeStyles);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [styles.step, pressed && styles.pillPressed]}
    >
      <Text style={styles.stepText}>{glyph}</Text>
    </Pressable>
  );
}

// ── 불러오는 중 · 못 불러옴 · 오프라인 ─────────────────────────────

export function PlanStateCard({ state, onRetry }: { state: 'loading' | 'error'; onRetry: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  if (state === 'loading') {
    return (
      <FCard>
        <View style={styles.busy} accessibilityLiveRegion="polite">
          <ActivityIndicator color={fColors.ink2} />
          <Text style={fType.body}>계획을 불러오는 중이에요</Text>
        </View>
      </FCard>
    );
  }
  return (
    <FCard>
      <Text style={fType.bodyBold} accessibilityLiveRegion="polite">
        계획을 불러오지 못했어요
      </Text>
      <Text style={styles.hintText}>잠시 뒤에 다시 불러올게요. 지금 넣는 계획은 기기에 두었다가 보내요.</Text>
      <FButton size="md" tone="line" label="다시 불러오기" onPress={onRetry} style={styles.addBtn} />
    </FCard>
  );
}

// ── 돌아보기 ───────────────────────────────────────────────

export function RetroCard({
  title,
  text,
  mood,
  carry,
}: {
  title: string;
  text: string;
  mood: HeroMood;
  carry?: { done: boolean; onPress: () => void; label: string; doneLabel: string };
}) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  return (
    <FCard>
      <SecHead title={title} sub="윤슬의 한마디" />
      <View style={styles.react}>
        <HeroFace mood={mood} />
        <Text style={[fType.body, styles.flex]}>{text}</Text>
      </View>
      {carry ? (
        <FButton
          size="md"
          tone="line"
          textSize={15}
          label={carry.done ? carry.doneLabel : carry.label}
          done={carry.done}
          onPress={carry.onPress}
          style={styles.carry}
        />
      ) : null}
    </FCard>
  );
}

const NOW_TAG_TEXT = 11;
const NOW_TAG_LINE = NOW_TAG.height;
const BLOCK_RADIUS = 9;
const FIELD_H = 44;

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  questTile: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: fColors.noteEdge,
    backgroundColor: fColors.note,
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  doneCard: {
    paddingVertical: fSpace.md,
  },
  done: {
    gap: fSpace.sm,
  },
  doneLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  doneFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: fSpace.sm,
  },
  gainsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: fSpace.xs,
    flexShrink: 1,
  },
  link: {
    minHeight: 44,
    paddingHorizontal: fSpace['2xs'],
    justifyContent: 'center',
  },
  linkText: {
    ...fType.label,
    color: fColors.ink2,
    textDecorationLine: 'underline',
  },
  askHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.sm,
  },
  askTitle: {
    ...fType.section,
  },
  askSub: {
    ...fType.label,
    color: fColors.ink2,
  },
  askBtns: {
    flexDirection: 'row',
    gap: fSpace.xs,
    marginTop: fSpace.md,
  },
  alt: {
    gap: fSpace.xs,
    marginTop: fSpace.sm,
  },
  altQ: {
    ...fType.label,
    color: fColors.ink2,
  },
  altRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  pills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: fSpace.xs,
    flexShrink: 1,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
    minHeight: 40,
    paddingHorizontal: fSpace.sm,
    borderRadius: fRadius.pill,
    borderWidth: 1,
    borderColor: fColors.rule,
    backgroundColor: fColors.card,
  },
  pillOn: {
    borderWidth: 2,
    borderColor: fColors.ink,
    paddingHorizontal: fSpace.sm - 1,
  },
  pillPressed: {
    backgroundColor: fColors.track,
    borderColor: fColors.muted,
    transform: [{ translateY: 1 }],
  },
  field: {
    height: FIELD_H,
    justifyContent: 'center',
    borderRadius: fRadius.chip + 4,
    borderWidth: 1,
    borderColor: fColors.muted,
    backgroundColor: fColors.card,
  },
  fieldOn: {
    borderWidth: 2,
    borderColor: fColors.focus,
  },
  input: {
    flex: 1,
    paddingHorizontal: fSpace.sm,
    fontFamily: fFonts.body,
    fontSize: 16,
    color: fColors.ink,
    ...Platform.select({ web: { outlineStyle: 'solid' as const, outlineWidth: 0 }, default: {} }),
  },
  hint: {
    ...fType.caption,
    marginTop: fSpace.sm,
  },
  hintText: {
    ...fType.caption,
    color: fColors.ink2,
  },
  busy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
    marginTop: fSpace.sm,
  },
  empty: {
    gap: fSpace['2xs'],
    paddingVertical: fSpace.xs,
  },
  label: {
    ...fType.label,
    color: fColors.ink2,
    marginTop: fSpace.sm,
    marginBottom: fSpace['2xs'],
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
    marginTop: fSpace.xs,
  },
  timeLabel: {
    width: 36,
    marginTop: 0,
    marginBottom: 0,
  },
  clock: {
    minWidth: 64,
    textAlign: 'center',
  },
  step: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: fColors.rule,
    backgroundColor: fColors.card,
  },
  stepText: {
    fontFamily: fFonts.bold,
    fontSize: 20,
    lineHeight: 22,
    color: fColors.ink,
  },
  addRow: {
    flexDirection: 'row',
    gap: fSpace.xs,
    marginTop: fSpace.md,
  },
  actSeen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
    marginTop: fSpace['2xs'],
  },
  bonusRow: {
    flexDirection: 'row',
    marginTop: fSpace.sm,
  },
  blkBonus: {
    ...fType.caption,
    fontFamily: fFonts.figure,
    color: fColors.ink2,
    lineHeight: 16,
  },
  addBtn: {
    marginTop: fSpace.sm,
  },
  chosenWrap: {
    marginTop: fSpace.xs,
    paddingTop: fSpace['2xs'],
    borderTopWidth: 1,
    borderTopColor: fColors.rule,
  },
  chosen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.sm,
  },
  cols: {
    flexDirection: 'row',
    gap: fSpace.xs,
    marginBottom: fSpace['2xs'],
  },
  hourCol: {
    width: 40,
  },
  grid: {
    flexDirection: 'row',
    gap: fSpace.xs,
  },
  hourLine: {
    pointerEvents: 'none',
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopWidth: 1,
    borderTopColor: fColors.rule,
  },
  hourText: {
    position: 'relative',
    top: HOUR_LABEL.top,
  },
  lane: {
    flex: 1,
    position: 'relative',
  },
  blkBox: {
    position: 'absolute',
    left: 0,
    right: 0,
  },
  blk: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
    paddingHorizontal: fSpace.xs,
    borderRadius: BLOCK_RADIUS,
    overflow: 'hidden',
  },
  fill: {
    flex: 1,
  },
  blkPressed: {
    transform: [{ scale: 0.98 }],
  },
  blkText: {
    ...fType.caption,
    color: fColors.ink,
    lineHeight: 16,
    flexShrink: 1,
  },
  blkTextQuest: {
    fontFamily: fType.labelBold.fontFamily,
    color: fColors.noteInk,
  },
  blkTextPlan: {
    color: fColors.ink2,
  },
  blkTextOn: {
    fontFamily: fFonts.bold,
  },
  wait: {
    flex: 1,
    justifyContent: 'center',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: fColors.muted,
    backgroundColor: fColors.paper,
  },
  waitText: {
    color: fColors.muted,
  },
  now: {
    pointerEvents: 'none',
    position: 'absolute',
    left: 0,
    right: 0,
    borderTopWidth: 2,
    borderTopColor: fColors.ink,
    zIndex: 5,
  },
  nowTag: {
    position: 'absolute',
    left: 0,
    top: -NOW_TAG.lift,
    paddingHorizontal: fSpace['2xs'],
    borderRadius: 6,
    backgroundColor: fColors.solid,
  },
  nowText: {
    fontFamily: fFonts.body,
    fontSize: NOW_TAG_TEXT,
    lineHeight: NOW_TAG_LINE,
    color: fColors.onSolid,
  },
  react: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.sm,
  },
  carry: {
    marginTop: fSpace.md,
  },
});

