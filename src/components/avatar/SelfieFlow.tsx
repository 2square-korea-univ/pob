/**
 * 셀카 → 내 캐릭터 (docs/GAME_SYSTEM.md 25절). 첫 하루 맨 앞(SelfieStep)과 캐릭터 화면 "내 모습"(AvatarSheet)이 쓴다.
 *
 * 찍기 → 서버가 30초쯤 그린다(기다리지 않고 넘어가도 다 되면 바뀐다) → 여섯 모습을 보여 준다.
 * 카메라를 거절했거나 찍지 않고 닫았으면(시늉) 머리·옷 색 고르기로. 못 그렸거나 다시 찍기를 다 썼어도 고르기로.
 * 사진은 기기에서 줄여 보내고, 서버는 그린 뒤 바로 버린다.
 */
import React, { useEffect, useState } from 'react';
import { Animated, Easing, Image, Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { LineIcon } from '@/components/f/LineIcon';
import { Hero, PixelBubble } from '@/components/hero';
import { useAvatar } from '@/state/Avatar';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useAvatarHero } from '@/theme/ThemeContext';
import {
  AVATAR_SELFIE_LIMIT,
  AVATAR_SHEET_ORDER,
  DEFAULT_AVATAR_PICKS,
  HERO_MOOD_COPY,
  type AvatarFailure,
  type AvatarPicks,
  type HeroMood,
} from '../../../packages/shared/src';

import { AvatarPicker } from './AvatarPicker';
import { takeSelfie } from './takeSelfie';

/** 그리는 데 드는 대강의 시간 — 칸이 이만큼에 걸쳐 찬다 (다 되기 전에는 마지막 칸을 남긴다) */
const MAKING_MS = 35_000;
const CELLS = 12;
/** 다 그린 뒤 모습을 바꿔 보이는 간격 */
const REVEAL_STEP_MS = 1400;
const HERO = 160;
const THUMB = 48;

type PickWhy = 'skip' | 'offline' | AvatarFailure;

type Phase =
  | { name: 'intro' }
  | { name: 'camera' }
  /** sent: 서버가 받았다 (그 뒤의 실패만 이번 것) */
  | { name: 'making'; photo: string | null; since: number; prevKey: string | null; sent: boolean }
  | { name: 'reveal' }
  | { name: 'picker'; why: PickWhy };

const SAY: Record<'intro' | 'making' | 'reveal', string> & Record<PickWhy, string> = {
  intro: '셀카 한 장 찍을래? 너 닮게 그려 줄게',
  making: '그리는 중이야',
  reveal: '짠, 너야!',
  skip: '그럼 머리랑 옷 색만 골라 줘',
  offline: '지금은 못 그려. 윤슬로 먼저 가자',
  failed: '이번엔 잘 안 그려졌어. 색만 골라 줄래?',
  limit: '다시 찍기는 다 썼어. 색만 골라 줘',
  closed: '지금은 셀카로 못 그려. 색만 골라 줘',
};

export function SelfieFlow({
  onDone,
  again = false,
}: {
  /** 다음으로 (첫 하루) / 닫기 (캐릭터 화면) */
  onDone: () => void;
  /** 캐릭터 화면에서 다시 여는 것 — "윤슬로 돌아가기"가 보인다 */
  again?: boolean;
}) {
  const styles = useFStyles(makeStyles);
  const avatar = useAvatar();
  const hero = useAvatarHero();
  const { view, online } = avatar;
  const [phase, setPhase] = useState<Phase>(() =>
    view.job?.state === 'making'
      ? { name: 'making', photo: null, since: Date.now(), prevKey: view.current?.key ?? null, sent: true }
      : { name: 'intro' },
  );
  const [picks, setPicks] = useState<AvatarPicks>(view.current?.picks ?? DEFAULT_AVATAR_PICKS);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const canSelfie = online && (!avatar.loaded || (view.selfieOpen && view.selfiesLeft > 0));

  // 그리는 동안: 새 그림을 다 받으면 보여 주고, 서버가 못 그렸다고 하면 고르기로 (받은 값에 맞춰 단계를 바로 바꾼다)
  if (phase.name === 'making' && phase.sent) {
    const current = view.current;
    if (view.job?.state === 'failed') {
      setPhase({ name: 'picker', why: view.job.reason });
    } else if (view.job === null && current && current.key !== phase.prevKey && hero?.key === current.key) {
      setPhase({ name: 'reveal' });
    }
  }

  const shoot = async () => {
    setNote(null);
    setPhase({ name: 'camera' });
    const selfie = await takeSelfie();
    if (!selfie) {
      setPhase({ name: 'picker', why: 'skip' });
      return;
    }
    const prevKey = view.current?.key ?? null;
    setPhase({ name: 'making', photo: selfie.uri, since: Date.now(), prevKey, sent: false });
    const sent = await avatar.sendSelfie(selfie.base64);
    if (sent === 'making') {
      setPhase((p) => (p.name === 'making' ? { ...p, sent: true } : p));
    } else {
      setPhase({ name: 'picker', why: sent });
    }
  };

  const savePicks = async () => {
    setBusy(true);
    const ok = await avatar.pick(picks);
    setBusy(false);
    if (ok) onDone();
    else setNote('지금은 못 바꿨어. 조금 뒤에 다시 해 줘');
  };

  const backToYunseul = async () => {
    setBusy(true);
    const ok = await avatar.reset();
    setBusy(false);
    if (ok) onDone();
    else setNote('지금은 못 바꿨어. 조금 뒤에 다시 해 줘');
  };

  const left = view.selfiesLeft;
  const retakeLabel = `다시 찍기 (${left}번 남음)`;

  let body: React.ReactNode;
  switch (phase.name) {
    case 'intro':
    case 'camera':
      body = online ? (
        <>
          <Bubble text={SAY.intro} />
          <Hero mood="lively" size={HERO} stageHeight={HERO + 24} interactive={false} />
          {canSelfie ? (
            <Shutter
              onPress={() => void shoot()}
              disabled={phase.name === 'camera'}
              label={left < AVATAR_SELFIE_LIMIT ? `찍기 (${left}번 남음)` : '찍기'}
            />
          ) : null}
          <View style={styles.actions}>
            <FButton
              label={canSelfie ? '사진 없이 고르기' : '머리·옷 색 고르기'}
              tone={canSelfie ? 'line' : 'ink'}
              size="sm"
              onPress={() => setPhase({ name: 'picker', why: canSelfie ? 'skip' : view.selfiesLeft > 0 ? 'closed' : 'limit' })}
              disabled={phase.name === 'camera'}
            />
            {again && view.current ? (
              <FButton label="윤슬로 돌아가기" tone="line" size="sm" onPress={() => void backToYunseul()} disabled={busy} />
            ) : null}
            {again ? null : (
              <FButton label="윤슬 그대로" tone="line" size="sm" onPress={onDone} disabled={phase.name === 'camera'} />
            )}
          </View>
        </>
      ) : (
        <>
          <Bubble text={SAY.offline} />
          <Hero mood="lively" size={HERO} stageHeight={HERO + 24} interactive={false} />
          <View style={styles.actions}>
            <FButton label={again ? '닫기' : '다음'} onPress={onDone} />
          </View>
        </>
      );
      break;
    case 'making':
      body = (
        <>
          <Making photo={phase.photo} since={phase.since} />
          <View style={styles.actions}>
            <FButton label={again ? '닫기' : '먼저 다음으로'} tone="line" onPress={onDone} />
            <Text style={styles.caption}>다 그리면 알아서 바뀌어</Text>
          </View>
        </>
      );
      break;
    case 'reveal':
      body = (
        <>
          <Reveal />
          <View style={styles.actions}>
            <FButton label="좋아" onPress={onDone} />
            {left > 0 && view.selfieOpen ? (
              <FButton label={retakeLabel} tone="line" size="sm" onPress={() => void shoot()} />
            ) : null}
            <FButton label="색만 고르기" tone="line" size="sm" onPress={() => setPhase({ name: 'picker', why: 'skip' })} />
          </View>
        </>
      );
      break;
    case 'picker':
      body = (
        <>
          <Bubble text={SAY[phase.why]} />
          <AvatarPicker picks={picks} onChange={setPicks} size={HERO} />
          <View style={styles.actions}>
            <FButton label="이걸로" onPress={() => void savePicks()} disabled={busy || !online} />
            {again ? (
              <FButton label="닫기" tone="line" size="sm" onPress={onDone} disabled={busy} />
            ) : (
              <FButton label="윤슬 그대로" tone="line" size="sm" onPress={onDone} disabled={busy} />
            )}
          </View>
        </>
      );
      break;
  }

  return (
    <ScrollView contentContainerStyle={styles.root} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
      {body}
      {note ? (
        <Text style={styles.note} accessibilityLiveRegion="polite">
          {note}
        </Text>
      ) : null}
    </ScrollView>
  );
}

function Bubble({ text }: { text: string }) {
  return <PixelBubble popKey={text}>{text}</PixelBubble>;
}

/** 큰 셔터 — 동그라미 안 동그라미 */
function Shutter({ onPress, disabled, label }: { onPress: () => void; disabled?: boolean; label: string }) {
  const styles = useFStyles(makeStyles);
  return (
    <View style={styles.shutterWrap}>
      <Press onPress={onPress} disabled={disabled} label="셀카 찍기" style={styles.press}>
        <View style={[styles.shutter, disabled && styles.dim]}>
          <View style={styles.shutterCore} />
        </View>
      </Press>
      <Text style={styles.shutterLabel}>{label}</Text>
    </View>
  );
}

/** 누르면 살짝 작아지는 단추 */
function Press({
  onPress,
  disabled,
  label,
  selected,
  style,
  children,
}: {
  onPress: () => void;
  disabled?: boolean;
  label: string;
  selected?: boolean;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const styles = useFStyles(makeStyles);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, selected }}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [style, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

/** 그리는 중 — 흐린 셀카가 숨 쉬고, 칸이 시간에 따라 찬다 */
function Making({ photo, since }: { photo: string | null; since: number }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const reduced = useReducedMotion();
  const [pulse] = useState(() => new Animated.Value(1));
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (reduced) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.55, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, reduced]);

  const filled = Math.min(CELLS - 1, Math.floor(((now - since) / MAKING_MS) * CELLS));
  return (
    <View style={styles.making} accessible accessibilityLabel="캐릭터를 그리는 중">
      <Bubble text={SAY.making} />
      <Animated.View style={[styles.photoFrame, { opacity: pulse }]}>
        {photo ? (
          <Image source={{ uri: photo }} style={styles.photo} blurRadius={14} accessibilityIgnoresInvertColors />
        ) : (
          <LineIcon name="spark" size={40} color={fColors.ink2} />
        )}
      </Animated.View>
      <View style={styles.cells}>
        {Array.from({ length: CELLS }, (_, i) => (
          <View key={i} style={[styles.cell, i <= filled && styles.cellOn]} />
        ))}
      </View>
    </View>
  );
}

/** 다 그렸다 — 큰 그림이 여섯 모습을 돌고, 아래 줄에 여섯 모습 */
function Reveal() {
  const styles = useFStyles(makeStyles);
  const hero = useAvatarHero();
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  useEffect(() => {
    if (reduced) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % AVATAR_SHEET_ORDER.length), REVEAL_STEP_MS);
    return () => clearInterval(timer);
  }, [reduced]);
  const mood: HeroMood = AVATAR_SHEET_ORDER[index]!;
  return (
    <View style={styles.reveal}>
      <Bubble text={SAY.reveal} />
      <Hero mood={mood} size={HERO} stageHeight={HERO + 24} interactive={false} />
      {hero ? (
        <View style={styles.thumbs}>
          {AVATAR_SHEET_ORDER.map((m, i) => (
            <Press
              key={m}
              onPress={() => setIndex(i)}
              label={HERO_MOOD_COPY[m].name}
              selected={i === index}
              style={[styles.thumb, i === index && styles.thumbOn]}
            >
              <Image source={hero.images[m]} style={styles.thumbImage} resizeMode="contain" fadeDuration={0} />
            </Press>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) =>
  StyleSheet.create({
    root: {
      flexGrow: 1,
      alignItems: 'center',
      justifyContent: 'center',
      gap: fSpace.md,
      paddingHorizontal: fSpace.md,
      paddingVertical: fSpace.lg,
    },
    actions: {
      alignSelf: 'stretch',
      alignItems: 'center',
      gap: fSpace.xs,
    },
    caption: {
      ...fType.caption,
      textAlign: 'center',
    },
    note: {
      ...fType.label,
      color: fColors.ink2,
      textAlign: 'center',
    },
    pressed: {
      transform: [{ scale: 0.94 }],
    },
    shutterWrap: {
      alignItems: 'center',
      gap: fSpace['2xs'],
    },
    press: {
      borderRadius: fRadius.pill,
    },
    shutter: {
      width: 76,
      height: 76,
      borderRadius: fRadius.pill,
      borderWidth: 4,
      borderColor: fColors.ink,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: fColors.card,
    },
    shutterCore: {
      width: 56,
      height: 56,
      borderRadius: fRadius.pill,
      backgroundColor: fColors.accent,
    },
    shutterLabel: {
      ...fType.labelBold,
    },
    dim: {
      opacity: 0.5,
    },
    making: {
      alignItems: 'center',
      gap: fSpace.md,
    },
    photoFrame: {
      width: HERO,
      height: HERO,
      borderRadius: fRadius.card,
      borderWidth: 2,
      borderColor: fColors.ink,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: fColors.track,
    },
    photo: {
      width: HERO,
      height: HERO,
    },
    cells: {
      flexDirection: 'row',
      gap: 4,
    },
    cell: {
      width: 14,
      height: 14,
      borderWidth: 2,
      borderColor: fColors.ink,
      backgroundColor: fColors.card,
    },
    cellOn: {
      backgroundColor: fColors.accent,
    },
    reveal: {
      alignItems: 'center',
      gap: fSpace.sm,
    },
    thumbs: {
      flexDirection: 'row',
      gap: 6,
    },
    thumb: {
      width: THUMB + 6,
      height: THUMB + 6,
      borderRadius: fRadius.chip,
      borderWidth: 2,
      borderColor: 'transparent',
      alignItems: 'center',
      justifyContent: 'center',
    },
    thumbOn: {
      borderColor: fColors.ink,
    },
    thumbImage: {
      width: THUMB,
      height: THUMB,
    },
  });
