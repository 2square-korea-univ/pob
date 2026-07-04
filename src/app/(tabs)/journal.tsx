import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HeroScene } from '@/components/adventure/HeroScene';
import { MagicalCard } from '@/components/common/MagicalCard';
import { PressableScale } from '@/components/common/PressableScale';
import { ScreenHeader } from '@/components/common/ScreenHeader';
import { SecondaryButton } from '@/components/common/SecondaryButton';
import { SkyBackground } from '@/components/common/SkyBackground';
import { TagChip } from '@/components/common/TagChip';
import { STAT_VISUALS } from '@/components/adventure/statVisuals';
import { useAppState } from '@/state/AppState';
import { colors } from '@/theme/colors';
import { radius, spacing } from '@/theme/spacing';
import { formatShortKoreanDate, todayIso } from '@/utils/date';

const WEEKDAY_LABELS = ['일', '월', '화', '수', '목', '금', '토'];

/** 이번 주 7일 스트립 — 모험이 기록된 날에 보석이 박힌다 */
function WeekStrip({ recordedDates }: { recordedDates: Set<string> }) {
  // 주의: date-only 문자열은 UTC로 파싱된다. KST(UTC+9)에서는 같은 달력 날짜라 안전하지만
  // 음수 UTC 오프셋 지역에서 실행한다면 하루 밀릴 수 있다.
  const today = new Date(todayIso());
  const start = new Date(today);
  start.setDate(today.getDate() - today.getDay());

  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { iso, day: d.getDate(), weekday: WEEKDAY_LABELS[d.getDay()], isToday: iso === todayIso() };
  });

  return (
    <MagicalCard style={styles.weekCard}>
      <View style={styles.weekHeader}>
        <Ionicons name="calendar" size={15} color={colors.primary} />
        <Text style={styles.weekTitle}>이번 주의 모험</Text>
        <Text style={styles.weekCount}>{days.filter((d) => recordedDates.has(d.iso)).length}일 기록</Text>
      </View>
      <View style={styles.weekRow}>
        {days.map((d) => {
          const recorded = recordedDates.has(d.iso);
          return (
            <View key={d.iso} style={styles.dayColumn}>
              <Text style={[styles.dayWeekday, d.isToday && { color: colors.primary }]}>{d.weekday}</Text>
              <View
                style={[
                  styles.dayCircle,
                  recorded && styles.dayCircleRecorded,
                  d.isToday && styles.dayCircleToday,
                ]}
              >
                {recorded ? (
                  <Text style={styles.dayGem}>💠</Text>
                ) : (
                  <Text style={[styles.dayNumber, d.isToday && { color: colors.primary }]}>{d.day}</Text>
                )}
              </View>
            </View>
          );
        })}
      </View>
    </MagicalCard>
  );
}

export default function JournalScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { adventures } = useAppState();

  const recordedDates = new Set(adventures.map((a) => a.date));

  return (
    <View style={styles.flex}>
      <SkyBackground height={240} />
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + 6 }]}
        showsVerticalScrollIndicator={false}
      >
        <ScreenHeader title="모험일지" />

        <WeekStrip recordedDates={recordedDates} />

        {adventures.length === 0 ? (
          <MagicalCard style={styles.emptyCard}>
            <Text style={styles.emptyEmoji}>📖</Text>
            <Text style={styles.emptyText}>
              아직 기록된 모험이 없어요.{'\n'}오늘의 첫 모험을 시작해볼까요?
            </Text>
            <SecondaryButton label="오늘 기록하러 가기" onPress={() => router.push('/(tabs)')} />
          </MagicalCard>
        ) : (
          adventures.map((adventure) => {
            const highlights = adventure.statDeltas.filter((d) => d.tone !== 'effort').slice(0, 2);
            return (
              <PressableScale
                key={adventure.id}
                onPress={() => router.push(`/adventure/${adventure.id}`)}
              >
                <MagicalCard style={styles.logCard} padded={false}>
                  <View style={styles.logRow}>
                    <View style={styles.logThumb}>
                      <HeroScene theme={adventure.heroTheme} height={112} compact />
                    </View>
                    <View style={styles.logBody}>
                      <View style={styles.logMetaRow}>
                        <Text style={styles.logDate}>{formatShortKoreanDate(adventure.date)}</Text>
                        <View style={styles.logPrivacy}>
                          <Ionicons
                            name={adventure.visibility === 'shared' ? 'people' : 'lock-closed'}
                            size={11}
                            color={adventure.visibility === 'shared' ? colors.primary : colors.textFaint}
                          />
                          <Text
                            style={[
                              styles.logPrivacyText,
                              adventure.visibility === 'shared' && { color: colors.primary },
                            ]}
                          >
                            {adventure.visibility === 'shared' ? '공유됨' : '비공개'}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.logTitle} numberOfLines={1}>
                        {adventure.title}
                      </Text>
                      <Text style={styles.logNarrative} numberOfLines={2}>
                        {adventure.narrative[0]}
                      </Text>
                      <View style={styles.logTagRow}>
                        {highlights.map((delta) => (
                          <TagChip
                            key={delta.key}
                            label={`${delta.label} +${delta.delta}`}
                            colorRole={STAT_VISUALS[delta.key].role}
                          />
                        ))}
                        <View style={styles.lootCount}>
                          <Text style={styles.lootCountText}>🎒 ×{adventure.loot.length}</Text>
                        </View>
                      </View>
                    </View>
                  </View>
                </MagicalCard>
              </PressableScale>
            );
          })
        )}

        <Text style={styles.footerCopy}>회복도 성장입니다 ✦</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  content: {
    paddingHorizontal: spacing.screenX,
    paddingBottom: 40,
    gap: spacing.md,
  },
  weekCard: {
    gap: 12,
    marginBottom: 4,
  },
  weekHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  weekTitle: {
    flex: 1,
    fontSize: 15,
    fontWeight: '800',
    color: colors.indigo,
  },
  weekCount: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.primary,
  },
  weekRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  dayColumn: {
    alignItems: 'center',
    gap: 5,
  },
  dayWeekday: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  dayCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.cardAlt,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayCircleRecorded: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.borderLavender,
  },
  dayCircleToday: {
    borderColor: colors.primary,
    borderWidth: 1.5,
  },
  dayGem: {
    fontSize: 15,
  },
  dayNumber: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  emptyCard: {
    alignItems: 'center',
    gap: 14,
    paddingVertical: 34,
  },
  emptyEmoji: {
    fontSize: 40,
  },
  emptyText: {
    textAlign: 'center',
    fontSize: 15,
    lineHeight: 24,
    color: colors.textPrimary,
    fontWeight: '600',
  },
  logCard: {
    overflow: 'hidden',
  },
  logRow: {
    flexDirection: 'row',
  },
  logThumb: {
    width: 92,
    alignSelf: 'stretch',
  },
  logBody: {
    flex: 1,
    padding: 12,
    gap: 4,
  },
  logMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  logDate: {
    fontSize: 11.5,
    fontWeight: '700',
    color: colors.textSecondary,
  },
  logPrivacy: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  logPrivacyText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.textFaint,
  },
  logTitle: {
    fontSize: 15.5,
    fontWeight: '900',
    color: colors.indigo,
  },
  logNarrative: {
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  logTagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  lootCount: {
    backgroundColor: colors.goldSoft,
    borderRadius: radius.pill,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  lootCountText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: colors.goldDeep,
  },
  footerCopy: {
    textAlign: 'center',
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 6,
  },
});
