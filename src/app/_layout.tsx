import { Stack, useGlobalSearchParams } from 'expo-router';
import Head from 'expo-router/head';
import * as SplashScreen from 'expo-splash-screen';
import React, { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { AppColumn } from '@/components/common/AppColumn';
import { BootSplash } from '@/components/common/BootSplash';
import { FreshStartNotice } from '@/components/common/FreshStartNotice';
import { Toast } from '@/components/common/Toast';
import { AccountDeleted } from '@/components/legal/AccountDelete';
import { AgeGate } from '@/components/legal/AgeGate';
import { listenAccountDeleted } from '@/state/accountDelete';
import { AppStateProvider, forgetAppSnapshot, useAppState } from '@/state/AppState';
import { AvatarProvider, forgetAvatarMemory, useAvatar } from '@/state/Avatar';
import { WinterProvider } from '@/state/Winter';
import { readAgeConfirmed, saveAgeConfirmed } from '@/state/consent';
import { FirstRewardProvider, useFirstReward } from '@/state/FirstReward';
import { FeatureProvider } from '@/state/Features';
import { finishLoginReturn, isLoginReturn, listenAccountSwitched, loginMessage, takeLoginReturn } from '@/state/login';
import { PlansProvider } from '@/state/Plans';
import { forgetQuestMemory, QuestsProvider } from '@/state/Quests';
import { forgetTutorialMemory, TutorialProvider } from '@/state/Tutorial';
import { useF } from '@/theme/surface';
import { useFFonts } from '@/theme/fFonts';
import { getThemePack } from '@/theme/packs';
import { preloadScenes, readLastScenePlace } from '@/theme/sceneArt';
import { parseDevHour, sceneTimeNow, setSceneHourForDev } from '@/theme/sceneClock';
import { readLastThemeId, ThemeProvider } from '@/theme/ThemeContext';
import { sceneLightOf, type ThemeId } from '../../packages/shared/src';

void SplashScreen.preventAutoHideAsync();

/** 장면 그림 풀기를 스플래시가 기다리는 최대 시간 (그 뒤에도 풀기는 이어진다) */
const SCENE_PRELOAD_LIMIT_MS = 1200;

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFFonts();
  // 기기에 적어 둔 마지막 테마를 스플래시 동안 읽는다 (undefined = 아직 읽는 중). 읽자마자 BootSplash가 그 테마 ×
  // 지금 때 바탕으로 옮겨 가고, 마지막 장소의 두 장면을 지금 때 그림으로 풀면 앱이 그 뒤에 뜬다 — 첫 그림부터 그 테마 윤슬·장면.
  // 스플래시는 네이티브(기기 모드만 안다) → BootSplash(테마·때를 안다) → 앱 순으로 이어진다 (src/theme/firstPaint.ts)
  const [lastTheme, setLastTheme] = useState<ThemeId | null | undefined>(undefined);
  const [scenesReady, setScenesReady] = useState(false);
  // 첫 실행 나이 확인 (undefined = 아직 읽는 중). 확인 전에는 계정을 만들지 않는다 — AppStateProvider가 확인 뒤에 뜬다
  const [ageConfirmed, setAgeConfirmed] = useState<boolean | undefined>(undefined);
  // 웹 로그인에서 돌아왔는데 들어가지 못했다 (나이 확인 화면의 "다른 기기 기록 불러오기"에서 시작) — 그 화면에 알린다
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  useEffect(() => {
    void (async () => {
      // 웹 로그인에서 돌아왔으면 계정을 올리기 전에 마저 한다 — 기록 불러오기면 여기서 그 계정의 세션으로 바뀐다 (src/state/login.ts)
      const back = isLoginReturn() ? await finishLoginReturn() : null;
      const signedIn = back?.kind === 'signedIn' ? back : null;
      const [stored, confirmed] = await Promise.all([readLastThemeId(), readAgeConfirmed(), readLastScenePlace()]);
      const theme = signedIn?.profile?.themeId ?? stored;
      // 이어 둔 계정은 만들 때 나이를 확인했다 — 이 기기에도 확인으로 적는다
      if (signedIn && !confirmed) saveAgeConfirmed();
      if (back && !signedIn && !confirmed) {
        setLoginNotice(loginMessage(back));
        takeLoginReturn();
      }
      setLastTheme(theme);
      setAgeConfirmed(confirmed || !!signedIn);
      await preloadScenes(getThemePack(theme).look, sceneLightOf(sceneTimeNow()), SCENE_PRELOAD_LIMIT_MS);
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
  const restart = useCallback(() => {
    // 이번 실행에서 붙잡아 둔 지운 계정의 상태(스냅숏)를 버리고 새로 올린다 — 새 익명 계정으로 처음부터
    forgetAppSnapshot();
    forgetQuestMemory();
    forgetTutorialMemory();
    forgetAvatarMemory();
    setAccountGone(false);
    setAppKey((k) => k + 1);
  }, []);
  // 다른 계정으로 들어가면(개발용 로그인처럼 넘어가지 않은 기록 불러오기) 그 계정으로 앱을 새로 올린다
  useEffect(() => listenAccountSwitched(restart), [restart]);
  useDevSceneHour();
  const ready = (fontsLoaded || !!fontError) && lastTheme !== undefined && ageConfirmed !== undefined && scenesReady; // 글꼴을 못 불러와도 시스템 글꼴로 뜬다

  return (
    <FeatureProvider>
      {Platform.OS === 'web' ? (
        <Head>
          <title>하루던전</title>
        </Head>
      ) : null}
      {ready && !ageConfirmed ? (
        <ThemeProvider themeId={lastTheme}>
          <AppColumn>
            <AgeGate onConfirm={() => setAgeConfirmed(true)} notice={loginNotice} />
          </AppColumn>
        </ThemeProvider>
      ) : null}
      {ready && accountGone ? (
        <ThemeProvider themeId={null}>
          <AppColumn>
            <AccountDeleted onRestart={restart} />
          </AppColumn>
        </ThemeProvider>
      ) : null}
      {ready && ageConfirmed && !accountGone ? (
        <AppStateProvider key={appKey} initialThemeId={lastTheme}>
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
                    </AppTheme>
                  </AvatarProvider>
                </FirstRewardProvider>
              </PlansProvider>
            </QuestsProvider>
          </TutorialProvider>
        </AppStateProvider>
      ) : null}
      {/* 웹은 스플래시가 없다 — 첫 바탕색은 HTML 머리가 칠한다 (+html.tsx) */}
      {Platform.OS !== 'web' ? <BootSplash themeId={lastTheme} appReady={ready} /> : null}
    </FeatureProvider>
  );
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
