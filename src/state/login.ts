import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

import { api, ApiError, type AuthProvider, type AuthProvidersResponse } from '@/api/client';
import { identityAdapters, type IdentityAdapter } from '@/api/identity';
import {
  LOGIN_CALLBACK_PATH,
  LOGIN_RETURN_KEY,
  type LoginIntent,
  parsePending,
  type PendingLogin,
  readLoginReturn,
  safeReturnTo,
} from '@/api/webLogin';
import { parseFirstReward, type UserProfile } from '../../packages/shared/src';

/**
 * 로그인 흐름 (docs/API_SPEC.md "계정 지키기") — 둘 중 하나:
 * - link: 지금 계정에 로그인을 잇는다 (첫 레벨업 선물의 버프권 받기). 이으면 보관한 버프권도 바로 받는다
 * - signin: 이어 둔 로그인으로 그 계정에 들어간다 (다른 기기 기록 불러오기). 지금 세션은 다른 자리에 남긴다
 *
 * 웹은 제공자 화면으로 넘어갔다가 /auth/callback으로 돌아온다 — 앱이 처음부터 다시 뜨므로, 앱 맨 바깥(_layout.tsx)이
 * 계정을 올리기 전에 finishLoginReturn()으로 마저 하고, 결과 알림은 /auth/callback 화면이 띄운 뒤 시작한 화면으로 돌아간다.
 * 개발용 로그인은 넘어가지 않고 이 자리에서 바로 끝난다.
 */

export type LoginOutcome =
  | { kind: 'linked'; linked: string[]; profile: UserProfile | null; boostClaimed: boolean }
  | { kind: 'signedIn'; profile: UserProfile | null }
  | { kind: 'cancel' | 'taken' | 'notLinked' | 'error' };

/** 넘어간 로그인에서 돌아온 결과 — 어디서 시작했는지와 함께 */
export type LoginReturnOutcome = LoginOutcome & { intent: LoginIntent; returnTo: string };

/** 넘어가는 중이면 'redirect' (화면은 그대로 기다린다) */
export type LoginStart = LoginOutcome | { kind: 'redirect' };

const PENDING_KEY = 'haru.auth.pending';

/**
 * 다른 계정으로 들어가면 지우는 기기 값 — 지난 계정의 화면 캐시(퀘스트·계획·테마·장소·내 캐릭터)와 첫 하루 접기.
 * 대기열(기록·계획·튜토리얼)과 결과 표시는 계정이 적혀 있어 그 계정으로만 가므로 두고, 개발용 로그인 열쇠도 둔다
 */
const SWITCH_CLEAR_KEYS = [
  'haru.quests.last',
  'haru.plan.cache',
  'haru.theme.id',
  'haru.scene.place',
  'haru.tutorial.folded',
  'haru.avatar.current',
] as const;

// ── 제공자 목록 ─────────────────────────────────────────────

let providersCache: Promise<AuthProvidersResponse> | null = null;

/** 켜진 로그인 (한 번 묻고 둔다). 닿지 못하면 빈 목록 — 다음에 다시 묻는다 */
function loadProviders(): Promise<AuthProvidersResponse> {
  if (!providersCache) {
    providersCache = api.authProviders().catch(() => {
      providersCache = null;
      return { providers: [] };
    });
  }
  return providersCache;
}

/** 이 빌드에서 쓸 수 있는 로그인 단추 (null = 묻는 중). online이 아니면 묻지 않는다 */
export function useLoginAdapters(online: boolean): IdentityAdapter[] | null {
  const [adapters, setAdapters] = useState<IdentityAdapter[] | null>(null);
  useEffect(() => {
    if (!online || adapters) return;
    let alive = true;
    void loadProviders().then((res) => alive && setAdapters(identityAdapters(res)));
    return () => {
      alive = false;
    };
  }, [online, adapters]);
  return adapters;
}

// ── 시작 ────────────────────────────────────────────────────

function randomState(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * 로그인을 시작한다. 웹 제공자면 제공자 화면으로 넘어가고 'redirect'(돌아오면 returnTo로), 개발용이면 바로 끝낸다.
 * 서버에 닿지 못하면 'error'
 */
export async function beginLogin(adapter: IdentityAdapter, intent: LoginIntent, returnTo: string): Promise<LoginStart> {
  let nonce: string | null = null;
  if (adapter.provider !== 'dev') {
    try {
      nonce = (await api.authNonce()).nonce;
    } catch {
      return { kind: 'error' };
    }
  }
  if (adapter.authorizeUrl && nonce && Platform.OS === 'web') {
    const state = randomState();
    const redirectUri = `${globalThis.location.origin}${LOGIN_CALLBACK_PATH}`;
    const pending: PendingLogin = {
      provider: adapter.provider as PendingLogin['provider'],
      intent,
      nonce,
      state,
      redirectUri,
      returnTo: safeReturnTo(returnTo),
      at: Date.now(),
    };
    try {
      await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(pending));
    } catch {
      return { kind: 'error' };
    }
    globalThis.location.assign(adapter.authorizeUrl({ redirectUri, nonce, state }));
    return { kind: 'redirect' };
  }
  if (!adapter.signIn) return { kind: 'error' };
  let idToken: string | null;
  try {
    idToken = await adapter.signIn(nonce);
  } catch {
    return { kind: 'error' };
  }
  if (!idToken) return { kind: 'cancel' };
  return completeLogin(adapter.provider, intent, idToken, nonce);
}

// ── 마치기 ──────────────────────────────────────────────────

/** 받은 id_token으로 잇거나 들어간다 */
async function completeLogin(
  provider: AuthProvider,
  intent: LoginIntent,
  idToken: string,
  nonce: string | null,
): Promise<LoginOutcome> {
  try {
    if (intent === 'link') {
      const res = await api.linkIdentity(provider, idToken, nonce ?? undefined);
      let profile = res.profile;
      let boostClaimed = false;
      // 보관한 버프권은 로그인하자마자 받는다
      if (profile && parseFirstReward(profile.firstReward).boost?.state === 'held') {
        const claimed = await api.claimXpBoost().catch(() => null);
        if (claimed) {
          profile = claimed.profile ?? profile;
          boostClaimed = true;
        }
      }
      return { kind: 'linked', linked: res.linked, profile, boostClaimed };
    }
    const res = await api.signInIdentity(provider, idToken, nonce ?? undefined, Platform.OS);
    await api.adoptSession(res.token, res.userId);
    await AsyncStorage.multiRemove([...SWITCH_CLEAR_KEYS]).catch(() => {});
    return { kind: 'signedIn', profile: res.profile };
  } catch (error) {
    if (error instanceof ApiError && error.code === 'not_linked') return { kind: 'notLinked' };
    if (error instanceof ApiError && error.status === 409) return { kind: 'taken' };
    return { kind: 'error' };
  }
}

/** 지금 주소가 웹 로그인에서 돌아온 주소인가 */
export function isLoginReturn(): boolean {
  return Platform.OS === 'web' && typeof globalThis.location !== 'undefined' && globalThis.location.pathname === LOGIN_CALLBACK_PATH;
}

let lastReturn: LoginReturnOutcome | null = null;

/**
 * 웹 로그인에서 돌아왔을 때 — 앱을 올리기 전에 부른다. 주소에 실려 온 토큰·코드는 곧바로 주소에서 지운다.
 * 결과는 /auth/callback 화면이 takeLoginReturn()으로 꺼내 알리고 시작한 화면으로 돌아간다
 */
export async function finishLoginReturn(): Promise<LoginReturnOutcome> {
  // 페이지 머리 스크립트(+html.tsx)가 앱보다 먼저 주소를 옮겨 두고 주소창에서 지웠다 — 없으면 지금 주소
  let href = globalThis.location.href;
  try {
    href = globalThis.sessionStorage.getItem(LOGIN_RETURN_KEY) ?? href;
    globalThis.sessionStorage.removeItem(LOGIN_RETURN_KEY);
  } catch {
    // sessionStorage를 못 쓰는 브라우저 — 지금 주소로
  }
  globalThis.history.replaceState(null, '', LOGIN_CALLBACK_PATH);
  const pending = parsePending(await AsyncStorage.getItem(PENDING_KEY).catch(() => null));
  await AsyncStorage.removeItem(PENDING_KEY).catch(() => {});
  const back = readLoginReturn(href, pending, Date.now());
  const where = { intent: pending?.intent ?? 'link', returnTo: pending?.returnTo ?? '/' } as const;
  let outcome: LoginOutcome;
  if (!pending && !/[?#]/.test(href)) {
    // 실려 온 것도 시작한 로그인도 없다 — 이 주소를 그냥 다시 연 것이다
    outcome = { kind: 'cancel' };
  } else if (!pending || back.kind === 'cancel' || back.kind === 'error') {
    outcome = { kind: back.kind === 'cancel' ? 'cancel' : 'error' };
  } else {
    let idToken: string | null = back.kind === 'idToken' ? back.idToken : null;
    if (back.kind === 'code') idToken = await api.kakaoIdToken(back.code, pending.redirectUri).then((r) => r.idToken, () => null);
    outcome = idToken ? await completeLogin(pending.provider, pending.intent, idToken, pending.nonce) : { kind: 'error' };
  }
  lastReturn = { ...outcome, ...where };
  return lastReturn;
}

/** 돌아온 결과를 한 번 꺼낸다 (/auth/callback 화면) */
export function takeLoginReturn(): LoginReturnOutcome | null {
  const taken = lastReturn;
  lastReturn = null;
  return taken;
}

/** 결과 한 줄 (알림). 닫았으면 null */
export function loginMessage(outcome: LoginOutcome): string | null {
  switch (outcome.kind) {
    case 'linked':
      return outcome.boostClaimed ? '버프권을 받았어요' : '로그인했어요';
    case 'signedIn':
      return '기록을 불러왔어요';
    case 'taken':
      return '이미 다른 기록에 이어진 계정이에요';
    case 'notLinked':
      return '이 계정으로 이어 둔 기록이 없어요';
    case 'error':
      return '로그인하지 못했어요. 다시 해 주세요';
    case 'cancel':
      return null;
  }
}

// ── 계정 바꾸기 (개발용 로그인처럼 넘어가지 않고 들어갔을 때) ──

let switchListener: (() => void) | null = null;

/** 앱 맨 바깥이 듣는다 — 다른 계정으로 들어가면 앱을 새로 올린다 */
export function listenAccountSwitched(onSwitched: () => void): () => void {
  switchListener = onSwitched;
  return () => {
    if (switchListener === onSwitched) switchListener = null;
  };
}

export function notifyAccountSwitched(): void {
  switchListener?.();
}
