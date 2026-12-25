import React, { useState } from 'react';
import { Platform, StyleSheet, View, type TextStyle } from 'react-native';

import type { IdentityAdapter } from '@/api/identity';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { beginLogin, loginMessage } from '@/state/login';
import { fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

/** 한글을 낱말 가운데서 끊지 않는다 — 웹은 keep-all, iOS는 Text의 hangul-word */
const KEEP_WORDS = Platform.OS === 'web' ? ({ wordBreak: 'keep-all' } as TextStyle) : null;

/**
 * 다른 기기 기록 불러오기 — 이어 둔 로그인(버프권을 받을 때 이은 것)으로 그 계정에 들어간다 (POST /auth/signin).
 * 첫 실행 나이 확인(AgeGate)과 캐릭터 화면 맨 아래(/continue)가 띄운다. 웹은 제공자 화면으로 넘어갔다가 돌아오고
 * (돌아온 뒤는 앱 맨 바깥이 마저 한다), 네이티브(시스템 브라우저)와 개발용 로그인은 여기서 들어가 onSignedIn을 부른다.
 *
 * replacing: 이미 이 기기에 계정이 있다 — 그 기록과 바꾼다는 한 줄을 더한다 (지금 세션은 지우지 않고 남긴다, session.ts adopt).
 */
export function ContinueView({
  adapters,
  replacing,
  notice,
  closeLabel,
  onClose,
  onSignedIn,
}: {
  adapters: IdentityAdapter[] | null;
  replacing: boolean;
  /** 돌아온 로그인이 남긴 한 줄 (이어 둔 기록이 없음 등) */
  notice?: string | null;
  closeLabel: string;
  onClose: () => void;
  onSignedIn: () => void;
}) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(notice ?? null);

  const start = async (adapter: IdentityAdapter) => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    const result = await beginLogin(adapter, 'signin', '/');
    // 제공자 화면으로 넘어가는 중이면 단추를 그대로 막아 둔다
    if (result.kind === 'redirect') return;
    setBusy(false);
    if (result.kind === 'signedIn') onSignedIn();
    else setMessage(loginMessage(result));
  };

  return (
    <>
      <Text style={[fType.moodLine, styles.center]} accessibilityRole="header">
        다른 기기 기록 불러오기
      </Text>
      <Text style={[styles.body, styles.center]} lineBreakStrategyIOS="hangul-word">
        {replacing ? '이어 둔 로그인으로 그 기록을 불러와요.\n지금 이 기기의 기록과 바꿔요.' : '이어 둔 로그인으로 그 기록을 불러와요.'}
      </Text>
      <View style={styles.actions}>
        {adapters?.map((a) => (
          <FButton key={a.provider} label={a.label} disabled={busy} onPress={() => void start(a)} />
        ))}
        {adapters && adapters.length === 0 ? <Text style={[styles.small, styles.center]}>로그인이 열리면 불러와요.</Text> : null}
        <FButton label={closeLabel} tone="line" disabled={busy} onPress={onClose} />
      </View>
      {message ? (
        <Text style={[styles.body, styles.center]} accessibilityLiveRegion="polite" lineBreakStrategyIOS="hangul-word">
          {message}
        </Text>
      ) : null}
    </>
  );
}

const makeStyles = ({ fColors, fType }: FLook) =>
  StyleSheet.create({
    center: {
      textAlign: 'center',
      ...KEEP_WORDS,
    },
    body: {
      ...fType.body,
      color: fColors.ink2,
    },
    actions: {
      alignSelf: 'stretch',
      gap: fSpace.xs,
      marginTop: fSpace.md,
    },
    small: {
      ...fType.caption,
    },
  });
