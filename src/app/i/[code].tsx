import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, userMessage } from '@/api/client';
import { Page } from '@/components/common/Page';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { Hero } from '@/components/hero';
import { useRequireAge } from '@/components/legal/AgeSheet';
import { useAppState } from '@/state/AppState';
import { useFeature, useFeaturesStatus } from '@/state/Features';
import { fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { josa } from '../../../packages/shared/src';

type View_ =
  | { state: 'loading' }
  /** 나이 구간을 고르지 않고 닫았다 */
  | { state: 'age' }
  | { state: 'ready'; inviterName: string; already: boolean }
  | { state: 'done'; inviterName: string }
  | { state: 'error'; message: string };

/**
 * 친구 초대 링크 (/i/ABC234) — 초대한 사람 이름을 보이고, "친구 맺기"를 누르면 서로 친구가 된다.
 * 로그인하지 않아도 받는다. 친구가 되어도 보상은 그대로다. 친구 기능이 닫혀 있으면 한 줄로 알린다.
 */
export default function InviteScreen() {
  const social = useFeature('social');
  const status = useFeaturesStatus();
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { code: raw } = useLocalSearchParams<{ code: string }>();
  const code = String(raw ?? '').toUpperCase();
  const { mode, heroMood } = useAppState();
  const requireAge = useRequireAge();
  const [loaded, setView] = useState<View_>({ state: 'loading' });
  const view: View_ =
    status === 'known' && !social
      ? { state: 'error', message: '지금은 초대를 열 수 없어요' }
      : status === 'unreachable' || (mode === 'offline' && loaded.state === 'loading')
        ? { state: 'error', message: '서버에 닿지 못했어요.\n잠시 뒤에 다시 열어 주세요' }
        : loaded;
  const [busy, setBusy] = useState(false);
  /** 닫은 나이 시트를 다시 연다 */
  const [asks, setAsks] = useState(0);

  useEffect(() => {
    if (mode !== 'online' || !social) return;
    let alive = true;
    void (async () => {
      if (!(await requireAge())) {
        if (alive) setView({ state: 'age' });
        return;
      }
      if (!alive) return;
      api.previewInvite(code).then(
        (res) => alive && setView({ state: 'ready', inviterName: res.inviterName, already: res.already }),
        (error) => alive && setView({ state: 'error', message: userMessage(error, '초대를 열지 못했어요') }),
      );
    })();
    return () => {
      alive = false;
    };
  }, [code, mode, social, requireAge, asks]);

  const accept = async () => {
    setBusy(true);
    try {
      const res = await api.acceptInvite(code);
      setView({ state: 'done', inviterName: res.inviterName });
    } catch (error) {
      setView({ state: 'error', message: userMessage(error, '친구를 맺지 못했어요') });
    } finally {
      setBusy(false);
    }
  };

  const home = () => router.replace('/');

  const line =
    view.state === 'ready'
      ? view.already
        ? `${josa(view.inviterName, '과', '와')} 이미 친구예요`
        : `${view.inviterName}의 초대`
      : view.state === 'done'
        ? `${josa(view.inviterName, '과', '와')} 친구가 됐어요`
        : view.state === 'error'
          ? view.message
          : view.state === 'age'
            ? '나이 구간을 고르면 초대가 열려요'
            : '초대를 여는 중';
  const inviting = view.state === 'ready' && !view.already;

  return (
    <Page>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + fSpace.xl, paddingBottom: Math.max(fSpace.xl, insets.bottom + fSpace.lg) },
        ]}
      >
        <Hero mood={heroMood.mood} stageHeight={300} say={view.state === 'done' ? { text: '반가워!', key: 1 } : null} />
        <Text style={[fType.moodLine, styles.center]} accessibilityRole="header" accessibilityLiveRegion="polite">
          {line}
        </Text>
        <View style={styles.actions}>
          {inviting ? <FButton label="친구 맺기" disabled={busy} onPress={() => void accept()} /> : null}
          {view.state === 'age' ? <FButton label="나이 구간 고르기" onPress={() => setAsks((n) => n + 1)} /> : null}
          <FButton label="오늘 탭으로" tone={inviting || view.state === 'age' ? 'line' : 'ink'} onPress={home} />
        </View>
      </ScrollView>
    </Page>
  );
}

const makeStyles = (_: FLook) => StyleSheet.create({
  content: {
    flexGrow: 1,
    paddingHorizontal: fSpace.md,
    gap: fSpace.md,
  },
  center: {
    textAlign: 'center',
  },
  actions: {
    gap: fSpace.xs,
  },
});
