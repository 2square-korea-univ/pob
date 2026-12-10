/**
 * 카카오 웹 로그인의 코드 바꾸기 (POST /auth/kakao/token). 카카오는 웹 로그인에서 id_token을 바로 주지 않고
 * 인가 코드를 주므로, 서버가 그 코드를 카카오 토큰 주소에서 id_token으로 바꿔 앱에 돌려준다. 앱은 그 id_token을
 * 다른 제공자와 똑같이 /auth/link·/auth/signin에 낸다 — 확인(서명·aud·nonce)은 그때 한다.
 *
 * client_id는 KAKAO_CLIENT_IDS의 첫 id(REST API 키), client_secret은 KAKAO_CLIENT_SECRET(카카오 콘솔에서 켰을 때만,
 * 값은 서버 환경변수에만). 함께 받는 카카오 access·refresh 토큰은 쓰지 않고 버린다 — 카카오 API를 부르지 않는다.
 */

export type KakaoExchange = (code: string, redirectUri: string) => Promise<string | null>;

export interface KakaoExchangeConfig {
  restApiKey: string;
  clientSecret?: string;
  fetch?: typeof fetch;
}

const KAKAO_TOKEN_URL = 'https://kauth.kakao.com/oauth/token';
const TIMEOUT_MS = 8000;

/** 코드 → id_token. 카카오가 거절하거나 닿지 않으면 null */
export function createKakaoExchange({ restApiKey, clientSecret, fetch: doFetch = fetch }: KakaoExchangeConfig): KakaoExchange {
  return async (code, redirectUri) => {
    const form = new URLSearchParams({ grant_type: 'authorization_code', client_id: restApiKey, redirect_uri: redirectUri, code });
    if (clientSecret) form.set('client_secret', clientSecret);
    try {
      const res = await doFetch(KAKAO_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' },
        body: form.toString(),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { id_token?: unknown };
      return typeof body.id_token === 'string' && body.id_token ? body.id_token : null;
    } catch {
      return null;
    }
  };
}
