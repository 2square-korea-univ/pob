import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Text } from '@/components/common/ScaledText';
import { FButton, FCard, LevelPill } from '@/components/f';
import { Hero, MoodTag, PixelBubble } from '@/components/hero';
import { HERO_MOOD_COPY, HERO_MOODS, HeroMood } from '@/services/heroMood';
import { useAppState } from '@/state/AppState';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useAppTheme } from '@/theme/ThemeContext';

/**
 * 개발용 윤슬 확인 화면 (/dev/hero) — 시안 states.html 대신.
 * 여섯 모습의 움직임, 누르면 인사, 모습 바뀜 연출, 작은 윤슬·타일을 한곳에서 본다. 앱 탭에는 없다.
 * ?mood=tired 처럼 쿼리로 큰 윤슬 모습을 고를 수 있다 (웹 스크린샷용).
 */
export default function HeroDevScreen() {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const { text } = useAppTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { heroMood } = useAppState();
  const initial = (globalThis as { location?: { search?: string } }).location?.search?.match(/mood=(\w+)/)?.[1];
  const [mood, setMood] = useState<HeroMood>(
    HERO_MOODS.includes(initial as HeroMood) ? (initial as HeroMood) : heroMood.mood,
  );
  const [replay, setReplay] = useState(0);

  if (!__DEV__) return null;

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + fSpace.sm }]}
    >
      <View style={styles.top}>
        <Text style={fType.screenTitle}>윤슬 확인</Text>
        <LevelPill level={12} progress={0.69} onPress={() => router.back()} />
      </View>
      <Text style={fType.caption}>
        지금 앱 모습: {HERO_MOOD_COPY[heroMood.mood].name} ({heroMood.rule})
      </Text>

      <View style={styles.seg}>
        {HERO_MOODS.map((m) => (
          <Pressable
            key={m}
            onPress={() => setMood(m)}
            accessibilityRole="button"
            accessibilityState={{ selected: m === mood }}
            style={[styles.segItem, m === mood && styles.segOn]}
          >
            <Text style={[fType.caption, m === mood && styles.segOnText]}>{HERO_MOOD_COPY[m].name}</Text>
          </Pressable>
        ))}
      </View>

      <Hero mood={mood} stageHeight={412} style={styles.bleed} />
      <View style={styles.moodLine}>
        <Text style={[fType.moodLine, styles.centerText]}>{text.mood[mood].line}</Text>
        <View style={styles.row}>
          <MoodTag mood={mood} />
          <Text style={fType.bodySm}>{HERO_MOOD_COPY[mood].wayBack}</Text>
        </View>
      </View>

      <FCard style={styles.card}>
        <Text style={fType.section}>모습 바뀜 (기록 결과)</Text>
        <Text style={fType.caption}>지쳐 있음 → 개운한 회복, 1.5초에 바뀌어요</Text>
        <Hero
          key={replay}
          mood="recover"
          change={{ from: 'tired', at: 1500 }}
          stageHeight={340}
          style={styles.bleedCard}
        />
        <FButton label="다시 보기" tone="line" onPress={() => setReplay((n) => n + 1)} />
      </FCard>

      <FCard style={styles.card}>
        <Text style={fType.section}>작은 윤슬 (광장 80) · 계획 160</Text>
        <View style={styles.miniRow}>
          <PixelBubble tail>5km 뛴 김에 구경 가자!</PixelBubble>
          <Hero mood={mood} variant="mini" size={80} />
        </View>
        <Hero mood={mood} size={160} stageHeight={184} />
      </FCard>

      <FCard style={styles.card}>
        <Text style={fType.section}>타일 (캐릭터의 이유, 일지 64)</Text>
        <View style={styles.tiles}>
          {HERO_MOODS.map((m) => (
            <View key={m} style={styles.tileCell}>
              <Hero mood={m} variant="tile" size={64} />
              <Text style={fType.micro}>{HERO_MOOD_COPY[m].name}</Text>
            </View>
          ))}
        </View>
      </FCard>
    </ScrollView>
  );
}

const makeStyles = ({ fColors }: FLook) => StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: fColors.paper,
  },
  content: {
    paddingHorizontal: fSpace.md,
    paddingBottom: fSpace['2xl'],
    gap: fSpace.sm,
  },
  top: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  seg: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: fSpace['2xs'],
  },
  segItem: {
    paddingHorizontal: fSpace.sm,
    paddingVertical: fSpace['2xs'],
    borderRadius: fRadius.chip,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  segOn: {
    backgroundColor: fColors.solid,
    borderColor: fColors.ink,
  },
  segOnText: {
    color: fColors.onSolid,
  },
  bleed: {
    marginHorizontal: -fSpace.md,
  },
  bleedCard: {
    marginHorizontal: -fSpace.md,
  },
  moodLine: {
    alignItems: 'center',
    gap: fSpace['2xs'],
  },
  centerText: {
    textAlign: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  card: {
    gap: fSpace.xs,
  },
  miniRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: fSpace.md,
  },
  tiles: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: fSpace.sm,
  },
  tileCell: {
    alignItems: 'center',
    gap: fSpace['2xs'],
  },
});
