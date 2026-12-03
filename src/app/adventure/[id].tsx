import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { FButton, GainChip } from '@/components/f';
import { Hero } from '@/components/hero';
import { GrowingLevelPill } from '@/components/result/GrowingLevelPill';
import { dropsFor, LootDrop } from '@/components/result/LootDrop';
import { MoodShift } from '@/components/result/MoodShift';
import { PrivacyNote } from '@/components/result/PrivacyNote';
import { SentLine } from '@/components/result/SentLine';
import { SkillBasis } from '@/components/result/SkillBasis';
import { skillForLine } from '@/components/result/skillMock';
import { AFTER, LAND_AT, Rise, SWAP_AT } from '@/components/result/stage';
import { LineIcon } from '@/components/f/LineIcon';
import { HERO_MOOD_COPY } from '@/services/heroMood';
import { useAppState } from '@/state/AppState';
import { fColors, fSpace, fType } from '@/theme/f';

const sign = (n: number) => (n >= 0 ? `+${n}` : `${n}`);

/**
 * 기록 결과 (시안 F result.html) — 보낸 한 줄이 윤슬에게 떨어지고, 윤슬의 모습이 바뀌는 화면.
 * 숫자는 작은 글씨다: 모습이 바뀐 뒤 얻은 것 → 숙련도·판단 근거 순으로 올라온다.
 * 모습이 바뀐 뒤 이 기록으로 얻은 전리품·별가루가 윤슬 발밑에 떨어지고, 눌러서 주울 수 있다(LootDrop).
 * 안 주워도 저장할 때 가방에 들어간다. 칭호는 크게 띄우지 않는다(가방·캐릭터 칭호 칩).
 *
 * 저장하지 않고 닫거나 뒤로 가면 "나만 보기"로 저장한다 — 원문은 기본 비공개이고, 한 줄만 써도 보상은 받는다.
 */
export default function AdventureResultScreen() {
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
    showToast,
    profile,
    heroMood,
    heroRecords,
    lastMoodChange,
  } = useAppState();

  const adventure = findAdventure(id ?? '');
  const isPending = !!adventure && pendingAdventure?.id === adventure.id;
  const record = adventure ? heroRecords.find((r) => r.id === adventure.entryId) : undefined;
  const sentText = record?.rawText;

  // 처음 열린 순간의 장면을 고정한다 — 저장하며 다시 그려져도 연출이 흔들리지 않게
  const [scene] = useState(() => {
    const change = adventure && lastMoodChange?.adventureId === adventure.id ? lastMoodChange : null;
    const to = change?.to ?? heroMood.mood;
    const fresh = isPending; // 방금 보낸 기록 (일지에서 다시 열면 연출 없이 지금 모습)
    const changed = fresh && !!change && change.from !== change.to;
    const run = fresh && !reduced;
    return {
      fresh,
      to,
      from: changed && change ? change.from : to,
      run,
      playChange: run && changed,
      drop: run && !!sentText,
      revealAt: run ? (changed ? SWAP_AT : LAND_AT) : 0,
    };
  });

  const [busy, setBusy] = useState(false);

  // 저장·공유를 고르지 않고 이 화면을 떠나면(닫기, 뒤로, 밀어 닫기) 나만 보기로 저장
  const decided = useRef(false);
  const leaveSave = useRef<(() => void) | null>(null);
  useEffect(() => {
    leaveSave.current = isPending && adventure ? () => savePrivate(adventure.id) : null;
  }, [isPending, adventure, savePrivate]);
  useEffect(
    () =>
      navigation.addListener('beforeRemove', () => {
        if (!decided.current) leaveSave.current?.();
      }),
    [navigation],
  );

  const paddingTop = Math.max(insets.top, fSpace.sm);
  const actionsBottom = Math.max(fSpace.lg, insets.bottom + fSpace.xs);

  const close = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)');
  };
  // 캐릭터를 위에 쌓는다 — 뒤로 오면 이 화면에서 저장·공유를 마저 고를 수 있다
  const toCharacter = () => router.push('/(tabs)/character');

  if (!adventure) {
    return (
      <View style={[styles.root, styles.missing, { paddingTop }]}>
        <Text style={[fType.heading, styles.center]}>이 기록을 찾지 못했어요</Text>
        <FButton tone="line" label="오늘로 돌아가기" onPress={close} style={styles.missingButton} />
      </View>
    );
  }

  const onSave = () => {
    if (busy || !isPending) return;
    setBusy(true);
    decided.current = true;
    savePrivate(adventure.id);
    router.dismissTo('/(tabs)/journal');
  };

  const onShare = () => {
    if (busy || !isPending) return;
    setBusy(true);
    decided.current = true;
    shareToPlaza(adventure.id); // sanitize된 판타지 요약만 나간다 — 원문은 나가지 않는다
    router.dismissTo('/(tabs)/plaza');
  };

  const xpBefore = profile.nextLevelXp > 0 ? profile.xp / profile.nextLevelXp : 0;
  const xpAfter =
    profile.nextLevelXp > 0
      ? Math.min(1, (profile.xp + (isPending ? adventure.xpGained : 0)) / profile.nextLevelXp)
      : 0;

  const skill = skillForLine(sentText);
  const gains = [
    { key: 'xp', label: `+${adventure.xpGained} XP`, xp: true as const },
    ...adventure.statDeltas.map((d) => ({ key: d.key, label: `${d.label} ${sign(d.delta)}`, stat: d.key })),
  ];
  const at = scene.revealAt;

  return (
    <View style={styles.root}>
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
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="닫고 오늘로 돌아가기"
            onPress={close}
            style={({ pressed }) => [styles.close, pressed && styles.closePressed]}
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
            mood={scene.to}
            stageHeight={STAGE_H}
            change={scene.playChange ? { from: scene.from, at: SWAP_AT } : undefined}
            onChanged={() =>
              AccessibilityInfo.announceForAccessibility(
                `${HERO_MOOD_COPY[scene.to].name}. ${HERO_MOOD_COPY[scene.to].line}`,
              )
            }
          />
          {scene.drop && sentText ? <SentLine text={sentText} /> : null}
          {scene.fresh ? (
            <LootDrop
              drops={dropsFor(adventure.loot, adventure.currencyGained)}
              at={at + AFTER.loot}
              run={scene.run}
              floorY={STAGE_H - FLOOR_FROM_BOTTOM}
              onPick={showToast}
            />
          ) : null}
        </View>

        <MoodShift from={scene.from} to={scene.to} play={scene.playChange} swapAt={SWAP_AT} />

        <View style={styles.gains} accessibilityLabel="이번 기록으로 오른 것">
          {gains.map((g, i) => (
            <Rise key={g.key} delay={at + AFTER.gains + i * AFTER.gainStep} run={scene.run}>
              <GainChip
                size="sm"
                label={g.label}
                xp={'xp' in g ? g.xp : undefined}
                stat={'stat' in g ? g.stat : undefined}
              />
            </Rise>
          ))}
        </View>

        <Rise delay={at + AFTER.small} run={scene.run}>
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

        <Rise delay={at + AFTER.small} run={scene.run} style={styles.small}>
          <SkillBasis
            skill={skill}
            sentText={sentText}
            subtitle={adventure.subtitle}
            deltas={adventure.statDeltas}
            trackDelay={at + AFTER.track}
            run={scene.run}
          />
        </Rise>

        {isPending && adventure.privacyWarnings.length > 0 ? (
          <View style={styles.small}>
            <PrivacyNote warnings={adventure.privacyWarnings} />
          </View>
        ) : null}

        {!scene.fresh ? (
          <View style={styles.visibility}>
            <LineIcon name={adventure.visibility === 'shared' ? 'share' : 'lock'} size={16} color={fColors.muted} />
            <Text style={fType.caption}>
              {adventure.visibility === 'shared' ? '광장에 올린 기록이에요' : '나만 보는 기록이에요'}
            </Text>
          </View>
        ) : null}
      </ScrollView>

      {scene.fresh ? (
        <View style={[styles.actions, { paddingBottom: actionsBottom }]}>
          <LinearGradient
            colors={[PAPER_CLEAR, fColors.paper]}
            locations={[0, 0.28]}
            style={[StyleSheet.absoluteFill, styles.passThrough]}
          />
          <FButton
            label="나만 보기로 저장"
            icon={<LineIcon name="lock" color={fColors.card} />}
            textSize={15}
            onPress={onSave}
            disabled={busy}
            accessibilityHint="일지에 나만 보는 기록으로 남겨요"
            style={styles.action}
          />
          <FButton
            label="공유 카드 만들기"
            tone="line"
            icon={<LineIcon name="share" />}
            textSize={15}
            onPress={onShare}
            disabled={busy}
            accessibilityHint="쓴 문장은 빼고 판타지 요약만 광장에 올려요"
            style={styles.action}
          />
        </View>
      ) : null}
    </View>
  );
}

/** 아래 버튼 높이 (FButton) */
const ACTION_H = 52;
/** 윤슬 무대 높이와, 무대 아래에서 바닥(발밑 그림자)까지 — 떨어진 전리품이 놓이는 줄 */
const STAGE_H = 340;
const FLOOR_FROM_BOTTOM = 22;
const PAPER_CLEAR = `${fColors.paper}00`;

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: fColors.paper,
  },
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
  closePressed: {
    backgroundColor: fColors.track,
    transform: [{ translateY: 1 }],
  },
  stageWrap: {
    marginHorizontal: -fSpace.md,
  },
  gains: {
    marginTop: fSpace.md,
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: fSpace.xs,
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
