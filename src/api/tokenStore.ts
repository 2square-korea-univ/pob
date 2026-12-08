import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import type { SessionStore, StoredSession } from './session';

/**
 * 세션(토큰과 그 계정)을 두는 곳. 기기(iOS·Android)는 키체인·암호화 저장소(expo-secure-store) — iOS 키체인은 앱을
 * 지워도 대개 남아서 다시 깔면 같은 계정이다(보장은 아니다). 웹은 키체인이 없어 AsyncStorage(localStorage) 그대로.
 * 예전 앱이 AsyncStorage에 적은 토큰은 기기에서 처음 읽을 때 키체인으로 옮기고, 옮긴 뒤에만 지운다.
 */

// 예전 자리 (AsyncStorage) — 웹은 계속 여기를 쓴다
const TOKEN_KEY = 'haru.auth.token';
const ACCOUNT_KEY = 'haru.auth.account';
// 키체인 자리 — 토큰과 계정을 한 값으로 (같이 바뀌게)
const SECURE_KEY = 'haru.auth.session';
// 잠금을 한 번 푼 뒤로는 읽힌다 — 나중에 백그라운드에서 깨어나도 토큰을 읽을 수 있게
const SECURE_OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };

const asyncStorageStore: SessionStore = {
  async load() {
    const [[, token], [, account]] = await AsyncStorage.multiGet([TOKEN_KEY, ACCOUNT_KEY]);
    return token ? { token, account: account || null } : null;
  },
  async save({ token, account }) {
    await AsyncStorage.setItem(TOKEN_KEY, token);
    if (account) await AsyncStorage.setItem(ACCOUNT_KEY, account);
    else await AsyncStorage.removeItem(ACCOUNT_KEY);
  },
  async clear() {
    await AsyncStorage.multiRemove([TOKEN_KEY, ACCOUNT_KEY]);
  },
};

function parseSecure(value: string | null): StoredSession | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as Partial<StoredSession>;
    if (typeof parsed.token !== 'string' || !parsed.token) return null;
    return { token: parsed.token, account: typeof parsed.account === 'string' && parsed.account ? parsed.account : null };
  } catch {
    return null;
  }
}

const keychainStore: SessionStore = {
  async load() {
    const saved = parseSecure(await SecureStore.getItemAsync(SECURE_KEY, SECURE_OPTIONS));
    if (saved) return saved;
    const legacy = await asyncStorageStore.load();
    if (!legacy) return null;
    try {
      await SecureStore.setItemAsync(SECURE_KEY, JSON.stringify(legacy), SECURE_OPTIONS);
      await asyncStorageStore.clear();
    } catch {
      // 옮기지 못했으면 예전 자리를 그대로 두고 이번에는 거기서 쓴다 — 다음 실행 때 다시 옮긴다
    }
    return legacy;
  },
  async save(session) {
    await SecureStore.setItemAsync(SECURE_KEY, JSON.stringify(session), SECURE_OPTIONS);
  },
  async clear() {
    await SecureStore.deleteItemAsync(SECURE_KEY, SECURE_OPTIONS);
    await asyncStorageStore.clear();
  },
};

export const sessionStore: SessionStore = Platform.OS === 'web' ? asyncStorageStore : keychainStore;
