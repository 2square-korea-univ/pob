/**
 * 광장 사진을 여는 주소와 머리글. 운영자가 확인하기 전 사진은 서버가 쓴 사람에게만 주므로 로그인 토큰을 함께 보낸다 —
 * 주소만으로는 열리지 않는다. 확인한 사진에는 토큰을 싣지 않는다.
 * RN에 기대지 않는 모듈이라 서버 검사(server/tests/plazaForm.test.ts)가 바로 부른다.
 */
import type { PlazaPhoto } from '../../../packages/shared/src';

export interface PhotoSource {
  uri: string;
  headers?: { Authorization: string };
}

/** token이 아직 없으면(기기에서 읽는 중) 확인 전 사진은 부르지 않는다 */
export function photoSource(baseUrl: string, photo: Pick<PlazaPhoto, 'path' | 'pending'>, token: string | null): PhotoSource | null {
  const uri = `${baseUrl}${photo.path}`;
  if (!photo.pending) return { uri };
  return token ? { uri, headers: { Authorization: `Bearer ${token}` } } : null;
}
