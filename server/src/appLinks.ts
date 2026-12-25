/**
 * 초대 링크(/i/<코드>)를 설치된 앱으로 여는 확인 파일. 운영 주소가 이 파일로 "이 앱이 내 앱"이라고 답해야
 * 아이폰·안드로이드가 링크를 브라우저 대신 앱으로 연다 (docs/NATIVE_RELEASE.md).
 *
 * Team ID와 서명 지문은 스토어 계정이 생긴 뒤에야 나오는 값이라 서버 설정(app.env)으로 받는다. 비밀값이 아니다.
 * 값이 없거나 꼴이 틀리면 null — 그 주소는 404다. 틀린 파일을 내면 기기가 며칠 동안 그 답을 기억한다.
 */

/** app.json의 ios.bundleIdentifier·android.package와 같아야 한다 (web.test.ts가 견준다) */
export const NATIVE_APP_ID = 'com.nobaprotocol.pob';

const TEAM_ID = /^[A-Z0-9]{10}$/;
const SHA256 = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;

export interface AppLinks {
  apple: object | null;
  android: object | null;
}

export function appLinksOf(teamId: string | undefined, sha256s: string | undefined): AppLinks {
  const team = teamId?.trim() ?? '';
  // Play 앱 서명 열쇠와 업로드 열쇠처럼 둘 이상일 수 있다 (쉼표로)
  const prints = (sha256s ?? '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter((s) => SHA256.test(s));
  return {
    apple: TEAM_ID.test(team)
      ? { applinks: { details: [{ appIDs: [`${team}.${NATIVE_APP_ID}`], components: [{ '/': '/i/*' }] }] } }
      : null,
    android: prints.length
      ? [
          {
            relation: ['delegate_permission/common.handle_all_urls'],
            target: { namespace: 'android_app', package_name: NATIVE_APP_ID, sha256_cert_fingerprints: prints },
          },
        ]
      : null,
  };
}
