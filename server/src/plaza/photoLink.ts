import crypto from 'node:crypto';

/**
 * 확인 전 사진을 여는 주소. 광장 사진은 <Image>가 머리글을 못 보내 로그인 없이 열리므로, 운영자가 확인하기 전이거나
 * 숨긴 글의 사진은 서명과 끝나는 때가 붙은 주소로만 준다. 받는 사람은 쓴 사람(자기 글)과 운영자(검수)뿐이다.
 */

const HOUR_MS = 60 * 60 * 1000;

export interface PhotoLinks {
  sign(photoId: string): string;
  allows(photoId: string, key: string | undefined): boolean;
}

export function createPhotoLinks(secret: string, clock: () => number = Date.now): PhotoLinks {
  // JWT 서명 키를 그대로 쓰지 않는다 — 용도를 붙여 따로 뽑는다 (accounts/nonce.ts와 같은 방식)
  const key = crypto.createHmac('sha256', secret).update('haru-plaza-photo').digest();
  const signature = (photoId: string, expires: string) =>
    crypto.createHmac('sha256', key).update(`${photoId}.${expires}`).digest('base64url');

  return {
    // 끝나는 때를 정각에 맞춘다 — 목록을 다시 받아도 한 시간 안에는 같은 주소라 그림을 새로 받지 않는다 (1~2시간 산다)
    sign(photoId) {
      const expires = String((Math.floor(clock() / HOUR_MS) + 2) * HOUR_MS);
      return `/plaza/photos/${photoId}?key=${expires}.${signature(photoId, expires)}`;
    },
    allows(photoId, given) {
      const [expires, sig, ...rest] = (given ?? '').split('.');
      if (!sig || rest.length > 0 || !/^\d{1,15}$/.test(expires) || Number(expires) <= clock()) return false;
      const a = Buffer.from(sig);
      const b = Buffer.from(signature(photoId, expires));
      return a.length === b.length && crypto.timingSafeEqual(a, b);
    },
  };
}
