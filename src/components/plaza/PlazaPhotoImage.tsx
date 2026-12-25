import { Image, type ImageProps } from 'expo-image';
import React, { useEffect, useMemo, useState } from 'react';

import { BASE_URL, sessionToken } from '@/api/client';
import type { PlazaPhoto } from '../../../packages/shared/src';

import { photoSource } from './photoSource';

/** 서버에 있는 광장 사진 한 장. 확인 중인 내 사진은 로그인 토큰과 함께 부르고 기기에 저장해 두지 않는다 */
export function PlazaPhotoImage({ photo, ...props }: Omit<ImageProps, 'source' | 'cachePolicy'> & { photo: PlazaPhoto }) {
  const { path, pending } = photo;
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    if (!pending) return;
    let alive = true;
    sessionToken().then(
      (value) => alive && setToken(value),
      () => undefined, // 기기에서 토큰을 읽지 못하면 빈 사진 칸으로 둔다
    );
    return () => {
      alive = false;
    };
  }, [pending, path]);
  // 웹의 expo-image는 source가 새 객체일 때마다 다시 받는다
  const source = useMemo(() => photoSource(BASE_URL, { path, pending }, token), [path, pending, token]);
  return <Image {...props} source={source} cachePolicy={pending ? 'memory' : 'disk'} />;
}
