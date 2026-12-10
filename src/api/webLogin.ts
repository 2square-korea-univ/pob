/**
 * 웹 로그인 (Apple·Google·카카오) — 제공자 로그인 화면 주소 만들기와, 돌아온 주소 읽기.
 * React Native에 기대지 않는다 (server/tests/webLogin.test.ts가 읽는다).
 *
 * 앱이 제공자 화면으로 넘어갔다가 `<웹 주소>/auth/callback`으로 돌아온다 (세 콘솔에 등록한 주소). 요청마다
 * state(이 기기에서 시작한 로그인인지)와 nonce(서버가 준 되풀이 막기 값, server/src/accounts/nonce.ts)를 싣는다.
 * 앱은 이메일·이름을 묻지 않는다 — 범위(scope)는 openid뿐이고 Apple은 범위를 비운다.
 *
 * - Google: OIDC 암묵 흐름 `response_type=id_token` → 주소 # 뒤에 id_token
 * - Apple: Sign in with Apple JS 흐름 `response_type=code id_token`, `response_mode=fragment` → # 뒤에 id_token
 *   (범위를 비워야 fragment를 쓸 수 있다). aud는 Services ID
 * - 카카오: 인가 코드 `response_type=code` → ? 뒤에 code. 서버가 id_token으로 바꾼다 (POST /auth/kakao/token)
 */

export type WebLoginProvider = 'apple' | 'google' | 'kakao';
export type LoginIntent = 'link' | 'signin';

export const LOGIN_CALLBACK_PATH = '/auth/callback';
/** 돌아온 주소(토큰·코드가 실린 것)를 앱이 뜨기 전에 옮겨 두는 자리 — 웹 sessionStorage (그 탭에서만, 읽으면 지운다) */
export const LOGIN_RETURN_KEY = 'haru.auth.return';

/**
 * 웹 페이지 머리의 첫 스크립트 (+html.tsx) — 앱 번들보다 먼저 돈다. 로그인에서 돌아온 주소면 그 주소를 옮겨 두고
 * 주소창에서 토큰·코드를 지운다. 앱이 뜬 뒤에 지우면 화면 길잡이(expo-router)가 처음 읽은 주소(# 포함)를 다시 써서
 * 토큰이 주소와 방문 기록에 남는다.
 */
export function loginReturnScript(): string {
  return `(function(){try{var l=location;if(l.pathname===${JSON.stringify(LOGIN_CALLBACK_PATH)}&&(l.hash||l.search)){sessionStorage.setItem(${JSON.stringify(LOGIN_RETURN_KEY)},l.href);history.replaceState(null,'',l.pathname)}}catch(e){}})();`;
}
/** 넘어가서 돌아오기까지 기다리는 시간 — 서버 nonce(10분)와 같다 */
export const LOGIN_PENDING_TTL_MS = 10 * 60 * 1000;

export interface AuthorizeArgs {
  clientId: string;
  redirectUri: string;
  nonce: string;
  state: string;
}

export function authorizeUrl(provider: WebLoginProvider, { clientId, redirectUri, nonce, state }: AuthorizeArgs): string {
  const q = (params: Record<string, string>) => new URLSearchParams(params).toString();
  switch (provider) {
    case 'google':
      return `https://accounts.google.com/o/oauth2/v2/auth?${q({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'id_token',
        scope: 'openid',
        nonce,
        state,
        prompt: 'select_account',
      })}`;
    case 'apple':
      return `https://appleid.apple.com/auth/authorize?${q({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code id_token',
        response_mode: 'fragment',
        nonce,
        state,
      })}`;
    case 'kakao':
      return `https://kauth.kakao.com/oauth/authorize?${q({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid',
        nonce,
        state,
      })}`;
  }
}

/** 로그인을 시작할 때 이 기기에 적어 두는 것 — 돌아와서 이어 간다 */
export interface PendingLogin {
  provider: WebLoginProvider;
  intent: LoginIntent;
  nonce: string;
  state: string;
  redirectUri: string;
  /** 다 끝나면 돌아갈 화면 */
  returnTo: string;
  /** 시작한 때 (ms) */
  at: number;
}

export function parsePending(value: string | null): PendingLogin | null {
  if (!value) return null;
  try {
    const p = JSON.parse(value) as Partial<PendingLogin>;
    const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
    if (!(p.provider === 'apple' || p.provider === 'google' || p.provider === 'kakao')) return null;
    if (!(p.intent === 'link' || p.intent === 'signin')) return null;
    if (!text(p.nonce) || !text(p.state) || !text(p.redirectUri) || typeof p.at !== 'number') return null;
    return { provider: p.provider, intent: p.intent, nonce: p.nonce, state: p.state, redirectUri: p.redirectUri, returnTo: safeReturnTo(p.returnTo), at: p.at };
  } catch {
    return null;
  }
}

/** 돌아갈 화면은 이 앱 안의 길만 (다른 주소로 내보내지 않는다) */
export function safeReturnTo(value: unknown): string {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !value.startsWith(LOGIN_CALLBACK_PATH) ? value : '/';
}

/** 돌아온 주소에서 읽은 것. 사용자가 닫았거나 제공자가 거절했으면 error */
export type LoginReturn =
  | { kind: 'idToken'; idToken: string }
  | { kind: 'code'; code: string }
  | { kind: 'cancel' }
  | { kind: 'error' };

/**
 * 돌아온 주소(전체 href)를 읽는다 — state가 시작한 로그인과 같고 10분 안이어야 한다.
 * Google·Apple은 # 뒤, 카카오는 ? 뒤에 싣는다.
 */
export function readLoginReturn(href: string, pending: PendingLogin | null, now: number): LoginReturn {
  if (!pending || now - pending.at > LOGIN_PENDING_TTL_MS || now < pending.at - 60_000) return { kind: 'error' };
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return { kind: 'error' };
  }
  const params = pending.provider === 'kakao' ? url.searchParams : new URLSearchParams(url.hash.replace(/^#/, ''));
  if (params.get('state') !== pending.state) return { kind: 'error' };
  const error = params.get('error');
  if (error) {
    // 닫기·취소 (Google·카카오 access_denied, Apple user_cancelled_authorize)
    return error === 'access_denied' || error === 'user_cancelled_authorize' ? { kind: 'cancel' } : { kind: 'error' };
  }
  if (pending.provider === 'kakao') {
    const code = params.get('code');
    return code ? { kind: 'code', code } : { kind: 'error' };
  }
  const idToken = params.get('id_token');
  return idToken ? { kind: 'idToken', idToken } : { kind: 'error' };
}
