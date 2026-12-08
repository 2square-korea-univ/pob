/**
 * 퀘스트 한 장 (docs/GAME_SYSTEM.md 19절) — 퀘스트 시트와 캐릭터 "지금 퀘스트" 카드가 같이 쓴다.
 * 이름은 받은 때의 테마, 결 이름·까닭 한 줄은 모든 테마가 같은 말. 기간이나 남은 날은 띄우지 않는다(조르지 않게).
 * 현실 행동 한 줄("따뜻한 밥 한 끼를 챙겨 먹어요")은 기본으로 접어 둔다 — 카드는 "어떻게 하면 될까?"(QuestHint)로 펼치고,
 * 좁은 한 줄 모양은 눌러서 퀘스트 시트로 가서 본다. 달성한 카드는 펼칠 것이 없다.
 * 달성 표시는 강조색(오늘 얻은 것) — 진행 중은 잉크만. 경고색은 쓰지 않는다.
 * 계획으로 옮길 수 있는 퀘스트(questPlanOf)는 "계획에 넣기", 이미 넣었으면 "계획에 있어요 · 목 19시".
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { LineIcon } from '@/components/f/LineIcon';
import { QuestHint } from '@/components/quest/QuestHint';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useAppState } from '@/state/AppState';
import { useAppTheme } from '@/theme/ThemeContext';
import {
  getThemeText,
  josa,
  QUEST_KIND_NAME,
  questPlanOf,
  questReason,
  questText,
  type Quest,
} from '../../../packages/shared/src';

/** "+20 XP · 별가루 +30" — 보너스 한 줄 */
export function bonusLine(quest: Pick<Quest, 'bonus'>, currency: string): string {
  return `+${quest.bonus.xp} XP · ${currency} +${quest.bonus.stardust}`;
}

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
  /** 캐릭터 카드 안 한 줄 모양 (이름과 까닭만, 바꾸기 단추·행동 설명 없이 — 누르면 시트) */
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
  const { fColors, fType } = useF();
  const app = useAppTheme();
  const theme = getThemeText(quest.themeId);
  const { name } = questText(quest.slot, theme);
  const done = quest.status === 'completed';
  const currency = theme.words.currency.stardust;
  const otherTheme = quest.themeId !== app.id ? `${theme.name} 테마로 받은 ${theme.quests.word}` : null;
  // 숙련도에서 이어진 넓히기면 그 취미의 지금 레벨로 까닭을 말한다 ("러닝 Lv 3에서 이어지는 길이에요")
  const { skills } = useAppState();
  const basisLevel = quest.basisSkill ? skills.find((s) => s.hobbyId === quest.basisSkill)?.level : undefined;
  const reason = questReason(quest, basisLevel);

  const status = done ? `${theme.quests.done}` : quest.target > 1 ? `${quest.progress}/${quest.target}` : null;
  /** 계획 자리: 넣을 수 있다 / 이미 넣었다 / 없음 (달성했거나 첫걸음처럼 아무 기록으로 끝나는 것) */
  const plan = done || !onPlan || !questPlanOf(quest.slot) ? null : plannedWhen ? 'planned' : 'open';
  const plannedLine = plan === 'planned' ? `계획에 있어요 · ${plannedWhen}` : null;
  // 화면 읽기도 접힌 모습 그대로 — 행동 설명은 펼친 뒤에 그 자리에서 읽는다
  const label = [
    QUEST_KIND_NAME[quest.kind],
    name,
    reason,
    done ? theme.quests.done : quest.target > 1 ? `${quest.target}번 중 ${quest.progress}번` : null,
    bonusLine(quest, currency),
    plannedLine,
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
        hitSlop={compact ? { top: 4, bottom: 4 } : undefined}
        style={({ pressed }) => [
          styles.act,
          styles.actLine,
          styles.actPlan,
          compact && styles.actCompact,
          pressed && styles.actPressed,
          locked && styles.actOff,
        ]}
      >
        <LineIcon name="calendar" size={compact ? 14 : 16} color={fColors.ink} />
        <Text style={compact ? styles.actTextSm : styles.actText}>계획에 넣기</Text>
      </Pressable>
    ) : null;

  if (compact) {
    const main = (
      <>
        <View style={[styles.mark, done && styles.markDone]}>
          <LineIcon name={done ? 'check' : 'flag'} size={16} color={done ? fColors.accentInk : fColors.ink} />
        </View>
        <View style={styles.rowBody}>
          <Text style={fType.labelBold} numberOfLines={1}>
            {name}
          </Text>
          <Text style={fType.caption} numberOfLines={1}>
            {plannedLine ?? reason}
          </Text>
        </View>
        {status ? <Text style={[styles.rowStatus, done && styles.rowStatusDone]}>{status}</Text> : null}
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
        {planButton}
      </View>
    );
  }

  return (
    <View style={[styles.card, done && styles.cardDone]}>
      <View accessible accessibilityLabel={label} style={styles.body}>
        <View style={styles.top}>
          <View style={styles.kind}>
            <Text style={styles.kindText}>{QUEST_KIND_NAME[quest.kind]}</Text>
          </View>
          {done ? (
            <View style={styles.doneBadge}>
              <LineIcon name="check" size={14} color={fColors.accentInk} />
              <Text style={styles.doneText}>{theme.quests.done}</Text>
            </View>
          ) : quest.target > 1 ? (
            <Text style={styles.progress}>
              {quest.progress}/{quest.target}
            </Text>
          ) : null}
        </View>
        <Text style={fType.section}>{name}</Text>
        <Text style={styles.reason}>{reason}</Text>
        <Text style={styles.bonus}>{bonusLine(quest, currency)}</Text>
        {plannedLine ? (
          <View style={styles.planned}>
            <LineIcon name="calendar" size={14} color={fColors.ink2} />
            <Text style={styles.plannedText}>{plannedLine}</Text>
          </View>
        ) : null}
        {otherTheme ? <Text style={fType.micro}>{otherTheme}</Text> : null}
      </View>
      {done ? null : <QuestHint quest={quest} />}
      {!done && (onSwap || onHide || planButton) ? (
        <View style={styles.actions}>
          {planButton}
          {onSwap ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: locked || !swapAvailable }}
              accessibilityLabel={`${name}, 다른 걸로 바꾸기`}
              accessibilityHint={
                locked ? '연결되면 바꿀 수 있어요' : swapAvailable ? '다른 것으로 바꿔요. 하루에 한 번' : '다른 걸로는 하루에 한 번이에요. 내일 또 바꿀 수 있어요'
              }
              disabled={locked || !swapAvailable}
              onPress={onSwap}
              style={({ pressed }) => [styles.act, styles.actLine, pressed && styles.actPressed, (locked || !swapAvailable) && styles.actOff]}
            >
              <Text style={styles.actText}>다른 걸로</Text>
            </Pressable>
          ) : null}
          {onHide ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: locked }}
              accessibilityLabel={`${name}, 숨기기`}
              accessibilityHint={locked ? '연결되면 바꿀 수 있어요' : '오늘은 이 자리를 비워 두고 내일 새 것이 와요'}
              disabled={locked}
              onPress={onHide}
              style={({ pressed }) => [styles.act, pressed && styles.actPressed, locked && styles.actOff]}
            >
              <Text style={styles.actQuiet}>숨기기</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  card: {
    padding: fSpace.md,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
    gap: fSpace.sm,
  },
  cardDone: {
    borderColor: fColors.accent,
    borderWidth: 2,
  },
  body: {
    gap: fSpace['2xs'],
  },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: fSpace['3xs'],
  },
  kind: {
    paddingHorizontal: fSpace.xs,
    paddingVertical: fSpace['3xs'],
    borderRadius: fRadius.pill,
    backgroundColor: fColors.track,
  },
  kindText: {
    ...fType.micro,
    color: fColors.ink,
  },
  doneBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['3xs'],
    paddingHorizontal: fSpace.xs,
    paddingVertical: fSpace['3xs'],
    borderRadius: fRadius.pill,
    backgroundColor: fColors.accent,
  },
  doneText: {
    ...fType.micro,
    fontFamily: fType.labelBold.fontFamily,
    color: fColors.accentInk,
  },
  progress: {
    ...fType.figure,
    fontSize: 14,
  },
  reason: {
    ...fType.bodySm,
    color: fColors.ink2,
  },
  bonus: {
    ...fType.caption,
    color: fColors.ink2,
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  actPlan: {
    flexDirection: 'row',
    gap: fSpace['3xs'],
  },
  actCompact: {
    minHeight: 36,
    paddingHorizontal: fSpace.xs,
  },
  actTextSm: {
    ...fType.label,
    fontFamily: fType.labelBold.fontFamily,
  },
  planned: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['3xs'],
  },
  plannedText: {
    ...fType.caption,
    color: fColors.ink2,
  },
  act: {
    minHeight: 44,
    paddingHorizontal: fSpace.sm,
    borderRadius: fRadius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actLine: {
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  actPressed: {
    backgroundColor: fColors.track,
  },
  actOff: {
    opacity: 0.45,
  },
  actText: {
    ...fType.labelBold,
  },
  actQuiet: {
    ...fType.label,
    color: fColors.ink2,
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
    minHeight: 44,
  },
  rowPressed: {
    opacity: 0.85,
  },
  mark: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: fColors.track,
  },
  markDone: {
    backgroundColor: fColors.accent,
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
  },
  rowStatus: {
    ...fType.figure,
    fontSize: 13,
  },
  rowStatusDone: {
    ...fType.micro,
    fontFamily: fType.labelBold.fontFamily,
    color: fColors.ink,
  },
});
