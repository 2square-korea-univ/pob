import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/common/ScaledText';
import { FButton, GainChip } from '@/components/f';
import { Page } from '@/components/common/Page';
import { ReportLink } from '@/components/ai/ReportLink';
import { storyReportTarget } from '@/components/ai/reportTarget';
import { Hero, PixelBubble, SceneBand, sceneBandHeight, SceneStatusBar, useBanded } from '@/components/hero';
import { FLICK_LEAD_MS } from '@/components/hero/motion';
import { GrowingLevelPill } from '@/components/result/GrowingLevelPill';
import { dropsFor, dropsLandMs, LootDrop } from '@/components/result/LootDrop';
import { MoodShift } from '@/components/result/MoodShift';
import { useRequireAge } from '@/components/legal/AgeSheet';
import { usePlazaOpen } from '@/components/plaza/PlazaDoor';
import { ConfirmSheet } from '@/components/plaza/PlazaSheets';
import { PrivacyNote } from '@/components/result/PrivacyNote';
import { PlanMadeCard } from '@/components/plan/PlanMadeCard';
import { QuestChips } from '@/components/quest/QuestChips';
import { SentLine } from '@/components/result/SentLine';
import { SkillBasis } from '@/components/result/SkillBasis';
import { AFTER, LAND_AT, moodSwapAt, Rise, STORY, SWAP_AFTER_STORY, SWAP_AT } from '@/components/result/stage';
import { StoryScene } from '@/components/result/StoryScene';
import { LineIcon } from '@/components/f/LineIcon';
import { HERO_MOOD_COPY } from '@/services/heroMood';
import { useAppState } from '@/state/AppState';
import { useTutorial } from '@/state/Tutorial';
import { TUTORIAL_SAY } from '@/components/tutorial/tutorialCopy';
import { fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { RecordTheme, useAppTheme, useRecordTheme } from '@/theme/ThemeContext';
import {
  adventureBadge,
  isStarterRecord,
  planBonusOf,
  questBonusOf,
  recordXpOf,
  skillGainView,
  titleKeyOf,
} from '../../../packages/shared/src';

const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

/**
 * 서버가 뒤이어 채운 부분(능력치·번역)은 도착한 때 처음 그려진다. 그려지는 순간 한 번,
 * 화면을 연 때부터 지금까지(elapsed)를 재서 plan으로 "지금부터 몇 ms 뒤"를 정해 children에 넘긴다.
 * 처음부터 와 있었으면 elapsed가 0이라 원래 시각표 그대로다.
 */
function Arrived({
  openedAt,
  run,
  plan,
  children,
}: {
  openedAt: number;
  run: boolean;
  /** elapsed → 화면을 연 때부터 따진 시각(ms). 이미 지났으면 바로 */
  plan: (elapsed: number) => number;
  children: (delay: number) => React.ReactNode;
}) {
  const [delay] = useState(() => {
    const elapsed = Date.now() - openedAt;
    return run ? Math.max(0, plan(elapsed) - elapsed) : 0;
  });
  return <>{children(delay)}</>;
}

/**
 * 기록 결과 (시안 F result.html) — 보낸 한 줄이 윤슬에게 떨어지고, 그 한 줄이 판타지 장면으로 번역되고,
 * 윤슬의 모습이 바뀌는 화면.
 *
 * 서버는 경험치·모습에 필요한 것부터 바로 주고, 능력치(약 3초)와 판타지 번역(7~9초)은 끝나는 대로 채운다
 * (adventure.pending, AppState가 받아 붙인다). 그래서 시각표가 둘이다:
 * - 번역이 처음부터 와 있으면(mock·넘김): 한 줄이 닿음 → 번역 장면 → 모습 바뀜 → 얻은 것 → 전리품
 * - 번역이 아직이면: 한 줄이 닿음 → 윤슬이 "옮기는 중" → 모습 바뀜(능력치가 오는 대로) → 얻은 것 → 번역 장면 → 전리품
 * 모습은 능력치와 함께 바뀐다: 능력치가 올 때까지 윤슬 그림·모습 칩·한 줄 셋 다 옛 모습이고, 바뀌는 순간 함께 바뀐다.
 * 전리품은 번역이 고르므로 늘 번역 장면 뒤에 떨어진다. 눌러서 줍고, 안 주워도 저장할 때 가방에 들어간다.
 * 번역이 오기 전에는 광장 공유를 막는다 (광장 카드는 번역으로 만든다).
 *
 * 저장하지 않고 닫거나 뒤로 가면 "나만 보기"로 저장한다 — 원문은 기본 비공개이고, 한 줄만 써도 보상은 받는다.
 */
export default function AdventureResultScreen() {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { id } = useLocalSearchParams<{ id: string }>();
  const {
    findAdventure,
    pendingAdventure,
    savePrivate,
    shareToPlaza,
    unshareRecord,
    deleteRecord,
    showToast,
    profile,
    heroMood,
    heroRecords,
    lastMoodChange,
  } = useAppState();

  const requireAge = useRequireAge();
  const plazaOpen = usePlazaOpen();
  // 나이 시트를 기다리는 사이 능력치·번역이 도착할 수 있다 — 답이 온 뒤의 결과로 공유한다
  const shareNow = useRef(shareToPlaza);
  useEffect(() => {
    shareNow.current = shareToPlaza;
  }, [shareToPlaza]);

  const adventure = findAdventure(id ?? '');
  const isPending = !!adventure && pendingAdventure?.id === adventure.id;
  const record = adventure ? heroRecords.find((r) => r.id === adventure.entryId) : undefined;
  const sentText = record?.rawText;
  const storyPending = !!adventure?.pending?.includes('story');
  const statsPending = !!adventure?.pending?.includes('stats');
  // 제목·서사·칭호·전리품·능력치 칩은 그 기록을 쓴 때의 테마, 윤슬 그림·말은 지금 테마
  const recordTheme = useRecordTheme(adventure?.themeId);
  const appTheme = useAppTheme();

  // 처음 열린 순간의 장면을 고정한다 — 저장하며 다시 그려져도 연출이 흔들리지 않게
  const [scene] = useState(() => {
    const change = adventure && lastMoodChange?.adventureId === adventure.id ? lastMoodChange : null;
    const to = change?.to ?? heroMood.mood;
    const fresh = isPending; // 방금 보낸 기록 (일지에서 다시 열면 연출 없이 지금 모습)
    const changed = fresh && !!change && change.from !== change.to;
    const run = fresh && !reduced;
    // 번역이 처음부터 와 있으면 번역 장면이 먼저, 모습은 그 뒤에 바뀐다
    const storyFirst = run && !storyPending;
    const swapAt = storyFirst ? SWAP_AFTER_STORY : SWAP_AT;
    const storyEnd = STORY.at + STORY.decodeAfter + STORY.done;
    return {
      fresh,
      to,
      from: changed && change ? change.from : to,
      run,
      changed,
      storyFirst,
      swapAt,
      playChange: run && changed,
      drop: run && !!sentText,
      revealAt: run ? (changed ? swapAt : storyFirst ? storyEnd : LAND_AT) : 0,
    };
  });

  const [openedAt] = useState(() => Date.now());

  // 결정기가 기록 종류를 원문 규칙과 다르게 정하면(능력치와 함께 온다) 바뀌는 모습도 그 값으로 —
  // 모습이 바뀌는 기록은 능력치가 올 때까지 옛 모습이라 그 뒤에 읽는다 (docs/GAME_SYSTEM.md 23절)
  const liveChange = adventure && lastMoodChange?.adventureId === adventure.id ? lastMoodChange : null;
  const moodTo = scene.changed && !statsPending && liveChange ? liveChange.to : scene.to;
  const playChange = scene.playChange && moodTo !== scene.from;

  // 윤슬 그림은 능력치가 올 때까지 옛 모습이다. 바뀌는 순간(moodSwapAt)보다 FLICK_LEAD_MS 먼저 새 모습을 넘기면
  // 윤슬이 그동안 깜박이다가 그 순간 바뀐다 — 모습 칩·한 줄(MoodShift)과 같은 순간
  const [heroShown, setHeroShown] = useState(scene.playChange ? scene.from : scene.to);
  useEffect(() => {
    if (statsPending || heroShown === moodTo) return;
    const elapsed = Date.now() - openedAt;
    const swap = setTimeout(
      () => setHeroShown(moodTo),
      Math.max(0, moodSwapAt(scene.swapAt, elapsed) - FLICK_LEAD_MS - elapsed),
    );
    return () => clearTimeout(swap);
  }, [statsPending, heroShown, moodTo, scene, openedAt]);

  // 번역이 아직이면 윤슬이 말풍선으로 기다림을 알린다 (오래 걸리면 한 번 바꾼다)
  const [waitLine, setWaitLine] = useState<{
    text: string;
    key: number;
  } | null>(null);
  useEffect(() => {
    if (!storyPending) return;
    const elapsed = Date.now() - openedAt;
    const first = setTimeout(
      () => setWaitLine({ text: '이야기로 옮기는 중', key: 1 }),
      Math.max(0, STORY.bubble - elapsed),
    );
    const long = setTimeout(
      () => setWaitLine({ text: '조금만 기다려 줘요', key: 2 }),
      Math.max(0, STORY.bubbleLong - elapsed),
    );
    return () => {
      clearTimeout(first);
      clearTimeout(long);
    };
  }, [storyPending, openedAt]);

  // 첫 하루(튜토리얼 줍기 차례): 떨어진 것을 하나 주우면 아래 손짓이 "다음" 하나로 바뀐다 — 나만 보기로 저장하고
  // 첫 하루 화면(계획)으로. 떨어진 게 하나도 없는 기록이면 결과가 다 나온 뒤 바로 "다음". 차례는 연 순간으로 정해 둔다
  // (주워서 단계가 끝나도 이 화면의 손짓은 그대로).
  const tutorial = useTutorial();
  const completeTutorial = tutorial.complete;
  // 첫 하루 화면이 record를 적자마자 이 화면을 연다 — 그 표시가 아직 안 비쳤어도 첫 기록의 결과다
  const [guided] = useState(() => isPending && (tutorial.hint('result') || tutorial.hint('record')));
  const [picked, setPicked] = useState(false);
  const resultLanded = scene.fresh && !storyPending && !(scene.changed && statsPending);
  const nothingDropped = !!adventure && adventure.loot.length === 0 && adventure.currencyGained <= 0;
  const showNext = guided && (picked || (resultLanded && nothingDropped));

  // 번역이 늦게 도착하면 화면 읽기 프로그램에 알린다
  const storyTitle = adventure?.title;
  const storyWasPending = useRef(storyPending);
  useEffect(() => {
    if (storyWasPending.current && !storyPending && storyTitle) {
      AccessibilityInfo.announceForAccessibility(`이야기가 도착했어요. ${storyTitle}`);
    }
    storyWasPending.current = storyPending;
  }, [storyPending, storyTitle]);

  const [busy, setBusy] = useState(false);

  // 일지에서 다시 연 기록: 광장에서 내리기·광장에 올리기·지우기 (docs/GAME_SYSTEM.md 22절)
  const [sheet, setSheet] = useState<null | 'unshare' | 'delete'>(null);
  const [working, setWorking] = useState(false);
  /** 지운 뒤 화면을 닫는 동안 "찾지 못했어요"가 비치지 않게 */
  const [leaving, setLeaving] = useState(false);

  // 저장·공유를 고르지 않고 이 화면을 떠나면(닫기, 뒤로, 밀어 닫기) 나만 보기로 저장.
  // 첫 하루 줍기 차례였으면 줍지 않고 떠나도 줍기는 끝낸 것으로 — 보상은 그래도 가방에 들어간다
  const decided = useRef(false);
  const leaveSave = useRef<(() => void) | null>(null);
  useEffect(() => {
    leaveSave.current =
      isPending && adventure
        ? () => {
            savePrivate(adventure.id);
            if (guided) completeTutorial('result');
          }
        : null;
  }, [isPending, adventure, savePrivate, guided, completeTutorial]);
  useEffect(
    () =>
      navigation.addListener('beforeRemove', () => {
        if (!decided.current) leaveSave.current?.();
      }),
    [navigation],
  );

  const paddingTop = Math.max(insets.top, fSpace.sm);
  const banded = useBanded();
  const actionsBottom = Math.max(fSpace.lg, insets.bottom + fSpace.xs);

  const close = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  };
  // 캐릭터를 위에 쌓는다 — 뒤로 오면 이 화면에서 저장·공유를 마저 고를 수 있다
  const toCharacter = () => router.push('/(tabs)/character');

  if (!adventure) {
    if (leaving) return <Page />;
    return (
      <Page style={[styles.missing, { paddingTop }]}>
        <Text style={[fType.heading, styles.center]}>이 기록을 찾지 못했어요</Text>
        <FButton tone="line" label="오늘로 돌아가기" onPress={close} style={styles.missingButton} />
      </Page>
    );
  }

  const onSave = () => {
    if (busy || !isPending) return;
    setBusy(true);
    decided.current = true;
    savePrivate(adventure.id);
    router.dismissTo('/(tabs)/journal');
  };

  // 첫 하루: 나만 보기로 저장하고 첫 하루 화면(계획)으로. 첫 하루가 아래에 없으면(오늘 탭에서 보냈으면) 이 자리에 연다
  const onNext = () => {
    if (busy || !isPending) return;
    setBusy(true);
    decided.current = true;
    savePrivate(adventure.id);
    completeTutorial('result');
    router.dismissTo('/first-day');
  };

  const onShare = async () => {
    if (busy || !isPending || storyPending) return;
    setBusy(true);
    if (!(await requireAge())) {
      setBusy(false);
      return;
    }
    decided.current = true;
    shareNow.current(adventure.id); // sanitize된 판타지 요약만 나간다 — 원문은 나가지 않는다
    router.dismissTo('/(tabs)/plaza');
  };

  const onShareSaved = async () => {
    if (await requireAge()) shareNow.current(adventure.id);
  };

  const example = !!record && isStarterRecord(record);
  const shared = adventure.visibility === 'shared';

  const onUnshare = async () => {
    setWorking(true);
    await unshareRecord(adventure.id);
    setWorking(false);
    setSheet(null);
  };

  const onDelete = async () => {
    setWorking(true);
    setLeaving(true);
    const ok = await deleteRecord(adventure.entryId);
    setLeaving(ok);
    setWorking(false);
    setSheet(null);
    if (ok) close();
  };

  const deleteMessage = example
    ? '일지에서 빠져요. 지운 기록은 되돌리지 못해요.'
    : `${shared ? '광장 카드와 ' : ''}경험치 ${recordXpOf(adventure)}·능력치·전리품도 함께 빠져요. 지운 기록은 되돌리지 못해요.`;

  const xpBefore = profile.nextLevelXp > 0 ? profile.xp / profile.nextLevelXp : 0;
  // 이 기록이 달성한 퀘스트 보너스도 저장할 때 같이 들어간다
  const questBonus = questBonusOf(adventure.quests);
  const xpAfter =
    profile.nextLevelXp > 0
      ? Math.min(1, (profile.xp + (isPending ? adventure.xpGained + questBonus.xp : 0)) / profile.nextLevelXp)
      : 0;

  // 이 기록이 기른 숙련도 — 서버가 기록을 만들 때 정한 값(그때의 레벨)
  const skills = (adventure.skillGains ?? []).map(skillGainView);
  // 계획 완수 보너스는 경험치에 들어 있다 — 칩은 경험치 옆에 따로 (GAME_SYSTEM 20절)
  const planBonus = planBonusOf(adventure);
  const gains = [
    {
      key: 'xp',
      label: `+${adventure.xpGained - planBonus} XP`,
      xp: true as const,
      streakBonus: adventure.streakBonusXp,
      boostBonus: adventure.boostBonusXp,
    },
    ...(planBonus > 0 ? [{ key: 'plan', label: `계획 +${planBonus}`, xp: true as const, icon: 'calendar' as const, a11yLabel: `계획 완수 보너스 경험치 +${planBonus}` }] : []),
    // 피로도는 기록으로 계산하는 수라(캐릭터 화면) 엔진의 애쓴 흔적 칩(+1·+2)은 띄우지 않는다 — 두 수가 엇갈리지 않게
    ...adventure.statDeltas
      .filter((d) => d.key !== 'fatigue')
      .map((d) => ({
        key: d.key,
        label: `${recordTheme.text.stats[d.key]} ${sign(d.delta)}`,
        stat: d.key,
      })),
  ];
  const at = scene.revealAt;

  // 번역 장면: 쓴 한 줄이 내려앉은 뒤, 번역이 와 있는 대로 제목이 풀린다 (elapsed = 번역이 도착한 때)
  const decodeAt = (elapsed: number) => Math.max(STORY.at + STORY.decodeAfter, elapsed);
  // 모습이 바뀌는 순간 (elapsed = 능력치가 도착한 때, 처음부터 와 있었으면 0)
  const swapAt = (elapsed: number) => moodSwapAt(scene.swapAt, elapsed);
  // 전리품은 번역이 고른다 — 번역이 먼저 왔으면 모습이 바뀐 뒤, 늦게 왔으면 번역 장면이 끝난 뒤.
  // 모습이 바뀌는 기록이면 능력치(=바뀌는 순간)도 기다린다 (elapsed = 번역과 능력치 중 늦게 온 때)
  const lootAt = (elapsed: number) =>
    scene.storyFirst && scene.changed
      ? swapAt(elapsed) + AFTER.loot
      : Math.max(decodeAt(elapsed) + STORY.done, at + AFTER.loot);
  const lootReady = !storyPending && !(scene.changed && statsPending);
  // 얻은 것(능력치): 모습이 바뀐 뒤 (elapsed = 능력치가 도착한 때)
  const gainsAt = (elapsed: number) =>
    scene.changed ? swapAt(elapsed) + AFTER.gains : Math.max(at + AFTER.gains, elapsed);
  const badge = adventureBadge(adventure, recordTheme.text);
  const badgeKey = titleKeyOf(adventure);
  const newBadge = scene.fresh && !storyPending && !!badgeKey && !profile.titleKeys.includes(badgeKey);
  const reportTarget = storyReportTarget(adventure, example);

  return (
    <RecordTheme themeId={adventure.themeId}>
      <Page>
        <ScrollView
          contentContainerStyle={[
            styles.content,
            {
              paddingTop,
              paddingBottom: scene.fresh ? ACTION_H + fSpace.sm + actionsBottom + fSpace.md : actionsBottom,
            },
          ]}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.top}>
            {/* 위쪽에 지금 장면 띠. 윤슬 무대(빛)가 그 아래로 이어진다 */}
            <SceneBand height={sceneBandHeight(insets.top)} top={-paddingTop} bleed={fSpace.md} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="닫고 돌아가기"
              onPress={close}
              style={({ pressed }) => [styles.close, banded && styles.closeGlass, pressed && styles.closePressed]}
            >
              <LineIcon name="close" size={24} />
            </Pressable>
            <GrowingLevelPill
              level={profile.level}
              from={xpBefore}
              to={xpAfter}
              delay={at + AFTER.ring}
              run={scene.run}
              onPress={toCharacter}
            />
          </View>

          <View style={styles.stageWrap}>
            <Hero
              mood={heroShown}
              stageHeight={STAGE_H}
              onChanged={() =>
                AccessibilityInfo.announceForAccessibility(
                  `${HERO_MOOD_COPY[moodTo].name}. ${appTheme.text.mood[moodTo].line}`,
                )
              }
              hopKey={storyPending ? (waitLine?.key ?? 0) : 0}
            />
            {scene.drop && sentText ? <SentLine text={sentText} /> : null}
            {/* 윤슬의 말(픽셀 말풍선). 결과 무대는 낮아서 머리 위 대신 무대 위쪽에 띄운다 */}
            {storyPending && waitLine ? (
              <View style={styles.waitRow} accessibilityLiveRegion="polite">
                <PixelBubble popKey={waitLine.key}>{waitLine.text}</PixelBubble>
              </View>
            ) : null}
            {scene.fresh && lootReady ? (
              <Arrived openedAt={openedAt} run={scene.run} plan={lootAt}>
                {(delay) => {
                  const drops = dropsFor(adventure.loot, adventure.currencyGained, recordTheme.text);
                  return (
                    <>
                      <LootDrop
                        drops={drops}
                        at={delay}
                        run={scene.run}
                        floorY={STAGE_H - FLOOR_FROM_BOTTOM}
                        onPick={(line) => {
                          showToast(line);
                          completeTutorial('result');
                          setPicked(true);
                        }}
                      />
                      {/* 첫 하루: 다 떨어져 바닥에 닿은 뒤 윤슬이 알려 주고, 하나 주우면 다음으로 */}
                      {guided && drops.length > 0 ? (
                        <Rise delay={delay + dropsLandMs(drops.length)} run={scene.run} style={styles.waitRow}>
                          <PixelBubble popKey={picked ? 2 : 1}>
                            {picked ? TUTORIAL_SAY.picked : TUTORIAL_SAY.result}
                          </PixelBubble>
                        </Rise>
                      ) : null}
                    </>
                  );
                }}
              </Arrived>
            ) : null}
          </View>

          <StoryScene
            sentText={sentText}
            story={
              storyPending
                ? null
                : {
                    title: adventure.title,
                    narrative: adventure.narrative,
                    titleBadge: badge,
                    themeNote:
                      recordTheme.id === appTheme.id ? undefined : `${recordTheme.text.name} 테마로 쓴 기록`,
                  }
            }
            run={scene.run}
            openedAt={openedAt}
            captionAt={STORY.at}
            revealAt={decodeAt}
            newBadge={newBadge}
          />

          {/* 이야기를 기다리는 동안에도 자리는 잡아 둔다 (아래 글이 나중에 툭 밀리지 않게) */}
          {storyPending || reportTarget ? (
            <View style={styles.report}>
              {reportTarget ? (
                <Arrived openedAt={openedAt} run={scene.run} plan={(elapsed) => decodeAt(elapsed) + STORY.done}>
                  {(delay) => (
                    <Rise delay={delay} run={scene.run}>
                      <ReportLink target={reportTarget} />
                    </Rise>
                  )}
                </Arrived>
              ) : null}
            </View>
          ) : null}

          {scene.playChange && statsPending ? (
            // 능력치가 올 때까지 옛 모습 칩·한 줄 (윤슬 그림도 옛 모습)
            <MoodShift from={scene.from} to={scene.from} play={false} swapAt={0} />
          ) : (
            <Arrived openedAt={openedAt} run={playChange} plan={swapAt}>
              {(delay) => <MoodShift from={scene.from} to={moodTo} play={playChange} swapAt={delay} />}
            </Arrived>
          )}

          {!statsPending ? (
            <Arrived openedAt={openedAt} run={scene.run} plan={gainsAt}>
              {(delay) => (
                <>
                  <View style={styles.gains} accessibilityLabel="이번 기록으로 오른 것">
                    {gains.map((g, i) => (
                      <Rise key={g.key} delay={delay + i * AFTER.gainStep} run={scene.run}>
                        <GainChip
                          size="sm"
                          label={g.label}
                          xp={'xp' in g ? g.xp : undefined}
                          streakBonus={'streakBonus' in g ? g.streakBonus : undefined}
                          boostBonus={'boostBonus' in g ? g.boostBonus : undefined}
                          stat={'stat' in g ? g.stat : undefined}
                          icon={'icon' in g ? g.icon : undefined}
                          a11yLabel={'a11yLabel' in g ? g.a11yLabel : undefined}
                        />
                      </Rise>
                    ))}
                  </View>

                  {/* 이 기록이 움직인 퀘스트 — 달성(강조색)이나 진행. 얻은 것 칩 바로 뒤에 */}
                  {adventure.quests?.length ? (
                    <Rise delay={delay + gains.length * AFTER.gainStep} run={scene.run}>
                      <QuestChips touches={adventure.quests} />
                    </Rise>
                  ) : null}

                  {/* 할 일 기록이 넣은 계획 — 처음 볼 때만 언제부터 언제까지를 묻는다 */}
                  {adventure.plan?.made ? (
                    <Rise delay={delay + gains.length * AFTER.gainStep} run={scene.run}>
                      <PlanMadeCard made={adventure.plan.made} ask={isPending} />
                    </Rise>
                  ) : null}

                  <Rise delay={delay + AFTER.small - AFTER.gains} run={scene.run}>
                    <Pressable
                      accessibilityRole="link"
                      accessibilityHint="캐릭터 화면에서 능력치를 모두 봐요"
                      onPress={toCharacter}
                      style={({ pressed }) => [styles.toSheet, pressed && styles.toSheetPressed]}
                    >
                      <Text style={styles.toSheetText}>달라진 능력치 전부 보기</Text>
                      <LineIcon name="chev" size={16} color={fColors.ink2} />
                    </Pressable>
                  </Rise>

                  {/* 취미가 자란 기록만 숙련도 카드 (보낸 한 줄·능력치는 위에 한 번씩) */}
                  {skills.length > 0 ? (
                    <Rise delay={delay + AFTER.small - AFTER.gains} run={scene.run} style={styles.small}>
                      <SkillBasis skills={skills} trackDelay={delay + AFTER.track - AFTER.gains} run={scene.run} />
                    </Rise>
                  ) : null}
                </>
              )}
            </Arrived>
          ) : (
            // 능력치가 오기 전에는 칩 자리만 잡아 둔다 (아래 글이 나중에 툭 밀리지 않게)
            <View style={[styles.gains, styles.gainsWaiting]} />
          )}

          {isPending && adventure.privacyWarnings.length > 0 ? (
            <View style={styles.small}>
              <PrivacyNote warnings={adventure.privacyWarnings} />
            </View>
          ) : null}

          {!scene.fresh ? (
            <>
              <View style={styles.visibility}>
                <LineIcon name={shared ? 'share' : 'lock'} size={16} color={fColors.muted} />
                <Text style={fType.caption}>{shared ? '광장에 올린 기록이에요' : '나만 보는 기록이에요'}</Text>
              </View>
              <View style={styles.manage}>
                {shared ? (
                  <FButton tone="line" size="sm" label="광장에서 내리기" onPress={() => setSheet('unshare')} style={styles.manageBtn} />
                ) : !example && plazaOpen ? (
                  <FButton
                    tone="line"
                    size="sm"
                    label="광장에 올리기"
                    onPress={() => void onShareSaved()}
                    disabled={storyPending}
                    accessibilityHint="쓴 문장은 빼고 판타지 요약만 광장에 올려요"
                    style={styles.manageBtn}
                  />
                ) : null}
                <FButton tone="line" size="sm" label="기록 지우기" onPress={() => setSheet('delete')} style={styles.manageBtn} />
              </View>
            </>
          ) : null}
        </ScrollView>

        {scene.fresh && guided ? (
          // 첫 하루: 손짓은 하나 — 주울 때까지는 떨어진 것이 손짓이고, 주우면 "다음"
          showNext ? (
            <View style={[styles.actions, { paddingBottom: actionsBottom }]}>
              <LinearGradient
                colors={[`${fColors.pageDeep}00`, fColors.pageDeep]}
                locations={[0, 0.28]}
                style={[StyleSheet.absoluteFill, styles.passThrough]}
              />
              <Rise delay={0} run={scene.run} style={styles.action}>
                <FButton
                  label="다음"
                  textSize={15}
                  onPress={onNext}
                  disabled={busy}
                  accessibilityHint="나만 보기로 저장하고 이따가 할 일을 정하러 가요"
                />
              </Rise>
            </View>
          ) : null
        ) : scene.fresh ? (
          <View style={[styles.actions, { paddingBottom: actionsBottom }]}>
            <LinearGradient
              colors={[`${fColors.pageDeep}00`, fColors.pageDeep]}
              locations={[0, 0.28]}
              style={[StyleSheet.absoluteFill, styles.passThrough]}
            />
            <FButton
              label="나만 보기로 저장"
              icon={<LineIcon name="lock" color={fColors.onSolid} />}
              textSize={15}
              onPress={onSave}
              disabled={busy}
              accessibilityHint="일지에 나만 보는 기록으로 남겨요"
              style={styles.action}
            />
            {plazaOpen ? (
              <FButton
                label="공유 카드 만들기"
                tone="line"
                icon={<LineIcon name="share" />}
                textSize={15}
                onPress={() => void onShare()}
                disabled={busy || storyPending}
                accessibilityHint={
                  storyPending ? '이야기를 다 옮기면 광장에 올릴 수 있어요' : '쓴 문장은 빼고 판타지 요약만 광장에 올려요'
                }
                style={styles.action}
              />
            ) : null}
          </View>
        ) : null}
      <SceneStatusBar />
      <ConfirmSheet
        visible={sheet === 'unshare'}
        title="광장에서 내릴까요?"
        message="광장 카드와 받은 응원이 내려가요. 기록은 일지에 나만 보기로 남고, 경험치는 그대로예요."
        confirmLabel="내리기"
        busy={working}
        onConfirm={onUnshare}
        onClose={() => setSheet(null)}
      />
      <ConfirmSheet
        visible={sheet === 'delete'}
        title={example ? '예시 기록을 지울까요?' : '이 기록을 지울까요?'}
        message={deleteMessage}
        confirmLabel="지우기"
        busy={working}
        onConfirm={onDelete}
        onClose={() => setSheet(null)}
      />
      </Page>
    </RecordTheme>
  );
}

/** 아래 버튼 높이 (FButton) */
const ACTION_H = 52;
/** 윤슬 무대 높이와, 무대 아래에서 바닥(발밑 그림자)까지 — 떨어진 전리품이 놓이는 줄 */
const STAGE_H = 340;
const FLOOR_FROM_BOTTOM = 22;

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  content: {
    paddingHorizontal: fSpace.md,
  },
  center: {
    textAlign: 'center',
  },
  missing: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: fSpace.md,
    paddingHorizontal: fSpace.md,
  },
  missingButton: {
    alignSelf: 'stretch',
  },
  top: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  close: {
    width: 44,
    height: 44,
    marginLeft: -fSpace.sm,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // 장면 띠 위: 종이색 알약 (오늘 달력 단추와 같다)
  closeGlass: {
    backgroundColor: fColors.glass,
  },
  closePressed: {
    backgroundColor: fColors.track,
    transform: [{ translateY: 1 }],
  },
  stageWrap: {
    marginHorizontal: -fSpace.md,
  },
  waitRow: {
    position: 'absolute',
    top: fSpace.sm,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 10,
    pointerEvents: 'none',
  },
  // 누르는 높이 44를 이야기 아래 여백에 겹쳐, 모습·얻은 것이 많이 내려가지 않게
  report: {
    minHeight: 44,
    marginTop: -fSpace.md,
    marginBottom: -fSpace['2xs'],
  },
  gains: {
    marginTop: fSpace.md,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: fSpace.xs,
  },
  /** GainChip sm 한 줄 높이 */
  gainsWaiting: {
    height: 32,
  },
  toSheet: {
    minHeight: 44,
    marginTop: fSpace['2xs'],
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: fSpace['3xs'],
  },
  toSheetPressed: {
    opacity: 0.7,
  },
  toSheetText: {
    ...fType.label,
    color: fColors.ink2,
    textDecorationLine: 'underline',
    textDecorationColor: fColors.rule,
  },
  small: {
    marginTop: fSpace.md,
  },
  manage: {
    marginTop: fSpace.sm,
    flexDirection: 'row',
    gap: fSpace.xs,
  },
  manageBtn: {
    flex: 1,
  },
  visibility: {
    marginTop: fSpace.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: fSpace['2xs'],
  },
  actions: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    gap: fSpace.xs,
    paddingTop: fSpace.sm,
    paddingHorizontal: fSpace.md,
  },
  action: {
    flex: 1,
    paddingHorizontal: 0,
  },
  passThrough: {
    pointerEvents: 'none',
  },
});
