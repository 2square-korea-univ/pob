# 아이폰·안드로이드 앱 (NATIVE_RELEASE)

스토어에 올리는 앱의 정한 값, 서명 없이 배포용 빌드를 만드는 법, 초대 링크를 설치된 앱으로 여는 연결. 네이티브 폴더(`ios/`, `android/`)는 커밋하지 않고 `app.json`에서 그때마다 만든다.

## 정한 값 (`app.json`)

| 항목 | 값 | 규칙 |
| --- | --- | --- |
| 이름 | 하루던전 | 홈 화면 이름. 스토어 이름과 같게 둔다 |
| 앱 식별자 | `com.nobaprotocol.pob` (iOS 번들 ID, Android 패키지) | 스토어에 처음 올린 뒤에는 바꾸지 못한다. 서버의 `NATIVE_APP_ID`(`server/src/appLinks.ts`)와 같아야 하고 `server/tests/web.test.ts`가 견준다 |
| 버전 | `1.0.0` | 사용자에게 보이는 번호. 스토어에 나간 뒤 다음 심사는 더 큰 번호로 |
| 빌드 번호 | iOS `buildNumber`, Android `versionCode` | **올릴 때마다 둘 다 1씩** 올린다. 심사에서 떨어진 번호도 다시 쓰지 않는다. 두 앱의 번호를 같게 둔다 |
| 기기 | 아이폰·안드로이드 휴대폰, 세로 | `supportsTablet: false`. 아이패드에서는 아이폰 크기로 뜬다 |
| 언어 | 한국어 | iOS 개발 언어가 `ko`라 사진 고르기 같은 시스템 화면도 한국어로 뜬다 |
| 수출 규정 | `usesNonExemptEncryption: false` | HTTPS와 기기 키체인만 쓴다. 따로 만든 암호화를 넣으면 다시 본다 |
| 주소 스킴 | `pob` | |
| API 주소 | 배포용 빌드는 `https://pob.nobaprotocol.com/api` | `src/api/client.ts`. 개발은 `localhost:8787`, `EXPO_PUBLIC_API_BASE_URL`이 있으면 그 값. **배포용 묶음도 저장소 뿌리의 `.env`를 읽으므로** 빌드할 때 이 값을 직접 준다(아래) |

아이콘은 `python3 scripts/pwa/make_icons.py`가 윤슬 원본에서 만든다(웹 아이콘과 같은 그림).

## 권한

| 권한 | 쓰는 곳 | 거절하면 |
| --- | --- | --- |
| 카메라 | 셀카로 내 캐릭터 그리기. Android에서 필수 장치로 적지 않아 카메라 없는 기기에도 깔린다 | 머리·옷 색 고르기로 넘어간다 |
| 사진 | 광장 글 사진. 시스템 사진 고르기 화면이라 권한을 묻지 않는다 | 고르지 않고 닫으면 사진 없이 올린다 |
| 저장소 쓰기 (Android 9 이하만) | 카메라를 열 때 `expo-image-picker`가 같이 묻는다 (`scripts/with-android-camera.js`) | 카메라와 같다 |

알림·위치·연락처·녹음은 쓰지 않는다. 라이브러리가 끼워 넣는 권한은 `android.blockedPermissions`로 막는다. 알림(POB-41)을 붙일 때는 이 목록에서 `POST_NOTIFICATIONS`를 뺀다.

## 개인정보 매니페스트 (iOS)

`ios.privacyManifests`에 앱이 모으는 자료 종류를 적는다. 추적은 없다. App Store Connect의 "앱이 수집하는 개인정보" 답과 같아야 하므로, 모으는 자료가 늘면 셋(여기, 콘솔 답, `src/components/legal/legalDocs.ts`)을 같이 고친다. 친구 관계를 저장하는 `social` 스위치를 켤 때는 연락처(`NSPrivacyCollectedDataTypeContacts`, 친구 목록이 여기 들어간다)를 더한다. 라이브러리가 쓰는 시스템 기능의 까닭은 `pod install`이 모아 넣는다.

코드가 바뀌면 함께 뺄 것:

| 적은 것 | 까닭 | 빼도 되는 때 |
|---|---|---|
| 기타 콘텐츠·피트니스의 "타사 광고" | 광장 광고를 기록에서 찾은 취미로 고른다 (`server/src/plaza/routes.ts`의 `pickAd`). **제출 전에 빼야 한다** — App Store 심사 지침 5.1.3(i)은 피트니스 자료를 광고에 쓰지 못하게 한다 | 광고를 고를 때 기록 취미를 쓰지 않을 때 |
| 기타 자료의 "타사 광고" | 광장에서 고른 취미로도 광고를 고른다 | 고른 취미도 쓰지 않을 때 |
| 결제 정보 | 본문에 계좌번호를 쓰면 연락 칸에 적으라고 안내한다 (`packages/shared/src/plaza.ts`의 `plazaProblemMessage`) | 안내와 약관이 계좌번호를 적지 말라고 바뀔 때 |

## 서명 없이 배포용 빌드 보기

가상 기기용이다. 스토어에 올리는 파일은 서명 키가 있어야 만든다.

```bash
npm ci && CI=1 npx expo prebuild        # ios/·android/를 만든다. package.json의 ios·android 줄이 바뀌면 되돌린다
export EXPO_PUBLIC_API_BASE_URL=https://pob.nobaprotocol.com/api   # 셸 값이 .env보다 먼저다. CI는 켜지 않는다(묶음 캐시를 비우지 않게 된다)

# 아이폰 시뮬레이터 (임시 서명 "-". 서명을 아예 끄면 키체인을 못 써서 로그인 토큰이 저장되지 않는다)
xcodebuild -workspace ios/app.xcworkspace -scheme app -configuration Release -sdk iphonesimulator \
  -derivedDataPath ios/build -destination 'generic/platform=iOS Simulator' CODE_SIGN_IDENTITY=- DEVELOPMENT_TEAM= build

# 안드로이드 에뮬레이터 (틀에 든 debug 서명. JDK 17). Gradle은 주소가 바뀐 것을 모르니 앞 묶음을 지우고 만든다
rm -rf android/app/build/generated/assets
(cd android && ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a)

# 앱에 들어간 서버 주소 확인. 운영 주소 한 줄만 나와야 한다
grep -aoE 'https?://[a-z0-9.:]+/api|http://localhost:(8787|18344)' ios/build/Build/Products/Release-iphonesimulator/app.app/main.jsbundle | sort -u
unzip -p android/app/build/outputs/apk/release/app-release.apk assets/index.android.bundle | grep -aoE 'https?://[a-z0-9.:]+/api|http://localhost:(8787|18344)' | sort -u
```

배포용 안드로이드 앱은 `http://` 서버에 붙지 않는다. 로컬 서버로 볼 때만 만들어진 `android/app/src/main/AndroidManifest.xml`에 `android:usesCleartextTraffic="true"`를 넣는다(커밋되지 않는 폴더다). 로컬 주소로 만든 뒤에는 배포용을 꼭 다시 만들고 주소를 확인한다.

## 초대 링크를 앱으로 열기

`https://pob.nobaprotocol.com/i/<코드>`를 누르면 앱이 있는 기기는 앱으로, 없으면 브라우저로 열린다. 운영 주소가 두 파일로 "이 앱이 내 앱"이라고 답해야 한다(`server/src/appLinks.ts`).

| 파일 | `app.env` 값 | 어디서 |
| --- | --- | --- |
| `/.well-known/apple-app-site-association` | `APPLE_TEAM_ID` (영문 대문자·숫자 10자) | Apple Developer 계정의 Membership details |
| `/.well-known/assetlinks.json` | `ANDROID_APP_SHA256` (`AA:BB:…` 32칸, 여럿이면 쉼표) | Play Console의 앱 서명 키 SHA-256 지문. 새 앱은 지문이 셋이니 모두 적는다. 업로드 키 지문이 아니다 |

- 비밀값이 아니다. 값이 없거나 꼴이 틀리면 404다.
- 넣은 뒤 앱 컨테이너를 다시 만든다(`docs/OPERATIONS.md` "번역 바꾸기"의 명령). 시작 로그의 "초대 링크로 앱 열기" 줄(켜졌는지, 지문 수)과 두 주소로 확인한다.
- 아이폰은 앱을 깔거나 업데이트할 때 Apple을 거쳐 파일을 받아 간다. 값을 넣기 전에 깐 앱은 다시 깔아야 한다.
- 앱 안에서는 `src/app/i/[code].tsx`가 받는다. `social` 스위치가 꺼져 있으면 "지금은 초대를 열 수 없어요"만 보인다. 친구 화면(POB-39)은 이 화면을 이어 쓴다.
- 앱이 보내는 초대 글에 링크가 들어가려면 서버의 `PUBLIC_WEB_URL`이 있어야 한다. 비어 있으면 앱은 코드만 보낸다(`src/components/reward/InviteCard.tsx`). 이 값만 넣어서는 앱의 로그인이 켜지지 않는다.

## 앱의 로그인은 꺼 둔다

네이티브 로그인은 서버의 `AUTH_NATIVE_LOGIN=true`로 따로 켜고, 기본은 꺼짐이다. 지금은 켜지 않는다. 같은 기기의 다른 앱이 이 로그인을 시작해 남의 계정에 들어갈 수 있고, 웹에서만 로그인한 사람도 해당한다(`docs/API_SPEC.md` "남는 위험").

켜기 전에 할 일:

1. 돌아오는 주소를 `pob://`에서 https 앱 링크로 바꾼다(POB-47). 위의 두 확인 파일이 있어야 한다.
2. 앱을 띄운 채 다른 계정으로 바꿀 때 못 보낸 기록이 섞이지 않게 한다(POB-46).
3. 아이폰은 Apple 로그인을 함께 켠다(App Store 심사 지침 4.8).
4. `/delete-account`와 `/support`의 글을 고친다(아래 "앱 밖 웹 페이지").

## 앱 밖 웹 페이지

정적 파일이라 앱·로그인·나이 확인 없이 열린다. 스토어 등록 정보에 이 주소를 넣는다.

| 주소 | 내용 |
| --- | --- |
| `/delete-account` | 계정 지우는 순서 셋: 앱 안, 웹에서 로그인한 적이 있으면 웹, 둘 다 안 되면 메일 |
| `/support` | 문의 메일 |
| `/privacy`, `/terms` | 처리방침, 약관. 웹 빌드 때 `scripts/pwa/legal-pages.mjs`가 앱과 같은 글(`legalDocs.ts`)에서 뽑는다. 앱 화면 `/legal/privacy`는 처음 온 사람에게 나이 확인을 먼저 띄우므로 스토어에는 이 주소를 쓴다 |
| `/privacy/next`, `/terms/next` | 바뀔 처리방침, 약관 전문(`legalNext.ts`). 시행일 전에는 `/privacy`, `/terms` 맨 위의 바뀌는 내용에서 연다. 시행되면 서버가 `/privacy`, `/terms`에 바뀐 전문을 내고 이 주소는 그리로 보낸다(다시 빌드하지 않는다) |

`/delete-account`의 단추 이름은 앱 화면의 이름을 그대로 적은 것이다. 이름을 바꾸면 같이 고친다(`server/tests/helpPages.test.ts`가 견준다). 아이폰·안드로이드 앱에는 아직 로그인이 없어, 앱만 쓴 사람이 앱을 지우면 웹으로는 지울 수 없고 메일이 길이다. 네이티브 로그인을 켤 때 두 페이지의 글을 고친다.

### 메일로 온 계정 삭제 요청

처음·마지막으로 쓴 날과 기록·계획 속 낱말로 계정을 찾는다. 원문은 보여 주지 않는다. 운영 컨테이너 안에서 돌린다.

```bash
set +o history     # 메일에 적힌 낱말이 셸 기록에 남지 않게
docker compose -p pob exec app node dist/account-admin.js find 2026-12-01 2026-12-20 한강 자전거
docker compose -p pob exec app node dist/account-admin.js delete <계정 번호> --yes   # 되돌릴 수 없다
```

- **하나만 나와도 바로 지우지 않는다.** "퇴근", "운동" 같은 흔한 낱말은 남의 계정 하나만 맞을 수 있다. 기록을 몇 개쯤 남겼는지 메일로 묻고 나온 수와 견준다.
- 둘 이상이면 낱말을 더 받아 하나로 좁힌다. 좁혀지지 않으면 지우지 않는다.
- 로그인을 이은 계정이면 메일로 지우지 않고, 웹에서 로그인해 직접 지우도록 안내한다.
- 메일을 받은 날부터 7일 안에 지우고 답장한다(`/delete-account`에 적은 기간).

## 제출 전에 고칠 글

처리방침과 약관은 법무 확인 전 초안이라 두 페이지와 앱 화면에 "출시 전 초안", 약관에 "시험 운영 중"이라고 나온다. App Store 심사 지침 2.1·2.2는 임시 글과 시험판을 받지 않는다. 법무 확인이 끝나면 `legalDocs.ts`의 `LEGAL_DRAFT_NOTE`와 약관의 "시험 운영 중" 두 문장, `LEGAL_UPDATED`를 고친 다음 제출한다.
