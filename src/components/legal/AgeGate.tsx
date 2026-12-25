import React, { useState } from 'react';
import { Image, Platform, ScrollView, StyleSheet, View, type TextStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { userMessage } from '@/api/client';
import { Page } from '@/components/common/Page';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { ContinueView } from '@/components/login/ContinueView';
import type { AgeConsent, AgeStep } from '@/state/consent';
import { useLoginAdapters } from '@/state/login';
import { SPLASH_HERO_PT } from '@/theme/firstPaint';
import { fSpace } from '@/theme/f';
import { useAppTheme } from '@/theme/ThemeContext';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { AGE_BANDS, type AgeBand, needsGuardianConsent } from '../../../packages/shared/src';
import { AccountDeleteLink } from './AccountDelete';
import { AgeChoices } from './AgeChoices';
import { AGE_ASK } from './ageLabels';
import { LegalDocView } from './LegalDocView';
import { isLegalPageId, type LegalPageId } from './legalNext';
import { ContactLink, DocLink } from './LegalLinks';
import { PastRecords } from './PastRecords';

/** 확인 화면 글 폭 */
const MEASURE = 420;

/** 한글을 낱말 가운데서 끊지 않는다 — 웹은 keep-all, iOS는 Text의 hangul-word */
const KEEP_WORDS = Platform.OS === 'web' ? ({ wordBreak: 'keep-all' } as TextStyle) : null;

type View_ = 'ask' | 'hold' | 'continue' | 'records';

/** 웹에서 처리방침·약관 주소로 왔으면 그 문서부터 — 앱이 아직 없어 라우터가 열지 못한다 */
function pageOfAddress(): LegalPageId[] {
  const id = Platform.OS === 'web' ? /^\/legal\/([a-z-]+)\/?$/.exec(globalThis.location?.pathname ?? '')?.[1] : undefined;
  return isLegalPageId(id) ? [id] : [];
}

/**
 * 앱보다 먼저 뜨는 나이 카드 (src/state/consent.ts). 윤슬은 스플래시와 같은 크기로 서서 스플래시에서 이어진다.
 * - new: 계정을 만들기 전에 고른다. 만 14세 미만이면 계정도 기록도 만들지 않고 멈춤 화면. "다른 기기 기록 불러오기"는
 *   이어 둔 로그인으로 그 계정에 들어간다 (notice는 웹 로그인에서 돌아왔지만 들어가지 못한 까닭)
 * - existing: 구간이 없는 계정에 한 번 묻는다. "나중에"면 친구·공유·광장 쓰기를 누를 때 나이 시트가 묻는다
 * - under14: 계정이 있는 만 14세 미만의 멈춤 화면. 지난 기록 보기와 지우기, 구간 바꾸기, 계정 지우기만 된다
 * 어느 화면에서나 처리방침과 약관을 열 수 있고, 멈춤 화면에는 문의처가 있다
 */
export function AgeGate({
  step,
  consent,
  onChange,
  notice,
}: {
  step: Exclude<AgeStep, 'ready'>;
  consent: AgeConsent;
  onChange: (next: AgeStep) => void;
  notice?: string | null;
}) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const { look } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [view, setView] = useState<View_>(step === 'under14' ? 'hold' : notice && step === 'new' ? 'continue' : 'ask');
  const [picked, setPicked] = useState<AgeBand | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const adapters = useLoginAdapters(step === 'new');
  // 읽는 문서들 — 맨 끝이 지금 화면. 문서에서 다른 문서를 열면 쌓이고, 닫으면 열었던 화면으로 하나씩 돌아간다
  const [pages, setPages] = useState<LegalPageId[]>(pageOfAddress);
  const open = (page: LegalPageId) => setPages((all) => [...all, page]);

  const page = pages.at(-1);
  if (page) {
    return (
      <LegalDocView key={pages.length} page={page} onOpen={open} onClose={() => setPages((all) => all.slice(0, -1))} closeLabel="닫기" />
    );
  }
  if (view === 'records') return <PastRecords onClose={() => setView('hold')} />;

  const go = async (next: () => Promise<AgeStep>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      onChange(await next());
    } catch (e) {
      setError(userMessage(e, AGE_ASK.failed));
    }
    setBusy(false);
  };

  const docs = (
    <View style={styles.links}>
      <DocLink label="개인정보 처리방침" onPress={() => open('privacy')} />
      <DocLink label="이용약관" onPress={() => open('terms')} />
    </View>
  );

  const confirm = () => {
    if (!picked) return;
    if (step === 'new' && needsGuardianConsent(picked)) setView('hold');
    else void go(() => consent.choose(step, picked));
  };

  const backToAsk = () => {
    setPicked(null);
    setError(null);
    setView('ask');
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

          {view === 'ask' ? (
            <>
              <Text style={[fType.moodLine, styles.center]} accessibilityRole="header">
                {AGE_ASK.title}
              </Text>
              <Text style={[styles.body, styles.center]} lineBreakStrategyIOS="hangul-word">
                {AGE_ASK.note}
              </Text>
              <View style={styles.actions}>
                <AgeChoices
                  bands={step === 'under14' ? AGE_BANDS.filter((band) => !needsGuardianConsent(band)) : AGE_BANDS}
                  value={picked}
                  onChange={setPicked}
                  disabled={busy}
                />
                {error ? (
                  <Text style={[styles.body, styles.center]} accessibilityLiveRegion="polite">
                    {error}
                  </Text>
                ) : null}
                <FButton
                  label={busy ? '잠시만요' : step === 'new' ? '시작하기' : '확인'}
                  disabled={!picked || busy}
                  onPress={confirm}
                  style={styles.confirm}
                />
                {step === 'existing' ? (
                  <FButton label="나중에" tone="line" disabled={busy} onPress={() => void go(consent.later)} />
                ) : null}
                {step === 'under14' ? <FButton label="돌아가기" tone="line" disabled={busy} onPress={() => setView('hold')} /> : null}
              </View>
              {step === 'new' ? (
                <>
                  <Text style={[styles.small, styles.center]}>시작하면 아래 두 문서에 동의한 것으로 봐요.</Text>
                  {docs}
                  {adapters && adapters.length > 0 ? (
                    <DocLink label="다른 기기 기록 불러오기" role="button" onPress={() => setView('continue')} />
                  ) : null}
                </>
              ) : (
                docs
              )}
            </>
          ) : view === 'continue' ? (
            <ContinueView
              adapters={adapters}
              replacing={false}
              notice={notice}
              closeLabel="처음으로"
              onClose={backToAsk}
              onSignedIn={() => void go(consent.boot)}
            />
          ) : (
            <>
              <Text style={[fType.moodLine, styles.center]} accessibilityRole="header">
                보호자 동의 준비 중
              </Text>
              <Text style={[styles.body, styles.center]} lineBreakStrategyIOS="hangul-word">
                {step === 'new'
                  ? '만 14세 미만은 보호자 동의가 열린 뒤에 시작해요.\n아무것도 저장하지 않았어요.'
                  : '보호자 동의를 받을 때까지 새 기록을 멈춰요.\n지난 기록은 언제든 바로 지울 수 있어요.'}
              </Text>
              {step === 'new' ? (
                <View style={styles.quiet}>
                  <DocLink label="나이를 잘못 골랐어요" role="button" onPress={backToAsk} />
                </View>
              ) : (
                <>
                  <View style={styles.actions}>
                    <FButton label="지난 기록 보기" tone="line" onPress={() => setView('records')} />
                  </View>
                  <View style={[styles.links, styles.quiet]}>
                    <DocLink label="나이 구간 바꾸기" role="button" onPress={backToAsk} />
                    <AccountDeleteLink />
                  </View>
                </>
              )}
              {docs}
              <ContactLink />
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
    confirm: {
      marginTop: fSpace.xs,
    },
    quiet: {
      marginTop: fSpace.lg,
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
