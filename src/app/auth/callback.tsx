import { type Href, useRouter } from 'expo-router';
import React, { useEffect } from 'react';

import { Page } from '@/components/common/Page';
import { useAppState } from '@/state/AppState';
import { loginMessage, takeLoginReturn } from '@/state/login';

/**
 * 웹 로그인이 돌아오는 주소 (/auth/callback, 세 제공자 콘솔에 등록한 주소). 잇기·들어가기는 앱 맨 바깥(_layout.tsx)이
 * 계정을 올리기 전에 이미 마쳤다 — 이 화면은 결과 한 줄을 알리고 로그인을 시작한 화면으로 돌아간다.
 */
export default function LoginCallbackScreen() {
  const router = useRouter();
  const { showToast } = useAppState();
  useEffect(() => {
    const back = takeLoginReturn();
    const message = back ? loginMessage(back) : null;
    if (message) showToast(message);
    router.replace((back?.returnTo ?? '/') as Href);
    // 한 번만 — 돌아온 결과는 꺼내면 사라진다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <Page />;
}
