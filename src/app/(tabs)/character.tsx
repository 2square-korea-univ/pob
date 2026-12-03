import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Hero, MoodTag } from '@/components/hero';
import { LevelCard } from '@/components/sheet/LevelCard';
import { MoodRulesSheet } from '@/components/sheet/MoodRulesSheet';
import { moodTrail } from '@/components/sheet/recordText';
import { todayXp, weekStatGains } from '@/components/sheet/sheetData';
import { SheetTop } from '@/components/sheet/SheetTop';
import { SkillsCard } from '@/components/sheet/SkillsCard';
import { StatsCard } from '@/components/sheet/StatsCard';
import { WhyCard } from '@/components/sheet/WhyCard';
import { SKILLS } from '@/data/fMock';
import { HERO_MOOD_COPY, moodReasonLine } from '@/services/heroMood';
import { useAppState } from '@/state/AppState';
import { fColors, fSpace, fType } from '@/theme/f';
import { todayIso } from '@/utils/date';

/** 캐릭터 이름 — 시안 F의 주인공. 사용자 이름(profile.name)은 여기 쓰지 않는다. */
const HERO_NAME = '윤슬';

/**
 * 캐릭터 (시안 F character.html): 윤슬을 크게 세우고, 지금 모습과 그렇게 된 기록을 먼저,
 * 그다음 레벨·능력치·숙련도를 숫자로 보여 준다. 가방은 오른쪽 위 버튼에서 들어간다.
 */
export default function CharacterScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { profile, adventures, heroMood, heroRecordsStatus, refreshCharacter, showToast } = useAppState();
  const waiting = heroRecordsStatus === 'loading';
  const [rulesOpen, setRulesOpen] = useState(false);

  useFocusEffect(
    useCallback(() => {
      void refreshCharacter();
    }, [refreshCharacter]),
  );

  const today = todayIso();
  const mood = heroMood.mood;
  const trail = useMemo(() => moodTrail(heroMood, today), [heroMood, today]);
  const reason = useMemo(() => moodReasonLine(heroMood, today), [heroMood, today]);
  const gains = useMemo(() => weekStatGains(adventures, today), [adventures, today]);
  const xpToday = useMemo(() => todayXp(adventures, today), [adventures, today]);
  const stats = profile.stats.filter((s) => s.key !== 'fatigue');
  const fatigue = profile.stats.find((s) => s.key === 'fatigue')?.value ?? null;

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top }]}
        showsVerticalScrollIndicator={false}
      >
        <SheetTop
          name={HERO_NAME}
          level={profile.level}
          className={profile.className}
          title={profile.titles[0]}
          onTitlePress={() => showToast('대표 칭호 바꾸기는 곧 열려요. 모은 칭호는 가방에 있어요.')}
          onBagPress={() => router.push('/bag')}
        />

        <View>
          {waiting ? (
            <View style={[styles.bleed, { height: 360 }]} />
          ) : (
            <Hero mood={mood} stageHeight={360} style={styles.bleed} />
          )}
          <View style={[styles.mood, waiting && styles.hidden]} accessibilityElementsHidden={waiting}>
            <Text style={[fType.moodLine, styles.center]} accessibilityRole="header">
              {HERO_MOOD_COPY[mood].line}
            </Text>
            <View style={styles.next}>
              <MoodTag mood={mood} />
              <Text style={styles.reason} numberOfLines={2}>
                {reason}
              </Text>
            </View>
          </View>
        </View>

        <WhyCard mood={mood} steps={trail} onMore={() => setRulesOpen(true)} style={styles.why} />

        <LevelCard
          level={profile.level}
          xp={profile.xp}
          nextLevelXp={profile.nextLevelXp}
          todayXp={xpToday}
          streakDays={profile.streakDays}
          stardust={profile.stardust}
        />

        <StatsCard stats={stats} gains={gains} fatigue={fatigue} />

        <SkillsCard skills={SKILLS} />
      </ScrollView>

      <MoodRulesSheet visible={rulesOpen} onClose={() => setRulesOpen(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: fColors.paper,
  },
  content: {
    paddingHorizontal: fSpace.md,
    paddingBottom: fSpace.lg,
    gap: fSpace.sm,
  },
  // 무대는 화면 폭 꽉 채움 (시안 .stage margin-inline: -16px)
  bleed: {
    marginHorizontal: -fSpace.md,
  },
  hidden: {
    opacity: 0,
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
  why: {
    marginTop: fSpace.xs,
  },
});
