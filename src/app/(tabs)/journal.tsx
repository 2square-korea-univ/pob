import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useMemo } from 'react';
import { FlatList, ListRenderItem, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/common/ScaledText';
import { FButton, FCard } from '@/components/f';
import { Ornament } from '@/components/common/Ornament';
import { Page } from '@/components/common/Page';
import { BandPill, Hero, PixelBubble, SceneBand, sceneBandHeight, SceneStatusBar, useBanded } from '@/components/hero';
import { JournalDayRow } from '@/components/journal/JournalDayRow';
import { buildJournal, JournalWeek } from '@/components/journal/journalWeeks';
import { useAppState } from '@/state/AppState';
import { useTutorial } from '@/state/Tutorial';
import { TUTORIAL_SAY } from '@/components/tutorial/tutorialCopy';
import { fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { todayIso } from '@/utils/date';

/**
 * 일지 (시안 F journal.html): 하루 한 줄씩 남긴 기록을 주 단위로, 그 한 줄이 남긴 윤슬의 모습·경험치와 함께.
 * 쓴 문장(원문)은 소유자 화면인 여기서만 보인다. 오늘 줄을 누르면 기록 결과를 다시 연다.
 */
export default function JournalScreen() {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { profile, heroMood, heroRecords, heroRecordsStatus, adventures, pendingAdventure } = useAppState();
  const tutorial = useTutorial();
  const completeTutorial = tutorial.complete;
  const banded = useBanded();

  const today = todayIso();
  const weeks = useMemo(
    () => buildJournal({ records: heroRecords, adventures, pending: pendingAdventure, today }),
    [heroRecords, adventures, pendingAdventure, today],
  );

  // 튜토리얼: 기록 줄을 눌러 다시 열어 보면 "일지" 단계 끝
  const open = useCallback(
    (id: string) => {
      completeTutorial('journal');
      router.push(`/adventure/${id}`);
    },
    [router, completeTutorial],
  );

  const renderWeek: ListRenderItem<JournalWeek> = useCallback(
    ({ item }) => (
      <View style={styles.week}>
        <View style={styles.weekHead}>
          <Text style={fType.section} accessibilityRole="header">
            {item.title}
          </Text>
          <Text style={styles.weekMeta}>
            {item.meta}
            {item.metaFigure ? <Text style={[fType.figure, styles.weekFig]}>{item.metaFigure}</Text> : null}
          </Text>
        </View>
        <FCard style={styles.days}>
          {item.rows.map((row, i) => (
            <JournalDayRow key={row.record.id} row={row} today={today} first={i === 0} onOpen={open} />
          ))}
        </FCard>
      </View>
    ),
    [open, today, styles, fType],
  );

  // 위쪽에 지금 장면 띠, 그 위 글은 알약에
  const header = (
    <View style={styles.top}>
      <SceneBand height={sceneBandHeight(insets.top)} top={-insets.top} bleed={fSpace.md} />
      <View style={[styles.titleRow, banded && styles.titleRowBanded]}>
        <BandPill on={banded}>
          <Text style={fType.screenTitle} accessibilityRole="header">
            일지
          </Text>
        </BandPill>
        {profile.streakDays > 0 ? (
          <BandPill
            on={banded}
            style={styles.streak}
            accessible
            accessibilityLabel={`${profile.streakDays}일째 이어 쓰는 중`}
          >
            <Ionicons name="flame-outline" size={16} color={fColors.stats.health} style={styles.flame} />
            <Text style={[fType.figure, styles.streakFig]}>{profile.streakDays}</Text>
            <Text style={styles.streakText}>일째 이어 쓰는 중</Text>
          </BandPill>
        ) : null}
      </View>
      <BandPill on={banded} style={styles.mine}>
        <Ionicons name="lock-closed-outline" size={16} color={fColors.muted} />
        <Text style={styles.mineText}>쓴 문장은 나만 봐요. 광장에는 판타지 요약만 올라가요.</Text>
      </BandPill>
      {tutorial.hint('journal') && weeks.length > 0 ? (
        <View style={styles.buddy}>
          <PixelBubble tail popKey={TUTORIAL_SAY.journal}>
            {TUTORIAL_SAY.journal}
          </PixelBubble>
          <Hero mood={heroMood.mood} variant="mini" size={64} />
        </View>
      ) : null}
      <Ornament style={styles.ornament} />
    </View>
  );

  return (
    <Page>
      <FlatList
        data={weeks}
        keyExtractor={(w) => w.key}
        renderItem={renderWeek}
        ListHeaderComponent={header}
        ListEmptyComponent={
          heroRecordsStatus === 'loading' ? (
            <FCard style={styles.empty}>
              <Text style={[fType.bodySm, styles.emptyText]}>기록을 불러오고 있어요</Text>
            </FCard>
          ) : heroRecordsStatus === 'error' ? (
            <FCard style={styles.empty}>
              <Text style={[fType.bodySm, styles.emptyText]}>
                기록을 불러오지 못했어요.{'\n'}잠시 뒤에 다시 열어 주세요.
              </Text>
            </FCard>
          ) : (
            <FCard style={styles.empty}>
              <Hero mood="rest" variant="tile" size={64} />
              <Text style={[fType.bodySm, styles.emptyText]}>
                아직 남긴 한 줄이 없어요.{'\n'}한 줄만 써도 윤슬이 일어나요.
              </Text>
              <FButton label="오늘 한 줄 쓰기" tone="line" onPress={() => router.navigate('/')} style={styles.emptyBtn} />
            </FCard>
          )
        }
        contentContainerStyle={[styles.content, { paddingTop: insets.top }]}
        showsVerticalScrollIndicator={false}
        initialNumToRender={3}
        windowSize={5}
      />
      <SceneStatusBar />
    </Page>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  content: {
    paddingHorizontal: fSpace.md,
    paddingBottom: fSpace.lg,
    gap: fSpace.md,
  },
  top: {
    gap: fSpace.xs,
    paddingTop: fSpace.xs,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: fSpace.sm,
  },
  // 알약끼리는 가운데로 맞춘다 (알약 안 글의 기준선은 알약마다 다르다)
  titleRowBanded: {
    alignItems: 'center',
  },
  streak: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['3xs'],
  },
  flame: {
    marginRight: fSpace['3xs'],
  },
  streakFig: {
    fontSize: 15,
  },
  streakText: {
    ...fType.label,
    color: fColors.ink2,
  },
  mine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
  },
  mineText: {
    ...fType.caption,
    flexShrink: 1,
  },
  ornament: {
    marginTop: fSpace.xs,
  },
  buddy: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'flex-end',
    gap: fSpace['3xs'],
    marginBottom: -fSpace.xs,
  },
  week: {
    gap: fSpace.xs,
  },
  weekHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: fSpace.sm,
  },
  weekMeta: {
    ...fType.caption,
  },
  weekFig: {
    fontSize: 13,
    color: fColors.ink2,
  },
  // 시안 .days.card: 위아래만 4로 줄인 카드
  days: {
    paddingVertical: fSpace['2xs'],
  },
  empty: {
    alignItems: 'center',
    gap: fSpace.sm,
  },
  emptyText: {
    textAlign: 'center',
    color: fColors.ink2,
  },
  emptyBtn: {
    alignSelf: 'stretch',
  },
});
