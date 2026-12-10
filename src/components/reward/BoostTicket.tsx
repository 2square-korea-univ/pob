import { usePathname } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { Text } from '@/components/common/ScaledText';
import { FButton, GainChip } from '@/components/f';
import { LineIcon } from '@/components/f/LineIcon';
import { type SignInResult, useFirstReward } from '@/state/FirstReward';
import { useAppState } from '@/state/AppState';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useTheme } from '@/theme/ThemeContext';

import { KeepsakeIcon } from './KeepsakeIcon';
import { BOOST_CHIP } from './rewardCopy';

/**
 * 일주일 경험치 버프권 한 장 — 로그인 전이면 자물쇠와 "로그인하면 받기", 그 아래 켜진 로그인 단추.
 * 로그인하면 자물쇠가 톡 떨어지고 "경험치 ×1.5 · N일 남음"이 된다 (GAME_SYSTEM 24절).
 */
export function BoostTicket({ onSignedIn }: { onSignedIn?: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const { text } = useTheme();
  const { showToast } = useAppState();
  const gift = useFirstReward();
  const reduced = useReducedMotion();
  const [busy, setBusy] = useState(false);
  const boost = gift.reward.boost;
  const held = boost?.state === 'held';
  const name = text.keepsakes.boost.name;

  // 받는 순간 표가 한 번 통통 — 보관에서 받음으로 바뀐 것은 그리는 중에 알아채고, 움직임은 효과에서
  const pop = useSharedValue(1);
  const [wasHeld, setWasHeld] = useState(held);
  const [claimed, setClaimed] = useState(0);
  if (held !== wasHeld) {
    setWasHeld(held);
    if (wasHeld) setClaimed((n) => n + 1);
  }
  const onSignedInRef = useRef(onSignedIn);
  useEffect(() => {
    onSignedInRef.current = onSignedIn;
  }, [onSignedIn]);
  useEffect(() => {
    if (claimed === 0) return;
    if (!reduced) {
      pop.set(
        withSequence(
          withTiming(1.18, { duration: 160, easing: Easing.out(Easing.quad) }),
          withTiming(1, { duration: 220, easing: Easing.in(Easing.quad) }),
        ),
      );
    }
    onSignedInRef.current?.();
  }, [claimed, reduced, pop]);
  const iconStyle = useAnimatedStyle(() => ({ transform: [{ scale: pop.get() }] }));

  // 웹 제공자 화면에서 돌아오면 여기로 — 첫 하루 흐름은 다 끝난 뒤라 오늘 탭으로
  const pathname = usePathname();
  const returnTo = pathname === '/first-day' ? '/' : pathname;
  const signIn = async (provider: Parameters<typeof gift.signIn>[0]) => {
    if (busy) return;
    setBusy(true);
    const result: SignInResult = await gift.signIn(provider, returnTo);
    // 제공자 화면으로 넘어가는 중이면 단추를 그대로 막아 둔다
    if (result === 'redirect') return;
    setBusy(false);
    if (result === 'taken') showToast('이미 다른 기록에 이어진 계정이에요');
    else if (result === 'error') showToast('로그인하지 못했어요. 다시 해 주세요');
  };

  const state = held ? '로그인하면 받기' : gift.boostOn ? `${gift.boostDaysLeft}일 남음` : '다 쓴 버프';

  return (
    <View style={styles.card} accessibilityLiveRegion="polite">
      <View style={styles.row} accessible accessibilityLabel={`${name}, ${held ? '로그인하면 받기' : gift.boostOn ? `${BOOST_CHIP}, ${state}` : state}`}>
        <Animated.View style={[styles.icon, iconStyle]}>
          <KeepsakeIcon item="boost" size={64} />
          {held ? (
            <View style={styles.lock}>
              <LineIcon name="lock" size={14} color={fColors.onSolid} />
            </View>
          ) : null}
        </Animated.View>
        <View style={styles.body}>
          <Text style={fType.section} numberOfLines={1}>
            {name}
          </Text>
          {held ? (
            <Text style={styles.held}>로그인하면 받기</Text>
          ) : gift.boostOn ? (
            <View style={styles.on}>
              <GainChip label={BOOST_CHIP} xp size="sm" />
              <Text style={fType.caption}>{state}</Text>
            </View>
          ) : (
            <Text style={fType.caption}>{state}</Text>
          )}
        </View>
      </View>
      {held && gift.providers ? (
        gift.providers.length > 0 ? (
          <View style={styles.buttons}>
            {gift.providers.map((p) => (
              <FButton key={p.provider} label={p.label} disabled={busy} onPress={() => void signIn(p.provider)} />
            ))}
          </View>
        ) : (
          <Text style={styles.wait}>로그인이 열리면 받아요</Text>
        )
      ) : null}
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  card: {
    gap: fSpace.sm,
    padding: fSpace.md,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.sm,
  },
  icon: {
    width: 64,
    height: 64,
  },
  lock: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: fColors.solid,
  },
  body: {
    flex: 1,
    gap: fSpace['2xs'],
  },
  held: {
    ...fType.label,
    color: fColors.ink2,
  },
  on: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  buttons: {
    gap: fSpace.xs,
  },
  wait: {
    ...fType.caption,
  },
});
