import React, { useState } from 'react';
import { Image, Platform, ScrollView, StyleSheet, View, type TextStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Page } from '@/components/common/Page';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { MIN_AGE, saveAgeConfirmed } from '@/state/consent';
import { SPLASH_HERO_PT } from '@/theme/firstPaint';
import { fSpace } from '@/theme/f';
import { useAppTheme } from '@/theme/ThemeContext';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import type { LegalDocId } from './legalDocs';
import { LegalDocView } from './LegalDocView';
import { DocLink } from './LegalLinks';

/** 확인 화면 글 폭 */
const MEASURE = 420;

/** 한글을 낱말 가운데서 끊지 않는다 — 웹은 keep-all, iOS는 Text의 hangul-word */
const KEEP_WORDS = Platform.OS === 'web' ? ({ wordBreak: 'keep-all' } as TextStyle) : null;

type View_ = 'ask' | 'under' | LegalDocId;

/**
 * 첫 실행 나이 확인 (src/state/consent.ts). 계정을 만들기 전에 한 번 뜬다.
 * 윤슬은 스플래시와 같은 크기로 서서 스플래시에서 이어진다. "아직 아니에요"는 아무것도 적지 않는다.
 */
export function AgeGate({ onConfirm }: { onConfirm: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const { look } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [view, setView] = useState<View_>('ask');

  if (view === 'privacy' || view === 'terms') {
    return <LegalDocView doc={view} onClose={() => setView('ask')} closeLabel="나이 확인으로 돌아가기" />;
  }

  const confirm = () => {
    saveAgeConfirmed();
    onConfirm();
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
          <Image
            source={view === 'ask' ? look.hero.lively : look.hero.rest}
            style={styles.hero}
            fadeDuration={0}
            accessibilityIgnoresInvertColors
            accessible={false}
          />

          {view === 'ask' ? (
            <>
              <Text style={[fType.moodLine, styles.center]} accessibilityRole="header">
                {`만 ${MIN_AGE}세 이상인가요?`}
              </Text>
              <Text style={[styles.body, styles.center]} lineBreakStrategyIOS="hangul-word">
                {`보호자 동의 절차가 생기기 전까지 만 ${MIN_AGE}세 미만은 받지 않아요.`}
              </Text>
              <View style={styles.actions}>
                <FButton label={`만 ${MIN_AGE}세 이상이에요`} onPress={confirm} />
                <FButton label="아직 아니에요" tone="line" onPress={() => setView('under')} />
              </View>
              <Text style={[styles.small, styles.center]}>시작하면 아래 두 문서에 동의한 것으로 봐요.</Text>
              <View style={styles.links}>
                <DocLink label="개인정보 처리방침" onPress={() => setView('privacy')} />
                <DocLink label="이용약관" onPress={() => setView('terms')} />
              </View>
            </>
          ) : (
            <>
              <Text style={[fType.moodLine, styles.center]} accessibilityRole="header">
                {`만 ${MIN_AGE}세가 되면 다시 만나요`}
              </Text>
              <Text style={[styles.body, styles.center]} lineBreakStrategyIOS="hangul-word">아무것도 저장하지 않았어요.</Text>
              <View style={styles.actions}>
                <FButton label="처음으로" tone="line" onPress={() => setView('ask')} />
              </View>
            </>
          )}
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
      maxWidth: MEASURE,
      alignItems: 'center',
      gap: fSpace.sm,
    },
    hero: {
      width: SPLASH_HERO_PT,
      height: SPLASH_HERO_PT,
      marginBottom: fSpace.xs,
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
      gap: fSpace.xs,
      marginTop: fSpace.md,
    },
    small: {
      ...fType.caption,
      marginTop: fSpace.xs,
    },
    links: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      justifyContent: 'center',
      gap: fSpace.xs,
    },
  });
