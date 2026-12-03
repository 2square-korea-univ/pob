import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError } from '@/api/client';
import { Hero, MoodTag } from '@/components/hero';
import { SayLine, SAY_LINE_HEIGHT } from '@/components/today/SayLine';
import { StatsFold } from '@/components/today/StatsFold';
import { TodayTop } from '@/components/today/TodayTop';
import { formatDayLong } from '@/components/sheet/recordText';
import { HERO_MOOD_COPY, moodReasonLine } from '@/services/heroMood';
import { useAppState } from '@/state/AppState';
import { fColors, fSpace, fType } from '@/theme/f';
import { todayIso } from '@/utils/date';

/**
 * 오늘 (시안 F today.html) — 화면이 곧 윤슬이다.
 * 지난 기록으로 정해진 모습이 가운데 크게 서 있고, 아래 한 줄을 보내면 기록 결과에서 모습이 바뀐다.
 * 기록이 하나도 없으면 "푹 쉬는 중" — 첫 한 줄에 일어나는 연출이 첫 기록의 보상이다.
 */
export default function TodayScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { profile, heroMood, heroRecordsStatus, generateAdventure, showToast } = useAppState();
  const waiting = heroRecordsStatus === 'loading';
  const [busy, setBusy] = useState(false);

  const today = todayIso();
  const copy = HERO_MOOD_COPY[heroMood.mood];
  const progress = profile.nextLevelXp > 0 ? profile.xp / profile.nextLevelXp : 0;

  const send = async (line: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      const result = await generateAdventure(line, [], 0);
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
          contentContainerStyle={[
            styles.content,
            { paddingTop: Math.max(insets.top, fSpace.sm), paddingBottom: SAY_LINE_HEIGHT + fSpace.md },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <TodayTop
            heading={formatDayLong(today)}
            level={profile.level}
            progress={progress}
            onCalendar={() => router.navigate('/(tabs)/plan')}
            onLevel={() => router.navigate('/(tabs)/character')}
          />

          {/* 서버 기록을 받기 전에는 빈 무대 — 푹 쉬는 중이 잠깐 비쳤다 바뀌지 않게 */}
          {waiting ? (
            <View style={[styles.stage, { height: 412 }]} />
          ) : (
            <Hero mood={heroMood.mood} stageHeight={412} style={styles.stage} />
          )}

          <View style={[styles.mood, waiting && styles.hidden]} accessibilityElementsHidden={waiting}>
            <Text style={[fType.moodLine, styles.center]} accessibilityRole="header">
              {copy.line}
            </Text>
            <View style={styles.next}>
              <MoodTag mood={heroMood.mood} />
              <Text style={styles.reason}>{moodReasonLine(heroMood, today)}</Text>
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
    </KeyboardAvoidingView>
  );
}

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
