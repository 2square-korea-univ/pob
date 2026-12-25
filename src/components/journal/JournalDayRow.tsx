import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { recordXpOf } from '../../../packages/shared/src';
import { REPORT_COPY, storyReportTarget, type AiReportTarget } from '@/components/ai/reportTarget';
import { Text } from '@/components/common/ScaledText';
import { Hero, MoodBadge } from '@/components/hero';
import { formatRecordWhen, quote } from '@/components/sheet/recordText';
import { HERO_MOOD_COPY } from '@/services/heroMood';
import { fFonts, fLayout, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

import type { JournalRow } from './journalWeeks';

const MINI = 64;
/** 줄 끝 그림(오늘은 화살, 지난 줄은 점 셋) */
const TAIL = 20;

/**
 * 일지 한 줄 (시안 journal.html .day): 그날의 윤슬 타일, 시각, 쓴 한 줄, 그 한 줄이 번역된 판타지 제목(작게),
 * 그 한 줄이 남긴 모습·경험치·공개 범위. 오늘 줄은 줄 전체가 기록 결과로 가는 버튼이고, 모습 이름표만 연두다.
 * 지난 줄은 눌러도 열리지 않고, 줄 끝 점 셋으로 그 이야기를 알린다 (오늘 줄은 기록 결과에서 알린다).
 * 쓴 한 줄은 나만 보는 일지에만 있다 — 광장에는 판타지 요약만 나간다.
 */
export function JournalDayRow({
  row,
  today,
  first,
  onOpen,
  onReport,
}: {
  row: JournalRow;
  today: string;
  first: boolean;
  onOpen: (adventureId: string) => void;
  onReport: (target: AiReportTarget) => void;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const { record, adventure, pendingId, isToday, example } = row;
  const mood = example ? 'lively' : row.mood;
  const when = formatRecordWhen(record, today);
  const text = record.rawText?.trim() || '한 줄 기록';
  const shared = adventure?.visibility === 'shared';
  const openId = isToday ? (adventure?.id ?? pendingId) : undefined;
  const visLabel = pendingId ? '저장 전' : shared ? '광장에 올림' : '나만 보기';
  // 번역이 아직이면(서버가 채우는 중) 키워드 엔진 자리값이라 보이지 않는다
  const story = adventure && !adventure.pending?.includes('story') ? adventure.title : null;

  const body = (
    <>
      <Hero mood={mood} variant="tile" size={MINI} />
      <View style={styles.entry}>
        <Text style={fType.micro}>{when}</Text>
        <Text style={[styles.wrote, isToday && styles.wroteNow]}>{quote(text)}</Text>
        {story ? (
          <Text style={styles.story} numberOfLines={1}>
            {story}
          </Text>
        ) : null}
        <View style={styles.came}>
          <MoodBadge mood={mood} now={isToday && !example} label={example ? '예시 기록' : undefined} />
          {adventure ? (
            <Text style={styles.xp}>
              <Text style={[fType.figure, styles.xpFig]}>+{recordXpOf(adventure)}</Text> XP
            </Text>
          ) : null}
          <View style={styles.vis}>
            <Ionicons name={shared ? 'share-outline' : 'lock-closed-outline'} size={14} color={fColors.muted} />
            <Text style={fType.micro}>{visLabel}</Text>
          </View>
        </View>
      </View>
    </>
  );

  const a11y = `${when}, ${quote(text)}${story ? `, 이야기 ${story}` : ''}, ${example ? '예시 기록' : HERO_MOOD_COPY[mood].name}${adventure ? `, 경험치 ${recordXpOf(adventure)}` : ''}, ${visLabel}`;

  if (openId) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${a11y}, 결과 다시 보기`}
        onPress={() => onOpen(openId)}
        style={({ pressed }) => [styles.day, !first && styles.rule, pressed && styles.pressed]}
      >
        {({ pressed }) => (
          <>
            {body}
            <Ionicons
              name="chevron-forward"
              size={TAIL}
              color={pressed ? fColors.ink : fColors.muted}
              style={pressed ? styles.goPressed : undefined}
            />
          </>
        )}
      </Pressable>
    );
  }

  const report = storyReportTarget(adventure, example);
  return (
    <View style={[styles.day, !first && styles.rule]}>
      <View style={styles.past} accessible accessibilityLabel={a11y}>
        {body}
      </View>
      {report ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${when} 기록, ${REPORT_COPY.link}`}
          onPress={() => onReport(report)}
          style={styles.report}
        >
          {({ pressed }) => (
            <Ionicons name="ellipsis-horizontal" size={TAIL} color={pressed ? fColors.ink : fColors.muted} />
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  day: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.sm,
    paddingVertical: fSpace.sm,
  },
  rule: {
    borderTopWidth: 1,
    borderTopColor: fColors.rule,
  },
  pressed: {
    opacity: 0.85,
  },
  goPressed: {
    transform: [{ translateX: 2 }],
  },
  past: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.sm,
  },
  // 누르는 넓이는 44, 차지하는 폭은 오늘 줄의 화살과 같게
  report: {
    width: fLayout.hit,
    height: fLayout.hit,
    marginHorizontal: -(fLayout.hit - TAIL) / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  entry: {
    flex: 1,
    minWidth: 0,
    gap: fSpace['3xs'],
  },
  wrote: {
    ...fType.bodySm,
    lineHeight: 21,
    color: fColors.ink,
  },
  wroteNow: {
    fontFamily: fFonts.bold,
  },
  /** 그날 번역 제목: 결과 화면 제목과 같은 픽셀 글꼴로 작게 */
  story: {
    ...fType.pixelRegular,
    color: fColors.ink2,
  },
  came: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    rowGap: fSpace['2xs'],
    columnGap: fSpace.xs,
    marginTop: fSpace['3xs'],
  },
  xp: {
    ...fType.micro,
    color: fColors.ink2,
  },
  xpFig: {
    fontSize: 13,
  },
  vis: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['3xs'],
  },
});
