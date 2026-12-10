import AsyncStorage from '@react-native-async-storage/async-storage';

import type { AuthProvider } from './client';

/**
 * 로그인 띄우기 — 제공자 화면을 열어 id_token을 받아 온다. 서버가 그 토큰을 제공자 공개 키로 확인한다
 * (server/src/accounts/identity.ts). 앱은 이메일·이름·사진을 받지 않는다.
 *
 * 로그인 단추는 서버가 켠 제공자(/auth/providers)이면서 이 빌드가 띄울 수 있는 것만 보인다.
 * Apple·Google·카카오는 앱 등록과 키(docs/API_SPEC.md "계정 지키기")가 생기면 여기에 붙는다 — 지금은 개발용만.
 */
export interface IdentityAdapter {
  provider: AuthProvider;
  /** 단추 글 */
  label: string;
  /** id_token. 사용자가 닫았으면 null */
  signIn: () => Promise<string | null>;
}

const DEV_KEY = 'haru.devLogin';

/** 개발용 로그인 — 개발 서버(AUTH_DEV_LOGIN)만 켠다. 이 기기에 적어 둔 열쇠가 곧 계정이다 */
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

const ADAPTERS: Partial<Record<AuthProvider, IdentityAdapter>> = { dev: devAdapter };

/** 서버가 켠 제공자 중 이 빌드가 띄울 수 있는 것 (서버가 준 차례대로) */
export function identityAdapters(enabled: readonly AuthProvider[]): IdentityAdapter[] {
  return enabled.flatMap((p) => (ADAPTERS[p] ? [ADAPTERS[p]] : []));
}
