import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import type { AuthProvider, AuthProvidersResponse } from './client';
import { authorizeUrl, type AuthorizeArgs, type WebLoginProvider } from './webLogin';

/**
 * 로그인 제공자 — 제공자 화면을 열어 id_token을 받아 온다. 서버가 그 토큰을 제공자 공개 키와 nonce로 확인한다
 * (server/src/accounts/identity.ts·nonce.ts). 앱은 이메일·이름·사진을 받지 않는다.
 *
 * 로그인 단추는 서버가 켠 제공자(/auth/providers)이면서 이 빌드가 띄울 수 있는 것만 보인다.
 * - 웹: Apple·Google·카카오 — 제공자 화면으로 넘어갔다가 /auth/callback으로 돌아온다 (webLogin.ts, src/state/login.ts)
 * - iOS·Android: 서버가 네이티브로 된다고 한 것(native) — 시스템 브라우저로 우리 웹의 로그인에 다녀온다 (src/state/login.ts)
 * - 개발용: 개발 서버(AUTH_DEV_LOGIN)만 — 이 기기에 적어 둔 열쇠가 곧 계정이다
 */
export interface IdentityAdapter {
  provider: AuthProvider;
  /** 단추 글 */
  label: string;
  /** 이 화면에서 토큰을 바로 받는다 (개발용). null = 사용자가 닫음 */
  signIn?: (nonce: string | null) => Promise<string | null>;
  /** 웹: 제공자 로그인 화면 주소 — 그리로 넘어가고, 돌아오면 /auth/callback이 마저 한다 */
  authorizeUrl?: (args: Omit<AuthorizeArgs, 'clientId'>) => string;
  /** iOS·Android: 시스템 브라우저로 다녀온다 */
  viaBrowser?: true;
}

const DEV_KEY = 'haru.devLogin';

const devAdapter: IdentityAdapter = {
  provider: 'dev',
  label: '개발용 로그인',
  async signIn() {
    const kept = await AsyncStorage.getItem(DEV_KEY).catch(() => null);
    if (kept && kept.length >= 16) return kept;
    const key = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
    await AsyncStorage.setItem(DEV_KEY, key).catch(() => {});
    return key;
  },
};

/** 단추 글 — Apple·Google 표기는 각 회사 안내대로, 카카오는 한글 */
const LABELS: Record<WebLoginProvider, string> = {
  apple: 'Apple로 로그인',
  google: 'Google로 로그인',
  kakao: '카카오로 로그인',
};

function webAdapter(provider: WebLoginProvider, clientId: string): IdentityAdapter {
  return {
    provider,
    label: LABELS[provider],
    authorizeUrl: (args) => authorizeUrl(provider, { ...args, clientId }),
  };
}

/** 서버가 켠 제공자 중 이 빌드가 띄울 수 있는 것 (서버가 준 차례대로) */
export function identityAdapters(res: AuthProvidersResponse): IdentityAdapter[] {
  return res.providers.flatMap((p): IdentityAdapter[] => {
    if (p === 'dev') return [devAdapter];
    if (Platform.OS !== 'web') return res.native?.includes(p) ? [{ provider: p, label: LABELS[p], viaBrowser: true }] : [];
    const clientId = res.webClientIds?.[p];
    return clientId ? [webAdapter(p, clientId)] : [];
  });
}
