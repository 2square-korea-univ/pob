import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError } from '@/api/client';
import { HeroScene } from '@/components/adventure/HeroScene';
import { Hero, MoodTag } from '@/components/hero';
import { MagicalCard } from '@/components/common/MagicalCard';
import { PressableScale } from '@/components/common/PressableScale';
import { PrimaryButton } from '@/components/common/PrimaryButton';
import { ScreenHeader } from '@/components/common/ScreenHeader';
import { SkyBackground } from '@/components/common/SkyBackground';
import { SparkleDecor } from '@/components/common/SparkleDecor';
import { EXAMPLE_ENTRY_TEXT, MOOD_CHIPS } from '@/data/mockData';
import { previewLine } from '@/services/adventureEngine';
import { HERO_MOOD_COPY } from '@/services/heroMood';
import { useAppState } from '@/state/AppState';
import { colors } from '@/theme/colors';
import { fColors, fSpace, fType } from '@/theme/f';
import { radius, shadows, spacing } from '@/theme/spacing';

const MAX_LENGTH = 300;

export default function TodayScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { profile, generateAdventure, showToast, heroMood } = useAppState();
  const moodCopy = HERO_MOOD_COPY[heroMood.mood];

  const [text, setText] = useState('');
  const [selectedChips, setSelectedChips] = useState<string[]>(['workout']);
  const [previewSeed, setPreviewSeed] = useState(0);

  const preview = useMemo(
    () => previewLine(text, selectedChips),
    // previewSeed는 새로고침 버튼의 재계산 트리거
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [text, selectedChips, previewSeed],
  );

  const previewXp = 80 + selectedChips.length * 10;
  const previewGold = 120 + selectedChips.length * 10;

  const toggleChip = (id: string) => {
    setSelectedChips((prev) => (prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id]));
  };

  // 생성 중 상태 — 서버 왕복 동안 버튼을 잠그고 로딩을 보여준다
  const [generating, setGenerating] = useState(false);

  const handleGenerate = async () => {
    if (generating) return;
    if (!text.trim()) {
      showToast('한 줄이면 충분해요. 오늘을 살짝 적어볼까요? ✏️');
      return;
    }
    setGenerating(true);
    try {
      const result = await generateAdventure(text.trim(), selectedChips, 2);
      router.push(`/adventure/${result.id}`);
    } catch (error) {
      if (error instanceof ApiError && error.code === 'rate_limited') {
        // 서버가 이미 다정한 안내 문구를 내려주므로 그대로 보여준다
        showToast(error.message);
      } else {
        showToast('모험 생성에 실패했어요. 잠시 후 다시 시도해 주세요 🥲');
      }
    } finally {
      setGenerating(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={styles.flex}>
        <SkyBackground height={300} />
        <ScrollView
          contentContainerStyle={[styles.content, { paddingTop: insets.top + 6 }]}
          showsVerticalScrollIndicator={false}
        >
          <ScreenHeader title="하루던전" rightIcon="document-text" onRightPress={() => showToast('오늘의 두루마리가 준비되어 있어요 📜')} />

          {/* 시안 F 기반: 윤슬 자리 (오늘 레인이 이 화면 전체를 시안 F로 다시 짠다) */}
          <View style={styles.heroBlock}>
            <Hero mood={heroMood.mood} stageHeight={412} style={styles.heroStage} />
            <Text style={[fType.moodLine, styles.heroLine]}>{moodCopy.line}</Text>
            <View style={styles.heroNext}>
              <MoodTag mood={heroMood.mood} />
              <Text style={fType.bodySm}>{moodCopy.wayBack}</Text>
            </View>
          </View>

          {/* 인사 카드 */}
          <MagicalCard style={styles.greetingCard}>
            <View style={styles.greetingRow}>
              <View style={styles.greetingAvatar}>
                <Text style={styles.greetingAvatarEmoji}>🧙</Text>
              </View>
              <View style={styles.greetingTextArea}>
                <Text style={styles.greetingText}>
                  오늘의 모험을{'\n'}시작해볼까요? <Text style={styles.greetingSparkle}>✦</Text>
                </Text>
              </View>
              <View style={styles.greetingChips}>
                <View style={styles.streakChip}>
                  <Text style={styles.streakEmoji}>🔥</Text>
                  <Text style={styles.streakText}>{profile.streakDays}일 연속</Text>
                </View>
                <View style={styles.levelChip}>
                  <Ionicons name="shield-half" size={13} color={colors.primary} />
                  <View>
                    <Text style={styles.levelText}>Lv.{profile.level}</Text>
                    <Text style={styles.levelClass}>{profile.className}</Text>
                  </View>
                </View>
                <View style={styles.levelTrack}>
                  <View
                    style={[
                      styles.levelFill,
                      { width: `${Math.min((profile.xp / profile.nextLevelXp) * 100, 100)}%` },
                    ]}
                  />
                </View>
              </View>
            </View>
          </MagicalCard>

          {/* 기록 작성 카드 */}
          <MagicalCard style={styles.composer}>
            <View style={styles.composerHeader}>
              <View style={styles.quillCircle}>
                <MaterialCommunityIcons name="feather" size={18} color={colors.primary} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.composerTitle}>오늘 무슨 일이 있었나요?</Text>
                <Text style={styles.composerHelper}>짧게 적어도 괜찮아요</Text>
              </View>
              <SparkleDecor style={{ top: 2, right: 2 }} size={13} />
            </View>

            <View style={styles.inputWrap}>
              <TextInput
                style={styles.input}
                multiline
                value={text}
                onChangeText={(next) => setText(next.slice(0, MAX_LENGTH))}
                placeholder={`예) ${EXAMPLE_ENTRY_TEXT}`}
                placeholderTextColor={colors.textFaint}
              />
              <Text style={styles.charCount}>
                {text.length} / {MAX_LENGTH}
              </Text>
            </View>

            {/* 첨부 미디어 자리표시 */}
            <View style={styles.mediaRow}>
              <View style={styles.mediaThumb}>
                <HeroScene theme="rain" height={78} compact />
                <View style={styles.mediaRemove}>
                  <Ionicons name="close" size={11} color={colors.indigo} />
                </View>
              </View>
              <View style={styles.mediaThumb}>
                <HeroScene theme="night" height={78} compact />
                <View style={styles.mediaPlay}>
                  <Ionicons name="play" size={13} color="#fff" />
                </View>
                <View style={styles.mediaRemove}>
                  <Ionicons name="close" size={11} color={colors.indigo} />
                </View>
              </View>
              <PressableScale
                onPress={() => showToast('프로토타입에서는 예시 미디어가 함께해요 🎞️')}
                style={styles.mediaAdd}
              >
                <Ionicons name="add-circle-outline" size={20} color={colors.primary} />
                <Text style={styles.mediaAddText}>사진/영상 추가</Text>
              </PressableScale>
            </View>

            {/* 무드/활동 칩 */}
            <View style={styles.chipRow}>
              {MOOD_CHIPS.map((chip) => {
                const selected = selectedChips.includes(chip.id);
                return (
                  <PressableScale
                    key={chip.id}
                    onPress={() => toggleChip(chip.id)}
                    style={[styles.moodChip, selected && styles.moodChipSelected]}
                  >
                    <View style={styles.moodChipContent}>
                      <Text style={styles.moodEmoji}>{chip.emoji}</Text>
                      <Text style={[styles.moodLabel, selected && styles.moodLabelSelected]}>
                        {chip.label}
                      </Text>
                      {selected ? (
                        <View style={styles.moodCheck}>
                          <Ionicons name="checkmark" size={9} color="#fff" />
                        </View>
                      ) : null}
                    </View>
                  </PressableScale>
                );
              })}
            </View>

            <PrimaryButton
              label={generating ? '모험을 엮는 중...' : '오늘의 모험 생성하기'}
              icon="color-wand"
              loading={generating}
              onPress={handleGenerate}
            />
          </MagicalCard>

          {/* AI 변환 미리보기 */}
          <LinearGradient
            colors={[colors.primarySoft, '#E4DCFA']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.previewCard}
          >
            <View style={styles.previewHeader}>
              <View style={styles.previewTitleRow}>
                <Text style={styles.previewSparkle}>✦</Text>
                <Text style={styles.previewTitle}>AI 변환 미리보기</Text>
                <Ionicons name="help-circle-outline" size={15} color={colors.primary} />
              </View>
              <PressableScale
                onPress={() => setPreviewSeed((s) => s + 1)}
                style={styles.refreshChip}
              >
                <View style={styles.refreshContent}>
                  <Ionicons name="refresh" size={13} color={colors.primaryDark} />
                  <Text style={styles.refreshText}>새로고침</Text>
                </View>
              </PressableScale>
            </View>

            <View style={styles.previewBody}>
              <View style={styles.flex}>
                <Text style={styles.previewText}>{preview}</Text>
                <View style={styles.previewRewards}>
                  <View style={styles.rewardChip}>
                    <Text style={styles.rewardCoin}>🪙</Text>
                    <Text style={styles.rewardGold}>+{previewGold}</Text>
                  </View>
                  <View style={styles.rewardChip}>
                    <View style={styles.expBadge}>
                      <Text style={styles.expBadgeText}>EXP</Text>
                    </View>
                    <Text style={styles.rewardExp}>+{previewXp}</Text>
                  </View>
                </View>
              </View>
              <View style={styles.chestArea}>
                <MaterialCommunityIcons name="treasure-chest" size={54} color={colors.accentGold} />
                <SparkleDecor style={{ top: -4, right: 0 }} size={12} />
                <SparkleDecor style={{ bottom: 4, left: -6 }} size={9} delay={600} />
              </View>
            </View>
          </LinearGradient>

          <Text style={styles.footerCopy}>별거 아닌 하루도 모험이 될 수 있어요 ✦</Text>
        </ScrollView>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  heroBlock: {
    marginHorizontal: -spacing.screenX,
    paddingBottom: fSpace.md,
    alignItems: 'center',
    gap: fSpace['2xs'],
    backgroundColor: fColors.paper,
  },
  heroStage: {
    alignSelf: 'stretch',
  },
  heroLine: {
    textAlign: 'center',
  },
  heroNext: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  content: {
    paddingHorizontal: spacing.screenX,
    paddingBottom: 40,
    gap: spacing.lg,
  },
  greetingCard: {
    padding: 14,
  },
  greetingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  greetingAvatar: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: colors.skySoft,
    borderWidth: 2,
    borderColor: colors.goldSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  greetingAvatarEmoji: {
    fontSize: 30,
  },
  greetingTextArea: {
    flex: 1,
  },
  greetingText: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.indigo,
    lineHeight: 25,
  },
  greetingSparkle: {
    color: colors.accentGold,
    fontSize: 14,
  },
  greetingChips: {
    alignItems: 'stretch',
    gap: 6,
  },
  streakChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: '#FDF3E3',
    borderWidth: 1,
    borderColor: colors.goldSoft,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  streakEmoji: {
    fontSize: 11,
  },
  streakText: {
    fontSize: 11.5,
    fontWeight: '900',
    color: colors.streakFire,
  },
  levelChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: colors.borderLavender,
    borderRadius: radius.md,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  levelText: {
    fontSize: 12,
    fontWeight: '900',
    color: colors.primaryDark,
    lineHeight: 15,
  },
  levelClass: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.primary,
    lineHeight: 12,
  },
  levelTrack: {
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.primarySoft,
    overflow: 'hidden',
  },
  levelFill: {
    height: '100%',
    borderRadius: 3,
    backgroundColor: colors.primary,
  },
  composer: {
    gap: 14,
  },
  composerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  quillCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  composerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.indigo,
  },
  composerHelper: {
    fontSize: 12.5,
    color: colors.textSecondary,
    marginTop: 2,
  },
  inputWrap: {
    borderWidth: 1.5,
    borderColor: colors.borderLavender,
    borderRadius: radius.md,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 8,
  },
  input: {
    minHeight: 84,
    fontSize: 15.5,
    lineHeight: 24,
    color: colors.textPrimary,
    textAlignVertical: 'top',
  },
  charCount: {
    alignSelf: 'flex-end',
    fontSize: 11.5,
    color: colors.textFaint,
    fontWeight: '600',
  },
  mediaRow: {
    flexDirection: 'row',
    gap: 10,
  },
  mediaThumb: {
    width: 78,
    height: 78,
    borderRadius: radius.md,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: colors.border,
  },
  mediaRemove: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: 'rgba(255,253,246,0.95)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mediaPlay: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    marginLeft: -13,
    marginTop: -13,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(43,38,80,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingLeft: 2,
  },
  mediaAdd: {
    flex: 1,
    height: 78,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.primaryLight,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  mediaAddText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primary,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 9,
  },
  moodChip: {
    borderRadius: radius.pill,
    backgroundColor: colors.cardAlt,
    borderWidth: 1.5,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  moodChipSelected: {
    backgroundColor: colors.mintSoft,
    borderColor: colors.mintDeep,
  },
  moodChipContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  moodEmoji: {
    fontSize: 14,
  },
  moodLabel: {
    fontSize: 13.5,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  moodLabelSelected: {
    color: colors.mintDeep,
  },
  moodCheck: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: colors.mintDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
  previewCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderLavender,
    padding: 16,
    gap: 12,
    ...shadows.soft,
  },
  previewHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  previewTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  previewSparkle: {
    color: colors.primary,
    fontSize: 12,
  },
  previewTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: colors.primaryDark,
  },
  refreshChip: {
    backgroundColor: colors.card,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.borderLavender,
    paddingHorizontal: 11,
    paddingVertical: 6,
  },
  refreshContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  refreshText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.primaryDark,
  },
  previewBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  previewText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.indigo,
    lineHeight: 24,
  },
  previewRewards: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  rewardChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  rewardCoin: {
    fontSize: 14,
  },
  rewardGold: {
    fontSize: 14,
    fontWeight: '900',
    color: colors.goldDeep,
  },
  expBadge: {
    backgroundColor: colors.skyDeep,
    borderRadius: 5,
    paddingHorizontal: 4,
    paddingVertical: 1.5,
  },
  expBadgeText: {
    color: '#fff',
    fontSize: 8.5,
    fontWeight: '900',
  },
  rewardExp: {
    fontSize: 14,
    fontWeight: '900',
    color: colors.skyDeep,
  },
  chestArea: {
    width: 64,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerCopy: {
    textAlign: 'center',
    fontSize: 12.5,
    fontWeight: '600',
    color: colors.textSecondary,
    marginTop: 2,
  },
});
