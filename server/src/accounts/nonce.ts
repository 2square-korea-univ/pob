import crypto from 'node:crypto';

/**
 * 로그인 nonce — 되풀이 막기 (docs/API_SPEC.md "계정 지키기").
 *
 * 앱은 로그인을 시작할 때 서버에서 nonce를 받아(POST /auth/nonce) 제공자 로그인 요청에 싣는다. 제공자는 그 값을
 * id_token의 nonce 클레임에 그대로(웹) 또는 SHA-256 해시로(iOS 네이티브 로그인은 대개 해시를 싣는다) 넣는다.
 * /auth/link·/auth/signin은 그 토큰의 nonce가 서버가 준 값이고, 아직 쓰지 않았고, 끝나지 않았을 때만 받는다 —
 * 새어 나간 id_token을 다른 요청에 다시 내밀어도 그 nonce는 이미 썼으므로 받지 않는다.
 *
 * 서버에 저장하지 않는다: nonce는 `무작위.끝나는때.서명`이고 서명(HMAC-SHA256, 키는 JWT 비밀에서 뽑는다)이 서버가 준
 * 값인지 본다. 쓴 nonce는 끝날 때까지만 메모리에 둔다. 서버를 다시 켜면 그 목록이 비므로, 다시 켠 직후 TTL(10분)
 * 안에서는 같은 토큰이 한 번 더 통할 수 있다 — 그 토큰도 제공자의 끝난 때(exp)와 aud 확인은 그대로 받는다.
 */

export const NONCE_TTL_MS = 10 * 60 * 1000;

export interface NonceIssuer {
  issue(): { nonce: string; expiresAt: string };
  /**
   * 토큰에 실린 nonce 클레임(claim)이 앱이 보낸 nonce(또는 그 SHA-256)와 같고, 서버가 준 값이며, 끝나지 않았고,
   * 처음 쓰는 것이면 쓴 것으로 적고 true. 하나라도 아니면 false (아무것도 적지 않는다)
   */
  consume(nonce: string, claim: string | null): boolean;
}

const sha256Hex = (value: string) => crypto.createHash('sha256').update(value).digest('hex');

/** 길이가 다른 두 글자도 시간 차 없이 견준다 */
function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

export function createNonceIssuer(secret: string, clock: () => number = Date.now): NonceIssuer {
  // JWT 서명 키를 그대로 쓰지 않는다 — 용도를 붙여 따로 뽑는다
  const key = crypto.createHmac('sha256', secret).update('haru-login-nonce').digest();
  const sign = (body: string) => crypto.createHmac('sha256', key).update(body).digest('base64url');
  /** 쓴 nonce → 끝나는 때 (ms) */
  const used = new Map<string, number>();

  const prune = () => {
    const now = clock();
    for (const [nonce, expires] of used) if (expires <= now) used.delete(nonce);
  };

  return {
    issue() {
      const expires = clock() + NONCE_TTL_MS;
      const body = `${crypto.randomBytes(18).toString('base64url')}.${expires}`;
      return { nonce: `${body}.${sign(body)}`, expiresAt: new Date(expires).toISOString() };
    },
    consume(nonce, claim) {
      if (!claim || !(same(claim, nonce) || same(claim, sha256Hex(nonce)))) return false;
      const [rand, expiresText, mac] = nonce.split('.');
      if (!rand || !expiresText || !mac) return false;
      if (!same(mac, sign(`${rand}.${expiresText}`))) return false;
      const expires = Number(expiresText);
      if (!Number.isFinite(expires) || expires <= clock()) return false;
      prune();
      if (used.has(nonce)) return false;
      used.set(nonce, expires);
      return true;
    },
  };
}
