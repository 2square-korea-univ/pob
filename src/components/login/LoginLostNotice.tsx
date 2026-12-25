import React, { useState } from 'react';
import { StyleSheet } from 'react-native';

import { api } from '@/api/client';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { PlazaSheet } from '@/components/plaza/PlazaSheet';
import { KEEP_WORDS } from '@/components/reward/rewardCopy';
import { useAppState } from '@/state/AppState';
import { useFirstReward } from '@/state/FirstReward';
import { loginMessage } from '@/state/login';
import { useFStyles, type FLook } from '@/theme/surface';

/**
 * 하나뿐이던 로그인을 카카오 쪽에서 끊었을 때(profile.loginLost) 앱을 켜면 뜨는 안내 — 다시 연결하거나 닫는다.
 * 닫으면 서버에도 적어 다시 띄우지 않는다. 그 뒤에는 캐릭터 화면 맨 아래 계정 자리에서 언제든 잇는다.
 */
export function LoginLostNotice() {
  const styles = useFStyles(makeStyles);
  const { profile, mode, showToast } = useAppState();
  const { providers, signedIn, signIn } = useFirstReward();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  /** 닫은 계정 — 서버에 닿지 못했어도 이번 실행에서는 다시 띄우지 않는다 */
  const [closed, setClosed] = useState<string | null>(null);
  const lost = providers?.find((p) => p.provider === profile.loginLost);

  const relink = async () => {
    if (!lost || busy) return;
    setBusy(true);
    setMessage(null);
    const result = await signIn(lost.provider, '/');
    // 제공자 화면으로 넘어가는 중이면 단추를 그대로 막아 둔다
    if (result === 'redirect') return;
    setBusy(false);
    if (result === 'ok') showToast('로그인을 연결했어요');
    else setMessage(loginMessage({ kind: result }));
  };

  const close = () => {
    setClosed(profile.id);
    void api.seeLoginLost().catch(() => {});
  };

  return (
    <PlazaSheet
      visible={mode === 'online' && !!lost && !signedIn && closed !== profile.id}
      title="카카오 연결이 끊겼어요"
      onClose={close}
      footer={
        <>
          {message ? (
            <Text style={styles.note} accessibilityLiveRegion="polite" lineBreakStrategyIOS="hangul-word">
              {message}
            </Text>
          ) : null}
          <FButton label={busy ? '잠시만요' : '다시 연결'} disabled={busy} onPress={() => void relink()} />
          <FButton label="나중에" tone="line" disabled={busy} onPress={close} />
        </>
      }
    >
      <Text style={styles.note} lineBreakStrategyIOS="hangul-word">
        {'기록은 그대로예요.\n다시 연결하면 새 기기에서도 불러와요.'}
      </Text>
    </PlazaSheet>
  );
}

const makeStyles = ({ fColors, fType }: FLook) =>
  StyleSheet.create({
    note: {
      ...fType.label,
      ...KEEP_WORDS,
      color: fColors.ink2,
    },
  });
