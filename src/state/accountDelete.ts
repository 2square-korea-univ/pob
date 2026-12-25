import AsyncStorage from '@react-native-async-storage/async-storage';

import { api } from '@/api/client';
import { CONSENT_KEY, isPlainConfirm } from './consent';
import { ACCOUNT_LOCAL_KEYS } from './localKeys';

/**
 * 계정 전체 지우기 (캐릭터 화면 맨 아래 → 확인 시트). 서버에서 지우고(DELETE /me) 이 기기의 세션과 그 계정 데이터를
 * 지운 뒤, 앱 맨 바깥(_layout.tsx)에 알려 "계정을 지웠어요" 화면으로 바꾼다. 거기서 "새로 시작"을 누르면 새 익명
 * 계정으로 처음부터 뜬다. 서버에 닿지 못하면 던진다 — 아무것도 지우지 않은 채라 다시 하면 된다.
 */
export async function deleteAccountEverywhere(): Promise<void> {
  await api.deleteAccount();
  // 시행 전의 만 14세 이상 확인은 계정이 아니라 기기의 것이라 남긴다
  const keep = isPlainConfirm(await AsyncStorage.getItem(CONSENT_KEY).catch(() => null));
  await AsyncStorage.multiRemove(ACCOUNT_LOCAL_KEYS.filter((key) => !(keep && key === CONSENT_KEY))).catch(() => {});
  listener?.();
}

let listener: (() => void) | null = null;

/** 앱 맨 바깥이 계정 지우기를 듣는다 (하나만) */
export function listenAccountDeleted(onDeleted: () => void): () => void {
  listener = onDeleted;
  return () => {
    if (listener === onDeleted) listener = null;
  };
}
