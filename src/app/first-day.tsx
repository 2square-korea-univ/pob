import { useNavigation, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Page } from '@/components/common/Page';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { LineIcon } from '@/components/f/LineIcon';
import { Hero, PixelBubble } from '@/components/hero';
import { PlanBonusChip } from '@/components/plan/PlanBonus';
import { PlanWhenFields } from '@/components/plan/TodayPlan';
import { clockDigits, minuteNow } from '@/components/plan/model';
import { Rise } from '@/components/result/stage';
import { SayLine, SAY_LINE_HEIGHT } from '@/components/today/SayLine';
import { useSendRecord } from '@/components/today/useSendRecord';
import { LEVEL_FLIP_AT, LevelUp, type LevelLift } from '@/components/tutorial/LevelUp';
import { FirstLevelReward } from '@/components/tutorial/slots/reward';
import { SelfieHero, SelfieStep } from '@/components/tutorial/slots/selfie';
import { StepPips } from '@/components/tutorial/StepPips';
import { PLAN_WAYS, TUTORIAL_PLACEHOLDER, TUTORIAL_SAY } from '@/components/tutorial/tutorialCopy';
import { useAppState } from '@/state/AppState';
import { useFirstReward } from '@/state/FirstReward';
import { usePlans } from '@/state/Plans';
import { useTutorial } from '@/state/Tutorial';
import { fRadius, fSpace } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';
import { todayIso } from '@/utils/date';
import {
  PLAN_BONUS_RULES,
  PLAN_TITLE_MAX,
  planFromRecordText,
  TUTORIAL_LEVEL_XP,
  type HeroMood,
  type RecordPlanDraft,
  type TutorialState,
  type TutorialStep,
} from '../../packages/shared/src';

/**
 * 첫 하루 "윤슬과 첫 하루" (docs/GAME_SYSTEM.md 16절) — 새 계정의 첫 흐름. 한 화면에 한 가지씩, 다음 손짓은 하나.
 *
 * 셀카(자리, 첫 기록 전에만) → "조금 전까지 뭐 하다 왔어?" 한 줄(평소 기록 엔진) → 기록 결과에서 떨어진 것 줍기
 * → "이따가 뭐 할 거야?" 한 줄(늘 계획 — 고르는 칸 없이, 할 일 기록과 같은 planFromRecordText로 날짜·시각을 알아본다)
 * → 언제부터 언제까지(PlanWhenFields) → 계획에 넣음(넣는 두 길을 그림 한 줄씩)
 * → 레벨업(서버가 첫 하루를 마치면 경험치를 넣는다) → 첫 레벨업 보상(자리) → 오늘 탭(옷장이 열리는 연출).
 *
 * 진행의 정본은 튜토리얼 상태(useTutorial)이고, 화면 안의 차례(phase)는 이 화면이 연 동안만이다 —
 * 다시 열면 진행으로 이어 간다: 첫 기록 전이면 처음부터, 기록했으면 계획부터, 다 끝냈으면 오늘 탭으로.
 * "나중에"로 접으면 저절로 열리지 않고 오늘 탭 한 줄(FirstDayLine)로 다시 연다.
 */

type Phase = 'selfie' | 'arrive' | 'plan' | 'when' | 'planned' | 'levelup' | 'reward';

/** 이 화면을 열 때의 차례. 다 끝냈으면 null (오늘 탭으로) */
function openingPhase(state: TutorialState): Phase | null {
  if (!state.steps.record) return SelfieStep ? 'selfie' : 'arrive';
  if (!state.steps.plan) return 'plan';
  return null;
}

/** 차례 → 위쪽 칸 셋의 지금 칸 */
const PHASE_STEP: Record<Phase, TutorialStep | null> = {
  selfie: 'record',
  arrive: 'record',
  plan: 'plan',
  when: 'plan',
  planned: null,
  levelup: null,
  reward: null,
};

/** 차례마다 말풍선이 새로 톡 튀어나오게 */
const POP: Record<Phase, number> = { selfie: 0, arrive: 1, plan: 2, when: 3, planned: 4, levelup: 5, reward: 6 };

const SAY: Partial<Record<Phase, string>> = {
  arrive: TUTORIAL_SAY.record,
  plan: TUTORIAL_SAY.plan,
  planned: TUTORIAL_SAY.planned,
  levelup: TUTORIAL_SAY.levelUp,
};

export default function FirstDayScreen() {
  const styles = useFStyles(makeStyles);
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const tutorial = useTutorial();
  const plans = usePlans();
  const { profile, heroMood, showToast } = useAppState();
  const record = useSendRecord();

  const [phase, setPhase] = useState<Phase | null>(null);
  const [draft, setDraft] = useState<RecordPlanDraft | null>(null);
  const [lift, setLift] = useState<LevelLift | null>(null);
  const [hop, setHop] = useState(0);

  const finish = useCallback(() => router.dismissTo('/(tabs)'), [router]);
  // 첫 레벨업 선물은 아직 열지 않았을 때만 (흐름 전에 레벨이 올라 오늘 탭 선물 상자로 먼저 열었으면 건너뛴다)
  const gift = useFirstReward();
  const giftWaiting = !!FirstLevelReward && !gift.reward.openedAt;

  // 처음 한 번: 진행으로 차례를 정한다. 다 끝낸 사람은 오늘 탭으로
  const opening = tutorial.ready ? openingPhase(tutorial.state) : null;
  if (phase === null && opening) setPhase(opening);
  const allDone = tutorial.ready && phase === null && !opening;
  useEffect(() => {
    if (allDone) finish();
  }, [allDone, finish]);

  // 서버가 첫 하루를 마친 것으로 적으며 경험치를 넣는다 — 레벨업은 넣기 전 프로필에서 바로 그린다
  const liftNow = useCallback(
    (): LevelLift => ({
      from: profile.level,
      fromProgress: profile.nextLevelXp > 0 ? profile.xp / profile.nextLevelXp : 0,
      xp: TUTORIAL_LEVEL_XP,
      to: profile.xp + TUTORIAL_LEVEL_XP >= profile.nextLevelXp ? profile.level + 1 : profile.level,
    }),
    [profile.level, profile.xp, profile.nextLevelXp],
  );

  // 기록 결과에서 돌아오면 계획으로. 결과에서 줍지 않고 떠났어도 줍기는 끝낸 것으로 (보상은 이미 가방에 들어갔다).
  // 계획 탭에서 계획을 먼저 넣어 두었으면 이걸로 첫 하루를 마친 것 — 계획을 또 묻지 않고 레벨업으로
  const latest = useRef({ phase, tutorial, liftNow, giftWaiting, serverDone: !!profile.tutorial?.completedAt });
  useEffect(() => {
    latest.current = { phase, tutorial, liftNow, giftWaiting, serverDone: !!profile.tutorial?.completedAt };
  });
  useEffect(
    () =>
      navigation.addListener('focus', () => {
        const { phase: now, tutorial: t, liftNow: lift, giftWaiting: giftNext, serverDone } = latest.current;
        if (now !== 'arrive' || !t.state.steps.record) return;
        if (!t.state.steps.result) t.complete('result');
        if (!t.state.steps.plan) {
          setPhase('plan');
          return;
        }
        // 서버가 벌써 경험치를 넣어 프로필이 바뀌었으면 넣기 전 값을 모른다 — 레벨업 연출 없이 보상으로
        // (선물이 없으면 null → 다 끝낸 사람처럼 오늘 탭으로)
        if (serverDone) {
          setPhase(giftNext ? 'reward' : null);
          return;
        }
        setLift(lift());
        setPhase('levelup');
      }),
    [navigation],
  );

  const later = () => {
    tutorial.fold();
    finish();
  };

  // 이 자리의 한 줄은 늘 계획이다 — 기록을 만들지 않는다. 이름은 쓴 글 그대로(계획 더하기와 같다), 날짜·시각·활동은
  // 할 일 기록과 같은 planFromRecordText로 알아본 값을 시각 묻기에 미리 채운다
  const sendPlan = async (line: string) => {
    const seen = planFromRecordText(line, todayIso(), minuteNow());
    setDraft({ ...seen, title: line.slice(0, PLAN_TITLE_MAX) });
    setPhase('when');
    return true;
  };

  const savePlan = () => {
    if (!draft) return;
    plans.add({ ...draft });
    setLift(liftNow());
    tutorial.complete('plan');
    setPhase('planned');
  };

  const afterLevel = () => {
    if (giftWaiting) setPhase('reward');
    else finish();
  };

  if (!phase) return <Page />;

  const paddingTop = Math.max(insets.top, fSpace.sm);
  const dockBottom = Math.max(insets.bottom, fSpace.xs);

  if (phase === 'selfie' && SelfieStep) {
    return (
      <Page style={{ paddingTop }}>
        <View style={styles.topPad}>
          <TopBar state={tutorial.state} phase={phase} onLater={later} />
        </View>
        <SelfieStep onDone={() => setPhase('arrive')} />
      </Page>
    );
  }
  // 선물 화면은 바탕·위아래 여백까지 스스로 그린다
  if (phase === 'reward' && FirstLevelReward) {
    return <FirstLevelReward level={lift?.to ?? profile.level} onDone={finish} />;
  }

  // 말 거는 차례들: 위 칸 셋 → 윤슬 말 → 윤슬(또는 내 캐릭터) → 그 차례의 것 → 아래 손짓 하나
  // 레벨업은 숫자가 바뀐 뒤에 말한다
  const say = phase === 'levelup' && hop === 0 ? undefined : SAY[phase];
  const small = phase === 'when';
  const mood: HeroMood =
    phase === 'arrive' || phase === 'levelup' ? 'lively' : heroMood.mood === 'rest' ? 'full' : heroMood.mood;
  const typing = phase === 'arrive' || phase === 'plan';
  const afterProgress = lift && profile.level >= lift.to ? profile.xp / Math.max(1, profile.nextLevelXp) : null;

  return (
    <Page>
      <KeyboardAvoidingView style={styles.root} behavior="padding">
        {/* 아래 줄은 absolute라 KeyboardAvoidingView의 여백을 따라가지 않는다. 한 겹 안에 두어야 키보드 위로 올라온다 */}
        <View style={styles.root}>
          <ScrollView
            contentContainerStyle={[
              styles.content,
              { paddingTop, paddingBottom: (typing ? SAY_LINE_HEIGHT : ACTION_H + fSpace.md) + dockBottom + fSpace.md },
            ]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <TopBar state={tutorial.state} phase={phase} onLater={phase === 'arrive' || phase === 'plan' ? later : undefined} />

            <View style={[styles.middle, small && styles.middleTop]}>
              <View style={styles.say} accessibilityLiveRegion="polite">
                {say ? (
                  <PixelBubble popKey={POP[phase]}>
                    {say}
                  </PixelBubble>
                ) : null}
              </View>

              <Figure mood={mood} small={small} hopKey={hop} />
            </View>

            {phase === 'when' && draft ? (
              <Rise delay={0} run={!reduced} style={styles.card}>
                <View style={styles.cardHead}>
                  <Text style={styles.planTitle} numberOfLines={2}>
                    {draft.title}
                  </Text>
                  <PlanBonusChip xp={PLAN_BONUS_RULES.xp} />
                </View>
                <PlanWhenFields
                  start={draft.startMin}
                  end={draft.endMin}
                  onChange={({ start, end }) => setDraft({ ...draft, startMin: start, endMin: end, part: null })}
                />
              </Rise>
            ) : null}

            {phase === 'planned' && draft ? (
              <View style={styles.ways}>
                <Rise delay={0} run={!reduced} style={styles.note}>
                  <LineIcon name="calendar" size={18} />
                  <Text style={styles.noteText} numberOfLines={1}>
                    {draft.title}
                  </Text>
                  <Text style={styles.noteTime}>
                    {clockDigits(draft.startMin)} – {clockDigits(draft.endMin)}
                  </Text>
                </Rise>
                <Rise delay={500} run={!reduced} style={styles.way}>
                  <View style={styles.wayIcon}>
                    <LineIcon name="send" size={18} />
                  </View>
                  <Text style={styles.wayText}>{PLAN_WAYS.say}</Text>
                </Rise>
                <Rise delay={700} run={!reduced} style={styles.way}>
                  <View style={styles.wayIcon}>
                    <LineIcon name="calendar" size={18} />
                  </View>
                  <Text style={styles.wayText}>{PLAN_WAYS.tab}</Text>
                </Rise>
              </View>
            ) : null}

            {phase === 'levelup' && lift ? (
              <LevelUp lift={lift} afterProgress={afterProgress} onFlip={() => setHop((h) => h + 1)} />
            ) : null}
          </ScrollView>

          {/* 차례마다 새로 — 앞 차례의 올라옴(Rise)을 이어 쓰지 않게 */}
          <View key={phase} style={[styles.dock, { paddingBottom: typing ? 0 : dockBottom }]}>
            {phase === 'arrive' ? (
              <SayLine
                busy={record.busy}
                onSend={record.send}
                onMic={() => showToast('말로 남기기는 아직 준비 중이에요. 지금은 한 줄로 적어 주세요')}
                placeholder={TUTORIAL_PLACEHOLDER.record}
                label="조금 전까지 한 일 한 줄"
              />
            ) : phase === 'plan' ? (
              <SayLine
                busy={false}
                onSend={sendPlan}
                onMic={() => showToast('말로 남기기는 아직 준비 중이에요. 지금은 한 줄로 적어 주세요')}
                placeholder={TUTORIAL_PLACEHOLDER.plan}
                label="이따가 할 일 한 줄"
              />
            ) : phase === 'when' ? (
              <FButton label="계획에 넣기" onPress={savePlan} style={styles.action} />
            ) : phase === 'planned' ? (
              <Rise delay={900} run={!reduced}>
                <FButton label="다음" onPress={() => setPhase('levelup')} style={styles.action} />
              </Rise>
            ) : phase === 'levelup' ? (
              <Rise delay={reduced ? 0 : LEVEL_FLIP_AT + 500} run={!reduced}>
                <FButton label="다음" onPress={afterLevel} style={styles.action} />
              </Rise>
            ) : null}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Page>
  );
}

/** 위쪽: 칸 셋(지금 칸은 길게)과, 접을 수 있는 차례면 "나중에" */
function TopBar({ state, phase, onLater }: { state: TutorialState; phase: Phase; onLater?: () => void }) {
  const styles = useFStyles(makeStyles);
  return (
    <View style={styles.top}>
      <StepPips state={state} current={PHASE_STEP[phase]} />
      {onLater ? (
        <Pressable
          accessibilityRole="button"
          accessibilityHint="첫 하루를 접고 오늘 화면으로 가요. 오늘 화면 맨 위 한 줄로 다시 열 수 있어요"
          onPress={onLater}
          hitSlop={8}
          style={({ pressed }) => [styles.later, pressed && styles.pressed]}
        >
          <Text style={styles.laterText}>나중에</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** 주인공 — 셀카 캐릭터 자리가 있으면 그것(아직 없으면 그 자리가 윤슬을 그린다), 없으면 윤슬 */
function Figure({ mood, small, hopKey }: { mood: HeroMood; small: boolean; hopKey: number }) {
  const size = small ? 160 : 320;
  const hero = (
    <Hero mood={mood} size={size} stageHeight={small ? 184 : STAGE_H} hopKey={hopKey} flickOnChange={false} />
  );
  return SelfieHero ? <SelfieHero size={size} fallback={hero} /> : hero;
}

/** 아래 버튼 높이 (FButton lg) */
const ACTION_H = 52;
/** 윤슬 무대 높이 — 말풍선은 무대 위에 따로 있어 기록 결과(340)보다 낮게 */
const STAGE_H = 320;

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  root: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: fSpace.md,
  },
  topPad: {
    paddingHorizontal: fSpace.md,
  },
  top: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  later: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: fSpace['2xs'],
    marginRight: -fSpace['2xs'],
  },
  laterText: {
    ...fType.label,
    color: fColors.muted,
  },
  pressed: {
    opacity: 0.6,
  },
  // 말풍선과 주인공은 남는 높이의 가운데 (시각 묻기는 카드 자리가 필요해 위로)
  middle: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  middleTop: {
    flexGrow: 0,
  },
  say: {
    minHeight: 56,
    marginTop: fSpace.sm,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  card: {
    marginTop: fSpace.sm,
    padding: fSpace.md,
    gap: fSpace.xs,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: fSpace.xs,
  },
  planTitle: {
    ...fType.subheading,
    color: fColors.ink,
    flexShrink: 1,
  },
  ways: {
    marginTop: fSpace.sm,
    gap: fSpace.xs,
  },
  note: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
    paddingHorizontal: fSpace.md,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.ink,
  },
  noteText: {
    ...fType.label,
    color: fColors.ink,
    flex: 1,
  },
  noteTime: {
    ...fType.figure,
    fontSize: 14,
    color: fColors.ink2,
  },
  way: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
    paddingHorizontal: fSpace.xs,
  },
  wayIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: fColors.track,
  },
  wayText: {
    ...fType.bodySm,
    color: fColors.ink2,
    flexShrink: 1,
  },
  dock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  action: {
    marginHorizontal: fSpace.md,
  },
});
