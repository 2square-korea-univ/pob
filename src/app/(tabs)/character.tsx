import { useFocusEffect } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AiSettingsLink } from '@/components/ai/AiSettingsLink';
import { recentLoot } from '@/components/bag/bagData';
import { BagSheet } from '@/components/bag/BagSheet';
import { LootShelf } from '@/components/bag/LootShelf';
import { Ornament } from '@/components/common/Ornament';
import { Page } from '@/components/common/Page';
import { Text } from '@/components/common/ScaledText';
import { Hero, MoodTag, SceneStatusBar, useHeroScene } from '@/components/hero';
import { planRange } from '@/components/plan/model';
import { NicknameLine } from '@/components/nickname/NicknameLine';
import { NicknameSheet } from '@/components/nickname/NicknameSheet';
import { QuestNowCard } from '@/components/quest/QuestNowCard';
import { QuestSheet } from '@/components/quest/QuestSheet';
import { LevelCard } from '@/components/sheet/LevelCard';
import { MoodRulesSheet } from '@/components/sheet/MoodRulesSheet';
import { moodTrail } from '@/components/sheet/recordText';
import { todayXp, weekStatGains } from '@/components/sheet/sheetData';
import { SheetTop } from '@/components/sheet/SheetTop';
import { SkillsCard } from '@/components/sheet/SkillsCard';
import { StatsCard } from '@/components/sheet/StatsCard';
import { WhyCard } from '@/components/sheet/WhyCard';
import { AvatarLine } from '@/components/avatar/AvatarLine';
import { AvatarSheet } from '@/components/avatar/AvatarSheet';
import { useWardrobeGate } from '@/components/wardrobe/useWardrobeGate';
import { WardrobeSheet } from '@/components/wardrobe/WardrobeSheet';
import { PoseButtons } from '@/components/wardrobe/WinterEditor';
import type { Pose } from '@/components/wardrobe/rig';
import { pieces } from '@/components/wardrobe/winter';
import { useWinter } from '@/state/Winter';
import { moodReasonLine } from '@/services/heroMood';
import { useAppState } from '@/state/AppState';
import { usePlans } from '@/state/Plans';
import { useQuests } from '@/state/Quests';
import { useTutorial } from '@/state/Tutorial';
import { FirstDayLine } from '@/components/tutorial/FirstDayLine';
import { AccountDeleteLink } from '@/components/legal/AccountDelete';
import { LegalLinks } from '@/components/legal/LegalLinks';
import { AccountSection, KeepAccountCard } from '@/components/login/AccountCard';
import { ContinueLink } from '@/components/login/ContinueLink';
import { fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useTheme } from '@/theme/ThemeContext';
import { classNameFor, josa, titleText } from '../../../packages/shared/src';
import { todayIso } from '@/utils/date';

/** 선반에 놓는 최근 전리품 수 */
const SHELF_SIZE = 5;

/** 장면이 없는 테마의 무대 높이 (시안 F 캐릭터) */
const STAGE_HEIGHT = 360;
/** 캐릭터 머리말 높이 (SheetTop minHeight) — 장면 무대 높이를 잴 때 */
const SHEET_TOP_HEIGHT = 52;

/** 캐릭터 이름 — 시안 F의 주인공. 사용자 이름(profile.name)은 여기 쓰지 않는다. */
const HERO_NAME = '윤슬';

/**
 * 캐릭터 (시안 F character.html): 윤슬을 크게 세우고, 지금 모습과 그렇게 된 기록을 먼저,
 * 윤슬 아래 "최근 전리품" 선반을 누르면 가방 전체가 시트로 올라온다.
 * 그다음 레벨·능력치·숙련도를 숫자로 보여 준다.
 */
export default function CharacterScreen() {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const insets = useSafeAreaInsets();
  const {
    profile,
    adventures,
    heroMood,
    heroRecordsStatus,
    fatigue,
    skills,
    freshLootIds,
    clearFreshLoot,
    refreshCharacter,
    refreshInventory,
    showToast,
  } = useAppState();
  const { text } = useTheme();
  const tutorial = useTutorial();
  const { worn, ready: closetReady } = useWinter();
  // 겨울옷이 늦거나 받지 못해 원래 모습이 서 있으면 이름, 한 줄, 자세 단추도 원래 모습에 맞춘다
  const [standIn, setStandIn] = useState(false);
  const dressed = standIn ? null : worn;
  const waiting = heroRecordsStatus === 'loading' || !closetReady;
  const [rulesOpen, setRulesOpen] = useState(false);
  const [bagOpen, setBagOpen] = useState(false);
  const [wardrobeOpen, setWardrobeOpen] = useState(false);
  /** 튜토리얼 뒤 처음 여는 옷장이면 테마 칸부터 */
  const [wardrobeIntro, setWardrobeIntro] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [nicknameOpen, setNicknameOpen] = useState(false);
  const wardrobe = useWardrobeGate();
  const [pose, setPose] = useState<Pose>('base');
  const quests = useQuests();
  const refreshQuests = quests.refresh;
  /** 퀘스트 시트 — planFor면 그 퀘스트의 언제 할지 고르기로 연다 */
  const [questSheet, setQuestSheet] = useState<{ planFor: string | null } | null>(null);
  const { load: loadPlans } = usePlans();

  useFocusEffect(
    useCallback(() => {
      void refreshCharacter();
      void refreshInventory();
      void refreshQuests();
      // 지금 퀘스트 카드가 "계획에 있어요"를 알게
      const range = planRange(todayIso());
      void loadPlans(range.from, range.to);
    }, [refreshCharacter, refreshInventory, refreshQuests, loadPlans]),
  );

  const today = todayIso();
  const mood = heroMood.mood;
  const trail = useMemo(() => moodTrail(heroMood, today), [heroMood, today]);
  const reason = useMemo(() => moodReasonLine(heroMood, today), [heroMood, today]);
  const gains = useMemo(() => weekStatGains(adventures, today), [adventures, today]);
  const xpToday = useMemo(() => todayXp(adventures, today), [adventures, today]);
  const shelf = useMemo(() => recentLoot(adventures, profile.inventory, SHELF_SIZE), [adventures, profile.inventory]);
  // 살아 있는 장면: 윤슬 무대가 화면 위쪽을 장면으로 채우고, 장면 속 전리품은 아래 선반의 앞 셋과 같다
  const [stageY, setStageY] = useState<number | null>(null);
  const nominalTop = insets.top + SHEET_TOP_HEIGHT + fSpace.sm;
  const { scene, stageHeight: sceneStage } = useHeroScene({
    mood,
    waiting,
    reachTop: stageY ?? nominalTop,
    nominalTop,
  });
  const stageHeight = sceneStage ?? STAGE_HEIGHT;
  const stats = profile.stats.filter((s) => s.key !== 'fatigue');

  return (
    <Page>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top }]}
        showsVerticalScrollIndicator={false}
      >
        {/* 머리말은 무대 위로 올라온 장면보다 위 층 */}
        <View style={styles.overScene}>
          <SheetTop
            onScene={!!scene}
            name={dressed && pieces(dressed.skin).face ? '별핀 친구' : HERO_NAME}
            level={profile.level}
            className={classNameFor(text, profile.level)}
            title={profile.titleKeys[0] === undefined ? undefined : titleText(profile.titleKeys[0], text)}
            onTitlePress={() =>
              showToast(
                `대표 ${text.words.title} 바꾸기는 곧 열려요. 모은 ${josa(text.words.title, '은', '는')} ${text.words.bag}에 있어요.`,
              )
            }
            wardrobeLocked={!wardrobe.open}
            onWardrobe={() => {
              setPose('base');
              setWardrobeIntro(wardrobe.showUnlock);
              setWardrobeOpen(true);
              if (wardrobe.showUnlock) wardrobe.seeUnlock();
            }}
          />
        </View>

        <View onLayout={(e) => setStageY(e.nativeEvent.layout.y)}>
          {waiting && !scene ? (
            <View style={[styles.bleed, { height: stageHeight }]} />
          ) : (
            <Hero
              mood={mood}
              winter={worn}
              pose={pose}
              onRest={setPose}
              onStandIn={setStandIn}
              paused={wardrobeOpen}
              stageHeight={stageHeight}
              scene={scene}
              style={styles.bleed}
            />
          )}
          {dressed && !waiting ? (
            <View style={scene ? styles.sceneActions : undefined}>
              <PoseButtons pose={pose} onChange={setPose} />
            </View>
          ) : null}
          <View style={[styles.mood, waiting && styles.hidden]} accessibilityElementsHidden={waiting}>
            <Text style={[fType.moodLine, styles.center]} accessibilityRole="header">
              {dressed && mood === 'rest' ? text.restAwake.line : text.mood[mood].line}
            </Text>
            <View style={styles.next}>
              <MoodTag mood={mood} />
              <Text style={styles.reason} numberOfLines={2}>
                {reason}
              </Text>
            </View>
          </View>
        </View>

        <Ornament />

        <KeepAccountCard />

        <LootShelf
          items={shelf}
          freshIds={freshLootIds}
          stardust={profile.stardust}
          memoryStones={profile.memoryStones}
          onOpen={() => setBagOpen(true)}
        />

        {quests.ready && quests.quests.length > 0 ? (
          <QuestNowCard
            quests={quests.quests}
            locked={quests.stale}
            onOpen={() => setQuestSheet({ planFor: null })}
            onPlan={(id) => setQuestSheet({ planFor: id })}
          />
        ) : null}

        <WhyCard mood={mood} steps={trail} onMore={() => setRulesOpen(true)} />

        <LevelCard
          level={profile.level}
          xp={profile.xp}
          nextLevelXp={profile.nextLevelXp}
          todayXp={xpToday}
          streakDays={profile.streakDays}
          stardust={profile.stardust}
        />

        <StatsCard stats={stats} gains={gains} fatigue={fatigue} />

        <SkillsCard skills={skills} />

        <NicknameLine onPress={() => setNicknameOpen(true)} />

        <AvatarLine onPress={() => setAvatarOpen(true)} />

        {/* "나중에"로 접은 첫 하루를 여기서도 다시 연다 */}
        {tutorial.folded ? <FirstDayLine /> : null}

        <AccountSection />

        <LegalLinks>
          <AiSettingsLink />
          <ContinueLink />
          <AccountDeleteLink />
        </LegalLinks>
      </ScrollView>

      <MoodRulesSheet visible={rulesOpen} onClose={() => setRulesOpen(false)} />
      <WardrobeSheet visible={wardrobeOpen} onClose={() => setWardrobeOpen(false)} intro={wardrobeIntro} />
      <AvatarSheet visible={avatarOpen} onClose={() => setAvatarOpen(false)} />
      <NicknameSheet visible={nicknameOpen} onClose={() => setNicknameOpen(false)} />
      <QuestSheet visible={!!questSheet} planFor={questSheet?.planFor ?? null} onClose={() => setQuestSheet(null)} />
      <BagSheet
        visible={bagOpen}
        onClose={() => {
          setBagOpen(false);
          clearFreshLoot();
        }}
        items={profile.inventory}
        titleKeys={profile.titleKeys}
        stardust={profile.stardust}
        memoryStones={profile.memoryStones}
        freshIds={freshLootIds}
      />
      {/* 밤 장면은 맨 위가 어두워서 상태 막대 글자를 밝게 */}
      {scene ? <SceneStatusBar /> : null}
    </Page>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  content: {
    paddingHorizontal: fSpace.md,
    paddingBottom: fSpace.lg,
    gap: fSpace.sm,
  },
  overScene: {
    zIndex: 1,
  },
  // 무대는 화면 폭 꽉 채움 (시안 .stage margin-inline: -16px)
  bleed: {
    marginHorizontal: -fSpace.md,
  },
  hidden: {
    opacity: 0,
  },
  sceneActions: {
    marginTop: -60,
    marginBottom: fSpace.sm,
  },
  mood: {
    marginTop: fSpace['2xs'],
    alignItems: 'center',
    gap: fSpace['2xs'],
  },
  center: {
    textAlign: 'center',
  },
  next: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: fSpace.xs,
    flexWrap: 'wrap',
  },
  reason: {
    ...fType.bodySm,
    color: fColors.muted,
    flexShrink: 1,
  },
});
