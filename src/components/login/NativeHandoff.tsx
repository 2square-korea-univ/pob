import React, { useEffect, useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Page } from '@/components/common/Page';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { KEEP_WORDS } from '@/components/reward/rewardCopy';
import { finishNativeHandoff, type NativeHandoffResult } from '@/state/login';
import { SPLASH_HERO_PT } from '@/theme/firstPaint';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useAppTheme } from '@/theme/ThemeContext';
import { useF, useFStyles, type FLook } from '@/theme/surface';

const BACK_TO_APP = '앱으로 돌아가기';

const COPY: Record<NativeHandoffResult['kind'] | 'busy', { title: string; body: string }> = {
  busy: { title: '로그인을 마치는 중', body: '곧 앱으로 돌아가요.' },
  ticket: { title: '로그인을 확인했어요', body: '앱이 열리지 않으면 아래를 눌러 주세요.' },
  cancel: { title: '로그인을 그만뒀어요', body: '언제든 다시 하면 돼요.' },
  error: { title: '로그인하지 못했어요', body: '앱으로 돌아가 한 번 더 눌러 주세요.' },
};

/**
 * 네이티브 앱이 연 브라우저의 마지막 화면 (웹 /auth/callback, isNativeHandoff일 때만). 로그인을 서버에 확인받고
 * 앱으로 돌려보낸다. 앱 맨 바깥(_layout.tsx)이 앱 대신 이것만 그린다 — 계정·프로필에 기대지 않는다.
 */
export function NativeHandoff() {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const { look } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [result, setResult] = useState<NativeHandoffResult | null>(null);

  useEffect(() => {
    void finishNativeHandoff().then((next) => {
      setResult(next);
      globalThis.location.assign(next.url);
    });
  }, []);

  const copy = COPY[result?.kind ?? 'busy'];
  return (
    <Page>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + fSpace.xl, paddingBottom: Math.max(fSpace.xl, insets.bottom + fSpace.lg) },
        ]}
      >
        <View style={styles.column}>
          <Image
            source={result?.kind === 'error' ? look.hero.rest : look.hero.lively}
            style={styles.hero}
            fadeDuration={0}
            accessibilityIgnoresInvertColors
            accessible={false}
          />
          <View style={styles.words} accessibilityLiveRegion="polite">
            <Text style={[fType.moodLine, styles.center]} accessibilityRole="header">
              {copy.title}
            </Text>
            <Text style={[styles.body, styles.center]}>{copy.body}</Text>
          </View>
          <View style={styles.actions}>
            {result ? (
              // 안드로이드 크롬은 누르지 않은 이동으로 앱을 여는 것을 막을 수 있다 — 단추가 아니라 진짜 링크여야 앱이 열린다
              <Text accessibilityRole="link" style={styles.link} {...{ href: result.url }}>
                {BACK_TO_APP}
              </Text>
            ) : (
              <FButton label={BACK_TO_APP} disabled />
            )}
          </View>
        </View>
      </ScrollView>
    </Page>
  );
}

const makeStyles = ({ fColors, fType }: FLook) =>
  StyleSheet.create({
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
    words: {
      gap: fSpace.sm,
    },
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
      marginTop: fSpace.md,
    },
    // FButton의 진한 주 버튼(lg)과 같은 모양 — 링크는 Pressable이 아니라 글이라 따로 그린다
    link: {
      height: 52,
      lineHeight: 52,
      borderRadius: fRadius.pill,
      backgroundColor: fColors.solid,
      color: fColors.onSolid,
      fontFamily: fFonts.bold,
      fontSize: 16,
      textAlign: 'center',
      textDecorationLine: 'none',
    },
  });
