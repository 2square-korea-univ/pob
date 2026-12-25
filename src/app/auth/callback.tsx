import { type Href, useRouter } from 'expo-router';
import React, { useEffect } from 'react';
import { Platform } from 'react-native';

import { Page } from '@/components/common/Page';
import { useAppState } from '@/state/AppState';
import { loginMessage, startedNativeLogin, takeLoginReturn } from '@/state/login';

/**
 * 웹 로그인이 돌아오는 주소 (/auth/callback, 세 제공자 콘솔에 등록한 주소). 잇기·들어가기는 앱 맨 바깥(_layout.tsx)이
 * 계정을 올리기 전에 이미 마쳤다 — 이 화면은 결과 한 줄을 알리고 로그인을 시작한 화면으로 돌아간다.
 *
 * 안드로이드는 앱으로 돌아온 주소(pob://auth/callback)로 이 화면도 연다. 로그인은 브라우저를 연 쪽(beginLogin)이 받아
 * 마치므로 여기서는 표를 쓰지 않고 바로 뒤의 화면으로 돌아간다.
 */
export default function LoginCallbackScreen() {
  const router = useRouter();
  const { showToast } = useAppState();
  useEffect(() => {
    const back = takeLoginReturn();
    if (!back && router.canGoBack()) {
      router.back();
      return;
    }
    // 로그인하는 사이 안드로이드가 앱을 껐으면 시작한 쪽의 비밀값이 없어 마치지 못한다. 껐다 켜지 않았으면 시작한 쪽이
    // 마치고 알린다 — 첫 실행에서는 성공한 뒤에 이 화면이 첫 화면으로 뜨기도 한다
    const lost = Platform.OS !== 'web' && !startedNativeLogin();
    const message = loginMessage(back ?? { kind: lost ? 'error' : 'cancel' });
    if (message) showToast(message);
    router.replace((back?.returnTo ?? '/') as Href);
    // 한 번만 — 돌아온 결과는 꺼내면 사라진다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <Page />;
}
