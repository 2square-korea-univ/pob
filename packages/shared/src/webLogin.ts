/**
 * 제공자(Apple·Google·카카오) 로그인 화면 주소 — 웹은 앱이 바로 열고, 네이티브는 우리 웹 서버가 넘겨 준다
 * (GET /auth/native/go). 어느 쪽이든 `<웹 주소>/auth/callback`으로 돌아온다 (세 콘솔에 등록한 주소).
 * 이메일·이름을 묻지 않는다 — 범위(scope)는 openid뿐이고 Apple은 범위를 비운다.
 */

export type WebLoginProvider = 'apple' | 'google' | 'kakao';

export const LOGIN_CALLBACK_PATH = '/auth/callback';
/** 네이티브 앱이 시작한 로그인의 state 앞머리 — 돌아온 웹 페이지가 이것으로 앱에 넘길 로그인인지 안다 */
export const NATIVE_STATE_PREFIX = 'native.';

export interface AuthorizeArgs {
  clientId: string;
  redirectUri: string;
  nonce: string;
  state: string;
  /**
   * 카카오에 이미 로그인해 있어도 다시 묻는다. 카카오는 동의를 마친 사람에게 화면 없이 코드를 주므로, 부른 앱이
   * 우리 앱인지 알 수 없는 네이티브 로그인은 이것을 켠다
   */
  askAgain?: boolean;
}

export function authorizeUrl(provider: WebLoginProvider, { clientId, redirectUri, nonce, state, askAgain }: AuthorizeArgs): string {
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
        ...(askAgain ? { prompt: 'login' } : {}),
      })}`;
  }
}
