# 하루던전 (HaruDungeon) — 프로젝트 컨텍스트

이 문서는 이후 세션에서 이 저장소를 다루는 Claude Code를 위한 영속 컨텍스트입니다. 상세 스펙은 `docs/` 폴더를 참고하세요.

## 앱 컨셉 (한 줄 요약)

AI가 사용자의 짧은 일상 기록(한 문장이어도 충분)을 아늑한(cozy) 판타지 모험 일지로 변환해주는 게이미피케이션 라이프로깅 SNS. 매일이 RPG 모험담이 된다 — 서사, 칭호, 스탯 변화, XP/재화, 전리품 드랍이 따라온다.

감정적 약속: **"별거 아닌 하루도 이야기로 만들 수 있구나."** 지치고 실패하고 게으른 하루도 기억할 가치가 있는 모험으로 대접받아야 한다.

## 제품 원칙 (변경 시 반드시 확인)

1. **기록 부담 최소화** — 한 문장만 써도 만족스러운 결과가 나와야 한다.
2. **성취만 보상하지 않는다** — 휴식·회복·실패·재도전도 XP/전리품 대상. "회복도 성장입니다."
3. **취미로 이어지는 광장, 비교는 없다** — 광장은 기록에서 자란 취미(러닝·통기타 등)로 모임·대회·중고 거래·과외를 이어 준다. 운영은 광고 기반이고, 광고는 "광고" 표시와 광고주를 카드 맨 앞에 둔다. **광고를 누르거나 사도 경험치·능력치·전리품은 달라지지 않는다**(보상은 기록에서만). 순위·리더보드·인원 비교 문구는 금지.
4. **원본과 공유 카드는 분리** — raw 기록은 기본 비공개. 공유는 sanitize된 판타지 요약만.
5. **AI는 진단하지 않는다** — 정신건강 진단 언어 절대 금지. 부드러운 해석만 허용.

카피 톤 상세 규칙은 `docs/PRIVACY_AND_SAFETY.md`와 `docs/PRODUCT_SPEC.md`를 반드시 따를 것. 금지 표현(예: "당신은 우울합니다", "레벨이 낮습니다", "생산성이 부족합니다") 사용 절대 금지.

## 정보 구조 (시안 F, 2026-12-04)

하단 탭 5개: **오늘 / 계획 / 광장 / 캐릭터 / 일지**. 탭 밖 쌓인 화면은 기록 결과(`adventure/[id]`)와 개발용 `dev/hero`.
주 플로우: 오늘 한 줄 입력 → 기록 결과(보낸 한 줄이 판타지 제목·서사로 번역되는 장면이 주인공이고, 윤슬 모습이 바뀌고, 이번 기록의 전리품·별가루가 발밑에 떨어져 눌러서 줍는다. 번역은 서버가 뒤이어 채워서 모습·얻은 것이 먼저 나온다 — `docs/GAME_SYSTEM.md` 12절) → "나만 보기로 저장"(일지로) 또는 "공유 카드 만들기"(광장에 sanitize된 판타지 요약만). **고르지 않고 떠나면(닫기·뒤로) 나만 보기로 저장**하고, 줍지 않은 전리품도 가방에 들어간다.
가방은 탭이 아니다: 캐릭터 화면 "최근 전리품" 선반(새로 들어온 것은 연두 점) → 누르면 가방 시트. 탭으로 올릴지는 써 보고 다시 정한다.

**광장 글** (2026-12-08): 광장 카드는 사용자가 직접 올린 모임·대회·중고·과외 글이다(목업 없음). 동네는 시·군·구만(처음 열 때 한 번 고르기, GPS 없음), 찾기 차례는 내 동네·내 취미 먼저 그다음 새 글(인기·순위 없음). 연락 방법은 "연락하기"를 누른 로그인 사용자에게만(첫 안전 안내), 본문의 전화·계좌·오픈채팅은 막고 연락 칸으로. 사진은 서버가 EXIF·GPS를 지운다. 신고 3건이면 숨김 → 운영자 검수(`ADMIN_TOKEN`, `npm run plaza:admin`), 차단은 서로 안 보임. 글·연락·광고는 보상을 바꾸지 않는다. 규칙 `packages/shared/src/plaza.ts`, 서버 `server/src/plaza/`, 앱 `src/app/plaza/`·`src/components/plaza/`, 문서 `docs/PRODUCT_SPEC.md` 6.4·`docs/PRIVACY_AND_SAFETY.md` 7절.

**튜토리얼 "윤슬과 첫 하루"** (흐름 2026-12-10): 새 계정은 노말 테마 Lv 1·빈 가방·예시 기록 3개로 시작하고, 첫 하루 화면(`src/app/first-day.tsx`)이 한 화면에 하나씩 이끈다 — 셀카(자리) → "조금 전까지 뭐 하다 왔어?" 한 줄(평소 기록 엔진) → 결과에서 떨어진 것 줍기 → "이따가 뭐 할 거야?" 한 줄(늘 계획, 고르는 칸 없이) → 언제부터 언제까지 → 레벨업(셋째 단계에서 서버가 첫 하루 경험치 300) → 첫 레벨업 선물(보상 자리, 아래 문단) → 오늘 탭 옷장 해금(테마 고르기). 단계는 `record`·`result`·`plan` 셋. 셀카 캐릭터와 첫 레벨업 보상은 `src/components/tutorial/slots/`의 자리로만 끼우고, 비어 있으면 건너뛰고 지금 윤슬을 그린다. "나중에"로 접으면 오늘 탭 한 줄로 다시 연다. 진행은 `profiles.tutorial_json`·`POST /me/tutorial`(공용 규칙 `packages/shared/src/tutorial.ts`, 앱 `src/state/Tutorial.tsx`), 자세한 것은 `docs/GAME_SYSTEM.md` 16절.

**첫 레벨업 선물** (2026-12-11): 첫 레벨업(Lv 2 또는 튜토리얼을 마침)에 한 번 — 아공간 주머니(가방 맨 위 "특별한 물건" 칸, 가방 칸 수와 상관없다)·겨울 코트(윤슬이 입는 옷, `assets/themes/<테마>/hero-coat/`, 테마 묶음 `outfit`)·일주일 경험치 버프권(기록 경험치 1.5배, 연속 기록·계획·의뢰 보너스에는 곱하지 않는다). 버프권은 **로그인(익명 계정에 Apple·Google·카카오 잇기, `POST /auth/link`)해야 받고** 그 전에는 "로그인하면 받기"로 보관한다. 로그인 뒤 친구 초대(코드·`/i/<코드>` 링크), 파티는 아직 없어 숨긴다. 첫 하루 흐름의 보상 자리(`src/components/tutorial/slots/reward.tsx`)가 띄우고, 놓친 계정은 오늘 탭 윤슬 옆 주머니. 규칙 `packages/shared/src/firstReward.ts`, 서버 `server/src/routes/account.ts`·`server/src/accounts/`·`server/src/social/`, 앱 `src/state/FirstReward.tsx`·`src/components/reward/`, 문서 `docs/GAME_SYSTEM.md` 24절·`docs/API_SPEC.md` "계정 지키기". 로그인 키(`APPLE_CLIENT_IDS` 등)가 없는 제공자는 단추가 나오지 않는다 — 개발 서버만 `AUTH_DEV_LOGIN=true`. 웹 로그인(2026-12-11)은 제공자 화면에 다녀와 `/auth/callback`으로 돌아오고(state·서버 nonce, 범위 openid뿐, 카카오는 서버가 코드를 바꾼다 — `src/api/webLogin.ts`·`src/state/login.ts`·`server/src/accounts/`), 앱 맨 바깥이 계정을 올리기 전에 마저 한다. 다른 기기에서는 "다른 기기 기록 불러오기"(나이 확인 화면·캐릭터 화면 맨 아래, `POST /auth/signin`)로 그 계정에 들어간다. 콘솔·키 자리는 `docs/OPERATIONS.md` "로그인". 네이티브 앱(iOS·Android)은 시스템 브라우저로 그 웹 로그인에 다녀와 표만 들고 `pob://`로 돌아온다(`server/src/accounts/nativeLogin.ts`). 네이티브 로그인은 `AUTH_NATIVE_LOGIN=true`로 따로 켜고 **기본은 꺼짐** — 다른 앱이 시작한 로그인을 가려내지 못해 https 앱 링크로 바꾸기 전(POB-47)에는 켜지 않는다. `PUBLIC_WEB_URL`만으로는 켜지지 않는다.

**나이 구간** (2026-12-25, 바뀐 약관의 시행일부터 — 그 전에는 받지도 묻지도 않는다): 만 14세 미만·만 14~18세·만 19세 이상을 스스로 고른다(`users.age_band`, 위로만). 규칙은 `packages/shared/src/age.ts` 한곳(`canFriendRequest`·`searchableBy`·`needsGuardianConsent`·`canHostOffline`·`canReadPlaza`·`canWritePlaza` 등)이고 서버가 판단한다(`server/src/middleware/ageGate.ts`). 새 사용자는 계정을 만들기 전에, 전부터 쓰던 사람은 다음에 켤 때 고른다. 고르기 전에는 친구·파티·광장 글쓰기·연락·공유만 막는다. 만 14세 미만은 보호자 동의가 생기기 전까지 "보호자 동의 준비 중" 화면에서 멈추고, 그 기록은 동의해도 해외 AI로 보내지 않으며 광장은 닫혀 있다. 과외 글은 만 19세 이상만 — 만 14~18세의 옛 과외 글은 본인에게만 보인다(`showsPlazaPost`). 이 버전보다 앞으로 되돌리면 나이 보호가 풀린다(`docs/OPERATIONS.md` "되돌리기"). 표와 시행 전 동작은 `docs/API_SPEC.md` "나이 구간".

**내 캐릭터** (2026-12-11): 첫 하루 맨 앞에서 셀카를 찍으면 서버가 OpenAI 이미지(`gpt-image-2`, 한 번 $0.064·30초)로 윤슬 그림체의 여섯 모습을 한 장에 그려 잘라 두고(`server/src/avatar/`, 견본 `server/avatar-kit/`), 앱은 여섯 장을 다 받은 뒤 노말 테마의 윤슬 그림만 바꿔 끼운다(`src/state/Avatar.tsx` → `ThemeProvider`의 `hero`). 거절·시늉·실패·상한이면 머리·옷 색 고르기. 첫 레벨업 코트를 입으면 코트 차림 여섯 모습(`coatKey`)으로 그린다 — 셀카 캐릭터는 셀카 뒤에 이어 한 번 더 그리고(같은 하루 몫, 안 되면 지금 모습), 고르기 캐릭터는 코트 차림 윤슬의 색을 바꾼다. 사진은 메모리에서만 쓰고 버린다, 셀카로 세 번까지, 셀카 몫 하루 $2(전체 $5 안). 자리 `src/components/avatar/`·`slots/selfie.tsx`, `docs/GAME_SYSTEM.md` 25절·`docs/PRIVACY_AND_SAFETY.md` 9절.

**외부 AI로 보내기 전에 묻기** (2026-12-25, POB-49): 기록과 셀카는 사용자가 동의한 뒤에만 외부 AI로 간다(따로 묻는다). 막는 곳은 서버 `server/src/ai/consent.ts` 하나이고(셀카 `allows()`, 글 `covers()`), 외부로 보내는 쪽은 **요청 바로 앞에서** 다시 묻는다(`stillOverseas`·`stillAllowed`, 필수 인자). 동의가 없으면 번역 묶음 → 키워드 엔진이다(화면과 보상을 세는 법은 같고 능력치·전리품·기록 종류는 키워드 엔진과 원문 규칙이 정한다). **글은 쓸 때의 그 동의로만 나간다**: 답마다 번호가 있고 글은 그 번호를 `consent`로 달고 가서 저장된다(`entries.consent_id`, 계획 이름은 `plans.consent_id`). 비어 있거나 지금 마지막 답과 다르면 나중에 동의해도 나가지 않는다 — 글을 새로 만들거나 옮기는 코드는 `consent`를 잇는다. 동의는 보고 누른 마지막 답(`after`)이 맞을 때만 받아 늦게 닿은 동의가 거절을 덮지 못한다. 앱은 마지막 답을 기기에 적어(`haru.ai.answers`, `src/state/aiConsentKeeper.ts`) 오프라인에서도 달고, 거절은 누른 순간부터 거절이다 — 묻는 글과 설정의 거절은 `refuse()`로. 묻는 글과 받는 회사는 `packages/shared/src/aiConsent.ts` 한곳 — 글이나 회사가 바뀌면 `version`을 올린다. 새 프로바이더·결정기는 `recipients`를 밝히고, 동의 글에 없는 곳은 동의가 있어도 부르지 않는다(지금 Claude). 앱은 `src/state/AiConsent.tsx`가 묻고 캐릭터 화면 맨 아래에서 켜고 끈다. 배포 스크립트에서 앱을 켜는 자리는 모두 `stay_home_without_consent`(`scripts/deploy/lib.sh`)를 먼저 부른다 — 동의를 묻기 전 버전이 외부 AI를 켠 채 뜨지 않게. 이상한 AI 결과는 앱 안에서 알리고(`server/src/ai/reports.ts`, 글과 그림은 베끼지 않는다) 운영자가 `npm run ai:reports`로 본다. `docs/PRIVACY_AND_SAFETY.md` 11절.

**전리품 15칸·51종** (2026-12-25, POB-32): 칸(`LootSlot`)은 어떤 하루인지(AI·키워드 엔진이 고른다), 변형(`LootId`, 칸 id = 그 칸의 첫 ★1, 새것은 `칸.뜻`)은 저장·가방·그림의 열쇠다. 한 일이 있는 기록은 빈손이 없다 — 맞는 칸이 없으면 하루 조각(`day`, 쓴 때로 아침·낮·밤). 별은 65/25/8/2로 굴리고, 오랜만·첫 취미 기록·레벨 업·돌아온 날·계획 완수·개운한 회복이면 ★3. 개운한 회복의 물약은 이레에 하나, 돌아온 날 등불은 쉬고 온 한 번에 하나. 씨앗이 사용자+날짜+칸+번호(`LootItem.turn`, 그날 그 칸의 비어 있는 가장 작은 수, 전리품과 함께 저장)라 고치거나 지우고 다시 써도 같은 것이 나온다. 원문 규칙이 한 일로 본 글도 안 한 일만 적었으면("청소해야겠다") 채우지 않는다(`lootKindOf`). 확률·별 숫자는 화면에 글로 적지 않고 희귀도는 그림으로만 보인다(★2 금빛 고리, ★3 금빛 둘레 — `loot-marks/`, 전리품 그림을 고치면 `server/scripts/loot-marks.ts`를 다시). 규칙 `packages/shared/src/lootRoll.ts`·`lootWords.ts`·`themes/slots.ts`, 서버 `server/src/game/loot.ts`, 문서 `docs/GAME_SYSTEM.md` 5절.

**바뀐 약관의 시행일** (2026-12-25): 바뀐 약관·처리방침(나이 구간, 만 14세 미만, 카카오 연결 해제, 닉네임)은 7일 먼저 알리고 `packages/shared/src/newTerms.ts`의 날(한국 시각 0시)에 시행한다. 그 전에는 새 정보를 받거나 저장하지 않는다 — 서버는 `newTermsAt(clock(), newTermsPostponedTo).inForce`, 앱은 `useNewTerms().inForce`(서버 시각)로 막는다. 안내는 오늘 탭 한 줄(`TermsNotice`)·처리방침과 약관 맨 위·`/privacy`·`/terms`, 바뀔 전문은 `src/components/legal/legalNext.ts`. `docs/PRIVACY_AND_SAFETY.md`.

**닉네임** (2026-12-25, POB-31, 바뀐 약관의 시행일부터 — 그 전에는 만들지도 저장하지도 보여 주지도 막지도 않는다): 앱 전체에서 겹치지 않는 이름(2~12자, 한글·영문·숫자·밑줄·마침표)이고 시행 뒤 친구·초대·광장에는 늘 지금 닉네임이 보인다. 있던 이름은 시행 뒤 첫 요청이 한 번에 옮긴다(`ensureNicknames`) — 겹친 사람은 모두 임시 닉네임("모험가384920")이고 오늘 탭 카드에서 새로 고른다. 새 계정도 임시 닉네임으로 시작하고, 고르지 않아도 기록은 그대로 쓴다. 친구·파티 앞에서만 나이 구간 다음에 묻는다(서버 `requireNickname(db, termsOn)`, 409 `nickname_required`). 바꾸기는 30일에 한 번, 앞 닉네임은 30일 묶여 본인만 되돌리고, 지운 계정의 닉네임은 HMAC 비교값만 30일. 남에게 보이는 이름은 서버에서 늘 `shownName(user, termsOn())`, 앱의 닉네임 화면은 `useNicknameState()`로만 정한다. 보상과 무관하다. 규칙 `packages/shared/src/nickname.ts`, 서버 `server/src/social/nicknames.ts`, 앱 `src/components/nickname/`, 문서 `docs/GAME_SYSTEM.md` 26절·`docs/API_SPEC.md` "닉네임"·`docs/OPERATIONS.md` "닉네임 옮기기와 되돌리기".

**옷장**: 캐릭터 화면 위 옷장 단추 → 옷장 시트(`src/components/wardrobe/`). 튜토리얼 전에는 잠긴 모습(미리 입어 보기만), 마치면 오늘 탭에서 한 번 해금 연출. 가진 테마(노말 + `theme_entitlements`, 프로필 `ownedThemeIds`)로만 `PUT /me/theme`. 갈아입어도 숫자·칸은 그대로, 이름·그림만 바뀌고, 지난 기록·광장 카드는 쓴 때 테마로 그린다(다르면 "○○ 테마로 쓴 기록" 한 줄). `docs/GAME_SYSTEM.md` 15절. **겨울옷** 칸(POB-28)에서 고른 옷은 기기에만 저장하고 오늘·캐릭터의 큰 그림만 뼈로 움직이는 캐릭터로 바꾼다. 화면에서는 `WinterFigure`로만 쓴다(1MB 자료를 필요할 때 받는다). `docs/wardrobe.md`.

**살아 있는 장면** (배경 C): 오늘·캐릭터 위쪽을 테마 장면 그림이 채운다. 장소는 윤슬 모습이(활기·회복·든든 → 바깥, 쉼·지침·찌뿌둥 → 안), 때는 기기 시각이 고른다(낮·밤 그림, 아침·저녁은 빛만 덧입힘). 장면은 `Hero`의 `scene`이 그려서 모습·옷과 같은 순간에 바뀌고, 최근 주운 전리품 셋이 소품으로 놓인다. 그림은 `assets/themes/<테마>/scenes/`(원본 → `scripts/scenes/prepare_scenes.py`), 규칙은 `docs/GAME_SYSTEM.md` 17절. 모습 큰 한 줄에는 장소·때를 쓰지 않는다.

**테마 바탕** (2026-12-07): 흰 바탕이던 모든 화면이 테마 색이다 — 낮·밤 여덟 색(`assets/themes/<테마>/surface/`, 옮기기 `scripts/surfaces/prepare_surfaces.py`), 밤(20–05시)·다크 모드면 밤 바탕. 부품은 `useFStyles(makeStyles)`·`useF()`의 `fColors`로만 색을 쓴다(색 글자 금지, 검사가 센다). 화면 맨 바깥은 `Page`, 계획·광장·일지·기록 결과 위쪽은 장면 띠(`SceneBand`, 그 위 글은 알약). 대비 검사 `server/tests/surfaces.test.ts`. 첫 화면도 이 바탕으로 잇는다 — 네이티브 스플래시(노말 낮·밤, 기기 모드만 안다) → iOS는 밤이면 `modules/night-splash`가 곧바로 밤 모습으로 → `BootSplash`가 테마 × 때 바탕으로 이어받아 앱으로, 웹은 `+html.tsx`의 첫 칠 스크립트(`src/theme/firstPaint.ts`, 검사 `server/tests/firstPaint.test.ts`). `docs/GAME_SYSTEM.md` 18절.

**계획 탭** (2026-12-08): 계획은 서버에 저장된다(`plans` 표, `/me/plans`, 공용 규칙 `packages/shared/src/plan.ts`, 앱 `src/state/Plans.tsx`). 끝난 계획은 계획 탭 맨 위에서 묻는다 — 그대로 했어·바꿔서 했어는 보통 기록 흐름으로 기록이 되고(같은 날 같은 활동 기록이 있으면 그 기록에 잇는다, 보상 한 번), 못 했어는 쉰 시간 칸으로 남고 보상·깎기가 없다. 계획 줄과 실제(그날 기록) 줄을 나란히, 이번 주 저녁 칸은 누르면 바로 저장. 계획 더하기는 활동을 고르지 않는다 — 한 줄과 "언제부터 언제까지"만. **할 일 기록**("스쿼시 치러 갑니다", 경험치 +10)은 그 내용이 계획 한 칸이 되고 결과 화면에서 시각을 묻는다. **계획 완수 보너스** +20: 열린 계획을 한 일 기록이 끝내면(기록의 한 문장이 "계획 이름 + 했다"인 계획이 하나뿐일 때만, `server/src/game/planName.ts` — 열린 계획은 외부 AI로 보내지 않는다) 평소 보상에 더한다 — 넣고 30분 안에 끝낸 기록은 없음, 하루 두 번까지, 바꿔서 했어는 없음, 기록을 지우면 빠지고 계획은 다시 열린다(`server/src/game/planLink.ts`, 20절). 오프라인 변경은 계정 대기열로 다시 보낸다. `docs/GAME_SYSTEM.md` 20절. 퀘스트 시트·캐릭터 퀘스트 카드의 "계획에 넣기"는 `questId`가 붙은 계획이 되고, "그대로 했어"로 남긴 기록이 그 퀘스트를 달성한다(보상은 한 번, 19절). 퀘스트의 현실 행동 한 줄("따뜻한 밥 한 끼 챙기기")은 어디서나 기본으로 접혀 있고 테마 말투 단추(`ThemeText.quests.hint`, 앱 `QuestHint`)로 그 자리에서 펼친다 — 퀘스트로 넣은 계획 칸도 저장된 제목 대신 퀘스트 이름으로 그린다(`planName`).

**의뢰서 종이** (2026-12-08, 오너가 고른 시안 A): 퀘스트 한 장은 게시판에 붙은 종이다 — 모양·색은 지금 바탕 테마(`src/theme/questPaper.ts`, 노말 양피지·상태창 창·하루강호 두루마리, 색은 `fColors.note…`), 핀(표식 `ThemeLook.quest`)·이름은 받은 때의 테마, 보상은 글 대신 경험치·재화 그림 + 숫자. 계획 칸·이번 주 저녁 칸·묻기 카드·기록 결과 칩·오늘 알약도 같은 표식을 쓰고, 저녁 칸 아래는 3자 이하 짧은 이름. **퀘스트 화면 글은 모두 `ThemeText.quests` 한곳**(`packages/shared/src/themes/<테마>.ts`)이고 말투는 세계 안의 짧은 말이다 — "~해 봐요"·"~있어요" 같은 풀어쓰기를 쓰지 않는다(테마 시험이 본다). `docs/GAME_SYSTEM.md` 19절 "의뢰서 종이".

**윤슬 모습 규칙** (`packages/shared/src/heroMood.ts`, 화면 문구는 `HERO_MOOD_COPY`): 여섯 모습(푹 쉬는 중·지쳐 있음·개운한 회복·든든하고 느긋·찌뿌둥·활기). 기록이 없으면 푹 쉬는 중. 지쳐 있음은 최근 3일 업무 기록이 **2건 이상이면서** 절반을 넘을 때, 또는 피로도 70 이상일 때(야근 한 번으로 바로 지치지 않는다 — 기록 하나는 피로도를 45까지만 올린다). 지쳐 있을 때 운동하거나 자거나 쉬면 개운한 회복. 오늘 마지막 기록이 하기 싫은 마음·"해야 하는데"·안 한 일만이면(운동·업무 없이) 지쳐 있음. **기록 종류**(한 일·할 일/가는 중·하기 싫음·마음만·섞임)는 능력치 결정기가 능력치와 같은 요청에서 정하고(확신 0.6 미만·실패면 원문 규칙 `packages/shared/src/undone.ts`, `server/src/game/entryKind.ts`), 한 일이 아닌 기록("스쿼시 치러 갑니다")은 칭호·숙련도·해낸 일 전리품이 없고 할 일·마음만 기록은 모습을 움직이지 않는다. 섞인 기록은 한 일 마디만 센다(`docs/GAME_SYSTEM.md` 23절). 서버 스타터 팩이 새 계정에 심는 예시 기록(`activityTags`에 `starter`)은 모습·피로도 계산에서 빠지고, 일지에는 "예시 기록"으로 보인다. 계획 탭의 "지금 모습"은 앱의 모습과 같고, 미리보기는 계획만 더해 같은 규칙으로 계산한다.

**피로도** (`packages/shared/src/fatigue.ts`, 2026-12-08): 저장하지 않는 0~100 보조 지표 — 최근 기록과 지금 시각으로 서버(`profile.fatigue`)와 앱(모습·캐릭터 화면)이 같은 함수로 계산한다. 애쓴 기록은 올리고 잠·쉼·시간은 내린다. 60 이상이면 회복 칸 전리품·칭호가 조금 더 잘 나온다(회복 드랍). 경험치·능력치·별가루는 깎지 않고, 경고색·빨강·낮을수록 좋다는 말은 쓰지 않는다. `docs/GAME_SYSTEM.md` 19절.

**숙련도** (`packages/shared/src/skills.ts`·`hobbies.ts`, 2026-12-08): 기록에서 자라는 취미별 레벨. 원문에서 취미 사전(23개, 같은 뜻 낱말·막는 말·하지 않은 일 거르기)으로 찾고 LLM은 쓰지 않는다. 출근·야근·잠·식사·청소 같은 일상은 숙련도가 없고 능력치만 오른다. 기록 한 건의 숙련 경험치(기본 30 + 잰 것·애쓴 말·길이, 같은 날 같은 취미는 줄임)는 만들 때 `adventures.skill_gains_json`에 남기고(`adventure.skillGains`), 사용자의 숙련도는 저장한 기록에서 센다(`skillBook` — 서버 `profile.skills`와 앱이 같은 함수). 레벨은 깎이지 않고 7일 자라지 않으면 "쉬는 중"만. 기록 결과·캐릭터 표·계획 더하기가 알아본 활동("러닝 Lv 3")·광장 한 줄·넓히기 퀘스트(`basisSkill`)가 이 값을 쓴다. 옛 기록은 서버 시작 때 채운다(`npm run skills:backfill`). 부르는 말은 테마 `words.skill`, 취미 이름은 같다. `docs/GAME_SYSTEM.md` 21절.

## 기술 스택 & 모노레포 구조

2단계(풀스택)부터 3개 워크스페이스로 구성된다:

```
./                 # 루트 = Expo 모바일 앱 (src/)
packages/shared/   # 서버·모바일 공용 순수 TS (RN 의존성 금지)
server/            # Hono API 서버 (Node, 별도 package.json)
```

- **루트 앱**: Expo SDK 57 + React Native 0.86 + TypeScript strict, Expo Router(`src/app`, `(tabs)` 5탭 + `adventure/[id]`), RN `StyleSheet` + `expo-linear-gradient` + `@expo/vector-icons`, 상태 관리 `src/state/AppState.tsx`(React Context). `src/services/{adventureEngine,privacy}.ts`와 `src/types/index.ts`는 이제 `packages/shared`의 re-export일 뿐이다(실제 로직은 shared에 있음).
- **packages/shared**: 도메인 타입(`types.ts`), 모험 생성 엔진(`adventureEngine.ts`), 전리품 카탈로그(`loot.ts`), 프라이버시 감지기(`privacy.ts`), 날짜 유틸(`date.ts`). 서버 mock 프로바이더와 모바일 오프라인 폴백/미리보기가 동일 로직을 공유한다.
- **server**: Hono + `@hono/node-server`, Drizzle ORM + better-sqlite3(`server/data/haru-dungeon.sqlite`, WAL), zod 검증, `hono/jwt` 익명 인증. 전체 계약은 `docs/API_SPEC.md`, 셀프호스팅은 `docs/SELF_HOSTING_MAC_MINI.md` 참고.

## 서버 명령어 (`cd server &&`)

```
npm install                 # 의존성 설치 (Node >= 20 필요)
npm run dev                 # tsx watch 개발 서버 (기본 http://localhost:8787)
npm run build && npm run start:prod   # 프로덕션 빌드/실행
npm run typecheck           # tsc --noEmit — server와 루트 scripts/ (Node에서 도는 코드)
npm test                    # vitest (mock 프로바이더만 사용, 과금 없음)
npm run smoke               # 셀프체크 스모크 테스트 (mock 전용, 과금 없음)
npm run db:migrate / db:seed / db:backup / skills:backfill
```

## LLM 프로바이더 전환 (mock ↔ openai ↔ claude ↔ local)

`server/.env`의 `LLM_PROVIDER`로 전환한다. 기본은 `mock`(shared 엔진, API 키 불필요, 과금 없음). **Claude는 지금 켜도 부르지 않는다**(2026-12-25) — 동의 글과 처리방침에 넣기 전이라 모든 기록을 서버 안에서 만든다(`docs/PRIVACY_AND_SAFETY.md` 11.2). `LLM_PROVIDER=claude` + `ANTHROPIC_API_KEY` 둘 다 설정해야 실제 Claude 호출이 활성화되며(`server/src/env.ts`의 `isClaudeEnabled()`), 그렇지 않으면 자동으로 mock으로 동작한다. LLM 호출이 실패해도 `FallbackProvider`(`server/src/llm/index.ts`)가 mock으로 폴백해 서비스가 죽지 않는다. 실제 호출에 쓰이는 모델은 `ANTHROPIC_MODEL` env(기본 `claude-opus-4-8`)로 재빌드 없이 바꿀 수 있다.

`LLM_PROVIDER=openai`(2026-12-04부터 쓰는 경로)는 OpenAI Responses API로 **판타지 번역**(제목·서사·칭호·전리품)을 한다 — `LLM_PROVIDER=openai` + `OPENAI_API_KEY` 둘 다 있어야 켜진다. 경험치·별가루는 키워드 엔진 값 그대로다. 번역은 제품의 핵심이라 원칙(뼈대 번역, 매번 새로, 화면 길이)이 `docs/GAME_SYSTEM.md` 11절에 있고 프롬프트는 `server/src/llm/openai/translationPrompt.ts`다. 프롬프트나 모델(`OPENAI_TRANSLATION_MODEL`, 기본 `gpt-6.2-sol`)을 바꾸면 `scripts/experiments/openai-eval/`로 다시 평가할 것(실제 호출·과금, 결과는 git 밖 폴더에). 2026-12-14부터 카드 결제(월 한도는 OpenAI 대시보드) — 잔액·한도가 다해 `429 insufficient_quota`가 오면 로그 경고 한 번 + **번역 묶음**·키워드 엔진으로 넘긴다(13절). **하루 상한**(`server/src/llm/budget.ts`, 2026-12-10): 사람당 하루 30건·서비스 전체 하루 $5(토큰 × 단가)를 넘으면 그날 한국 시간 자정까지 OpenAI를 부르지 않고 같은 길로 간다 — 숫자는 `OPENAI_DAILY_RECORDS_PER_USER`·`OPENAI_DAILY_BUDGET_USD`, 화면에 금액·"상한"을 보이지 않는다.

**번역 묶음**(`server/translations/<테마>/library.jsonl[.gz]`, `server/src/llm/library/`): 남은 크레딧으로 미리 만든 판타지 번역(씨앗 일상 기록 × 변주, 2026-12-07, `docs/GAME_SYSTEM.md` 14절). OpenAI가 안 되면(키 없음·401·429·시간 초과·검증 실패) 사용자 테마의 묶음에서만 사용자 기록에 가장 가까운 씨앗(핵심 낱말·키워드 엔진 활동)의 변주 중 그 사용자가 최근에 받지 않은 것을 쓰고(`generatedBy: library`), 그 테마 묶음이 없거나 맞는 씨앗이 없으면 그 테마 문장표의 mock(노말 묶음으로 넘기지 않는다 — 기록은 쓴 테마를 지니므로 세계가 섞이지 않게). 이야기만 묶음에서 오고 보상·전리품·칭호는 키워드 엔진이다. `LLM_PROVIDER=library`면 처음부터 묶음. 만들고 거르는 스크립트는 `scripts/translation-library/`(실제 호출·과금은 seeds·batch만).

`LLM_PROVIDER=local`은 로컬 OpenAI 호환 서버(mlx-lm/llama.cpp/LM Studio 등, 기본 `http://localhost:8766/v1`, `LOCAL_LLM_*` env)를 호출한다 — API 키 불필요, 과금 없음. `server/src/llm/localProvider.ts` 참고: `response_format: json_object` + 프롬프트 형식 지시 + `normalizeLocalOutput()`(enum 이탈·문자열 숫자 복구) + zod 검증으로 소형 모델의 출력 흔들림에 대응한다. 로컬 라이브 테스트는 `RUN_LOCAL_LLM_TESTS=true npm test`로만 실행된다(기본 skip, 로컬 서버 필요, 과금 없음).

**능력치 결정은 `STAT_DECIDER`**(`server/src/llm/stats.ts`, `openai|jev|keyword`, 비우면 OpenAI 키가 있을 때 `openai`): 기록 한 건의 능력치 증감(`statDeltas`)은 OpenAI 결정기(`server/src/llm/openai/statDecider.ts`, `OPENAI_STAT_MODEL` 기본 `gpt-6.1-terra`)가 Jev 질문 설계 그대로 정한다(2026-12-04 결정). 제목·서사·칭호·전리품은 위 프로바이더가 쓰고, 두 호출은 동시에 나간다. 넘김(키 없음·401·429·10초 초과·검증 실패·확신도 0.4 미만)이면 Jev(켜 두었다면) → 프로바이더의 statDeltas 순으로 넘어가고, 같은 요청에서 기록 종류(선택 질문)도 묻는다(2026-12-10, 정확도 `docs/experiments/entry-kind-2026-12-10.md`). 결정 내역(점수·확신도·넘김 이유·앞에서 넘긴 결정기·기록 종류)은 `adventures.stat_decision_json`에 저장한다. **운영은 2026-12-10부터 Jev가 먼저다**(오너 결정, `app.env`에 `STAT_DECIDER=jev` + `JEV_PROVIDER=treg` + `TREG_TOKEN`): Jev(`server/src/llm/jev/`) → 넘기면 OpenAI 결정기 → 키워드 엔진. 로컬·시험 기본은 그대로 꺼짐(`JEV_PROVIDER` 기본 `off`). Jev·OpenAI는 내부 이름이다 — 화면 문구에는 쓰지 않는다(기록 결과의 판단 근거도 이름표 없이 원문 인용과 오른 능력치만). 질문 문구(`server/src/llm/jev/questions.ts`)를 바꾸면 `docs/experiments/jev-vs-claude-2026-12-03.md`의 실험과 `scripts/experiments/openai-eval/`를 다시 돌려 문턱(1.5 / 0.4)을 확인할 것.

**라이브 LLM 테스트 금지 규칙**: `RUN_LIVE_LLM_TESTS`는 기본 `false`다. 일반 `npm test`는 mock 프로바이더와 가짜 OpenAI 응답만 사용하며 절대 과금하지 않는다. 이 값을 임의로 `true`로 바꾸거나 실제 `ANTHROPIC_API_KEY`·`OPENAI_API_KEY`·`TREG_TOKEN`으로 테스트를 돌리지 말 것 — 사용자가 명시적으로 요청했을 때만 예외로 한다.

**왜 서버가 LLM 키를 소유하는가**: `ANTHROPIC_API_KEY`(그리고 `OPENAI_API_KEY`·`TREG_TOKEN`·`OPENROUTER_API_KEY`)가 클라이언트 번들(`EXPO_PUBLIC_*`)에 들어가면 누구나 추출해 과금을 유발할 수 있으므로, 키는 항상 서버 환경변수에만 존재하고 모바일은 서버 API만 호출한다.

## 프라이버시 강제 (Enforcement)

클라이언트 카피는 안내일 뿐, **실제 강제는 서버가 담당**한다. `packages/shared/src/privacy.ts`의 `detectPrivacyWarnings()`가 유일한 판정 로직이며, 서버(`POST /adventures/generate`)가 저장 직전 이 함수로 경고를 계산해 응답에 싣는다. rawText는 소유자 본인만 조회 가능(타인 요청은 404), 광장(서버 `feed`)에는 sanitize된 판타지 필드만 노출된다. 모습 이유 한 줄("오늘 한강 5km 덕분이에요")처럼 원문 조각을 쓰는 문구는 소유자 화면에서만 쓴다. 상세는 `docs/PRIVACY_AND_SAFETY.md`의 "서버 강제(enforcement)" 섹션 참고.

## 코딩 컨벤션

- TypeScript strict 모드 유지, `any` 지양
- 함수형 컴포넌트만 사용 (클래스 컴포넌트 금지)
- 스타일은 파일 하단에 `StyleSheet.create(...)`로 배치
- 컴포넌트 분류: `src/components/{common,f,hero,today,result,plan,plaza,sheet,journal,bag,legal,nickname}` (`legal`은 처리방침·약관·첫 실행 나이 구간 고르기·계정 지우기) — `f`는 시안 F 공용 부품(FButton·GainChip·LevelRing·LineIcon), `hero`는 윤슬 픽셀 캐릭터
- path alias `@/*` → `src/*`
- 글은 react-native가 아니라 `@/components/common/ScaledText`의 `Text`·`TextInput`으로 쓴다 — 기기 글자 크기를 1.35배까지만 따른다(`src/theme/fontScale.ts`, 린트가 막는다)
- 넓은 화면의 웹은 앱 전체가 가운데 폰 폭 한 줄(최대 440pt) 안이다 — 폭은 `useWindowDimensions` 대신 `useAppWidth()`, 새 모달 시트는 `MODAL_COLUMN`을 단다(`src/components/common/AppColumn.tsx`, 시험이 센다)
- 한국어 UI 카피는 반드시 위 카피 톤 원칙 준수 (docs/PRODUCT_SPEC.md 참고)
- 새 화면/기능 추가 시 디자인 토큰(`src/theme/f.ts`·`src/theme/palette.ts`, 설명은 `docs/DESIGN_SYSTEM.md`)과 게임 시스템 정의(`docs/GAME_SYSTEM.md`)를 우선 확인하고 임의로 색상/스탯 체계를 만들지 않는다
- 픽셀 그림(윤슬·전리품 아이콘 `assets/themes/<테마>/`)은 원본 격자의 정수배 크기로 그린다 — 전리품 아이콘은 64pt (장면 소품은 32·64pt). 장면 그림은 1pt 격자(@2x 2px·@3x 3px)
- 테마: 저장은 키(능력치 키·전리품 변형·칭호 칸)로, 이름·그림은 그릴 때 테마 묶음에서 찾는다. 화면 글은 `useTheme()`(기록 안이면 그 기록의 테마)·`useAppTheme()`(지금 테마, 윤슬) — `src/theme/ThemeContext.tsx`. 능력치·전리품·칭호 이름을 화면에 직접 쓰지 않는다. 규칙은 `docs/GAME_SYSTEM.md` 15절

## 빌드 / 검증 명령 (모바일 앱, 루트에서)

```
npm install                # 의존성 설치
npm start                  # Expo dev server
npm run ios / android / web
npx tsc --noEmit           # 타입체크 — src와 packages/shared만. 서버와 scripts/는 server에서 (React Native와 Node는 setTimeout 타입이 다르다)
npm run lint               # 린트
```

## 핵심 제약 사항

- 원본 raw 기록은 기본 비공개, 공유 콘텐츠는 항상 sanitize를 거쳐야 한다 (주소/회사명/전화번호/실명/의료용어/금융정보 감지)
- AI 생성 문구에 진단성·비교성·낙인성 표현이 들어가지 않도록 항상 검토
- 리더보드/공격적 랭킹 UI를 추가하지 않는다. 광고는 보상(경험치·능력치·전리품)에 영향을 주지 않는다
- 시각 아이덴티티는 시안 F — 밝은 종이 바탕 + 잉크 글자 + 연두(오늘 얻은 것에만) + 고밀도 픽셀 캐릭터 윤슬. 다크판타지, 사이버펑크, 유아용 장난감 UI, SaaS 대시보드, 인스타 클론 느낌 금지

## 참고 문서

- `docs/PRODUCT_SPEC.md` — 제품 스펙 (컨셉, 코어 루프, IA, 화면별 스펙, 데이터 모델)
- `docs/DESIGN_SYSTEM.md` — 디자인 토큰, 타이포그래피, 컴포넌트 인벤토리
- `docs/GAME_SYSTEM.md` — 스탯/XP/재화/루트/칭호/월드 시스템
- `docs/PRIVACY_AND_SAFETY.md` — 프라이버시 경계, sanitize 규칙, 경고 카피, 감정 안전 규칙, 서버 강제 섹션
- `docs/API_SPEC.md` — 서버 API 전체 계약 (엔드포인트, 인증 흐름, 인증 확장 계획)
- `docs/OPERATIONS.md` — 운영 서버(VPS, Docker compose `pob`, Cloudflare 터널, main 머지마다 자동 배포·되돌리기, 매일 백업, PWA). 웹과 API는 한 주소(`/`, `/api`), 배포 상태는 운영 주소 `/deploy-status.json`. 상태 점검 `/api/status`, 장애 대응 순서와 되돌리기 `rollback.sh`도 여기. 로그에는 오류 message·요청 주소를 찍지 않는다(`server/src/ops/safeLog.ts`)
- `docs/FEATURES.md` — 기능 스위치(친구·파티·보호자 동의, 운영 기본 꺼짐): 서버 `requireFeature`, 앱 `useFeature`, 시험 `createApp({ features })`
- `docs/NATIVE_RELEASE.md` — 아이폰·안드로이드 앱의 정한 값(식별자·버전·빌드 번호 규칙·권한), 서명 없는 배포용 빌드, 초대 링크로 앱 열기, 계정 삭제·지원 웹 페이지
- `docs/SELF_HOSTING_MAC_MINI.md` — 맥미니 셀프호스팅(설치/env/백업/Cloudflare Tunnel/launchd)
- `docs/IMPLEMENTATION_NOTES.md` — 단계별 구현 기록 및 설계 결정, 검증 결과
- `docs/design/F-port-plan.md` — 시안 F 옮기기 계획·결정, `docs/design/f-port/` — 레인 보고와 시안 비교 이미지
