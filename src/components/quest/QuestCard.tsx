/**
 * 퀘스트 한 장 (docs/GAME_SYSTEM.md 19절) — 퀘스트 시트와 캐릭터 "지금 퀘스트" 카드가 같이 쓴다.
 * 이름·한 줄은 받은 때의 테마, 결 이름·까닭 한 줄은 모든 테마가 같은 말. 기간이나 남은 날은 띄우지 않는다(조르지 않게).
 * 달성 표시는 강조색(오늘 얻은 것) — 진행 중은 잉크만. 경고색은 쓰지 않는다.
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { LineIcon } from '@/components/f/LineIcon';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useAppTheme } from '@/theme/ThemeContext';
import {
  getThemeText,
  QUEST_KIND_NAME,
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
}: {
  quest: Quest;
  /** 캐릭터 카드 안 한 줄 모양 (까닭·단추 없이) */
  compact?: boolean;
  /** 오늘 다른 걸로를 아직 안 썼다 */
  swapAvailable?: boolean;
  /** 서버에 닿지 못했다 — 단추를 잠근다 */
  locked?: boolean;
  onSwap?: () => void;
  onHide?: () => void;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const app = useAppTheme();
  const theme = getThemeText(quest.themeId);
  const { name, line } = questText(quest.slot, theme);
  const done = quest.status === 'completed';
  const currency = theme.words.currency.stardust;
  const otherTheme = quest.themeId !== app.id ? `${theme.name} 테마로 받은 ${theme.quests.word}` : null;

  const status = done ? `${theme.quests.done}` : quest.target > 1 ? `${quest.progress}/${quest.target}` : null;
  const label = [
    QUEST_KIND_NAME[quest.kind],
    name,
    line,
    done ? theme.quests.done : quest.target > 1 ? `${quest.target}번 중 ${quest.progress}번` : null,
    bonusLine(quest, currency),
  ]
    .filter(Boolean)
    .join(', ');

  if (compact) {
    return (
      <View style={styles.row} accessible accessibilityLabel={label}>
        <View style={[styles.mark, done && styles.markDone]}>
          <LineIcon name={done ? 'check' : 'flag'} size={16} color={done ? fColors.accentInk : fColors.ink} />
        </View>
        <View style={styles.rowBody}>
          <Text style={fType.labelBold} numberOfLines={1}>
            {name}
          </Text>
          <Text style={fType.caption} numberOfLines={1}>
            {line}
          </Text>
        </View>
        {status ? <Text style={[styles.rowStatus, done && styles.rowStatusDone]}>{status}</Text> : null}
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
        <Text style={styles.line}>{line}</Text>
        <Text style={fType.caption}>{questReason(quest)}</Text>
        <Text style={styles.bonus}>{bonusLine(quest, currency)}</Text>
        {otherTheme ? <Text style={fType.micro}>{otherTheme}</Text> : null}
      </View>
      {!done && (onSwap || onHide) ? (
        <View style={styles.actions}>
          {onSwap ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled: locked || !swapAvailable }}
              accessibilityLabel={`${name}, 다른 걸로 바꾸기`}
              accessibilityHint={
                locked ? '연결되면 바꿀 수 있어요' : swapAvailable ? '같은 결의 다른 것으로 바꿔요. 하루에 한 번' : '다른 걸로는 하루에 한 번이에요. 내일 또 바꿀 수 있어요'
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
  line: {
    ...fType.bodySm,
    color: fColors.ink2,
  },
  bonus: {
    ...fType.caption,
    color: fColors.ink2,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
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
    gap: fSpace.sm,
    minHeight: 44,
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
