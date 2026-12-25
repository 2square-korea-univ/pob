import { useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { api, type AuthProvider, userMessage } from '@/api/client';
import { Text } from '@/components/common/ScaledText';
import { FButton, FCard } from '@/components/f';
import { LineIcon } from '@/components/f/LineIcon';
import { AGE_ASK, AGE_LABELS, AGE_SPOKEN } from '@/components/legal/ageLabels';
import { useRequireAge } from '@/components/legal/AgeSheet';
import { DocLink } from '@/components/legal/LegalLinks';
import { PlazaSheet } from '@/components/plaza/PlazaSheet';
import { ConfirmSheet } from '@/components/plaza/PlazaSheets';
import { KEEP_WORDS } from '@/components/reward/rewardCopy';
import { useAppState } from '@/state/AppState';
import { useFeature } from '@/state/Features';
import { useFirstReward } from '@/state/FirstReward';
import { loginMessage } from '@/state/login';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

const PROVIDER_NAMES: Record<AuthProvider, string> = {
  apple: 'Apple',
  google: 'Google',
  kakao: '카카오',
  dev: '개발용',
};

const RAISE_ASK = '한 번 바꾸면 낮은 구간으로 되돌리지 않아요.';

/** 계정 지키기 — 친구가 처음 생긴 뒤 캐릭터 화면을 열면 한 번만 (서버가 계정마다 한 번 정한다) */
export function KeepAccountCard() {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const { mode } = useAppState();
  const loginNote = useLoginNote();
  const { providers, signedIn } = useFirstReward();
  const [show, setShow] = useState(false);
  const [login, setLogin] = useState(false);
  // 이을 로그인이 없을 때 물으면 한 번뿐인 카드를 헛되이 쓴다
  const ask = mode === 'online' && !!providers?.length && !signedIn && !show;

  useFocusEffect(
    useCallback(() => {
      if (!ask) return;
      api.claimRecoveryCard().then(
        (res) => {
          if (res.show) setShow(true);
        },
        () => {}, // 다음에 이 화면을 열 때 다시 묻는다
      );
    }, [ask]),
  );

  if (!show || signedIn) return null;
  return (
    <FCard style={styles.card}>
      <View style={styles.head}>
        <Text style={[fType.subheading, styles.title]} accessibilityRole="header">
          계정 지키기
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="닫기"
          onPress={() => setShow(false)}
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}
        >
          <LineIcon name="close" size={24} />
        </Pressable>
      </View>
      <Text style={styles.note} lineBreakStrategyIOS="hangul-word">
        {loginNote}
      </Text>
      <FButton label="로그인 연결하기" onPress={() => setLogin(true)} />
      <LoginSheet visible={login} onClose={() => setLogin(false)} />
    </FCard>
  );
}

/** 캐릭터 화면 맨 아래 "계정" — 나이 구간과 로그인 연결 */
export function AccountSection() {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const { mode, profile, chooseAge, showToast } = useAppState();
  const { providers, signedIn } = useFirstReward();
  const requireAge = useRequireAge();
  const [login, setLogin] = useState(false);
  const [raising, setRaising] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(RAISE_ASK);

  const online = mode === 'online';
  const band = profile.ageBand;
  const canLink = online && !signedIn && !!providers?.length;
  const linked = (profile.linkedProviders ?? []).map((p) => PROVIDER_NAMES[p as AuthProvider] ?? p).join(', ');
  // undefined는 서버 프로필이 아직 오지 않은 것
  const showAge = band !== undefined;
  const showLogin = signedIn || canLink;
  if (!showAge && !showLogin) return null;

  const raise = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await chooseAge('adult');
      setRaising(false);
      showToast('나이 구간을 바꿨어요');
    } catch (e) {
      setMessage(userMessage(e, AGE_ASK.failed));
    } finally {
      setBusy(false);
    }
  };

  return (
    <FCard style={styles.card}>
      <Text style={fType.subheading} accessibilityRole="header">
        계정
      </Text>
      {showAge ? (
        <Row label="나이 구간" value={band ? AGE_LABELS[band] : '아직 고르지 않음'} spoken={band ? AGE_SPOKEN[band] : undefined}>
          {online && band === null ? (
            <DocLink role="button" label="나이 구간 고르기" onPress={() => void requireAge()} />
          ) : null}
          {online && band === 'teen' ? (
            <DocLink
              role="button"
              label="나이 구간 바꾸기"
              onPress={() => {
                setMessage(RAISE_ASK);
                setRaising(true);
              }}
            />
          ) : null}
        </Row>
      ) : null}
      {showLogin ? (
        <Row label="로그인" value={signedIn ? (linked ? `${linked} 연결됨` : '연결됨') : '연결 전'}>
          {canLink ? <DocLink role="button" label="로그인 연결하기" onPress={() => setLogin(true)} /> : null}
        </Row>
      ) : null}
      <ConfirmSheet
        visible={raising}
        title="만 19세 이상으로 바꿀까요?"
        message={message}
        confirmLabel="바꾸기"
        busy={busy}
        onConfirm={() => void raise()}
        onClose={() => {
          if (!busy) setRaising(false);
        }}
      />
      <LoginSheet visible={login} onClose={() => setLogin(false)} />
    </FCard>
  );
}

function Row({ label, value, spoken, children }: { label: string; value: string; spoken?: string; children?: React.ReactNode }) {
  const styles = useFStyles(makeStyles);
  return (
    <View style={styles.row}>
      <View style={styles.fact} accessible accessibilityLabel={`${label}, ${spoken ?? value}`}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.value}>{value}</Text>
      </View>
      {children}
    </View>
  );
}

/** 친구 기능이 꺼져 있으면 친구를 말하지 않는다 */
function useLoginNote(): string {
  return `로그인을 연결하면 새 기기에서도 ${useFeature('social') ? '기록과 친구를' : '기록을'} 그대로 불러와요.`;
}

function LoginSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const styles = useFStyles(makeStyles);
  const { showToast } = useAppState();
  const loginNote = useLoginNote();
  const { providers, signIn } = useFirstReward();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const close = () => {
    if (busy) return;
    setMessage(null);
    onClose();
  };
  const start = async (provider: AuthProvider) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    const result = await signIn(provider, '/character');
    // 제공자 화면으로 넘어가는 중이면 단추를 그대로 막아 둔다
    if (result === 'redirect') return;
    setBusy(false);
    if (result === 'ok') {
      onClose();
      showToast('로그인을 연결했어요');
    } else {
      setMessage(loginMessage({ kind: result }));
    }
  };

  return (
    <PlazaSheet
      visible={visible}
      title="로그인 연결하기"
      onClose={close}
      footer={
        <>
          {message ? (
            <Text style={styles.note} accessibilityLiveRegion="polite" lineBreakStrategyIOS="hangul-word">
              {message}
            </Text>
          ) : null}
          {providers?.map((p) => (
            <FButton key={p.provider} label={p.label} disabled={busy} onPress={() => void start(p.provider)} />
          ))}
          <FButton label="나중에" tone="line" disabled={busy} onPress={close} />
        </>
      }
    >
      <Text style={styles.note} lineBreakStrategyIOS="hangul-word">
        {loginNote}
      </Text>
    </PlazaSheet>
  );
}

const makeStyles = ({ fColors, fType }: FLook) =>
  StyleSheet.create({
    card: {
      gap: fSpace.sm,
    },
    head: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: fSpace.xs,
    },
    title: {
      flex: 1,
    },
    // 누르는 자리 44를 지키되 카드 안쪽 여백에 맞춰 바깥으로 민다
    close: {
      width: 44,
      height: 44,
      marginVertical: -fSpace.xs,
      marginRight: -fSpace.xs,
      borderRadius: fRadius.pill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    pressed: {
      backgroundColor: fColors.track,
    },
    note: {
      ...fType.label,
      ...KEEP_WORDS,
      color: fColors.ink2,
    },
    row: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'space-between',
      columnGap: fSpace.sm,
    },
    fact: {
      flexShrink: 1,
    },
    label: {
      ...fType.caption,
    },
    value: {
      ...fType.bodySm,
      color: fColors.ink,
    },
  });
