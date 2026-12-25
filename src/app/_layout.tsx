import AsyncStorage from '@react-native-async-storage/async-storage';
import { Stack, useGlobalSearchParams, useNavigationContainerRef } from 'expo-router';
import Head from 'expo-router/head';
import * as SplashScreen from 'expo-splash-screen';
import React, { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { ConsentSheet } from '@/components/ai/ConsentSheet';
import { api, loadStoredAccount } from '@/api/client';
import { AppColumn } from '@/components/common/AppColumn';
import { BootSplash } from '@/components/common/BootSplash';
import { FreshStartNotice } from '@/components/common/FreshStartNotice';
import { Page } from '@/components/common/Page';
import { Toast } from '@/components/common/Toast';
import { AccountDeleted } from '@/components/legal/AccountDelete';
import { AgeConfirm } from '@/components/legal/AgeConfirm';
import { AgeGate } from '@/components/legal/AgeGate';
import { AgeSheet } from '@/components/legal/AgeSheet';
import { LoginLostNotice } from '@/components/login/LoginLostNotice';
import { NativeHandoff } from '@/components/login/NativeHandoff';
import { DRAG_RESET_AFTER_CLOSE_MS } from '@/components/sheet/sheetDrag';
import { listenAccountDeleted } from '@/state/accountDelete';
import { AiConsentProvider } from '@/state/AiConsent';
import { AppStateProvider, forgetAppSnapshot, useAppState } from '@/state/AppState';
import { AvatarProvider, forgetAvatarMemory, useAvatar } from '@/state/Avatar';
import { WinterProvider } from '@/state/Winter';
import { type AgeStep, createAgeConsent } from '@/state/consent';
import { FirstRewardProvider, useFirstReward } from '@/state/FirstReward';
import { FeatureProvider, useNewTerms } from '@/state/Features';
import {
  finishLoginReturn,
  isLoginReturn,
  isNativeHandoff,
  listenAccountSwitched,
  loginMessage,
  takeLoginReturn,
} from '@/state/login';
import { PlansProvider } from '@/state/Plans';
import { forgetQuestMemory, QuestsProvider } from '@/state/Quests';
import { forgetTutorialMemory, TutorialProvider } from '@/state/Tutorial';
import { useF } from '@/theme/surface';
import { useFFonts } from '@/theme/fFonts';
import { getThemePack } from '@/theme/packs';
import { preloadScenes, readLastScenePlace } from '@/theme/sceneArt';
import { parseDevHour, sceneTimeNow, setSceneHourForDev } from '@/theme/sceneClock';
import { readLastThemeId, ThemeProvider } from '@/theme/ThemeContext';
import { needsGuardianConsent, type NewTerms, readNewTerms, sceneLightOf, type ThemeId } from '../../packages/shared/src';

void SplashScreen.preventAutoHideAsync();

/** 장면 그림 풀기를 스플래시가 기다리는 최대 시간 (그 뒤에도 풀기는 이어진다) */
const SCENE_PRELOAD_LIMIT_MS = 1200;

const consent = createAgeConsent({
  store: AsyncStorage,
  hasSession: api.hasSession,
  account: loadStoredAccount,
  me: api.me,
  setAge: api.setAge,
  askTerms: () => api.features().then(readNewTerms),
});

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFFonts();
  // 기기에 적어 둔 마지막 테마를 스플래시 동안 읽는다 (undefined = 아직 읽는 중). 읽자마자 BootSplash가 그 테마 ×
  // 지금 때 바탕으로 옮겨 가고, 마지막 장소의 두 장면을 지금 때 그림으로 풀면 앱이 그 뒤에 뜬다 — 첫 그림부터 그 테마 윤슬·장면.
  // 스플래시는 네이티브(기기 모드만 안다) → BootSplash(테마·때를 안다) → 앱 순으로 이어진다 (src/theme/firstPaint.ts)
  const [lastTheme, setLastTheme] = useState<ThemeId | null | undefined>(undefined);
  const [scenesReady, setScenesReady] = useState(false);
  // 나이 구간으로 정한 첫 화면 (undefined = 아직 정하는 중). 앱은 'ready'일 때만 뜬다 — 계정은 그 뒤 AppStateProvider가 만든다
  const [age, setAge] = useState<AgeStep>();
  // 웹 로그인에서 돌아왔는데 들어가지 못했다 (나이 카드의 "다른 기기 기록 불러오기"에서 시작) — 그 화면에 알린다
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  /** 웹: 네이티브 앱이 연 브라우저의 로그인 자리 — 앱을 올리지 않고(계정도 만들지 않고) 앱으로 돌려보내기만 한다 */
  const [handoff, setHandoff] = useState(false);
  useEffect(() => {
    void (async () => {
      if (isNativeHandoff()) {
        setHandoff(true);
        setLastTheme(await readLastThemeId());
        setScenesReady(true);
        return;
      }
      // 웹 로그인에서 돌아왔으면 계정을 올리기 전에 마저 한다 — 기록 불러오기면 여기서 그 계정의 세션으로 바뀐다 (src/state/login.ts)
      const back = isLoginReturn() ? await finishLoginReturn() : null;
      const signedIn = back?.kind === 'signedIn' ? back.profile : null;
      const deciding = signedIn ? consent.fromProfile(signedIn) : consent.boot();
      const [stored] = await Promise.all([readLastThemeId(), readLastScenePlace()]);
      const theme = signedIn?.themeId ?? stored;
      setLastTheme(theme);
      const preloading = preloadScenes(getThemePack(theme).look, sceneLightOf(sceneTimeNow()), SCENE_PRELOAD_LIMIT_MS);
      const step = await deciding;
      if (back && back.kind !== 'signedIn' && (step === 'new' || step === 'confirm')) {
        setLoginNotice(loginMessage(back));
        takeLoginReturn();
      }
      setAge(step);
      await preloading;
      setScenesReady(true);
    })();
  }, []);
  // 계정을 지우면(캐릭터 화면) 앱을 내리고 "계정을 지웠어요"를 띄운다. "새로 시작"이면 앱을 새로 올린다 — 새 익명 계정
  const [accountGone, setAccountGone] = useState(false);
  const [appKey, setAppKey] = useState(0);
  useEffect(
    () =>
      listenAccountDeleted(() => {
        setLastTheme(null);
        setAccountGone(true);
      }),
    [],
  );
  /** 앱을 새로 올린다 — 이번 실행에서 붙잡아 둔 앞 계정의 상태(스냅숏)는 버린다 */
  const openStep = useCallback((step: AgeStep | undefined) => {
    forgetAppSnapshot();
    forgetQuestMemory();
    forgetTutorialMemory();
    forgetAvatarMemory();
    setLoginNotice(null);
    setAccountGone(false);
    setAppKey((k) => k + 1);
    setAge(step);
  }, []);
  const restart = useCallback(() => {
    openStep(undefined);
    void consent.boot().then(setAge);
  }, [openStep]);
  // 다른 계정으로 들어가면(개발용 로그인처럼 넘어가지 않은 기록 불러오기) 그 계정으로 앱을 새로 올린다
  useEffect(() => listenAccountSwitched(restart), [restart]);
  // 앱을 쓰다가 만 14세 미만이 되면(나이 시트에서 고름, 다른 기기에서 고름) 앱을 내리고 멈춤 화면으로
  const holdUnder14 = useCallback(
    (themeId: ThemeId) => {
      setLastTheme(themeId);
      openStep('under14');
    },
    [openStep],
  );
  useDevSceneHour();
  const booted = (fontsLoaded || !!fontError) && lastTheme !== undefined && scenesReady; // 글꼴을 못 불러와도 시스템 글꼴로 뜬다
  // 처음 켤 때는 장면보다 나이가 먼저 정해진다 — 'wait'는 앱을 새로 올리는 사이(계정 바꾸기)
  const screen = !booted ? null : handoff ? 'handoff' : accountGone ? 'gone' : (age ?? 'wait');
  // 켜 둔 확인 화면에서 바뀐 약관이 시행되면(기기 시계가 늦어 옛 화면으로 열렸을 때도) 첫 화면을 다시 정한다 — 계정이
  // 없으면 나이 구간 고르기, 세션만 남은 기기면 그 계정의 구간대로. 그 사이 확인을 눌러 앱이 떴으면 그대로 둔다
  const decideAgain = useCallback((terms: NewTerms) => {
    void consent.boot(terms).then((step) => setAge((now) => (now === 'confirm' ? step : now)));
  }, []);
  // 웹: 앱을 내리면 라우터가 주소를 /continue로 적는다 — 그대로 새로 고치면 그 화면이 열리므로 첫 주소로 되돌린다
  const navigation = useNavigationContainerRef();
  const appClosed = screen === 'under14' || screen === 'gone';
  useEffect(() => {
    if (Platform.OS !== 'web' || !appClosed) return;
    return navigation.addListener('state', () => {
      setTimeout(() => globalThis.history.replaceState(null, '', '/'), 0);
    });
  }, [navigation, appClosed]);

  return (
    <FeatureProvider>
      {Platform.OS === 'web' ? (
        <Head>
          <title>하루던전</title>
        </Head>
      ) : null}
      {screen === 'confirm' ? (
        <ThemeProvider themeId={lastTheme}>
          <AppColumn>
            <AgeConfirm onConfirm={() => void consent.confirm().then(openStep)} notice={loginNotice} />
          </AppColumn>
          <TermsWatch onInForce={decideAgain} />
        </ThemeProvider>
      ) : null}
      {screen === 'new' || screen === 'existing' || screen === 'under14' ? (
        <ThemeProvider themeId={lastTheme}>
          <AppColumn>
            <AgeGate key={screen} step={screen} consent={consent} onChange={openStep} notice={loginNotice} />
          </AppColumn>
        </ThemeProvider>
      ) : null}
      {screen === 'handoff' ? (
        <ThemeProvider themeId={lastTheme}>
          <AppColumn>
            <NativeHandoff />
          </AppColumn>
        </ThemeProvider>
      ) : null}
      {screen === 'wait' ? (
        <ThemeProvider themeId={lastTheme}>
          <AppColumn>
            <Page />
          </AppColumn>
        </ThemeProvider>
      ) : null}
      {screen === 'gone' ? (
        <ThemeProvider themeId={null}>
          <AppColumn>
            <AccountDeleted onRestart={restart} />
          </AppColumn>
        </ThemeProvider>
      ) : null}
      {screen === 'ready' ? (
        <AppStateProvider key={appKey} initialThemeId={lastTheme}>
          <AiConsentProvider>
            <TutorialProvider>
              <QuestsProvider>
                <PlansProvider>
                  <FirstRewardProvider>
                    <AvatarProvider>
                      <AppTheme>
                        {/* 넓은 화면의 웹은 폰 폭 한 줄 (src/theme/appColumn.ts) — 화면·알림이 모두 그 안에 */}
                        <AppColumn>
                          <Screens />
                          <Toast />
                          <FreshStartNotice />
                        </AppColumn>
                        <ConsentSheet />
                        <AgeSheet />
                        <LoginLostNotice />
                        <AgeWatch onUnder14={holdUnder14} />
                      </AppTheme>
                    </AvatarProvider>
                  </FirstRewardProvider>
                </PlansProvider>
              </QuestsProvider>
            </TutorialProvider>
          </AiConsentProvider>
        </AppStateProvider>
      ) : null}
      {/* 웹은 스플래시가 없다 — 첫 바탕색은 HTML 머리가 칠한다 (+html.tsx) */}
      {Platform.OS !== 'web' ? <BootSplash themeId={lastTheme} appReady={booted} /> : null}
    </FeatureProvider>
  );
}

function TermsWatch({ onInForce }: { onInForce: (terms: NewTerms) => void }) {
  const { day, inForce } = useNewTerms();
  useEffect(() => {
    if (inForce) onInForce({ day, inForce });
  }, [day, inForce, onInForce]);
  return null;
}

function AgeWatch({ onUnder14 }: { onUnder14: (themeId: ThemeId) => void }) {
  const { mode, profile } = useAppState();
  const hold = mode === 'online' && needsGuardianConsent(profile.ageBand ?? null);
  const themeId = profile.themeId;
  useEffect(() => {
    if (!hold) return;
    // 나이 시트가 닫힌 뒤에 내린다 — iOS는 시트 둘(가방 위의 나이 시트)을 한꺼번에 닫으면 아래 시트를 남긴다
    const timer = setTimeout(() => onUnder14(themeId), DRAG_RESET_AFTER_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [hold, themeId, onUnder14]);
  return null;
}

/** 쌓인 화면. 화면 뒤 바탕은 테마 바탕 (상태 막대 글자는 SurfaceProvider가 맞춘다) */
function Screens() {
  const { fColors } = useF();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: fColors.paper },
      }}
    >
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="first-day" options={{ gestureEnabled: false }} />
      <Stack.Screen name="adventure/[id]" />
      <Stack.Screen name="plaza/[id]" />
      <Stack.Screen name="plaza/write" />
      <Stack.Screen name="plaza/mine" />
      <Stack.Screen name="legal/[doc]" />
      <Stack.Screen name="i/[code]" />
      <Stack.Screen name="continue" />
      <Stack.Screen name="auth/callback" options={{ animation: 'none' }} />
      <Stack.Screen name="dev/hero" />
    </Stack>
  );
}

/** 개발용: 어느 화면 주소에나 ?hour=7 (또는 hour=off)을 붙이면 장면 시각을 고정한다 */
function useDevSceneHour() {
  const { hour } = useGlobalSearchParams<{ hour?: string }>();
  useEffect(() => {
    if (!__DEV__) return;
    const parsed = parseDevHour(hour);
    if (parsed !== undefined) setSceneHourForDev(parsed);
  }, [hour]);
}

/**
 * 프로필의 테마 → 화면 전체. 서버 프로필이 오기 전에는 기기에 적어 둔 마지막 테마로 시작한 프로필.
 * 첫 레벨업 코트를 입었으면 윤슬이 코트 차림이다 (GAME_SYSTEM 24절). 내 캐릭터가 있으면 윤슬 자리에 (25절)
 */
function AppTheme({ children }: { children: React.ReactNode }) {
  const { profile } = useAppState();
  const { coatOn } = useFirstReward();
  const { hero } = useAvatar();
  return (
    <ThemeProvider themeId={profile.themeId} outfit={coatOn ? 'coat' : null} hero={hero}>
      <WinterProvider>{children}</WinterProvider>
    </ThemeProvider>
  );
}
