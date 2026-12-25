import crypto from 'node:crypto';

/**
 * 확인 전 사진을 여는 주소. 광장 사진은 <Image>가 머리글을 못 보내 로그인 없이 열리므로, 모두에게 보이는 사진이
 * 아니면 서명과 끝나는 때가 붙은 주소로만 준다. 쓴 사람 것과 운영자 것은 서명이 다르다 — 숨은 글이나 정지된
 * 사람의 사진은 쓴 사람 주소로 열리지 않아서, 파일을 지우지 않고도 밖으로 퍼지는 것을 끊을 수 있다.
 */

const HOUR_MS = 60 * 60 * 1000;

export type PhotoReader = 'author' | 'admin';

export interface PhotoLinks {
  sign(photoId: string, reader: PhotoReader): string;
  /** 이 서명을 받은 사람. 틀리거나 끝났으면 null */
  readerOf(photoId: string, key: string | undefined): PhotoReader | null;
}

export function createPhotoLinks(secret: string, clock: () => number = Date.now): PhotoLinks {
  // JWT 서명 키를 그대로 쓰지 않는다 — 용도를 붙여 따로 뽑는다 (accounts/nonce.ts와 같은 방식)
  const key = crypto.createHmac('sha256', secret).update('haru-plaza-photo').digest();
  const signature = (photoId: string, reader: PhotoReader, expires: string) =>
    crypto.createHmac('sha256', key).update(`${reader}.${photoId}.${expires}`).digest('base64url');

  return {
    // 끝나는 때를 정각에 맞춘다 — 목록을 다시 받아도 한 시간 안에는 같은 주소라 그림을 새로 받지 않는다 (1~2시간 산다)
    sign(photoId, reader) {
      const expires = String((Math.floor(clock() / HOUR_MS) + 2) * HOUR_MS);
      return `/plaza/photos/${photoId}?key=${expires}.${signature(photoId, reader, expires)}`;
    },
    readerOf(photoId, given) {
      const [expires, sig, ...rest] = (given ?? '').split('.');
      if (!sig || rest.length > 0 || !/^\d{1,15}$/.test(expires) || Number(expires) <= clock()) return null;
      const a = Buffer.from(sig);
      const signedFor = (reader: PhotoReader) => {
        const b = Buffer.from(signature(photoId, reader, expires));
        return a.length === b.length && crypto.timingSafeEqual(a, b);
      };
      return (['author', 'admin'] as const).find(signedFor) ?? null;
    },
  };
}
