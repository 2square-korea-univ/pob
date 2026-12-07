/**
 * 계획 — 오늘 (시안 F planner.html): 끝난 칸 묻기 카드, 계획과 실제 시간표, 오늘 돌아보기.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FButton, FCard, GainChip } from '@/components/f';
import {
  ALT_CHOICES,
  ANSWER_XP,
  ANSWERS,
  ASK,
  AnswerKey,
  PLAN_DAY_START_MIN,
  PLAN_HOURS,
  PlanSlot,
  TimeBlock,
} from '@/data/planMock';
import type { HeroMood } from '@/services/heroMood';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

import { clockDigits, clockLabel, durationLabel, TodayModel } from './model';
import { LineIcon } from '@/components/f/LineIcon';
import { HeroFace, IconTile, SecHead, toneInk, toneWash, Unfold, useGainLabel } from './parts';

// ── 묻기 카드 ───────────────────────────────────────────────

interface AskProps {
  answer: AnswerKey | null;
  altOpen: boolean;
  onAnswer: (key: AnswerKey) => void;
  onToggleAlt: () => void;
  onUndo: () => void;
  onWrite: () => void;
}

export function AskCard({ answer, altOpen, onAnswer, onToggleAlt, onUndo, onWrite }: AskProps) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const gainLabel = useGainLabel();
  if (answer) {
    const a = ANSWERS[answer];
    return (
      <FCard style={styles.doneCard}>
        <View style={styles.done} accessibilityLiveRegion="polite">
          <View style={styles.doneLine}>
            <LineIcon name="check" color={fColors.focus} />
            <Text style={fType.bodyBold}>{a.done}</Text>
          </View>
          <View style={styles.doneFoot}>
            <View style={styles.gainsRow}>
              <GainChip label={gainLabel(a.gain.value, a.gain.stat)} stat={a.gain.stat} />
              <GainChip label={gainLabel(ANSWER_XP)} xp />
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="되돌리기"
              accessibilityHint="답하기 전으로 돌아가요"
              onPress={onUndo}
              style={styles.link}
            >
              <Text style={styles.linkText}>되돌리기</Text>
            </Pressable>
          </View>
        </View>
      </FCard>
    );
  }

  return (
    <FCard>
      <View>
        <View style={styles.askHead}>
          <IconTile icon="music" tone="emotion" />
          <View style={styles.flex}>
            <Text style={styles.askTitle} accessibilityRole="header">
              {ASK.title}
            </Text>
            <Text style={styles.askSub}>{ASK.sub}</Text>
          </View>
        </View>
        <View style={styles.askBtns} accessibilityLabel={ASK.title}>
          <FButton size="md" label="그대로 했어" tone="ink" onPress={() => onAnswer('kept')} style={styles.flex} />
          <FButton size="md" tone="line" label="바꿔서 했어" expanded={altOpen} onPress={onToggleAlt} style={styles.flex} />
          <FButton size="md" tone="line" label="못 했어" onPress={() => onAnswer('skipped')} style={styles.flex} />
        </View>
        {altOpen ? (
          <View style={styles.alt}>
            <Text style={styles.altQ}>대신 무엇을 했어요?</Text>
            <View style={styles.pills}>
              {ALT_CHOICES.map((c) => (
                <Pill key={c.key} label={c.label} icon={c.icon} color={toneInk(fColors, c.tone, 70)} onPress={() => onAnswer(c.key)} />
              ))}
              <Pill label="직접 쓰기" icon="pen" color={toneInk(fColors, 'muted', 70)} onPress={onWrite} hint="오늘 탭에서 한 줄로 써요" />
            </View>
          </View>
        ) : null}
        <Text style={styles.hint}>{ASK.hint}</Text>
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
}: {
  label: string;
  icon: React.ComponentProps<typeof LineIcon>['name'];
  color: string;
  onPress: () => void;
  hint?: string;
}) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      hitSlop={{ top: 2, bottom: 2 }}
      onPress={onPress}
      style={({ pressed }) => [styles.pill, pressed && styles.pillPressed]}
    >
      <LineIcon name={icon} size={16} color={color} />
      <Text style={fType.label}>{label}</Text>
    </Pressable>
  );
}

// ── 계획과 실제 ─────────────────────────────────────────────

/** 1시간 칸 높이 (planner.css --hour) — 30분이 25로 그려진다 */
const HOUR = 56;
const top = (min: number) => (min * HOUR) / 60;

interface TimelineProps {
  model: TodayModel;
  pressed: string | null;
  answered: boolean;
  onPress: (slot: PlanSlot) => void;
}

export function Timeline({ model, pressed, answered, onPress }: TimelineProps) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const nowOffset = model.nowOffset;
  return (
    <FCard>
      <SecHead title="계획과 실제" sub="계획 칸을 눌러 미리 보기" />
      <View style={styles.cols} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        <View style={styles.hourCol} />
        <Text style={[fType.caption, styles.flex]}>계획</Text>
        <Text style={[fType.caption, styles.flex]}>실제</Text>
      </View>
      <View style={styles.grid}>
        {Array.from({ length: PLAN_HOURS }, (_, h) => (
          <View key={h} style={[styles.hourLine, { top: h * HOUR }]}>
            <Text style={[fType.micro, styles.hourText]}>{`${18 + h}시`}</Text>
          </View>
        ))}
        <View style={styles.hourCol} />
        <View style={styles.lane} accessibilityLabel="계획">
          {model.plans.map((slot) => (
            <PlanBlock
              key={slot.id}
              slot={slot}
              on={pressed === slot.id}
              note={slot.ask ? (answered ? '답했어요' : '아직 답하지 않았어요') : slot.note}
              onPress={() => onPress(slot)}
            />
          ))}
        </View>
        <View style={styles.lane} accessibilityLabel="실제로 한 일">
          {model.actuals.map((b) =>
            b.id === 'answer' ? (
              <Unfold key={b.id} style={[styles.blkBox, blockBox(b)]}>
                <RealBlock block={b} fill />
              </Unfold>
            ) : (
              <View key={b.id} style={[styles.blkBox, blockBox(b)]}>
                <RealBlock block={b} fill />
              </View>
            ),
          )}
          {model.wait ? (
            <View style={[styles.blkBox, blockBox(model.wait)]}>
              <View style={[styles.blk, styles.wait]}>
                <Text style={[styles.blkText, styles.waitText]}>{model.wait.label}</Text>
              </View>
            </View>
          ) : null}
        </View>
        <View style={[styles.now, { top: top(nowOffset) }]}>
          <View style={styles.nowTag}>
            <Text style={styles.nowText}>{clockDigits(PLAN_DAY_START_MIN + nowOffset)}</Text>
          </View>
        </View>
      </View>
    </FCard>
  );
}

function blockBox(b: TimeBlock) {
  return { top: top(b.start) + 1, height: top(b.dur) - 3 };
}

function PlanBlock({ slot, on, note, onPress }: { slot: PlanSlot; on: boolean; note?: string; onPress: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const label = `계획 ${clockLabel(slot.start)} ${slot.label}${slot.nextMorning ? '' : ` ${durationLabel(slot.dur)}`}${note ? `, ${note}` : ''}`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: on }}
      accessibilityLabel={label}
      accessibilityHint={on ? '다시 누르면 지금 모습으로 돌아와요' : '누르면 이 계획 뒤 윤슬 모습을 미리 봐요'}
      hitSlop={{ top: 10, bottom: 10 }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.blkBox,
        blockBox(slot),
        styles.blk,
        on
          ? { borderWidth: 2, borderStyle: 'solid', borderColor: fColors.ink, backgroundColor: toneWash(fColors, slot.tone, 16) }
          : { borderWidth: 1.5, borderStyle: 'dashed', borderColor: toneWash(fColors, slot.tone, 70), backgroundColor: fColors.card },
        pressed && !on && { backgroundColor: toneWash(fColors, slot.tone, 10) },
        pressed && styles.blkPressed,
      ]}
    >
      <LineIcon name={slot.icon} size={14} color={toneInk(fColors, slot.tone, 72)} />
      <Text numberOfLines={1} style={[styles.blkText, on ? styles.blkTextOn : styles.blkTextPlan]}>
        {slot.label}
      </Text>
    </Pressable>
  );
}

function RealBlock({ block, fill }: { block: TimeBlock; fill?: boolean }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  return (
    <View
      accessibilityLabel={`실제 ${clockLabel(block.start)}부터 ${durationLabel(block.dur)}, ${block.label}`}
      style={[
        styles.blk,
        fill && styles.fill,
        { borderWidth: 1, borderColor: toneWash(fColors, block.tone, 45), backgroundColor: toneWash(fColors, block.tone, 22) },
      ]}
    >
      <LineIcon name={block.icon} size={14} color={toneInk(fColors, block.tone, 72)} />
      <Text numberOfLines={1} style={styles.blkText}>
        {block.label}
      </Text>
    </View>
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
const NOW_TAG_LINE = 20;
const BLOCK_RADIUS = 9;

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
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
  pills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: fSpace.xs,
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
  pillPressed: {
    backgroundColor: fColors.track,
    borderColor: fColors.muted,
    transform: [{ translateY: 1 }],
  },
  hint: {
    ...fType.caption,
    marginTop: fSpace.sm,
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
    height: HOUR * PLAN_HOURS,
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
    top: 2,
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
    top: -11,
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
