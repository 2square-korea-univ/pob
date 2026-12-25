import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, NativeScrollEvent, NativeSyntheticEvent, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Page } from '@/components/common/Page';
import { Text } from '@/components/common/ScaledText';
import { clockDigits, makeBase, makeToday, makeWeek, minuteNow, monthDay, planName, planRange, TURN_SAY, WEEKDAY_FULL, WeekTip, type PlanSlot } from '@/components/plan/model';
import { SAY_MS, ScopeSwitch } from '@/components/plan/parts';
import { PlanHero } from '@/components/plan/PlanHero';
import { AddPlanCard, AskCard, DoneCard, LastAnswer, PlanStateCard, QuestMarks, RetroCard, Timeline } from '@/components/plan/TodayPlan';
import { ActPicker, WeekCard } from '@/components/plan/WeekPlan';
import { TUTORIAL_SAY } from '@/components/tutorial/tutorialCopy';
import { ACTS, ASK_COPY, PlanScope, WEEK_COPY } from '@/data/planActs';
import { computeHeroMood } from '@/services/heroMood';
import { useConsentQuestion } from '@/state/AiConsent';
import { useAppState } from '@/state/AppState';
import { usePlans } from '@/state/Plans';
import { useQuests } from '@/state/Quests';
import { useTutorial } from '@/state/Tutorial';
import { fSpace } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';
import { useAppTheme } from '@/theme/ThemeContext';
import { todayIso } from '@/utils/date';
import { getThemeText, PLAN_PART_TIMES, planRecordLine, questText, type NewPlan, type PlanActKey } from '../../../packages/shared/src';

/** 개발용 ?now=21:40 → 그날 분 */
function parseDevNow(value?: string): number | null {
  const m = value ? /^(\d{1,2}):(\d{2})$/.exec(value) : null;
  if (!m) return null;
  const min = Number(m[1]) * 60 + Number(m[2]);
  return min >= 0 && min < 24 * 60 ? min : null;
}

/**
 * 계획 탭 — 시안 F planner.html(오늘) / planner-week.html(이번 주), 계획은 서버에 저장된다 (usePlans).
 * 위쪽 윤슬이 고정되고, 지금 모습은 오늘 탭과 같다(앱 heroMood). 계획 칸을 누르면 그 계획까지 했을 때의 모습을
 * 미리 본다. 끝 시각이 지난 계획은 위쪽 묻기 카드로 묻는다 — 그대로 했어·바꿔서 했어는 기록이 되어 결과 화면으로,
 * 못 했어는 시간표에 쉰 시간으로 남는다. 이번 주 저녁 칸은 고르면 바로 저장되고, 주말 모습은 저장된 계획으로 계산한다.
 *
 * 개발 때만: ?scope=week, &date=2026-12-03 (기준 날짜), &now=21:40 (시계 흉내 — 끝난 계획 묻기 확인용).
 */
export default function PlanScreen() {
  const styles = useFStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ scope?: string; date?: string; now?: string }>();
  const { heroRecords, heroMood, showToast } = useAppState();
  const tutorial = useTutorial();
  const plans = usePlans();
  const quests = useQuests();
  const questWord = useAppTheme().text.quests.word;

  const [scope, setScope] = useState<PlanScope>(params.scope === 'week' ? 'week' : 'today');
  /** 오늘: 눌러서 미리 보는 계획 칸 */
  const [pressed, setPressed] = useState<string | null>(null);
  const [altOpen, setAltOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  /** 외부 AI로 보내도 되는지 묻는 시트가 떠 있다 — 아직 기록으로 옮기는 중이 아니다 */
  const consentOpen = useConsentQuestion().question !== null;
  const [last, setLast] = useState<LastAnswer | null>(null);
  const [adding, setAdding] = useState(false);
  /** 이번 주: 고르고 있는 요일 (null이면 남은 첫 빈 칸) */
  const [dayPick, setDayPick] = useState<number | null>(null);
  const [pop, setPop] = useState<{ day: number; n: number } | null>(null);

  // ── 시계: 30초마다 (끝난 계획이 묻기로 올라오게) ──
  const [tick, setTick] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setTick(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const devDate = __DEV__ && params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : null;
  const today = devDate ?? todayIso();
  const nowMin = (__DEV__ ? parseDevNow(params.now) : null) ?? minuteNow(tick);

  const range = useMemo(() => planRange(today), [today]);
  const { load } = plans;
  const refreshQuests = quests.refresh;
  useFocusEffect(
    useCallback(() => {
      void load(range.from, range.to);
      void refreshQuests();
    }, [load, range.from, range.to, refreshQuests]),
  );
  // 계획에 걸린 퀘스트 — 판에 있는 것만. 바뀌거나 숨기거나 기간이 지난 퀘스트는 판에서 빠져 표시도 조용히 빠진다.
  // 퀘스트로 넣은 계획은 퀘스트 이름으로 그리고(현실 행동 제목은 접어 둔다, GAME_SYSTEM 19절), 칸을 누르면 행동을 펼쳐 볼 수 있다
  const questMarks = useMemo<QuestMarks>(() => new Map(quests.quests.map((q) => [q.id, q] as const)), [quests.quests]);
  const questNames = useMemo(
    () => new Map(quests.quests.map((q) => [q.id, questText(q.slot, getThemeText(q.themeId)).name] as const)),
    [quests.quests],
  );

  // 지금 모습은 오늘 탭과 같은 heroMood. 개발용 ?date=로 날짜를 바꾸면 그날 기준으로 다시 계산한다
  const nowMood = useMemo(
    () => (today === todayIso() ? heroMood : computeHeroMood({ records: heroRecords, today })),
    [heroMood, heroRecords, today],
  );
  const base = useMemo(
    () => makeBase({ plans: plans.plans, records: heroRecords, today, nowMin, now: nowMood, unsent: plans.unsent, questNames }),
    [plans.plans, plans.unsent, heroRecords, today, nowMin, nowMood, questNames],
  );
  const day = useMemo(() => makeToday(base), [base]);
  const week = useMemo(() => makeWeek(base), [base]);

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

  // ── 스크롤: 묻기 칸을 누르면 묻기 카드가, 계획 더하기를 누르면 그 카드가 고정된 윤슬 아래로 보이게 ──
  const scroll = useRef<ScrollView>(null);
  const offset = useRef(0);
  const heroH = useRef(0);
  const mainY = useRef(0);
  const askY = useRef(0);
  const revealAdd = useRef(false);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current = e.nativeEvent.contentOffset.y;
  };
  /** main 안 y의 카드가 윤슬에 가려져 있으면 윤슬 바로 아래로 올린다 */
  const reveal = (y: number) => {
    const target = Math.max(0, mainY.current + y - heroH.current - fSpace.xs);
    if (offset.current > target) scroll.current?.scrollTo({ y: target, animated: true });
  };
  const showAsk = () => reveal(askY.current);
  // 계획 더하기 단추는 시간표 아래에 있고 카드는 시간표 위에 열린다 — 단추가 사라지기만 하고 카드는 윤슬 뒤에 숨지 않게
  const openAdd = () => {
    revealAdd.current = true;
    setAdding(true);
  };

  // ── 오늘 ──
  const ask = day.asks[0] ?? null;
  const pressSlot = (slot: PlanSlot) => {
    const turningOn = pressed !== slot.id;
    setPressed(turningOn ? slot.id : null);
    if (!turningOn) return;
    speak(ACTS[slot.plan.act].say);
    if (slot.ask) showAsk();
  };

  const answer = async (result: 'kept' | 'changed' | 'skipped', text?: string) => {
    if (!ask || busy) return;
    const plan = ask;
    setBusy(true);
    const outcome = await plans.check(plan.id, result, text);
    setBusy(false);
    if (outcome.kind === 'cancelled') return; // 카드와 쓰던 한 줄을 그대로 둔다
    setAltOpen(false);
    setPressed(null);
    switch (outcome.kind) {
      case 'generated':
        // 퀘스트 계획을 그대로 했으면 퀘스트 이름으로 (기록 원문은 결과 화면·일지에서 본다)
        setLast({
          kind: 'generated',
          plan,
          line: result === 'kept' ? (questNames.get(plan.questId ?? '') ?? planRecordLine(plan)) : (text ?? ''),
          adventure: outcome.adventure,
        });
        speak(result === 'kept' ? ASK_COPY.keptSay : ASK_COPY.changedSay);
        router.push(`/adventure/${outcome.adventure.id}`);
        return;
      case 'linked':
        setLast({ kind: 'linked', plan, quests: outcome.quests, bonusXp: outcome.bonusXp });
        speak(ASK_COPY.linkedSay);
        if (outcome.quests.length) void refreshQuests();
        return;
      case 'skipped':
        setLast({ kind: 'skipped', plan });
        speak(ASK_COPY.skippedSay);
        return;
      case 'queued':
        setLast({ kind: 'queued', plan, result: result === 'changed' ? 'changed' : 'kept' });
        speak(ASK_COPY.queuedSay);
        return;
      case 'already':
        showToast('이미 답한 계획이에요');
        return;
      case 'failed':
        showToast(outcome.message);
    }
  };
  const toggleAlt = () => {
    if (!altOpen) speak(ASK_COPY.altSay);
    setAltOpen((v) => !v);
  };
  const undoSkip = () => {
    if (last?.kind !== 'skipped') return;
    plans.update(last.plan.id, { status: 'planned' });
    setLast(null);
  };

  const addPlan = (input: Omit<NewPlan, 'id'>) => {
    const plan = plans.add(input);
    setAdding(false);
    setPressed(plan.id);
    speak(ACTS[input.act].say);
    tutorial.complete('plan');
  };
  const removePlan = (slot: PlanSlot) => {
    plans.remove(slot.id);
    setPressed(null);
    showToast(`${slot.label} 계획을 지웠어요`);
  };
  const carry = () => {
    if (!day.carry || day.carry.done) return;
    plans.add(day.carry.target);
    speak('내일 같이 하자!');
  };

  // ── 이번 주 ──
  const selectedDay = dayPick ?? week.ahead.find((i) => week.days[i].open) ?? week.ahead[0] ?? null;
  const pick = (d: number, act: PlanActKey) => {
    const next = makeWeek(base, { [d]: act }).forecast.mood;
    const target = week.days[d];
    if (target.plan && target.plan.status === 'planned') {
      // 퀘스트로 넣은 저녁을 다른 활동으로 바꾸면 그 퀘스트와는 떨어진다 (다른 일을 하기로 했으니)
      const unlink = target.plan.questId && act !== target.plan.act ? { questId: null } : {};
      plans.update(target.plan.id, { act, title: ACTS[act].name, ...unlink });
    }
    else plans.add({ date: target.date, ...PLAN_PART_TIMES.evening, part: 'evening', act, title: ACTS[act].name });
    setDayPick(d);
    setPop((p) => ({ day: d, n: (p?.n ?? 0) + 1 }));
    speak(next !== week.forecast.mood ? TURN_SAY[next] : ACTS[act].say);
    tutorial.complete('plan');
  };
  const clearDay = (d: number) => {
    const plan = week.days[d].plan;
    if (plan) plans.remove(plan.id);
  };
  const tip = (t: WeekTip) => pick(t.day, t.act);

  const isWeek = scope === 'week';
  // 첫 하루 계획 차례: 할 말이 없을 때 윤슬이 첫 하루와 같은 말을 건다 (여기서 계획을 넣어도 첫 하루 계획이다)
  const sayNow = say ?? (tutorial.hint('plan') ? { text: TUTORIAL_SAY.plan, key: 0 } : null);
  const preview = pressed ? day.preview(pressed) : day.now;
  const firstLoad = plans.status === 'loading' && plans.plans.length === 0;
  const retry = () => void load(range.from, range.to);

  return (
    <Page style={{ paddingTop: insets.top }}>
      <KeyboardAvoidingView style={styles.fill} behavior="padding" enabled={Platform.OS === 'android'}>
        <ScrollView
          ref={scroll}
          stickyHeaderIndices={[1]}
          onScroll={onScroll}
          scrollEventThrottle={32}
          keyboardShouldPersistTaps="handled"
          // iOS: 이름·"바꿔서 했어" 입력칸이 키보드에 가리지 않게. Android는 바깥 KeyboardAvoidingView가 맡는다
          automaticallyAdjustKeyboardInsets
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.top}>
            <ScopeSwitch scope={scope} onChange={setScope} />
            <Text style={styles.date}>{isWeek ? `${monthDay(week.weekStart)}부터` : `${monthDay(today)} ${clockDigits(nowMin)}`}</Text>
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
            {plans.status === 'offline' ? (
              <Text style={styles.note} accessibilityLiveRegion="polite">
                오프라인이에요. 바꾼 계획은 연결되면 보낼게요.
              </Text>
            ) : null}
            {plans.status === 'error' ? <PlanStateCard state="error" onRetry={retry} /> : null}
            {firstLoad ? (
              <PlanStateCard state="loading" onRetry={retry} />
            ) : isWeek ? (
              <>
                <WeekCard model={week} day={selectedDay} pop={pop} onChoose={setDayPick} onTip={tip} questMarks={questMarks} />
                {selectedDay !== null ? (
                  <ActPicker
                    day={selectedDay}
                    current={week.days[selectedDay].plan?.act ?? null}
                    onPick={(act) => pick(selectedDay, act)}
                    onClear={week.days[selectedDay].plan ? () => clearDay(selectedDay) : undefined}
                  />
                ) : null}
                <RetroCard title={WEEK_COPY.retroTitle} text={week.retro} mood={day.now.mood} />
              </>
            ) : (
              <>
                {last || ask ? (
                <View onLayout={(e) => (askY.current = e.nativeEvent.layout.y)} style={styles.asks}>
                  {last ? <DoneCard answer={last} name={planName(base, last.plan)} onUndo={last.kind === 'skipped' ? undoSkip : undefined} /> : null}
                  {ask ? (
                    <AskCard
                      key={ask.id}
                      plan={ask}
                      name={planName(base, ask)}
                      quest={ask.questId ? (questMarks.get(ask.questId) ?? null) : null}
                      today={today}
                      altOpen={altOpen}
                      busy={busy && !consentOpen}
                      more={day.asks.length - 1}
                      onAnswer={(r) => void answer(r)}
                      onChanged={(text) => void answer('changed', text)}
                      onToggleAlt={toggleAlt}
                    />
                  ) : null}
                </View>
                ) : null}
                {adding ? (
                  <View
                    onLayout={(e) => {
                      if (!revealAdd.current) return;
                      revealAdd.current = false;
                      reveal(e.nativeEvent.layout.y);
                    }}
                  >
                    <AddPlanCard today={today} nowMin={nowMin} onSave={addPlan} onClose={() => setAdding(false)} />
                  </View>
                ) : null}
                <Timeline
                  model={day}
                  pressed={pressed}
                  onPress={pressSlot}
                  onAdd={openAdd}
                  onRemove={removePlan}
                  adding={adding}
                  questMarks={questMarks}
                  questWord={questWord}
                />
                <RetroCard
                  title="오늘 돌아보기"
                  text={day.retro}
                  mood={day.now.mood}
                  carry={day.carry ? { done: day.carry.done, onPress: carry, label: day.carry.label, doneLabel: day.carry.doneLabel } : undefined}
                />
              </>
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Page>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  fill: {
    flex: 1,
  },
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
  asks: {
    gap: fSpace.sm,
  },
  note: {
    ...fType.caption,
    color: fColors.ink2,
    textAlign: 'center',
  },
});
