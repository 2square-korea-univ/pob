import { LinearGradient } from 'expo-linear-gradient';
import { useIsFocused, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError } from '@/api/client';
import { Hero, MoodTag, SCENE_WALKER_BOTTOM, useHeroScene } from '@/components/hero';
import { SayLine, SAY_LINE_HEIGHT } from '@/components/today/SayLine';
import { StatsFold } from '@/components/today/StatsFold';
import { TodayTop } from '@/components/today/TodayTop';
import { FirstDayCard } from '@/components/tutorial/FirstDayCard';
import { TUTORIAL_SAY } from '@/components/tutorial/tutorialCopy';
import { useWardrobeGate } from '@/components/wardrobe/useWardrobeGate';
import { WardrobeProp } from '@/components/wardrobe/WardrobeProp';
import { WardrobeSheet } from '@/components/wardrobe/WardrobeSheet';
import { formatDayLong } from '@/components/sheet/recordText';
import { computeHeroMood, moodReasonLine } from '@/services/heroMood';
import { useAppState } from '@/state/AppState';
import { useTutorial } from '@/state/Tutorial';
import { fColors, fSpace, fType } from '@/theme/f';
import { useAppTheme } from '@/theme/ThemeContext';
import { todayIso } from '@/utils/date';

/**
 * 오늘 (시안 F today.html) — 화면이 곧 윤슬이다.
 * 지난 기록으로 정해진 모습이 가운데 크게 서 있고, 아래 한 줄을 보내면 기록 결과에서 모습이 바뀐다.
 * 기록이 하나도 없으면 "푹 쉬는 중" — 첫 한 줄에 일어나는 연출이 첫 기록의 보상이다.
 */
export default function TodayScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { profile, heroMood, heroRecords, heroRecordsStatus, pendingAdventure, generateAdventure, showToast } =
    useAppState();
  const waiting = heroRecordsStatus === 'loading';
  const [busy, setBusy] = useState(false);

  const today = todayIso();
  // 기록 결과가 열려 있는 동안에는 방금 보낸 기록을 빼고 지난 모습을 보여 준다 — 결과 화면이 덮기 전에
  // 오늘 탭이 '모습 바뀜'을 먼저 비추지 않게. 결과를 닫으면(저장·공유·그냥 떠남) 새 모습으로 바뀐다
  const sentEntryId = pendingAdventure?.entryId;
  const mood = useMemo(
    () =>
      sentEntryId ? computeHeroMood({ records: heroRecords.filter((r) => r.id !== sentEntryId), today }) : heroMood,
    [sentEntryId, heroRecords, heroMood, today],
  );
  const { text } = useAppTheme();
  const copy = text.mood[mood.mood];
  const tutorial = useTutorial();
  // 튜토리얼: 윤슬이 첫 한 줄을 청한다. 보냈는데 결과에서 줍지 않고 나왔으면 한 줄 더 청한다
  const say = tutorial.hint('record')
    ? { text: TUTORIAL_SAY.record, key: 1 }
    : tutorial.hint('result') && !sentEntryId
      ? { text: TUTORIAL_SAY.again, key: 2 }
      : null;
  // 튜토리얼을 마치면 한 번(4.3절): 윤슬 옆에 옷장이 툭 놓이고 말을 건다. 누르면 옷장이 열린다
  const wardrobe = useWardrobeGate();
  const [wardrobeOpen, setWardrobeOpen] = useState(false);
  const unlock = wardrobe.showUnlock && !waiting && !sentEntryId;
  const openWardrobe = () => {
    setWardrobeOpen(true);
    wardrobe.seeUnlock();
  };
  const progress = profile.nextLevelXp > 0 ? profile.xp / profile.nextLevelXp : 0;

  // 살아 있는 장면: 윤슬 무대가 화면 위쪽을 장면으로 채운다. 날짜·레벨은 장면 위에 뜬다
  const paddingTop = Math.max(insets.top, fSpace.sm);
  const [stageY, setStageY] = useState<number | null>(null);
  const nominalTop = paddingTop + TODAY_TOP_HEIGHT;
  const { scene, stageHeight: sceneStage, time } = useHeroScene({
    mood: mood.mood,
    waiting,
    reachTop: stageY ?? nominalTop,
    nominalTop,
  });
  const stageHeight = sceneStage ?? STAGE_HEIGHT;
  const focused = useIsFocused();

  const send = async (line: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      // 튜토리얼 첫 기록이면 전리품이 꼭 하나 떨어진다 (서버에 닿지 못해 이 기기에서 만들 때도)
      const result = await generateAdventure(line, [], 0, { firstRecord: !tutorial.state.steps.record });
      tutorial.complete('record');
      router.push(`/adventure/${result.id}`);
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.code === 'rate_limited') {
        showToast(error.message); // 서버가 다정한 안내 문구를 내려준다
      } else {
        showToast('한 줄을 보내지 못했어요. 잠시 뒤에 다시 보내 주세요');
      }
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.root}>
        <ScrollView
          contentContainerStyle={[styles.content, { paddingTop, paddingBottom: SAY_LINE_HEIGHT + fSpace.md }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.overScene}>
            <TodayTop
              heading={formatDayLong(today)}
              level={profile.level}
              progress={progress}
              onCalendar={() => router.navigate('/(tabs)/plan')}
              onLevel={() => router.navigate('/(tabs)/character')}
              onScene={!!scene}
            />
          </View>

          <FirstDayCard style={[styles.firstDay, styles.overScene]} />

          {/* 서버 기록을 받기 전에는 윤슬 없는 무대 — 푹 쉬는 중이 잠깐 비쳤다 바뀌지 않게.
              장면이 있으면 장면은 첫 그림부터 있고(마지막 장소), 윤슬만 기록을 받은 뒤 나타난다 */}
          {waiting && !scene ? (
            <View style={[styles.stage, { height: stageHeight }]} />
          ) : (
            // 모습 바뀜 연출은 기록 결과의 몫 — 결과를 닫고 돌아오면 깜박임 없이 글과 함께 새 모습이다
            <View style={styles.stage} onLayout={(e) => setStageY(e.nativeEvent.layout.y)}>
              <Hero
                mood={mood.mood}
                stageHeight={stageHeight}
                flickOnChange={false}
                say={unlock ? UNLOCK_SAY : say}
                scene={scene}
              />
              {unlock ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="옷장 열기. 새 옷이 왔어요"
                  onPress={openWardrobe}
                  style={({ pressed }) => [
                    styles.wardrobe,
                    scene && { bottom: SCENE_WALKER_BOTTOM },
                    pressed && styles.wardrobePressed,
                  ]}
                >
                  <WardrobeProp dropDelay={300} cell={3} />
                </Pressable>
              ) : null}
            </View>
          )}

          <View style={[styles.mood, waiting && styles.hidden]} accessibilityElementsHidden={waiting}>
            <Text style={[fType.moodLine, styles.center]} accessibilityRole="header">
              {copy.line}
            </Text>
            <View style={styles.next}>
              <MoodTag mood={mood.mood} />
              <Text style={styles.reason}>{moodReasonLine(mood, today)}</Text>
            </View>
          </View>

          <StatsFold stats={profile.stats} />
        </ScrollView>

        <View style={styles.dock}>
          <LinearGradient
            colors={[PAPER_CLEAR, fColors.paper]}
            locations={[0, 0.3]}
            style={[StyleSheet.absoluteFill, styles.passThrough]}
          />
          <SayLine
            busy={busy}
            onSend={send}
            onMic={() => showToast('말로 남기기는 아직 준비 중이에요. 지금은 한 줄로 적어 주세요')}
          />
        </View>
      </View>
      <WardrobeSheet visible={wardrobeOpen} onClose={() => setWardrobeOpen(false)} intro />
      {/* 밤 장면은 맨 위가 어두워서 상태 막대 글자를 밝게 */}
      {focused && scene && time === 'night' ? <StatusBar style="light" /> : null}
    </KeyboardAvoidingView>
  );
}

const UNLOCK_SAY = { text: '새 옷이 왔어! 입어 볼래?', key: 1 };

/** 장면이 없는 테마의 무대 높이 (시안 F 오늘) */
const STAGE_HEIGHT = 412;
/** 오늘 머리말 높이 (TodayTop minHeight) — 장면 무대 높이를 잴 때 */
const TODAY_TOP_HEIGHT = 44;

/** 입력 줄 위 흐림: 종이색 → 투명 (시안 linear-gradient(transparent, paper 30%)) */
const PAPER_CLEAR = `${fColors.paper}00`;

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: fColors.paper,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: fSpace.md,
  },
  stage: {
    marginHorizontal: -fSpace.md,
  },
  // 머리말·튜토리얼 카드는 무대 위로 올라온 장면보다 위 층
  overScene: {
    zIndex: 1,
  },
  firstDay: {
    marginTop: fSpace.xs,
  },
  // 윤슬 오른쪽 발밑 줄 (무대 바닥 24pt 위). 가장 넓은 모습(누워 자기)의 발끝과 겹치지 않는 자리
  wardrobe: {
    position: 'absolute',
    right: fSpace.md,
    bottom: fSpace.lg,
    padding: fSpace['2xs'],
  },
  wardrobePressed: {
    transform: [{ translateY: 2 }],
  },
  hidden: {
    opacity: 0,
  },
  mood: {
    alignItems: 'center',
    gap: fSpace['2xs'],
  },
  center: {
    textAlign: 'center',
  },
  next: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'center',
    columnGap: fSpace.xs,
  },
  reason: {
    ...fType.bodySm,
    color: fColors.muted,
  },
  dock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    pointerEvents: 'box-none',
  },
  passThrough: {
    pointerEvents: 'none',
  },
});
