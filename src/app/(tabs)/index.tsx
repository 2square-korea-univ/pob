import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Page } from '@/components/common/Page';
import { Text } from '@/components/common/ScaledText';
import { Hero, MoodTag, SCENE_PAPER_BAND, SCENE_WALKER_BOTTOM, SceneStatusBar, useHeroScene } from '@/components/hero';
import { TermsNotice } from '@/components/legal/TermsNotice';
import { NicknameCard, useNicknameNotice } from '@/components/nickname/NicknameCard';
import { NicknameSheet } from '@/components/nickname/NicknameSheet';
import { QuestPill } from '@/components/quest/QuestPill';
import { GiftProp } from '@/components/reward/GiftProp';
import { QuestSheet } from '@/components/quest/QuestSheet';
import { moodLift } from '@/components/today/moodFit';
import { SayLine, SAY_LINE_HEIGHT } from '@/components/today/SayLine';
import { StatsFold } from '@/components/today/StatsFold';
import { TodayTop } from '@/components/today/TodayTop';
import { useSendRecord } from '@/components/today/useSendRecord';
import { FirstDayLine } from '@/components/tutorial/FirstDayLine';
import { TUTORIAL_SAY } from '@/components/tutorial/tutorialCopy';
import { useProgressCue } from '@/components/wardrobe/useProgressCue';
import { useWardrobeGate } from '@/components/wardrobe/useWardrobeGate';
import { WardrobeProp } from '@/components/wardrobe/WardrobeProp';
import { WardrobeSheet } from '@/components/wardrobe/WardrobeSheet';
import { formatDayLong } from '@/components/sheet/recordText';
import { computeHeroMood, moodReasonLine } from '@/services/heroMood';
import { useAppState } from '@/state/AppState';
import { useFirstReward } from '@/state/FirstReward';
import { useWinter } from '@/state/Winter';
import { useQuests } from '@/state/Quests';
import { useTutorial } from '@/state/Tutorial';
import { fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useAppTheme } from '@/theme/ThemeContext';
import { todayIso } from '@/utils/date';

/**
 * 오늘 (시안 F today.html) — 화면이 곧 윤슬이다.
 * 지난 기록으로 정해진 모습이 가운데 크게 서 있고, 아래 한 줄을 보내면 기록 결과에서 모습이 바뀐다.
 * 기록이 하나도 없으면 "푹 쉬는 중" — 첫 한 줄에 일어나는 연출이 첫 기록의 보상이다.
 */
export default function TodayScreen() {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const {
    profile,
    heroMood,
    moodNow,
    fatigue,
    heroRecords,
    heroRecordsStatus,
    pendingAdventure,
    showToast,
  } = useAppState();
  const { worn, ready: closetReady } = useWinter();
  /** 겨울옷이 늦거나 받지 못해 원래 모습이 서 있다 */
  const [standIn, setStandIn] = useState(false);
  // 옷장을 읽기 전에 그리면 겨울옷을 입은 사람에게 원래 모습이 잠깐 비친다
  const waiting = heroRecordsStatus === 'loading' || !closetReady;
  const { busy, send } = useSendRecord();

  const today = todayIso();
  // 기록 결과가 열려 있는 동안에는 방금 보낸 기록을 빼고 지난 모습을 보여 준다 — 결과 화면이 덮기 전에
  // 오늘 탭이 '모습 바뀜'을 먼저 비추지 않게. 결과를 닫으면(저장·공유·그냥 떠남) 새 모습으로 바뀐다
  const sentEntryId = pendingAdventure?.entryId;
  const mood = useMemo(
    () =>
      sentEntryId
        ? computeHeroMood({ records: heroRecords.filter((r) => r.id !== sentEntryId), today, now: moodNow })
        : heroMood,
    [sentEntryId, heroRecords, heroMood, today, moodNow],
  );
  const { text } = useAppTheme();
  const copy = text.mood[mood.mood];
  const tutorial = useTutorial();
  // 첫 하루: 새 계정이면 이번 실행에 한 번 첫 하루 화면을 연다 (접었으면 열지 않고, 맨 위 한 줄로 다시 연다).
  // 첫 하루를 닫고 왔는데 아직 첫 기록 전이면 윤슬이 여기서도 같은 말을 건다 — 이 입력 줄로 보내도 첫 기록이다
  useEffect(() => {
    if (!tutorial.ready || tutorial.completed || tutorial.folded || firstDayOpened) return;
    firstDayOpened = true;
    router.push('/first-day');
  }, [tutorial.ready, tutorial.completed, tutorial.folded, router]);
  const say = tutorial.hint('record') ? { text: TUTORIAL_SAY.record, key: 1 } : null;
  // 튜토리얼을 마치면 한 번(4.3절): 윤슬 옆에 옷장이 툭 놓이고 말을 건다. 누르면 옷장이 열린다
  const wardrobe = useWardrobeGate();
  // 기록 결과를 닫고 돌아오면 뿌듯해하고, 그 보상으로 레벨이 오르면 기뻐한다
  const cue = useProgressCue(profile.id, sentEntryId, profile.level);
  const [wardrobeOpen, setWardrobeOpen] = useState(false);
  // 첫 레벨업 선물을 아직 열지 않았으면 선물이 먼저 (옷장은 선물을 연 다음)
  const gift = useFirstReward();
  const unlock = wardrobe.showUnlock && !waiting && !sentEntryId && !gift.due;
  const openWardrobe = () => {
    setWardrobeOpen(true);
    wardrobe.seeUnlock();
  };
  // 옮기면서 닉네임이 바뀐 사람에게만. 카드는 프로필만 보고 떠서 기록 결과가 열리고 닫혀도 무대가 움직이지 않는다
  const askNickname = useNicknameNotice();
  const [nicknameOpen, setNicknameOpen] = useState(false);
  const progress = profile.nextLevelXp > 0 ? profile.xp / profile.nextLevelXp : 0;
  // 퀘스트: 윤슬 곁 작은 알약 하나 (오늘은 글을 줄인다). 오늘 탭이 앞으로 올 때마다 판을 새로 받는다
  const quests = useQuests();
  const refreshQuests = quests.refresh;
  useFocusEffect(
    useCallback(() => {
      void refreshQuests();
    }, [refreshQuests]),
  );
  const [questsOpen, setQuestsOpen] = useState(false);
  const showQuests = quests.ready && quests.quests.length > 0 && !waiting && !sentEntryId;

  // 살아 있는 장면: 윤슬 무대가 화면 위쪽을 장면으로 채운다. 날짜·레벨은 장면 위에 뜬다
  const paddingTop = Math.max(insets.top, fSpace.sm);
  const [headHeight, setHeadHeight] = useState<number | null>(null);
  const nominalTop = paddingTop + TODAY_TOP_HEIGHT;
  const { scene, stageHeight: sceneStage } = useHeroScene({
    mood: mood.mood,
    waiting,
    // 무대는 머리말 묶음 바로 아래다. 무대의 y로 재지 않는다 — 웹의 onLayout은 크기가 바뀔 때만 와서,
    // 약관 안내·튜토리얼 줄이 뒤늦게 나타나면 장면이 화면 맨 위에 닿지 않는다
    reachTop: headHeight !== null ? paddingTop + headHeight : nominalTop,
    nominalTop,
  });
  const stageHeight = sceneStage ?? STAGE_HEIGHT;
  // 첫 화면이 좁으면(튜토리얼 카드가 무대를 밀어 내림) 모습 글을 무대 아래 종이 띠로 올려 입력 줄에 가리지 않게.
  // 무대 아래 끝은 머리말~무대를 감싼 묶음의 높이로 잰다 — 웹의 onLayout은 크기가 바뀔 때만 와서,
  // 카드가 뒤늦게 나타나 무대가 내려가도 무대의 y는 다시 오지 않는다
  const [upperHeight, setUpperHeight] = useState<number | null>(null);
  const [viewHeight, setViewHeight] = useState<number | null>(null);
  const [moodHeight, setMoodHeight] = useState<number | null>(null);
  const lift =
    scene && upperHeight !== null && viewHeight !== null && moodHeight !== null
      ? moodLift({
          stageBottom: paddingTop + upperHeight,
          moodHeight,
          viewportHeight: viewHeight,
          dockHeight: SAY_LINE_HEIGHT,
          gap: fSpace.xs,
          max: SCENE_PAPER_BAND,
        })
      : 0;

  return (
    <Page>
    <KeyboardAvoidingView style={styles.root} behavior="padding">
      <View style={styles.root}>
        <ScrollView
          onLayout={(e) => setViewHeight(e.nativeEvent.layout.height)}
          contentContainerStyle={[styles.content, { paddingTop, paddingBottom: SAY_LINE_HEIGHT + fSpace.md }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View onLayout={(e) => setUpperHeight(e.nativeEvent.layout.height)}>
            <View style={styles.overScene} onLayout={(e) => setHeadHeight(e.nativeEvent.layout.height)}>
              <TodayTop
                heading={formatDayLong(today)}
                level={profile.level}
                progress={progress}
                onCalendar={() => router.navigate('/(tabs)/plan')}
                onLevel={() => router.navigate('/(tabs)/character')}
                onScene={!!scene}
              />
              <TermsNotice style={styles.headLine} />
              {/* 한 번에 한 줄만 — 약관 안내는 시행 전에만, 닉네임 카드는 시행 뒤에만 뜬다 */}
              {askNickname ? (
                <NicknameCard onPress={() => setNicknameOpen(true)} style={styles.nickname} />
              ) : (
                <FirstDayLine style={styles.headLine} />
              )}
            </View>

            {/* 서버 기록을 받기 전에는 윤슬 없는 무대 — 푹 쉬는 중이 잠깐 비쳤다 바뀌지 않게.
                장면이 있으면 장면은 첫 그림부터 있고(마지막 장소), 윤슬만 기록을 받은 뒤 나타난다 */}
            {waiting && !scene ? (
              <View style={[styles.stage, { height: stageHeight }]} />
            ) : (
              // 모습 바뀜 연출은 기록 결과의 몫 — 결과를 닫고 돌아오면 깜박임 없이 글과 함께 새 모습이다
              <View style={styles.stage}>
                <Hero
                  mood={mood.mood}
                  winter={worn}
                  onStandIn={setStandIn}
                  paused={wardrobeOpen}
                  cue={cue}
                  stageHeight={stageHeight}
                  flickOnChange={false}
                  say={unlock ? UNLOCK_SAY : say}
                  scene={scene}
                />
                {showQuests ? (
                  <View style={[styles.quest, scene && { bottom: SCENE_WALKER_BOTTOM }]}>
                    <QuestPill quests={quests.quests} onPress={() => setQuestsOpen(true)} />
                  </View>
                ) : null}
                <GiftProp hidden={waiting || !!sentEntryId} style={[styles.wardrobe, scene && { bottom: SCENE_WALKER_BOTTOM }]} />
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
          </View>

          <View
            style={[styles.mood, lift > 0 && { marginTop: -lift }, waiting && styles.hidden]}
            accessibilityElementsHidden={waiting}
            onLayout={(e) => setMoodHeight(e.nativeEvent.layout.height)}
          >
            <Text style={[fType.moodLine, styles.center]} accessibilityRole="header">
              {worn && !standIn && mood.mood === 'rest' ? text.restAwake.line : copy.line}
            </Text>
            <View style={styles.next}>
              <MoodTag mood={mood.mood} />
              <Text style={styles.reason}>{moodReasonLine(mood, today)}</Text>
            </View>
          </View>

          <StatsFold stats={profile.stats} fatigue={fatigue} />
        </ScrollView>

        <View style={styles.dock}>
          <LinearGradient
            colors={[`${fColors.pageDeep}00`, fColors.pageDeep]}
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
      <QuestSheet visible={questsOpen} onClose={() => setQuestsOpen(false)} />
      <NicknameSheet visible={nicknameOpen} onClose={() => setNicknameOpen(false)} />
      {/* 밤 장면은 맨 위가 어두워서 상태 막대 글자를 밝게 */}
      {scene ? <SceneStatusBar /> : null}
    </KeyboardAvoidingView>
    </Page>
  );
}

const UNLOCK_SAY = { text: '새 옷이 왔어! 입어 볼래?', key: 1 };

/** 이번 실행에 첫 하루 화면을 저절로 연 적이 있는지 — 웹에서 뒤로 가 오늘로 와도 다시 끌고 가지 않게 */
let firstDayOpened = false;

/** 장면이 없는 테마의 무대 높이 (시안 F 오늘) */
const STAGE_HEIGHT = 412;
/** 오늘 머리말 높이 (TodayTop minHeight) — 장면 무대 높이를 잴 때 */
const TODAY_TOP_HEIGHT = 44;

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: fSpace.md,
  },
  stage: {
    marginHorizontal: -fSpace.md,
  },
  // 머리말·약관 안내·튜토리얼 줄은 무대 위로 올라온 장면보다 위 층
  overScene: {
    zIndex: 1,
  },
  headLine: {
    marginTop: fSpace.xs,
  },
  // 첫 하루 한 줄(8 + 40)과 높이를 맞춘다(4 + 44) — 둘이 바뀌어도 무대가 그대로다
  nickname: {
    marginTop: fSpace['2xs'],
  },
  // 윤슬 오른쪽 발밑 줄 (무대 바닥 24pt 위). 가장 넓은 모습(누워 자기)의 발끝과 겹치지 않는 자리
  wardrobe: {
    position: 'absolute',
    right: fSpace.md,
    bottom: fSpace.lg,
    padding: fSpace['2xs'],
  },
  // 윤슬 왼쪽 발밑 줄 (옷장 자리의 맞은편) — 가장 넓은 모습의 발끝과 겹치지 않는다
  quest: {
    position: 'absolute',
    left: fSpace.md,
    bottom: fSpace.lg,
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
