/**
 * 퀘스트 한 장 — 의뢰서 종이 (docs/GAME_SYSTEM.md 19절, 2026-12-08 오너가 고른 A안). 퀘스트 시트와 캐릭터 "지금 의뢰" 카드가 같이 쓴다.
 *
 * - 종이 모양·색은 지금 바탕 테마(questPaper.ts): 노말 양피지(가운데 핀), 헌터 상태창(띠 "[주간 퀘스트] 단련 연속"), 하루강호 두루마리(위아래 축).
 * - 핀(표식)·이름·까닭 꼬리표·보상 이름은 그 퀘스트를 받은 때의 테마. 글은 모두 ThemeText.quests 한곳에 있다.
 * - 보상은 글 대신 그림: 경험치 그림 + 숫자, 재화 그림 + 숫자. 기간이나 남은 날은 띄우지 않는다(조르지 않게).
 * - 현실 행동 한 줄은 접어 두고 종이 아래 펼치기 단추(QuestHint)로 본다. 같은 줄 오른쪽에 바꾸기·숨기기.
 * - 계획으로 옮길 수 있으면 종이 오른쪽 아래 점선 도장 "계획에 넣기", 이미 넣었으면 계획 도장("목 19시 출발").
 * - 달성은 강조색(오늘 얻은 것) — 핀 모서리 체크와 완수 표. 경고색은 쓰지 않는다.
 *
 * compact는 캐릭터 카드 안 한 줄: 종이 조각 위 표식 32pt · 이름 · 까닭(또는 계획 도장 글) · 작은 보상 또는 "계획에 넣기".
 */
import React from 'react';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { LineIcon, type LineIconName } from '@/components/f/LineIcon';
import { QuestHint } from '@/components/quest/QuestHint';
import { useAppState } from '@/state/AppState';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { mix } from '@/theme/fColor';
import { questPaperKind, type QuestPaperKind } from '@/theme/questPaper';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useAppTheme } from '@/theme/ThemeContext';
import {
  getThemeText,
  josa,
  questPlannedLabel,
  questPlanOf,
  questReason,
  questText,
  type Quest,
} from '../../../packages/shared/src';

import { QuestReward, QuestStamp, QuestToken } from './QuestArt';

/** 까닭 꼬리표 아이콘 (결마다) */
const KIND_ICON: Record<Quest['kind'], LineIconName> = { continue: 'route', care: 'leaf', widen: 'spark', easy: 'pen' };

export function QuestCard({
  quest,
  compact = false,
  swapAvailable = false,
  locked = false,
  onSwap,
  onHide,
  onPlan,
  onOpen,
  plannedWhen = null,
}: {
  quest: Quest;
  /** 캐릭터 카드 안 한 줄 모양 (바꾸기 단추·행동 설명 없이 — 누르면 시트) */
  compact?: boolean;
  /** 오늘 다른 걸로를 아직 안 썼다 */
  swapAvailable?: boolean;
  /** 서버에 닿지 못했다 — 단추를 잠근다 */
  locked?: boolean;
  onSwap?: () => void;
  onHide?: () => void;
  /** 계획에 넣기 (언제 할지 고르기) */
  onPlan?: () => void;
  /** 한 줄 모양을 누르면 (퀘스트 시트 펼치기) */
  onOpen?: () => void;
  /** 이 퀘스트로 넣은 계획이 언제인지 ("목 19시") */
  plannedWhen?: string | null;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType, themeId: surfaceTheme } = useF();
  const kind = questPaperKind(surfaceTheme);
  const app = useAppTheme();
  const theme = getThemeText(quest.themeId);
  const words = theme.quests;
  const { name } = questText(quest.slot, theme);
  const done = quest.status === 'completed';
  const otherTheme = quest.themeId !== app.id ? `${theme.name} 테마로 받은 ${words.word}` : null;
  // 숙련도에서 이어진 넓히기면 그 취미의 지금 레벨로 까닭을 말한다 ("러닝 Lv 3에서")
  const { skills } = useAppState();
  const basisLevel = quest.basisSkill ? skills.find((s) => s.hobbyId === quest.basisSkill)?.level : undefined;
  const reason = questReason(quest, theme, basisLevel);
  const progress = !done && quest.target > 1 ? `${quest.progress}/${quest.target}` : null;

  /** 계획 자리: 넣을 수 있다 / 이미 넣었다 / 없음 (달성했거나 첫걸음처럼 아무 기록으로 끝나는 것) */
  const plan = done || !onPlan || !questPlanOf(quest.slot) ? null : plannedWhen ? 'planned' : 'open';
  const stamp = plan === 'planned' && plannedWhen ? questPlannedLabel(theme, plannedWhen) : null;
  // 화면 읽기도 접힌 모습 그대로 — 행동 설명은 펼친 뒤에 그 자리에서 읽는다
  const label = [
    reason,
    name,
    done ? words.done : progress ? `${quest.target}번 중 ${quest.progress}번` : null,
    `${words.reward} 경험치 ${quest.bonus.xp}, ${theme.words.currency.stardust} ${quest.bonus.stardust}`,
    stamp,
    otherTheme,
  ]
    .filter(Boolean)
    .join(', ');

  const planButton =
    plan === 'open' ? (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: locked }}
        accessibilityLabel={`${name}, 계획에 넣기`}
        accessibilityHint={locked ? '연결되면 넣을 수 있어요' : '언제 할지 골라 계획에 넣어요'}
        disabled={locked}
        onPress={onPlan}
        hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
        style={({ pressed }) => [
          compact ? styles.planLine : [styles.planStamp, PLAN_SHAPE[kind]],
          pressed && styles.pressed,
          locked && styles.off,
        ]}
      >
        <LineIcon name="calendar" size={14} color={fColors.ink} />
        <Text style={styles.planText}>계획에 넣기</Text>
      </Pressable>
    ) : null;

  if (compact) {
    const main = (
      <>
        <View style={styles.tokenChip}>
          <QuestToken themeId={quest.themeId} size={32} done={done} />
        </View>
        <View style={styles.rowBody}>
          <Text style={fType.labelBold} numberOfLines={1}>
            {name}
            {progress ? <Text style={styles.rowProgress}> {progress}</Text> : null}
          </Text>
          <Text style={fType.caption} numberOfLines={1}>
            {done ? words.done : (stamp ?? reason)}
          </Text>
        </View>
      </>
    );
    return (
      <View style={styles.row}>
        {onOpen ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityHint={`${josa(app.text.quests.board, '을', '를')} 펼쳐요`}
            onPress={onOpen}
            style={({ pressed }) => [styles.rowMain, pressed && styles.rowPressed]}
          >
            {main}
          </Pressable>
        ) : (
          <View style={styles.rowMain} accessible accessibilityLabel={label}>
            {main}
          </View>
        )}
        {planButton ?? <QuestReward quest={quest} size="sm" stacked />}
      </View>
    );
  }

  const right = done ? (
    <View style={styles.doneBadge}>
      <LineIcon name="check" size={14} color={fColors.accentInk} />
      <Text style={styles.doneText}>{words.done}</Text>
    </View>
  ) : stamp ? (
    <QuestStamp text={stamp} />
  ) : null;
  const centered = kind !== 'window' && !right && !planButton;

  const paper = (
    <View style={[styles.note, NOTE_SHAPE[kind]]}>
      {kind === 'scroll' ? <Fibers /> : null}
      <View accessible accessibilityLabel={label}>
        {kind === 'window' ? (
          <View style={styles.band}>
            <LineIcon name={KIND_ICON[quest.kind]} size={13} color={fColors.noteBandInk} />
            <Text style={styles.bandText} numberOfLines={1}>
              [{words.paper}] {reason}
            </Text>
          </View>
        ) : (
          <View style={[styles.tag, kind === 'scroll' ? styles.tagWide : null]}>
            <LineIcon name={KIND_ICON[quest.kind]} size={12} color={fColors.noteInk} />
            <Text style={styles.tagText} numberOfLines={1}>
              {reason}
            </Text>
          </View>
        )}
        <Text style={[styles.name, kind === 'window' ? styles.nameLeft : null]}>
          {name}
          {progress ? <Text style={styles.progress}> {progress}</Text> : null}
        </Text>
        {otherTheme ? <Text style={[fType.micro, kind === 'window' ? null : styles.center]}>{otherTheme}</Text> : null}
        <Rule kind={kind} />
        <View style={[styles.payRow, centered && styles.payCentered]}>
          <View style={styles.pay}>
            <Text style={styles.payLabel}>{words.reward}</Text>
            <QuestReward quest={quest} size="md" />
          </View>
          {right}
        </View>
      </View>
      {planButton ? <View style={styles.planSpot}>{planButton}</View> : null}
      <QuestToken themeId={quest.themeId} size={kind === 'window' ? 32 : 64} done={done} style={[styles.pin, PIN[kind]]} />
    </View>
  );

  const actions =
    !done && (onSwap || onHide) ? (
      <>
        {onSwap ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: locked || !swapAvailable }}
            accessibilityLabel={`${name}, ${words.swap}`}
            accessibilityHint={
              locked ? '연결되면 바꿀 수 있어요' : swapAvailable ? '다른 것으로 바꿔요. 하루에 한 번' : words.swapUsed
            }
            disabled={locked || !swapAvailable}
            onPress={onSwap}
            hitSlop={{ top: 6, bottom: 6 }}
            style={({ pressed }) => [styles.act, styles.actLine, pressed && styles.pressed, (locked || !swapAvailable) && styles.off]}
          >
            <Text style={styles.actText}>{words.swap}</Text>
          </Pressable>
        ) : null}
        {onHide ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: locked }}
            accessibilityLabel={`${name}, ${words.hide}`}
            accessibilityHint={locked ? '연결되면 바꿀 수 있어요' : '오늘은 이 자리를 비워 두고 내일 새 것이 와요'}
            disabled={locked}
            onPress={onHide}
            hitSlop={{ top: 6, bottom: 6 }}
            style={({ pressed }) => [styles.act, pressed && styles.pressed, locked && styles.off]}
          >
            <Text style={styles.actQuiet}>{words.hide}</Text>
          </Pressable>
        ) : null}
      </>
    ) : null;

  return (
    <View style={[styles.wrap, { paddingTop: PIN_OVER[kind] }]}>
      {kind === 'window' ? <View style={styles.ring}>{paper}</View> : paper}
      {done ? null : <QuestHint quest={quest} trailing={actions} />}
    </View>
  );
}

/** 종이 가운데 점선 (상태창은 가는 실선) — iOS는 한쪽 변만 점선을 못 그려서 잘라 보인다 */
function Rule({ kind }: { kind: QuestPaperKind }) {
  const styles = useFStyles(makeStyles);
  if (kind === 'window') return <View style={styles.ruleSolid} />;
  return (
    <View style={styles.ruleClip}>
      <View style={styles.ruleDash} />
    </View>
  );
}

/** 두루마리 결 (세로 가는 줄) */
function Fibers() {
  const styles = useFStyles(makeStyles);
  return (
    <View style={styles.fibers} pointerEvents="none">
      {Array.from({ length: 40 }, (_, i) => (
        <View key={i} style={styles.fiber} />
      ))}
    </View>
  );
}

/** 핀이 종이 위로 나오는 높이 */
const PIN_OVER: Record<QuestPaperKind, number> = { parchment: 30, window: 16, scroll: 24 };

/** 핀 자리 (종이 안쪽 기준 — 테두리 두께만큼 더 올린다) */
const PIN: Record<QuestPaperKind, ViewStyle> = {
  parchment: { top: -31, left: '50%', marginLeft: -32 },
  window: { top: -18, right: 10 },
  scroll: { top: -31, right: 12 },
};

const NOTE_SHAPE: Record<QuestPaperKind, ViewStyle> = {
  parchment: { borderRadius: 6, borderWidth: 1, paddingTop: 36 },
  window: { borderRadius: 12, borderWidth: 1.5, paddingTop: 0 },
  scroll: { borderRadius: 0, borderTopWidth: 7, borderBottomWidth: 7, paddingTop: 32 },
};

const PLAN_SHAPE: Record<QuestPaperKind, ViewStyle> = {
  parchment: { borderRadius: fRadius.chip },
  window: { borderRadius: 4 },
  scroll: { borderRadius: 2 },
};

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  wrap: {
    gap: fSpace['2xs'],
  },
  ring: {
    borderRadius: 15,
    borderWidth: 3,
    borderColor: mix(fColors.noteEdge, 30, fColors.paper),
    margin: -3,
  },
  note: {
    paddingHorizontal: 14,
    paddingBottom: fSpace.sm,
    backgroundColor: fColors.note,
    borderColor: fColors.noteEdge,
  },
  center: {
    textAlign: 'center',
  },
  band: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginHorizontal: -14,
    marginBottom: 10,
    paddingVertical: 7,
    paddingLeft: fSpace.sm,
    paddingRight: 48,
    borderTopLeftRadius: 10,
    borderTopRightRadius: 10,
    backgroundColor: fColors.noteBand,
  },
  bandText: {
    flexShrink: 1,
    fontFamily: fFonts.pixel,
    fontSize: 12,
    lineHeight: 15,
    color: fColors.noteBandInk,
  },
  tag: {
    position: 'absolute',
    top: -28,
    left: -4,
    maxWidth: '40%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: fColors.noteEdge,
    backgroundColor: fColors.card,
    transform: [{ rotate: '-4deg' }],
  },
  tagWide: {
    maxWidth: '62%',
  },
  tagText: {
    ...fType.micro,
    flexShrink: 1,
    fontFamily: fType.labelBold.fontFamily,
    color: fColors.noteInk,
  },
  name: {
    ...fType.heading,
    color: fColors.noteInk,
    textAlign: 'center',
  },
  nameLeft: {
    textAlign: 'left',
  },
  progress: {
    ...fType.figure,
    fontSize: 15,
    color: fColors.noteInk,
  },
  ruleClip: {
    height: 1.5,
    overflow: 'hidden',
    marginVertical: fSpace.xs,
    marginHorizontal: fSpace.xs,
  },
  ruleDash: {
    height: 4,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: fColors.noteEdge,
  },
  ruleSolid: {
    height: 1,
    marginVertical: fSpace.xs,
    backgroundColor: fColors.noteEdge,
  },
  payRow: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: fSpace.xs,
  },
  payCentered: {
    justifyContent: 'center',
  },
  pay: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  payLabel: {
    ...fType.micro,
    fontFamily: fType.labelBold.fontFamily,
    color: fColors.muted,
  },
  planSpot: {
    position: 'absolute',
    right: 12,
    bottom: fSpace.sm,
    minHeight: 34,
    justifyContent: 'center',
  },
  planStamp: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
    paddingHorizontal: 10,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: fColors.ink2,
    backgroundColor: fColors.note,
  },
  planLine: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['3xs'],
    paddingHorizontal: fSpace.xs,
    borderRadius: fRadius.pill,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  planText: {
    ...fType.labelBold,
    fontSize: 13,
  },
  doneBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['3xs'],
    paddingHorizontal: fSpace.xs,
    paddingVertical: fSpace['2xs'],
    borderRadius: fRadius.pill,
    backgroundColor: fColors.accent,
  },
  doneText: {
    ...fType.labelBold,
    fontSize: 13,
    lineHeight: 16,
    color: fColors.accentInk,
  },
  pin: {
    position: 'absolute',
  },
  fibers: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    opacity: 0.35,
  },
  fiber: {
    flex: 1,
    borderLeftWidth: 1,
    borderLeftColor: fColors.noteEdge,
  },
  act: {
    minHeight: 32,
    paddingHorizontal: fSpace.sm,
    borderRadius: fRadius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actLine: {
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  actText: {
    ...fType.labelBold,
    fontSize: 13,
  },
  actQuiet: {
    ...fType.label,
    fontSize: 13,
    color: fColors.ink2,
  },
  pressed: {
    backgroundColor: fColors.track,
  },
  off: {
    opacity: 0.45,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  rowMain: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.sm,
    minHeight: 48,
  },
  rowPressed: {
    opacity: 0.85,
  },
  tokenChip: {
    padding: 2,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: fColors.noteEdge,
    backgroundColor: fColors.note,
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
  },
  rowProgress: {
    ...fType.figure,
    fontSize: 13,
  },
});
