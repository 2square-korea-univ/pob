import { LOGIN_CALLBACK_PATH, NATIVE_STATE_PREFIX, type WebLoginProvider } from '../../packages/shared/src';

export { type AuthorizeArgs, authorizeUrl, LOGIN_CALLBACK_PATH, type WebLoginProvider } from '../../packages/shared/src';

/**
 * 웹 로그인 (Apple·Google·카카오) — 제공자 화면에서 돌아온 주소 읽기. 화면 주소는 공용 규칙(packages/shared/src/webLogin.ts).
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

export type LoginIntent = 'link' | 'signin';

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
  const kakao = pending.provider === 'kakao';
  const params = kakao ? url.searchParams : hashParams(url);
  if (params.get('state') !== pending.state) return { kind: 'error' };
  return readCarried(params, kakao);
}

const hashParams = (url: URL) => new URLSearchParams(url.hash.replace(/^#/, ''));

/** 제공자가 실어 보낸 것 — ? 뒤의 code(카카오)나 # 뒤의 id_token(Google·Apple). state는 부르는 쪽이 본다 */
function readCarried(params: URLSearchParams, wantsCode: boolean): LoginReturn {
  const error = params.get('error');
  if (error) {
    // 닫기·취소 (Google·카카오 access_denied, Apple user_cancelled_authorize)
    return error === 'access_denied' || error === 'user_cancelled_authorize' ? { kind: 'cancel' } : { kind: 'error' };
  }
  if (wantsCode) {
    const code = params.get('code');
    return code ? { kind: 'code', code } : { kind: 'error' };
  }
  const idToken = params.get('id_token');
  return idToken ? { kind: 'idToken', idToken } : { kind: 'error' };
}

// ── 네이티브 앱이 시작한 로그인 ─────────────────────────────
//
// 앱이 시스템 브라우저로 우리 웹 서버의 로그인을 열고(GET /auth/native/go), 웹의 /auth/callback이 서버에서 받은 표만
// `pob://`에 실어 앱으로 돌려보낸다. 제공자 토큰은 pob://에 싣지 않는다 — 안드로이드에서는 다른 앱도 그 주소를 받을 수 있다.

/** 앱으로 돌아오는 주소 (app.json scheme + expo-router의 /auth/callback) */
export const NATIVE_RETURN_URL = 'pob://auth/callback';

/** 돌아온 주소가 네이티브 앱이 시작한 로그인이면 그 state와 실려 온 것. 웹이 시작한 로그인이면 null */
export function readNativeHandoff(href: string): { state: string; back: LoginReturn } | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  for (const [params, wantsCode] of [[hashParams(url), false], [url.searchParams, true]] as const) {
    const state = params.get('state');
    if (state?.startsWith(NATIVE_STATE_PREFIX)) return { state, back: readCarried(params, wantsCode) };
  }
  return null;
}

/** 웹 페이지가 앱에 돌려주는 것 */
export type NativeReturn = { kind: 'ticket'; ticket: string } | { kind: 'cancel' } | { kind: 'error' };

/** 서버 서명을 뗀 state — 어느 로그인인지는 알아보지만 서버에 다시 낼 수는 없다 */
const unsigned = (state: string) => state.slice(0, state.lastIndexOf('.'));

/** 마치지 못한 로그인의 state는 아직 쓸 수 있으므로 서명을 떼고 싣는다 — 다른 앱이 이 주소를 가로챌 수 있다 */
export function nativeReturnUrl(state: string, back: NativeReturn): string {
  const result: Record<string, string> =
    back.kind === 'ticket' ? { state, ticket: back.ticket } : { state: unsigned(state), error: back.kind === 'cancel' ? 'cancel' : 'failed' };
  return `${NATIVE_RETURN_URL}?${new URLSearchParams(result).toString()}`;
}

/** 앱으로 들어온 주소 — 이 앱이 지금 기다리는 state가 아니면 null (버린다) */
export function readNativeReturn(url: string, state: string): NativeReturn | null {
  if (!url.startsWith(NATIVE_RETURN_URL)) return null;
  const params = new URLSearchParams(url.split('#')[0]!.split('?')[1] ?? '');
  const ticket = params.get('ticket');
  if (params.get('state') !== (ticket ? state : unsigned(state))) return null;
  if (ticket) return { kind: 'ticket', ticket };
  return { kind: params.get('error') === 'cancel' ? 'cancel' : 'error' };
}

/** 브라우저가 닫혔다는 소식 뒤에 돌아온 주소를 더 기다리는 시간 */
export const NATIVE_RETURN_GRACE_MS = 1500;

export interface NativeBrowser {
  /** 로그인 창을 연다 (expo-web-browser openAuthSessionAsync) */
  open(): Promise<{ type: string; url?: string }>;
  /** 앱으로 들어오는 주소를 듣는다. 돌려준 것을 부르면 그만 듣는다 */
  listen(onUrl: (url: string) => void): () => void;
  /** 주소가 창 밖(다른 브라우저)으로 왔을 때 남은 창을 닫는다 */
  close(): void;
}

/**
 * 로그인 창을 열고 돌아온 것을 한 번만 준다. 돌아오는 길이 둘이다: 창이 돌려주는 것과, 앱으로 바로 들어온 주소.
 * 안드로이드는 창이 닫히는 것을 앱이 앞으로 나온 것으로 짐작해서(expo-web-browser 57) 로그인을 마쳤어도 주소보다 먼저
 * dismiss가 올 수 있다 — 그래서 dismiss면 조금 더 듣고 나서 취소로 본다.
 */
export async function awaitNativeReturn(
  state: string,
  browser: NativeBrowser,
  graceMs: number = NATIVE_RETURN_GRACE_MS,
): Promise<NativeReturn> {
  let stop = () => {};
  const arrived = new Promise<NativeReturn>((resolve) => {
    stop = browser.listen((url) => {
      const back = readNativeReturn(url, state);
      if (!back) return;
      resolve(back);
      browser.close();
    });
  });
  const closed = async (): Promise<NativeReturn> => {
    try {
      const result = await browser.open();
      const back = result.url ? readNativeReturn(result.url, state) : null;
      if (back) return back;
      if (result.type !== 'cancel') await new Promise((resolve) => setTimeout(resolve, graceMs));
      return { kind: 'cancel' };
    } catch {
      return { kind: 'error' };
    }
  };
  try {
    return await Promise.race([arrived, closed()]);
  } finally {
    stop();
  }
}
