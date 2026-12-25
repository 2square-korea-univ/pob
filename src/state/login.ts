import AsyncStorage from '@react-native-async-storage/async-storage';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';

import { api, ApiError, type AuthProvider, type AuthProvidersResponse, BASE_URL, type LoginProof } from '@/api/client';
import { identityAdapters, type IdentityAdapter } from '@/api/identity';
import {
  awaitNativeReturn,
  LOGIN_CALLBACK_PATH,
  LOGIN_RETURN_KEY,
  type LoginIntent,
  NATIVE_RETURN_URL,
  type NativeReturn,
  nativeReturnUrl,
  parsePending,
  type PendingLogin,
  readLoginReturn,
  readNativeHandoff,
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
 * iOS·Android는 시스템 브라우저로 우리 웹의 로그인에 다녀온다 — 앱은 그대로 떠 있어 이 자리에서 끝난다. 그 브라우저가 돌아온
 * 웹 페이지는 앱을 올리지 않고 표만 앱에 넘긴다 (isNativeHandoff·finishNativeHandoff, server/src/accounts/nativeLogin.ts).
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
 * 로그인을 시작한다. 웹 제공자면 제공자 화면으로 넘어가고 'redirect'(돌아오면 returnTo로), 네이티브·개발용이면 여기서 끝낸다.
 * 서버에 닿지 못하면 'error'
 */
export async function beginLogin(adapter: IdentityAdapter, intent: LoginIntent, returnTo: string): Promise<LoginStart> {
  if (adapter.viaBrowser) return beginNativeLogin(adapter.provider, intent);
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
    // 제공자 화면에서 뒤로 오면 브라우저가 이 화면을 멈춘 채(단추가 잠긴 채) 되살리기도 한다
    globalThis.addEventListener('pageshow', (event) => {
      if (event.persisted) globalThis.location.reload();
    });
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
  return completeLogin(intent, { provider: adapter.provider, idToken, nonce: nonce ?? undefined });
}

let nativeStarted = false;

/** 이 실행에서 네이티브 로그인을 시작했는지 — 그러면 결과는 시작한 화면이 알린다. 안드로이드가 앱을 껐다 켰으면 false */
export const startedNativeLogin = () => nativeStarted;

async function beginNativeLogin(provider: AuthProvider, intent: LoginIntent): Promise<LoginOutcome> {
  nativeStarted = true;
  let started: { state: string; secret: string };
  try {
    started = await api.startNativeLogin(provider);
  } catch {
    return { kind: 'error' };
  }
  const back = await awaitNativeReturn(started.state, {
    open: () =>
      WebBrowser.openAuthSessionAsync(`${BASE_URL}/auth/native/go?state=${encodeURIComponent(started.state)}`, NATIVE_RETURN_URL),
    listen: (onUrl) => {
      const subscription = Linking.addEventListener('url', ({ url }) => onUrl(url));
      return () => subscription.remove();
    },
    close: () => {
      // 안드로이드는 앱이 브라우저를 닫지 못한다
      if (Platform.OS === 'ios') WebBrowser.dismissAuthSession();
    },
  });
  return back.kind === 'ticket' ? completeLogin(intent, { ticket: back.ticket, secret: started.secret }) : back;
}

// ── 마치기 ──────────────────────────────────────────────────

/** 받은 토큰이나 표로 잇거나 들어간다 */
async function completeLogin(intent: LoginIntent, proof: LoginProof): Promise<LoginOutcome> {
  try {
    if (intent === 'link') {
      const res = await api.linkIdentity(proof);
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
    const res = await api.signInIdentity(proof, Platform.OS);
    await api.adoptSession(res.token, res.userId, { nicknames: !!res.profile?.nicknameState });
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

/** 돌아온 주소 — 페이지 머리 스크립트(+html.tsx)가 앱보다 먼저 옮겨 둔 것. 없으면 지금 주소 */
function returnHref(): string {
  try {
    return globalThis.sessionStorage.getItem(LOGIN_RETURN_KEY) ?? globalThis.location.href;
  } catch {
    // sessionStorage를 못 쓰는 브라우저
    return globalThis.location.href;
  }
}

/** 돌아온 주소를 꺼내고, 옮겨 둔 자리와 주소창에서 지운다 */
function takeReturnHref(): string {
  const href = returnHref();
  try {
    globalThis.sessionStorage.removeItem(LOGIN_RETURN_KEY);
  } catch {
    // 옮겨 두지도 못했다
  }
  globalThis.history.replaceState(null, '', LOGIN_CALLBACK_PATH);
  return href;
}

let lastReturn: LoginReturnOutcome | null = null;

/**
 * 웹 로그인에서 돌아왔을 때 — 앱을 올리기 전에 부른다. 주소에 실려 온 토큰·코드는 곧바로 주소에서 지운다.
 * 결과는 /auth/callback 화면이 takeLoginReturn()으로 꺼내 알리고 시작한 화면으로 돌아간다
 */
export async function finishLoginReturn(): Promise<LoginReturnOutcome> {
  const href = takeReturnHref();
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
    outcome = idToken ? await completeLogin(pending.intent, { provider: pending.provider, idToken, nonce: pending.nonce }) : { kind: 'error' };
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

// ── 네이티브 앱이 연 브라우저 (웹) ──────────────────────────

/** 앱에 넘길 것 — url은 표나 까닭이 실린 pob:// 주소 */
export type NativeHandoffResult = { kind: NativeReturn['kind']; url: string };

let handoff: Promise<NativeHandoffResult> | null = null;

/**
 * 지금 페이지가 네이티브 앱이 연 브라우저의 돌아온 자리인가 — 그렇다면 앱을 올리지 않고(계정도 만들지 않고)
 * NativeHandoff만 그린다. finishLoginReturn보다 먼저 묻는다
 */
export function isNativeHandoff(): boolean {
  return handoff !== null || (isLoginReturn() && readNativeHandoff(returnHref()) !== null);
}

/** 돌아온 토큰·코드를 서버에 내고 앱에 넘길 주소를 만든다. 여러 번 불러도 한 번만 낸다 */
export function finishNativeHandoff(): Promise<NativeHandoffResult> {
  handoff ??= (async () => {
    const read = readNativeHandoff(takeReturnHref());
    const state = read?.state ?? '';
    let result: NativeReturn = { kind: read?.back.kind === 'cancel' ? 'cancel' : 'error' };
    if (read?.back.kind === 'idToken' || read?.back.kind === 'code') {
      const carried = read.back.kind === 'code' ? { code: read.back.code } : { idToken: read.back.idToken };
      result = await api.finishNativeLogin(state, carried).then(
        ({ ticket }): NativeReturn => ({ kind: 'ticket', ticket }),
        (): NativeReturn => ({ kind: 'error' }),
      );
    }
    return { kind: result.kind, url: nativeReturnUrl(state, result) };
  })();
  return handoff;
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
