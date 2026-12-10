import { useRouter } from 'expo-router';
import React from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Page } from '@/components/common/Page';
import { ContinueView } from '@/components/login/ContinueView';
import { useFirstReward } from '@/state/FirstReward';
import { notifyAccountSwitched } from '@/state/login';
import { SPLASH_HERO_PT } from '@/theme/firstPaint';
import { fSpace } from '@/theme/f';
import { useAppTheme } from '@/theme/ThemeContext';

/**
 * 다른 기기 기록 불러오기 (캐릭터 화면 맨 아래). 이 기기에서 이미 시작한 사람이 이어 둔 로그인으로 그 계정에 들어간다 —
 * 지금 세션은 지우지 않고 남긴다. 웹은 제공자 화면으로 넘어갔다 돌아오고, 개발용 로그인은 여기서 바로 앱을 새로 올린다.
 */
export default function ContinueScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { look } = useAppTheme();
  const { providers } = useFirstReward();
  const close = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/character');
  };
  return (
    <Page>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + fSpace.xl, paddingBottom: Math.max(fSpace.xl, insets.bottom + fSpace.lg) },
        ]}
      >
        <View style={styles.column}>
          <Image source={look.hero.lively} style={styles.hero} fadeDuration={0} accessibilityIgnoresInvertColors accessible={false} />
          <ContinueView
            adapters={providers}
            replacing
            closeLabel="닫기"
            onClose={close}
            onSignedIn={() => {
              router.replace('/');
              notifyAccountSwitched();
            }}
          />
        </View>
      </ScrollView>
    </Page>
  );
}

const styles = StyleSheet.create({
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: fSpace.md,
  },
  column: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    gap: fSpace.sm,
  },
  hero: {
    width: SPLASH_HERO_PT,
    height: SPLASH_HERO_PT,
    marginBottom: fSpace.xs,
  },
});
