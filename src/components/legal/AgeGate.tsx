import React, { useState } from 'react';
import { Image, Platform, ScrollView, StyleSheet, View, type TextStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Page } from '@/components/common/Page';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { ContinueView } from '@/components/login/ContinueView';
import { MIN_AGE, saveAgeConfirmed } from '@/state/consent';
import { useLoginAdapters } from '@/state/login';
import { SPLASH_HERO_PT } from '@/theme/firstPaint';
import { fSpace } from '@/theme/f';
import { useAppTheme } from '@/theme/ThemeContext';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { LegalDocView } from './LegalDocView';
import type { LegalPageId } from './legalNext';
import { DocLink } from './LegalLinks';

/** 확인 화면 글 폭 */
const MEASURE = 420;

/** 한글을 낱말 가운데서 끊지 않는다 — 웹은 keep-all, iOS는 Text의 hangul-word */
const KEEP_WORDS = Platform.OS === 'web' ? ({ wordBreak: 'keep-all' } as TextStyle) : null;

type View_ = 'ask' | 'under' | 'continue';

/**
 * 첫 실행 나이 확인 (src/state/consent.ts). 계정을 만들기 전에 한 번 뜬다.
 * 윤슬은 스플래시와 같은 크기로 서서 스플래시에서 이어진다. "아직 아니에요"는 아무것도 적지 않는다.
 * "다른 기기 기록 불러오기"는 새 계정을 만들지 않고 이어 둔 로그인으로 그 계정에 들어간다 — 그 계정을 만들 때 나이를
 * 확인했으므로 들어가면 이 기기에도 확인으로 적는다. notice는 웹 로그인에서 돌아왔지만 들어가지 못한 까닭이다.
 */
export function AgeGate({ onConfirm, notice }: { onConfirm: () => void; notice?: string | null }) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const { look } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [view, setView] = useState<View_>(notice ? 'continue' : 'ask');
  // 읽는 문서들 — 맨 끝이 지금 화면. 문서에서 바뀌는 내용·바뀔 전문을 열면 쌓이고 닫으면 하나씩 돌아간다
  const [pages, setPages] = useState<LegalPageId[]>([]);
  const open = (page: LegalPageId) => setPages((all) => [...all, page]);
  const adapters = useLoginAdapters(true);

  const page = pages.at(-1);
  if (page) {
    return (
      <LegalDocView
        key={pages.length}
        page={page}
        onOpen={open}
        onClose={() => setPages((all) => all.slice(0, -1))}
        closeLabel={pages.length > 1 ? '닫기' : '나이 확인으로 돌아가기'}
      />
    );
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
            source={view === 'under' ? look.hero.rest : look.hero.lively}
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
                <DocLink label="개인정보 처리방침" onPress={() => open('privacy')} />
                <DocLink label="이용약관" onPress={() => open('terms')} />
              </View>
              {adapters && adapters.length > 0 ? (
                <DocLink label="다른 기기 기록 불러오기" role="button" onPress={() => setView('continue')} />
              ) : null}
            </>
          ) : view === 'continue' ? (
            <ContinueView
              adapters={adapters}
              replacing={false}
              notice={notice}
              closeLabel="처음으로"
              onClose={() => setView('ask')}
              onSignedIn={confirm}
            />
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
