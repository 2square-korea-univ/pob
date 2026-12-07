import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NativeScrollEvent, NativeSyntheticEvent, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Page } from '@/components/common/Page';
import { FButton } from '@/components/f';
import { clockDigits, makeBase, makeToday, makeWeek, monthDay, TURN_SAY, WEEKDAY_FULL, WeekTip } from '@/components/plan/model';
import { SAY_MS, ScopeSwitch } from '@/components/plan/parts';
import { PlanHero } from '@/components/plan/PlanHero';
import { AskCard, RetroCard, Timeline } from '@/components/plan/TodayPlan';
import { ActPicker, WeekCard } from '@/components/plan/WeekPlan';
import { ACTS, ActKey, AnswerKey, ANSWERS, ASK, PLAN_NOW_MIN, PlanSlot, usePlanState, WEEK_COPY } from '@/data/planMock';
import { computeHeroMood } from '@/services/heroMood';
import { useAppState } from '@/state/AppState';
import { useTutorial } from '@/state/Tutorial';
import { TUTORIAL_SAY } from '@/components/tutorial/tutorialCopy';
import { fSpace } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';
import { todayIso } from '@/utils/date';

/**
 * 계획 탭 — 시안 F planner.html(오늘) / planner-week.html(이번 주).
 * 위쪽 윤슬이 고정되고, 지금 모습은 오늘 탭과 같다(앱 heroMood). 계획 칸을 누르면 그 계획을
 * 가짜 기록으로 더해 계산한 모습으로 미리 바뀐다. 계획 API가 없어 시간표·저녁 칸은 목업
 * (src/data/planMock.ts)이고 상태는 이 화면 안에만 있다. 이번 주 예상도 지금 모습 규칙 그대로다.
 * 묻기 카드에 답해도 실제 기록(generateAdventure)은 만들지 않는다.
 *
 * 개발 때만: /plan?scope=week 로 이번 주를, &date=2026-12-03 으로 기준 날짜를 고를 수 있다 (시안 비교 스크린샷용).
 */
export default function PlanScreen() {
  const styles = useFStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ scope?: string; date?: string }>();
  const { heroRecords, heroMood, showToast } = useAppState();
  const tutorial = useTutorial();
  const [state, dispatch] = usePlanState(params.scope === 'week' ? 'week' : 'today');

  const today = __DEV__ && params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : todayIso();
  // 지금 모습은 오늘 탭과 같은 heroMood. 개발용 ?date=로 날짜를 바꾸면 그날 기준으로 다시 계산한다
  const now = useMemo(
    () => (today === todayIso() ? heroMood : computeHeroMood({ records: heroRecords, today })),
    [heroMood, heroRecords, today],
  );
  const base = useMemo(() => makeBase(heroRecords, today, now), [heroRecords, today, now]);
  const day = useMemo(() => makeToday(base, state.answer), [base, state.answer]);
  const week = useMemo(() => makeWeek(base, state.picks, day.now.mood), [base, state.picks, day.now.mood]);

  // ── 윤슬이 하는 말 ──
  const [say, setSay] = useState<{ text: string; key: number } | null>(null);
  const sayTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speak = useCallback((text: string) => {
    setSay((s) => ({ text, key: (s?.key ?? 0) + 1 }));
    if (sayTimer.current) clearTimeout(sayTimer.current);
    sayTimer.current = setTimeout(() => setSay(null), SAY_MS);
  }, []);
  const hush = useCallback(() => setSay(null), []);
  useEffect(
    () => () => {
      if (sayTimer.current) clearTimeout(sayTimer.current);
    },
    [],
  );

  // ── 스크롤: 묻기 칸을 누르면 묻기 카드가 고정된 윤슬 아래로 보이게 ──
  const scroll = useRef<ScrollView>(null);
  const offset = useRef(0);
  const heroH = useRef(0);
  const mainY = useRef(0);
  const askY = useRef(0);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current = e.nativeEvent.contentOffset.y;
  };
  const showAsk = () => {
    const target = Math.max(0, mainY.current + askY.current - heroH.current - fSpace.xs);
    if (offset.current > target) scroll.current?.scrollTo({ y: target, animated: true });
  };

  // ── 오늘 ──
  const pressSlot = (slot: PlanSlot) => {
    const turningOn = state.pressed !== slot.id;
    dispatch({ type: 'press', id: slot.id });
    if (!turningOn) return;
    speak(slot.say);
    tutorial.complete('plan'); // 이번 주 저녁 칸이 없는 일요일에도 할 수 있게, 오늘 칸을 눌러 봐도 된다
    if (slot.ask && !state.answer) showAsk();
  };
  const answer = (key: AnswerKey) => {
    dispatch({ type: 'answer', key });
    speak(ANSWERS[key].say);
  };
  const toggleAlt = () => {
    if (!state.altOpen) speak(ASK.altSay);
    dispatch({ type: 'toggleAlt' });
  };
  const carry = () => {
    if (state.carried) return;
    dispatch({ type: 'carry' });
    speak(ASK.carrySay);
  };

  // ── 이번 주 ──
  const selectedDay = state.day ?? week.ahead[0] ?? null;
  const pick = (d: number, act: ActKey) => {
    const next = makeWeek(base, { ...state.picks, [d]: act }, day.now.mood).forecast.mood;
    dispatch({ type: 'pick', day: d, act });
    speak(next !== week.forecast.mood ? TURN_SAY[next] : ACTS[act].say);
    tutorial.complete('plan');
  };
  const tip = (t: WeekTip) => pick(t.day, t.act);
  const settle = () => {
    dispatch({ type: 'scope', scope: 'today' });
    scroll.current?.scrollTo({ y: 0, animated: false });
    showToast(WEEK_COPY.goToast);
  };

  const isWeek = state.scope === 'week';
  // 튜토리얼: 할 말이 없을 때 윤슬이 이번 주 저녁 칸을 청한다
  const sayNow =
    say ?? (tutorial.hint('plan') ? { text: isWeek ? TUTORIAL_SAY.planWeek : TUTORIAL_SAY.planToday, key: 0 } : null);
  const preview = state.pressed ? day.preview(state.pressed) : day.now;
  const answered = state.answer ? ANSWERS[state.answer] : null;

  return (
    <Page style={{ paddingTop: insets.top }}>
      <ScrollView
        ref={scroll}
        stickyHeaderIndices={[1]}
        onScroll={onScroll}
        scrollEventThrottle={32}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.top}>
          <ScopeSwitch scope={state.scope} onChange={(scope) => dispatch({ type: 'scope', scope })} />
          <Text style={styles.date}>
            {isWeek ? `${monthDay(week.weekStart)}부터` : `${monthDay(today)} ${clockDigits(PLAN_NOW_MIN)}`}
          </Text>
        </View>

        <View onLayout={(e) => (heroH.current = e.nativeEvent.layout.height)}>
          {isWeek ? (
            <PlanHero
              mood={week.forecast.mood}
              line={week.line}
              gains={week.gains}
              say={sayNow}
              onGreet={hush}
              label={`${WEEKDAY_FULL[6]} 밤 윤슬의 예상 모습, 칸을 채우면 바뀌어요`}
            />
          ) : (
            <PlanHero
              mood={preview.mood}
              line={preview.line}
              when={preview.when}
              say={sayNow}
              onGreet={hush}
              label="윤슬의 모습, 계획 칸을 고르면 미리 바뀌어요"
            />
          )}
        </View>

        <View style={styles.main} onLayout={(e) => (mainY.current = e.nativeEvent.layout.y)}>
          {isWeek ? (
            <>
              <WeekCard
                model={week}
                day={selectedDay}
                pop={state.pop}
                onChoose={(d) => dispatch({ type: 'chooseDay', day: d })}
                onTip={tip}
              />
              {selectedDay !== null ? (
                <ActPicker
                  day={selectedDay}
                  current={week.days[selectedDay].act ?? ACTS.rest.key}
                  onPick={(act) => pick(selectedDay, act)}
                />
              ) : null}
              <RetroCard title={WEEK_COPY.retroTitle} text={week.retro} mood={day.now.mood} />
              {week.ahead.length > 0 ? <FButton label={WEEK_COPY.go} onPress={settle} style={styles.go} /> : null}
            </>
          ) : (
            <>
              <View onLayout={(e) => (askY.current = e.nativeEvent.layout.y)}>
                <AskCard
                  answer={state.answer}
                  altOpen={state.altOpen}
                  onAnswer={answer}
                  onToggleAlt={toggleAlt}
                  onUndo={() => dispatch({ type: 'undo' })}
                  onWrite={() => router.navigate('/(tabs)')}
                />
              </View>
              <Timeline model={day} pressed={state.pressed} answered={!!state.answer} onPress={pressSlot} />
              <RetroCard
                title="오늘 돌아보기"
                text={answered ? answered.retro : ASK.retro}
                mood={day.now.mood}
                carry={
                  answered?.carry
                    ? { done: state.carried, onPress: carry, label: ASK.carry, doneLabel: ASK.carried }
                    : undefined
                }
              />
            </>
          )}
        </View>
      </ScrollView>
    </Page>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  content: {
    paddingBottom: fSpace.lg,
  },
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
    minHeight: 44,
    paddingHorizontal: fSpace.md,
    zIndex: 3,
  },
  date: {
    ...fType.label,
    marginLeft: 'auto',
    color: fColors.ink2,
  },
  main: {
    gap: fSpace.sm,
    paddingHorizontal: fSpace.md,
  },
  go: {
    marginTop: fSpace['2xs'],
  },
});
