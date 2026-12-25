import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardRoom } from '@/components/common/KeyboardRoom';
import { Page } from '@/components/common/Page';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { Hero } from '@/components/hero';
import { AgeSheet, useRequireAge } from '@/components/legal/AgeSheet';
import { type Drop, dropsLandMs, LootDrop } from '@/components/result/LootDrop';
import type { FirstLevelRewardProps } from '@/components/tutorial/slots/types';
import { useAppState } from '@/state/AppState';
import { useFirstReward } from '@/state/FirstReward';
import { useFeature } from '@/state/Features';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { OutfitScope, useAppTheme } from '@/theme/ThemeContext';
import { type PouchItem, POUCH_ITEMS } from '../../../packages/shared/src';

import { BoostTicket } from './BoostTicket';
import { InviteCard } from './InviteCard';
import { KeepsakeIcon } from './KeepsakeIcon';
import { KEEP_WORDS, REWARD_SAY } from './rewardCopy';

/**
 * 첫 레벨업 선물 (GAME_SYSTEM 24절) — 첫 하루 흐름의 보상 자리(slots/reward.tsx)와 오늘 탭 선물 상자가 띄운다.
 *
 * 1. 줍기: 윤슬 발밑에 아공간 주머니·겨울 코트·버프권이 떨어진다. 코트를 주우면 윤슬이 그 자리에서 갈아입는다.
 * 2. 버프권: 로그인 전이면 자물쇠 + "로그인하면 받기" — 로그인하면 바로 7일이 시작된다. "나중에"면 주머니에서 기다린다.
 * 3. 친구 초대: 로그인한 사람만 (코드·링크). 파티는 아직 없어 보이지 않는다.
 *
 * 선물은 화면이 뜨자마자 서버가 준다 — 줍지 않고 넘어가도 잃지 않는다 (주머니에 들어가고 코트는 입는다).
 */
export function FirstLevelReward({ level, onDone }: FirstLevelRewardProps) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { heroMood } = useAppState();
  const { text } = useAppTheme();
  const gift = useFirstReward();
  const social = useFeature('social');
  const requireAge = useRequireAge();
  const { open } = gift;

  // 열기 (이미 열었으면 바로). null = 여는 중, false = 서버에 닿지 못함 (오늘 탭 선물 상자에서 다시)
  const [opened, setOpened] = useState<boolean | null>(gift.reward.openedAt ? true : null);
  useEffect(() => {
    if (opened !== null) return;
    let alive = true;
    void open().then((ok) => alive && setOpened(ok));
    return () => {
      alive = false;
    };
  }, [opened, open]);

  type Step = 'pick' | 'boost' | 'invite';
  const [step, setStep] = useState<Step>('pick');
  const [picked, setPicked] = useState<PouchItem[]>([]);
  const [say, setSay] = useState<{ text: string; key: number }>({ text: REWARD_SAY.open(level), key: 1 });
  const speak = useCallback((line: string) => setSay((s) => ({ text: line, key: s.key + 1 })), []);
  // 코트는 줍는 순간 입는다 (그 전에는 옛 옷). 이미 열었던 선물을 다시 보면 처음부터 코트 차림
  const coatOn = gift.coatOn && (picked.includes('coat') || step !== 'pick');

  const drops = useMemo<Drop[]>(
    () => POUCH_ITEMS.map((item) => ({ key: item, kind: 'keepsake', keepsake: item, name: text.keepsakes[item].name })),
    [text],
  );
  const landed = dropsLandMs(drops.length) + DROP_AT;
  const [ready, setReady] = useState(reduced);
  useEffect(() => {
    if (!opened || ready) return;
    const t = setTimeout(() => setReady(true), landed);
    return () => clearTimeout(t);
  }, [opened, ready, landed]);

  const onPick = (line: string, drop: Drop) => {
    AccessibilityInfo.announceForAccessibility(line);
    if (!drop.keepsake) return;
    const item = drop.keepsake;
    setPicked((p) => (p.includes(item) ? p : [...p, item]));
    if (item === 'coat') speak(REWARD_SAY.coat);
  };

  const toBoost = () => {
    setStep('boost');
    speak(gift.reward.boost?.state === 'held' ? REWARD_SAY.held : REWARD_SAY.boost);
  };
  const toInvite = () => {
    setStep('invite');
    speak(REWARD_SAY.invite);
  };
  const onSignedIn = useCallback(() => speak(REWARD_SAY.boost), [speak]);

  const next = async () => {
    if (step === 'pick') return toBoost();
    // 나이 시트를 닫으면 초대는 건너뛴다
    if (step === 'boost' && gift.signedIn && social && (await requireAge())) return toInvite();
    onDone();
  };
  const later = step === 'boost' && !gift.signedIn;
  // 친구 초대의 입력 칸은 무대 아래라 키보드가 올라오면 맨 아래로
  const scroll = useRef<ScrollView>(null);

  return (
    <Page>
      <KeyboardRoom style={styles.room} onOpen={() => scroll.current?.scrollToEnd({ animated: !reduced })}>
        <ScrollView
          ref={scroll}
          contentContainerStyle={[styles.content, { paddingTop: insets.top + fSpace.sm, paddingBottom: ACTION_H + fSpace.lg + insets.bottom }]}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={[fType.moodLine, styles.center]} accessibilityRole="header">
            첫 레벨업 선물
          </Text>

          <OutfitScope outfit={coatOn ? 'coat' : null}>
            <View style={styles.stage}>
              <Hero mood={heroMood.mood} stageHeight={STAGE_H} say={opened === false ? { text: REWARD_SAY.later, key: 9 } : step === 'invite' && !social ? null : say} />
              {opened && step === 'pick' ? (
                <LootDrop
                  drops={drops}
                  at={DROP_AT}
                  run={!reduced}
                  floorY={STAGE_H - FLOOR_FROM_BOTTOM}
                  onPick={onPick}
                  hint="눌러서 주머니에 넣어요"
                />
              ) : null}
            </View>
          </OutfitScope>

          {opened && step === 'pick' ? <PouchRow picked={picked} show={ready} /> : null}
          {opened && step === 'boost' ? (
            <Animated.View entering={reduced ? undefined : FadeIn.duration(240)}>
              <BoostTicket onSignedIn={onSignedIn} />
            </Animated.View>
          ) : null}
          {opened && step === 'invite' && social ? (
            <Animated.View entering={reduced ? undefined : FadeIn.duration(240)}>
              <InviteCard />
            </Animated.View>
          ) : null}
        </ScrollView>
      </KeyboardRoom>

      <View style={[styles.dock, { paddingBottom: Math.max(insets.bottom, fSpace.md) }]}>
        <FButton
          label={later && opened ? '나중에' : '다음'}
          tone={later && opened ? 'line' : 'ink'}
          onPress={opened === false ? onDone : () => void next()}
          disabled={opened === null}
        />
      </View>
      {/* 오늘 탭 선물 상자로 열면 이 화면이 Modal 안이다 (src/state/ageAsk.ts) */}
      <AgeSheet />
    </Page>
  );
}

/** 주머니 한 줄 — 주운 것이 칸에 들어온다 (안 주운 칸은 흐린 자리) */
function PouchRow({ picked, show }: { picked: readonly PouchItem[]; show: boolean }) {
  const styles = useFStyles(makeStyles);
  const { text } = useAppTheme();
  if (!show && picked.length === 0) return <View style={styles.pouchSpace} />;
  return (
    <View style={styles.pouch} accessibilityLabel={`${text.keepsakes.pouch.name}: ${picked.map((p) => text.keepsakes[p].name).join(', ') || '빈 칸'}`}>
      {POUCH_ITEMS.map((item) => {
        const has = picked.includes(item);
        return (
          <View key={item} style={styles.cell}>
            <View style={[styles.cellIcon, !has && styles.cellEmpty]}>
              <KeepsakeIcon item={item} size={64} />
            </View>
            <Text style={[styles.cellName, !has && styles.cellNameEmpty]} numberOfLines={2}>
              {text.keepsakes[item].name}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

/** 윤슬 무대 높이와 무대 아래에서 바닥까지 (기록 결과와 같다) */
const STAGE_H = 340;
const FLOOR_FROM_BOTTOM = 22;
/** 떨어지기 시작하는 때 — 말풍선이 먼저 뜬다 */
const DROP_AT = 700;
const ACTION_H = 52;

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  room: {
    flex: 1,
  },
  content: {
    paddingHorizontal: fSpace.md,
    gap: fSpace.sm,
  },
  center: {
    textAlign: 'center',
  },
  stage: {
    alignItems: 'center',
  },
  pouchSpace: {
    height: 120,
  },
  pouch: {
    flexDirection: 'row',
    gap: fSpace.xs,
  },
  cell: {
    flex: 1,
    alignItems: 'center',
    gap: fSpace['2xs'],
    paddingVertical: fSpace.sm,
    paddingHorizontal: fSpace['2xs'],
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  cellIcon: {
    width: 64,
    height: 64,
  },
  cellEmpty: {
    opacity: 0.18,
  },
  cellName: {
    ...fType.label,
    ...KEEP_WORDS,
    textAlign: 'center',
    color: fColors.ink,
  },
  cellNameEmpty: {
    color: fColors.muted,
  },
  dock: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: fSpace.md,
  },
});
