# 하루던전 API 스펙 (API_SPEC)

`server/`(Hono + Drizzle + SQLite)가 제공하는 전체 엔드포인트 계약. 실제 소스: `server/src/app.ts`(라우트), `server/src/auth.ts`(인증), `server/src/errors.ts`(에러 형태). 요청 바디는 서버가 zod로 검증하며, 이 문서의 스키마는 해당 zod 스키마를 그대로 옮긴 것이다.

## 기본 정보

- Base URL: `http://localhost:8787` (dev). 모바일 앱은 `EXPO_PUBLIC_API_BASE_URL`로 설정.
- 모든 요청/응답 Content-Type: `application/json`.
- 인증: `Authorization: Bearer <JWT>` 헤더. 인증 필요 엔드포인트는 아래 표의 "인증" 열 참고.
- 에러 형태 (모든 실패 응답 공통):

```json
{ "error": { "code": "validation_error", "message": "요청 형식이 올바르지 않아요.", "details": [{ "path": "rawText", "message": "..." }] } }
```

`details`는 zod 검증 실패 시에만 포함된다. 대표 `code` 값: `validation_error`(400), `invalid_json`(400), `unauthorized`(401), `invalid_token`(401), `token_expired`(401), `token_rotated`(401), `token_replaced`(401), `not_found`(404), `internal_error`(500).

## 인증 흐름 (익명 → JWT)

1. 클라이언트가 `POST /auth/anonymous`를 호출하면 서버가 새 익명 계정(UUID)을 즉시 생성한다. 로그인/회원가입 화면 없음 — 토큰 자체가 계정 열쇠다.
2. 계정 생성 직후 `createStarterData()`(`server/src/game/starter.ts`)가 Lv 1 프로필(빈 가방, 모은 칭호 없음, 튜토리얼 처음부터)/월드 진행도/예시 기록 3건을 채운다. 첫 경험은 튜토리얼 "윤슬과 첫 하루"다(`docs/GAME_SYSTEM.md` 16절).
3. 서버가 `hono/jwt`로 서명한 JWT(HS256, `sub`=userId, `sid`=sessionId, 30일 만료)를 발급하고, `sessions` 테이블에 `tokenHash`(SHA-256)를 저장한다. 원문 토큰은 저장하지 않는다.
4. 클라이언트는 토큰을 기기 키체인(iOS)·암호화 저장소(Android)에 둔다(`expo-secure-store`, `src/api/tokenStore.ts`). 웹은 키체인이 없어 `localStorage`(AsyncStorage). 예전 앱이 AsyncStorage에 적은 토큰은 기기에서 처음 읽을 때 키체인으로 옮기고, 옮긴 뒤에만 지운다. 이후 모든 인증 필요 요청에 `Authorization: Bearer <token>`을 붙인다.
5. `requireUser` 미들웨어가 서명·만료를 검증하고(받은 때 `iat`는 보지 않는다 — 서버 시계가 뒤로 가도 막히지 않게), 세션 줄(`sid`)의 토큰 해시가 맞는지, 거둔 세션이 아닌지, 갱신으로 자리를 넘긴 지 1분이 넘지 않았는지 본 뒤 `c.set('userId', payload.sub)`로 신뢰된 userId를 심는다. **클라이언트가 body로 보낸 userId는 절대 신뢰하지 않는다** — 모든 소유권 검사는 JWT의 `sub`만 기준.
6. **토큰 갱신** (`POST /auth/refresh`, 아래). 앱은 토큰이 하루 넘게 묵었으면 열 때 미리 갱신하고, 요청이 401이면 갱신한 뒤 한 번 더 보낸다(`src/api/session.ts`). 끝난 토큰도 그 세션의 마지막 토큰이면 같은 계정으로 다시 받는다 — 한 달 넘게 앱을 열지 않았어도 기록이 남는다.
7. **새 익명 계정은 둘일 때만** 만든다: 기기에 토큰이 없을 때(처음 설치), 서버가 갱신을 401로 거절할 때(계정이 없어졌거나 다른 기기가 이 계정을 이어 쓰고 있다). 서버에 닿지 않거나 5xx·429면 토큰을 그대로 두고 오프라인으로 이어 간다.
8. **거절된 토큰은 지우지 않는다** (2026-12-10): 새 계정을 만들기 전에 그 토큰과 계정을 기기의 다른 자리(키체인 `haru.auth.previous`, 웹은 같은 이름의 localStorage, 최근 5개)에 남긴다 — 계정 연결이 생기면 전 계정을 되찾는 데 쓴다. 남기지 못하면(키체인 오류) 새 계정을 만들지 않고 토큰을 그대로 둔다. 거절 까닭이 `token_replaced`(다른 기기가 이어 쓰고 있다 — 백업으로 옮긴 새 기기가 대개 이렇다)이면 새 계정을 만들기 전에 안내 시트("이 기기에서 새로 시작해요 · 전 기록을 이 기기에서 찾지 못했어요. · 전 기록은 서버에 그대로 남아요. 계정 연결이 생기면 되찾아요.", 단추 "새로 시작")를 띄우고 누를 때까지 기다린다(`src/api/freshStart.ts`·`src/components/common/FreshStartNotice.tsx`). 안전에 닿는 말이라 세 테마가 같은 말을 쓴다. 시험 `server/tests/tokenRefresh.test.ts` "백업으로 옮긴 기기".

익명 계정은 기기/앱 단위다. 앱을 지워도 iOS 키체인은 대개 남아 다시 깔면 같은 계정이지만 보장은 아니다. 키체인은 백업에도 따라가서, 백업으로 옮긴 새 기기는 원래 기기가 그새 토큰을 바꾸지 않았으면 같은 계정을 이어 받고(그러면 원래 기기가 새로 시작한다), 바꿨으면 안내 뒤 새로 시작한다(8). 토큰을 잃으면(기기 분실 등) 계정을 복구할 방법이 아직 없다 — 소셜 로그인 연결은 따로 정한다.

## 나이 구간

나이 구간과 닉네임은 **바뀐 약관의 시행일**(`packages/shared/src/newTerms.ts`, 한국 시각 0시)에 서버 시계로 켜진다. 켜는 데 배포나 재시작이 필요 없다. 시행 전과 뒤가 다른 것은 아래 "시행 전에는"에 모았다.

`users.age_band`는 `under14`(만 14세 미만)·`teen`(만 14~18세)·`adult`(만 19세 이상)·`null`(아직 고르지 않음)이다. 스스로 고르는 값이고 생일은 받지 않는다. 규칙은 `packages/shared/src/age.ts` 한곳, 판단은 서버가 한다(`requireUser` → `server/src/middleware/ageGate.ts`). 새 친구·파티·길드 길(`/friends`·`/invites`·`/parties`·`/party`·`/guilds`·`/social`)과 광장 길(`/plaza`·`/feed`)은 만들기만 해도 이 규칙에 걸린다.

| | `null` | `under14` | `under14` + 보호자 동의 | `teen` | `adult` |
| --- | --- | --- | --- | --- | --- |
| 지난 기록 보기, 지우기, 계정 지우기, 로그인 잇기 | 됨 | 됨 | 됨 | 됨 | 됨 |
| 새 기록·계획·사진·설정 바꾸기 | 됨 | `guardian_required` | 됨 | 됨 | 됨 |
| 친구·초대·파티 | `age_required` | `guardian_required` | 됨 | 됨 | 됨 |
| 광장 보기 | 됨 | `plaza_closed` | `plaza_closed` | 됨 | 됨 |
| 광장 글·사진·연락·댓글, 공유 카드 | `age_required` | `guardian_required` | `plaza_closed` | 됨 | 됨 |
| 과외 글 | `age_required` | `guardian_required` | `plaza_closed` | 400 `adult_required` | 됨 |
| 해외 AI로 원문·셀카 보내기 | 됨 | 안 함 | 안 함 | 됨 | 됨 |

- 거절은 403이고 코드는 표의 글자다. 고르기 전(`null`)에도 동네 고르기(`PUT /plaza/me`), 내 글 마감, 신고, 차단, 응원은 된다.
- 고르기 전 계정이 `POST /adventures/:id/share`를 부르면 그 기록을 나만 보기로 저장하고 `age_required`로 답한다 — 이 거절을 받으면 쌓아 둔 기록을 버리는 옛 앱도 기록을 잃지 않는다.
- 만 14세 미만이 전에 올린 광장 글·연락 방법·사진·공유 카드·댓글과 보낸 초대는 남에게 보이지 않는다(목록에서 빠지고 주소로 열면 404). 지우지는 않아서 구간을 올리면 다시 보인다.
- 만 14세 미만의 기록은 보호자가 동의해도 OpenAI·Jev로 나가지 않는다. 이야기는 우리 서버의 번역 묶음과 키워드 엔진이, 능력치는 키워드 엔진이 만든다.
- 과외 글은 만 14~18세에게도 감춘다. 전에 올린 과외 글은 구간을 고른 뒤 쓴 사람만 "내 글"과 글 화면에서 보고(`hiddenForAge: true`), 남에게는 목록·글·사진·연락 모두 없는 글(404)이다. 고칠 수는 없고(400 `adult_required`) 마감할 수는 있다. 지우지 않으므로 만 19세 이상으로 올리면 다시 보인다. 구간을 고르지 않은 사람의 과외 글은 그대로 보인다.
- 보호자 동의 길은 아직 없다. `createApp`의 `hasGuardianConsent`가 그 자리이고, 기본은 늘 "동의 없음"이다. 기능 스위치 `guardian`을 켜는 것은 동의가 아니다.

### 시행 전에는

새 정보를 받거나 저장하지 않고, 앱과 API가 나이 구간과 닉네임이 생기기 전과 똑같이 동작한다(`server/tests/termsSwitch.test.ts`와 `nicknameTerms.test.ts`가 앞·순간·뒤를 고정한 시계로 본다).

| 길 | 시행 전 | 시행 뒤 |
| --- | --- | --- |
| `POST /auth/anonymous`의 `ageBand` | 버린다(`under14`는 그때도 403) | 새 계정에 적는다 |
| `PUT /me/age` | 404 `not_found` | 됨 |
| `profile.ageBand`·`ageBandSetAt` | 칸이 없다 | 값 또는 `null` |
| 구간을 고르지 않은 계정의 공유·광장 글·연락·댓글·초대 | 됨(과외는 전처럼 성인 확인만) | 403 `age_required` |
| `/auth/link`·`/auth/signin`의 `verified_at` | 적지 않는다 | 적는다 |
| `POST /auth/kakao/events` | 404 `not_found` | 됨 |
| `POST /me/recovery-card` | 늘 `{ "show": false }`, 적지 않는다 | 됨 |
| `/me/nickname`, `/me/nickname/release`, `/nicknames/*` | 404 `not_found` | 됨 |
| `profile.nicknameState`, `users`의 닉네임 칸, `nickname_holds` | 칸이 없다, 비어 있다 | 값이 있다 |
| 남에게 보이는 이름(친구, 초대, 공유 카드, 댓글, 광장 글) | `display_name`. 공유 카드는 올린 때 이름 | 지금 닉네임 |
| `PUT /me/profile`의 `displayName` | 30자까지, 겹쳐도 된다 | 닉네임 규칙과 오류를 따른다 |
| 닉네임을 고르지 않은 계정의 `/invites`·`/friends` | 됨 | 409 `nickname_required` |
| `DELETE /me` 뒤에 남는 닉네임 비교값 | 없다 | 30일 |

- 앱은 `profile`에 `ageBand` 칸이 있을 때만 구간을 묻고, 캐릭터 화면의 "계정" 카드(나이 구간·로그인 연결)도 그때만 그린다. 새 사용자에게 무엇을 물을지는 `GET /features`의 `newTerms.inForce`가 정한다. 휴대폰 시계는 서버 답을 기다릴지 어림하는 데만 쓴다.
- 앱이 떠 있는 동안 시행되면 1분 안에 알아챈다. 첫 확인 화면에 있던 새 사용자는 구간 고르기로 바뀐다. 쓰던 사람은 하던 일을 막지 않고, 공유·광장 글처럼 구간이 필요한 것을 누를 때 묻는다(누르지 않으면 다음에 켤 때 한 번). 오프라인으로 켜면 마지막으로 들은 답(`haru.terms.last`)을 따른다.
- 이미 구간을 고른 계정은 서버 설정으로 시행을 미루어도 고른 대로 지킨다.
- 시행된 뒤에 미루면 닉네임은 다시 시행될 때까지 없는 것처럼 움직인다. 고른 닉네임은 `display_name`에도 들어 있어 그대로 보이고, 고르지 않은 사람은 원래 이름으로 보인다. DB의 닉네임은 남아 있다가 다시 시행되면 그대로 쓴다.

## 소유권 규칙

- `entries`(원본 기록)와 `adventures`(모험)는 모두 `userId` 컬럼을 가진다. 조회/저장/공유 시 항상 `row.userId === currentUserId(c)`를 확인하고, 불일치 시 **404**(403이 아님 — 존재 여부 자체를 숨긴다).
- `feed_posts`는 공개 콘텐츠라 소유자 체크가 없다. 단, sanitize된 필드만 저장되어 있어 원본 유출 경로 자체가 없다(`docs/PRIVACY_AND_SAFETY.md` 참고).
- `reactions`는 `(postId, userId, type)` 유니크 인덱스로 멱등 추가/삭제.

## 요청 제한 (Rate Limits & Body Size)

남용/폭주 방지를 위한 기본 제한(`server/src/app.ts`의 `DEFAULT_RATE_LIMITS`, `server/src/middleware/rateLimit.ts`). **인메모리 고정 윈도우 구현**이라 단일 프로세스 기준으로만 카운트되며(다중 인스턴스 확장 시 별도 스토어 필요), 서버 재시작 시 카운터가 초기화된다. 테스트/스모크 환경에서는 `rateLimits: false`로 완전히 비활성화할 수 있다(`server/scripts/smoke.ts`, vitest).

| 버킷 | 대상 엔드포인트 | 제한 | 키 기준 |
| --- | --- | --- | --- |
| `auth` | `POST /auth/anonymous` | 5분당 10회 | 클라이언트 IP |
| `refresh` | `POST /auth/refresh` | 5분당 60회 | 클라이언트 IP |
| `generate` | `POST /adventures/generate`, `POST /me/plans/:id/check` (같은 버킷) | 1분당 8회 | userId(인증 후) |
| `reaction` | `POST /feed/:postId/reactions` | 1분당 60회 | userId |
| `comment` | `POST /feed/:postId/comments` | 1분당 20회 | userId |
| `plaza-post` | `POST /plaza/posts` | 10분당 5회 | userId |
| `plaza-photo` | `POST /plaza/photos` | 10분당 20회 | userId |
| `plaza-report` | `POST /plaza/posts/:id/report` | 1시간당 20회 | userId |
| `plaza-block` | `POST /plaza/posts/:id/block` | 1시간당 20회 | userId |
| `plaza-contact` | `POST /plaza/posts/:id/contact` | 1분당 30회 | userId |
| `link` | `POST /auth/link`, `POST /auth/signin`, `POST /auth/nonce`, `POST /auth/kakao/token` (같은 버킷) | 5분당 20회 | 클라이언트 IP |
| `native` | `/auth/native/start`·`go`·`finish` (같은 버킷) | 5분당 60회 | 클라이언트 IP |
| `invite` | `GET /invites/:code`, `POST /invites/:code/accept` (같은 버킷) | 10분당 20회 | userId — 코드 맞혀 보기를 막는다 |
| `nicknameCheck` | `GET /nicknames/:nickname/available` | 1분당 10회 | userId — 누가 있는지 떠보기를 막는다 |
| `nickname` | `PUT /me/nickname`, `PUT /me/profile` (같은 버킷) | 1분당 10회 | userId — 거절 응답도 쓰는 사람이 있다는 뜻이라 막는다 |

광장 글은 이와 별개로 하루 개수 제한이 있다(가입 7일 안 3개, 그 뒤 10개 — 429 `daily_limit`, DB 기준이라 재시작해도 그대로).

제한 초과 시 응답 429:
```json
{ "error": { "code": "rate_limited", "message": "모험이 너무 빨라요! 잠시 숨을 고르고 다시 시도해 주세요 🌙" } }
```

광장 버킷(`plaza-*`)의 429는 같은 `rate_limited`이지만 안내가 광장 말이다 — 서버는 노말 테마 말("광장이 붐비는 중 · 잠시 뒤 다시")을 싣고, 앱은 지금 테마의 `ThemeText.plaza.tooFast`로 바꿔 보인다(2026-12-10, `src/components/plaza/plazaMessage.ts`). 신고·연락 중에 "모험"이라는 말이 나오지 않게. 닉네임 버킷(`nicknameCheck`·`nickname`)의 안내는 "잠시 뒤에 다시 해 주세요"다.

요청 본문 크기 제한: `Content-Length`가 64KB(65536바이트)를 초과하면 라우트 진입 전에 413으로 즉시 거부한다. 사진 올리기(`POST /plaza/photos`)만 base64로 3MB 사진이 들어갈 만큼(약 4MB)까지 받는다.
```json
{ "error": { "code": "payload_too_large", "message": "요청이 너무 커요. 조금 줄여서 다시 보내 주세요." } }
```
`Content-Length` 헤더가 없는 청크 전송 요청은 이 가드를 우회할 수 있지만, 각 라우트의 zod 필드 길이 제한(예: `rawText.max(2000)`)이 여전히 실질적인 상한선 역할을 한다.

## LLM 프로바이더 & 환경변수

- `LLM_PROVIDER`(`mock` | `openai` | `claude` | `local`, 기본 `mock`)로 전환. `mock`은 `packages/shared`의 결정적 엔진을 사용해 과금이 전혀 없다.
- `openai` 프로바이더(`server/src/llm/openai/translator.ts`)는 `LLM_PROVIDER=openai`와 `OPENAI_API_KEY`가 **둘 다** 있어야 켜진다. OpenAI Responses API의 구조화 출력(strict JSON 스키마)으로 제목·서사·부제·칭호·공유 문장·전리품 key·장면 테마만 쓰고, 경험치·별가루는 키워드 엔진 값을 그대로 쓴다. 모델은 `OPENAI_TRANSLATION_MODEL`(기본 `gpt-6.2-sol`), 시간 제한 25초, 요청은 `store: false`. 번역 원칙과 길이 한도는 `docs/GAME_SYSTEM.md` 11절. 생성 요청에는 같은 사용자의 최근 이야기 4개(제목·서사, 스타터 예시 제외)와 테마 id(`normal`)가 함께 들어간다.
- 번역 응답이 길이 상한(제목 24자, 문장 90자, 서사 2~4문장)을 넘거나, 공유될 문구에 원문의 이름·회사·병원·금액 같은 표현이 그대로 들어가면 버리고 mock으로 넘긴다.
- **`claude`는 지금 켜도 부르지 않는다**(2026-12-25). 동의 글과 처리방침에 없는 회사라 모든 기록을 서버 안에서 만든다. 쓰려면 처리방침과 동의 글(`packages/shared/src/aiConsent.ts`)에 먼저 넣는다. 이 컴퓨터가 아닌 `LOCAL_LLM_BASE_URL`, `api.openai.com`이 아닌 `OPENAI_BASE_URL`도 같다.
- `claude` 프로바이더는 `LLM_PROVIDER=claude`와 `ANTHROPIC_API_KEY`가 **둘 다** 설정돼야 활성화된다(`server/src/env.ts`의 `isClaudeEnabled()`). 하나라도 없으면 자동으로 mock으로 동작한다.
- `ANTHROPIC_MODEL`(기본 `claude-opus-4-8`)로 실제 호출에 사용할 모델명을 지정한다. `LLM_PROVIDER=claude`일 때만 사용되며, 값만 바꾸면 재빌드 없이(서버 재시작만으로) 적용된다.
- `local` 프로바이더(`server/src/llm/localProvider.ts`)는 `LOCAL_LLM_BASE_URL`(기본 `http://localhost:8766/v1`)의 OpenAI 호환 서버(mlx-lm / llama.cpp / LM Studio 등)를 호출한다. 과금·API 키 없음. `LOCAL_LLM_MODEL`을 비우면 `GET /v1/models`의 첫 모델을 자동 사용한다. 로컬 소형 모델의 enum 이탈(예: rarity를 "희귀"로 응답)은 zod 검증 전에 `normalizeLocalOutput()`이 관대하게 복구한다.
- LLM 호출이 실패해도(`openai`/`claude`/`local` 공통) `FallbackProvider`(`server/src/llm/index.ts`)가 mock으로 자동 폴백해 API 응답 자체는 항상 정상적으로 내려간다. `openai`는 그 사이에 번역 묶음(`server/translations/<테마>/library.jsonl[.gz]`, 미리 만든 판타지 번역)을 거친다: 사용자 기록에 가장 가까운 씨앗의 변주 중 그 사용자가 최근에 받지 않은 것을 쓰고, 맞는 씨앗이 없으면 mock이다(`docs/GAME_SYSTEM.md` 14절). `LLM_PROVIDER=library`면 처음부터 묶음 → mock이고, `LLM_PROVIDER=openai`에 키가 없을 때도 그렇다. OpenAI가 `401`이나 `429 insufficient_quota`(크레딧 만료)를 돌려주면 서버 로그에 경고를 한 번 남기고 10분 동안은 부르지 않고 바로 넘긴다(`docs/GAME_SYSTEM.md` 13절).
- OpenAI 하루 상한(`OPENAI_DAILY_RECORDS_PER_USER` 기본 30건, `OPENAI_DAILY_BUDGET_USD` 기본 $5, 한국 시간 하루, `server/src/llm/budget.ts`): 넘은 기록은 OpenAI를 부르지 않고 번역 묶음 → mock(`generatedBy: library|mock`)과 키워드 엔진 능력치(`stat_decision_json`의 `fallbackReason: "budget"`)로 만든다. 응답 모양은 같고 상한을 알리는 필드는 없다.
- 응답의 `generatedBy`(와 `adventures.generated_by`)는 그 이야기를 실제로 만든 프로바이더(`mock` | `openai` | `claude` | `local` | `library`)다. 번역 묶음에서 골랐으면 `library`(2026-12-07부터), 폴백했으면 `mock`이다 (2026-12-04부터. 그 전에는 폴백해도 설정한 프로바이더 이름이 남았다).

### 능력치 결정 (`STAT_DECIDER`)

- 기록 한 건의 능력치 증감(`statDeltas`)은 능력치 결정기가 정한다(`server/src/llm/stats.ts`). 제목·서사·칭호·전리품은 위 프로바이더가 그대로 쓴다. 두 호출은 동시에 나간다.
- `STAT_DECIDER`(`openai` | `jev` | `keyword`)로 고른다. 비우면 `OPENAI_API_KEY`가 있을 때 `openai`, 없으면 `keyword`(프로바이더 값). `openai`가 넘기면 Jev(켜 두었다면) → 프로바이더 값, `jev`가 넘기면 OpenAI(키가 있을 때) → 프로바이더 값 순으로 넘어가고, 앞에서 넘긴 결정 기록은 `previous`에 남는다. OpenAI 하루 상한에 걸린 기록은 OpenAI만 빼고 묻는다(Jev가 넘기면 이유 `budget`).
- **운영은 2026-12-10부터 `STAT_DECIDER=jev` + `JEV_PROVIDER=treg`**(오너 결정: Jev로 전환): Jev → OpenAI → 키워드 엔진.
- **OpenAI 결정기**(`server/src/llm/openai/statDecider.ts`, 2026-12-04부터 기본): 아래 Jev와 같은 상태 설명·질문·단계 정의를 OpenAI 구조화 출력으로 묻고 능력치마다 단계(0~5)와 확신도를 받는다. 모델은 `OPENAI_STAT_MODEL`(기본 `gpt-6.1-terra`), temperature 0, 시간 제한 10초. 추론 없이 부를 수 있는 모델이면 단계 숫자 토큰의 logprobs로 단계별 확률을 얻어 점수(기대값)와 확신도를 계산하고, 아니면 모델이 고른 단계와 스스로 말한 확신도를 쓴다. 반영 규칙·넘김 조건·저장은 Jev와 같다. 기록당 약 $0.0005, 2~4초(번역과 동시에 나가므로 기다림은 늘지 않는다).
- **Jev**: 2026-12-04~12-10에는 꺼 두었고, 12-10부터 운영의 첫 결정기다. 기본값(`JEV_PROVIDER=off`)은 그대로라 로컬·시험은 켜지 않는다.
- 경로는 `JEV_PROVIDER`(`treg` | `openrouter` | `off`, 기본 `off`)로 고른다. `treg`는 Treg 경유(`TREG_TOKEN`), `openrouter`는 OpenRouter Decisions API 직접 호출(`OPENROUTER_API_KEY`, Treg 수수료가 없어 더 쌈). 고른 경로의 키가 없으면 자동으로 꺼진다. 모델은 `JEV_MODEL`(기본 `typesafe/jev-1.14`). 기록당 비용은 약 $0.0001, 지연은 Treg 경유 p50 약 3초다.
- 질문은 영어, 기록 원문은 한국어 그대로 `& < >`만 이스케이프해 `<user_log>`에 넣는다. 능력치 8개를 각각 0~5단계 `score` 질문으로 묻는다(문구는 `docs/experiments/jev-vs-claude-2026-12-03.md`의 영어판과 같다). 끝에 기록 종류를 `choice` 질문 하나로 같이 묻는다(2026-12-10, 보기 `done`·`plan`·`reluctant`·`thought`·`mixed`, `server/src/llm/jev/questions.ts`). OpenAI 결정기도 같은 요청의 구조화 출력 끝에 `kind` 칸을 두고, 값 첫 토큰의 logprobs로 보기별 확률을 센다. 종류 답은 능력치를 넘겨도(확신 낮음·올릴 것 없음) 쓴다.
- 규칙: 점수 1.5 이상인 능력치만 반올림한 단계(1~5)만큼 올린다. 최대 5개, 2개 미만이면 0.5 이상에서 점수 큰 순서로 채운다. 피로도는 tone `fatigue`(`effort`)다.
- **넘김(폴백)**: 호출 실패, 10초 초과, 응답 검증 실패(`model`이 `typesafe/jev-`로 시작, 8문항 모두 `score` 답, 점수 0~5, 확신도 0~1), 올릴 능력치(점수 1.5 이상) 중 확신도 0.4 미만이 하나라도 있음, 0.5 이상인 능력치가 하나도 없음 → 프로바이더가 쓴 `statDeltas`를 쓴다(mock이면 키워드 엔진 값).
- 어느 쪽으로 정했는지와 넘김 이유, Jev 점수·확신도·단계별 확률, 모델, 지연, 비용은 `adventures.stat_decision_json`에 저장한다(서버 내부용, API로 내보내지 않음). 문턱(1.5 / 0.4)을 실제 기록으로 다시 정할 자료다.
- 프로바이더 값이든 Jev 값이든 서버는 delta 1 미만(0·음수)을 버리고 5 초과는 5로 자른다(`outputToAdventureResult()`). 능력치는 오르기만 한다.

## 엔드포인트

### `GET /health`
인증: 불필요.

응답 200:
```json
{ "ok": true, "service": "haru-dungeon-api", "version": "0.1.0" }
```
앱이 떴는지만 본다. 배포의 상태 확인과 컨테이너가 쓴다.

### `GET /status` · `GET /admin/status`
운영 상태 (`docs/OPERATIONS.md` "상태 점검"). `Cache-Control: no-store`.

- `GET /status` — 인증 없음. `{ "ok": true, "checkedAt": "…" }`. 손볼 것이 있으면 503 `{ "ok": false, … }`이고, 무엇인지는 말하지 않는다.
- `GET /admin/status` — `Authorization: Bearer $ADMIN_TOKEN`. 늘 200, 자세한 내용은 본문의 `ok`·`issues`. 토큰이 없는 서버와 터널을 거친 요청은 404, 틀린 토큰은 401.

### `GET /features`
인증: 불필요. `{ "social": false, "party": false, "guardian": false, "newTerms": { "day": "2027-01-02", "inForce": false } }` (`docs/FEATURES.md`). 닫힌 기능의 길(`/friends/*`·`/invites/*`·`/party/*`…)은 로그인과 상관없이 404 `feature_disabled`.

`newTerms`는 바뀐 약관의 시행일(그날 한국 시각 0시)과 서버 시계로 본 시행 여부다. 앱은 휴대폰 시계로 시행을 정하지 않는다(`docs/PRIVACY_AND_SAFETY.md` "바뀐 약관의 시행일").

### `POST /auth/anonymous`
인증: 불필요.

요청 body: 완전히 optional. 본문을 아예 생략해도(빈 body) 201을 반환한다. 보낼 경우:
```json
{ "deviceName": "iPhone 15", "ageBand": "adult" }
```
`ageBand`가 `under14`면 403 `guardian_required`이고 계정도 예시 기록도 만들지 않는다. 생략하면 `null`(옛 앱)로 만들고 앱이 다음에 묻는다. 둘 다 생략할 수 있다 — `parseBody`는 빈 본문을 `undefined`로 취급해 이 스키마 레벨 `.default({})`가 적용되게 한다.

응답 201:
```json
{
  "token": "eyJhbGciOi...",
  "user": { "id": "uuid", "displayName": "모험가", "avatarKey": "🧑‍🎓", "authProvider": "anonymous", "createdAt": "...", "updatedAt": "..." },
  "profile": { "id": "uuid", "name": "모험가384920", "nicknameState": { "pick": "first", "changedAt": null, "previous": null }, "level": 1, "stats": [ /* Stat[] */ ], "inventory": [], "worldAreas": [ /* WorldArea[] */ ], "tutorial": { "steps": {}, "completedAt": null, "unlockSeenAt": null }, "...": "UserProfile 전체" }
}
```

### `POST /auth/refresh`
인증: `Authorization: Bearer <지금 토큰>` — **끝난 토큰도 받는다**(서명과 세션 줄로 확인한다). 본문 없음.

응답 200: `{ "token": "eyJ...", "userId": "uuid" }` — 같은 계정의 새 토큰(새 세션, 30일). 옛 세션은 새 세션에 자리를 넘기고(`rotated_at`·`replaced_by`), 넘긴 토큰은 1분 동안만 API에 받는다(갱신과 겹쳐 이미 날아간 요청을 위해).

- 자리를 넘긴 옛 토큰으로 다시 갱신하면: 새 토큰이 아직 한 번도 쓰이지 않았으면(갱신 응답이 앱에 닿지 못했다) 그 새 토큰을 거두고(`revoked_at`) 다시 준다. 이미 쓰였으면 401 `token_replaced` — 그 토큰을 가진 기기가 이어 쓰고 있다(새어 나간 옛 토큰으로 계정을 가져가지 못하게).
- 401 `invalid_token`: 서명이 틀림, 세션 줄이 없음·해시가 다름·거둔 세션, 계정이 없음. 401 `unauthorized`: 토큰 없음.
- 401을 받은 앱은 그 토큰을 다시 쓸 수 없다고 보고, 토큰을 다른 자리에 남긴 뒤(`token_replaced`면 안내를 띄운 뒤) 새 익명 계정을 만든다(인증 흐름 7·8). 다른 오류는 토큰을 그대로 둔다.

**끝난 토큰의 기한: 없음** (오너 결정 2026-12-10, 계정 연결이 생길 때까지). 그 세션의 마지막 토큰이면 30일이 아니라 1년이 지나도 같은 계정으로 다시 준다(시험 `tokenRefresh.test.ts` "1년").
- 까닭: 익명 계정은 토큰이 곧 계정이다. 기한을 두면(예: 90일) 오래 쉬다 돌아온 사람이 기록을 모두 잃는데, 되찾을 다른 길(계정 연결)이 아직 없다. "쉬는 것도 모험"이라는 제품 원칙과도 어긋난다.
- 새어 나간 옛 토큰은 기한이 아니라 다른 것이 막는다: 서명(서버 비밀값), 세션 줄의 토큰 해시(그 세션에 준 바로 그 토큰인지), 자리 넘기기(한 번 갱신하면 옛 토큰은 다시 갱신하지 못한다 — `token_replaced`). 그래서 기한을 두어도 더 막는 것이 거의 없다.
- 다시 볼 때: Apple·Google·카카오 계정 연결이 생기면, 연결하지 않은 익명 토큰에 기한을 둘지 다시 정한다.

보호 엔드포인트의 401 코드: `token_expired`(30일이 지남 → 갱신하면 된다), `token_rotated`(갱신으로 바뀐 지 1분이 넘은 옛 토큰), `invalid_token`(그 밖).

### `GET /me`
인증: 필요.

응답 200: `{ "user": {...}, "profile": UserProfile }` (구조는 `/auth/anonymous`의 `profile`과 동일).

위는 바뀐 약관이 시행된 뒤의 답이다. 시행 전에는 `nicknameState`가 없고 `profile.name`은 `displayName`이다. 시행 뒤 `profile.name`은 지금 닉네임이고, 새 계정은 "모험가" 뒤에 숫자 여섯 자리를 붙인 임시 닉네임으로 시작한다. `profile.nicknameState`는 내 닉네임 상태 `{ pick, changedAt, previous }`이고 본인 프로필에만 실린다(아래 "닉네임").

`profile.themeId`는 지금 테마(`normal`·`hunter`·`murim`, 기본 `normal`)다. `profile.titleKeys`는 모은 칭호 키(칭호 칸 id, 칸에 맞추지 못한 옛 칭호는 문장 그대로)이고, `profile.titles`는 그 키를 프로필 테마 문구로 바꾼 것(옛 앱 호환)이다. `profile.ownedThemeIds`는 갈아입을 수 있는 테마(노말 + `theme_entitlements`)다.

`profile.fatigue`는 피로도 0~100 정수다. 저장하지 않고, 요청 때마다 최근 10일 기록(스타터 예시 기록 제외)과 지금 시각으로 계산한다(`packages/shared/src/fatigue.ts`, `docs/GAME_SYSTEM.md` 19절). 능력치(`profile.stats`, 일곱 개)와 따로이고 보상에 들어가지 않는다. 앱은 같은 함수로 기기에서 다시 계산한다.

`profile.skills`는 숙련도 — 저장한 기록에서 자란 취미별 레벨이다(많이 자란 순, `docs/GAME_SYSTEM.md` 21절). 저장하지 않고 요청 때마다 저장한 기록의 `skillGains`를 더해 센다(`packages/shared/src/skills.ts` `skillBook`). 숙련도가 없으면 빈 배열.
```json
[{ "hobbyId": "running", "name": "러닝", "xp": 80, "level": 2, "levelXp": 20, "nextLevelXp": 90,
   "weekXp": 80, "todayXp": 40, "leveledUpToday": true, "lastOn": "2026-12-08" }]
```
- `hobbyId`는 취미 사전 id(`packages/shared/src/hobbies.ts`, 23개 — 광장 취미 태그와 같다), `name`은 모든 테마가 같은 취미 이름이다. 테마가 바꾸는 것은 앱이 붙이는 부르는 말(`숙련도`·`스킬`·`수련`)뿐이다.
- `levelXp`/`nextLevelXp`는 지금 레벨 안에서 모은 숙련 경험치와 다음 레벨까지 그 레벨에 드는 값이다. `weekXp`는 최근 7일(오늘 포함, 서버 날짜), 0이면 앱이 "쉬는 중"으로 보인다. 레벨은 깎이지 않는다.
- 원문은 담지 않는다 — 취미 id와 숫자만. 앱은 같은 함수로 일지 기록(`GET /adventures`)에서 센다.

`profile.tutorial`은 튜토리얼 진행 `{ steps: { [단계]: ISO 시각 }, completedAt: string | null, unlockSeenAt: string | null }`이다. 단계는 `record`·`result`·`plan`(`docs/GAME_SYSTEM.md` 16절). `completedAt`이 있으면 무료 테마가 `theme_entitlements`에 들어가 있고 첫 하루 경험치(300)가 들어갔다. 다 끝낸 진행에는 여섯 단계를 세던 옛 앱을 위해 옛 단계(`plaza`·`journal`·`shelf`)도 `completedAt` 시각으로 실린다 — 지금 앱은 읽을 때 버린다.

`profile.firstReward`는 첫 레벨업 선물 `{ openedAt: string | null, coatWorn: boolean, boost: { state: "held", heldAt } | { state: "active", startsAt, endsAt } | null }`, `profile.linkedProviders`는 이은 로그인(`["apple"]` 등, 없으면 빈 배열)이다 — 아래 "계정 지키기·첫 레벨업 선물·친구 초대".

`profile.ageBand`·`profile.ageBandSetAt`은 고른 나이 구간과 고른 때다(위 "나이 구간", 고르기 전이면 둘 다 `null`, 바뀐 약관의 시행 전이고 고른 적이 없으면 칸이 없다). 본인에게만 준다.

### `PUT /me/age`
인증: 필요. 나이 구간 고르기·올리기. body `{ "ageBand": "teen" }`. 응답 200 `{ "ageBand", "ageBandSetAt" }`. 같은 값이면 고른 때를 그대로 둔다. 아래로 바꾸면 403 `age_downgrade` — 지원 문의로만 고친다. 만 14세 미만 계정도 이 길은 열려 있다. 시행 전이고 고른 적이 없는 계정이면 404 `not_found`.

### `POST /me/recovery-card`
인증: 필요. 계정 지키기 카드를 지금 띄울지. 응답 200 `{ "show": true }`는 친구가 있고 이은 로그인이 없을 때 계정마다 **한 번만** 온다(물어보는 것이 곧 본 것이다). "연결이 끊겼어요" 알림(`profile.loginLost`)이 떠 있는 동안에는 오지 않는다 — 로그인을 두 번 권하지 않는다. 그 밖에는 늘 `{ "show": false }`.

### `DELETE /me`
인증: 필요. 계정 전체 지우기 (2026-12-10, `server/src/game/accountDelete.ts`).

응답 200: `{ "deleted": true }`. 그 계정의 모든 줄을 한 트랜잭션으로 지운다 — 기록 원문·결과·지운 기록 표시, 계획, 가방, 퀘스트, 테마, 세계 진행, 공유 카드와 거기 달린 남의 응원·댓글, 내가 남긴 응원·댓글, 광장 글·사진(파일까지)·광장 이름·신고(내가 한 것, 내 글에 온 것)·차단(양쪽), 하루 사용량, 세션(토큰). 이은 로그인(`auth_identities`), 내가 만든 초대 코드, 친구 사이(양쪽)도 지운다. 남는 것은 서비스 전체 사용량 줄(`*`, 사람 정보 없음)과, 쓰던 닉네임을 30일 묶어 두는 비교값(HMAC)·기한뿐이다. 닉네임 글자와 계정 id는 남지 않는다(`docs/PRIVACY_AND_SAFETY.md` 10절). 지운 뒤 그 토큰은 401이라 다시 불러도 401이다. 앱은 세션과 그 계정의 기기 데이터를 지우고, "새로 시작"하면 `POST /auth/anonymous`로 새 계정을 만든다.

### `POST /me/tutorial`
인증: 필요.

앱이 판정한 튜토리얼 단계 하나, 또는 옷장이 열리는 연출을 봤다는 표시를 적는다. 같은 표시를 여러 번 보내도 결과가 같다(처음 시각 그대로). `record`는 서버가 `POST /adventures/generate` 때 스스로 적지만, 오프라인에서 한 기록을 위해 앱이 보내도 된다.

요청 body (둘 중 하나):
```json
{ "step": "plaza" }
{ "unlockSeen": true }
```
zod: `z.union([z.object({ step: z.enum(TUTORIAL_STEPS) }), z.object({ unlockSeen: z.literal(true) })])`. 모르는 단계(옛 `plaza`·`journal`·`shelf` 포함)는 400 `validation_error`. `unlockSeen`은 세 단계를 다 끝내기 전에는 아무것도 바꾸지 않는다.

응답 200: `{ "tutorial": { "steps": {...}, "completedAt": "...", "unlockSeenAt": null } }`. 이 요청으로 셋째가 채워지면 `completedAt`이 생기고, 같은 트랜잭션에서 무료 테마(`hunter`·`murim`)가 `theme_entitlements`(source `tutorial`)에 들어가고 첫 하루 경험치 300이 더해진다(넘친 만큼 이월 — Lv 1이면 Lv 2). `plan`은 `POST /me/plans`도 적는다.

### `PUT /me/profile`
인증: 필요.

요청 body:
```json
{ "displayName": "새이름", "avatarKey": "🧙" }
```
zod: `z.object({ displayName: z.string().min(1).max(48).optional(), avatarKey: z.string().max(20).optional() })`

`displayName`은 닉네임이다. `PUT /me/nickname`과 같은 규칙·오류·횟수 제한을 따르고, 거절되면 `avatarKey`도 바꾸지 않는다. 레이트리밋 버킷이 같아서 `avatarKey`만 보내도 한 번으로 센다.

응답 200: `{ "user": {...}, "profile": UserProfile }`

### 닉네임 (`/me/nickname`, `/nicknames/*`)

닉네임은 앱 전체에서 겹치지 않는다(2026-12-25, `docs/GAME_SYSTEM.md` 26절). **바뀐 약관이 시행된 뒤에만 있다** — 그 전에는 만들지도 저장하지도 보여 주지도 않는다(위 "시행 전에는"). 규칙은 서버와 앱이 `packages/shared/src/nickname.ts`를 같이 쓰고, 옮기기·바꾸기·묶어 두기는 `server/src/social/nicknames.ts`다. 모두 인증이 필요하다.

닉네임이 없는 사용자에게는 시행 뒤 처음 온 요청이 한꺼번에 만들어 준다(누구의 어떤 요청이든, 한 트랜잭션). 겹치는지는 모두를 함께 봐야 알 수 있어서 한 사람씩 만들지 않는다. 못 만들면 요청은 그대로 하고 10초 뒤에 다시 하며, 그동안 이름은 "모험가"로 보인다. 닉네임이 없는 사람이 남아 있는 동안에는 누구도 닉네임을 정하지 못한다(503 `nickname_not_ready`) — 첫 고르기가 바꾸기로 세이거나, 아직 못 옮긴 사람의 이름을 다른 사람이 먼저 가져가지 않게.

겹침은 한글을 NFC로 합치고 영문을 소문자로 바꾼 값(`users.nickname_key`, 유니크)으로 본다. `Jimin`과 `jimin`은 같은 닉네임이다.

| 규칙 (위에서부터 본다) | 거절 말 (`message`) |
| --- | --- |
| 띄어쓰기가 없다 | 띄어쓰기는 빼 주세요 |
| `@`가 없다 | 이메일은 빼 주세요 |
| 숫자는 다 합쳐 여섯 자리까지 (전화번호·계좌가 들어가지 않게) | 숫자는 6자리까지만 써 주세요 |
| 한글(자모 포함)·영문·숫자·밑줄(`_`)·마침표(`.`)만 | 한글, 영문, 숫자, 밑줄(_), 마침표(.)만 써 주세요 |
| 2~12자 | 2~12자로 적어 주세요 |
| 마침표로 시작하거나 끝나지 않고, 잇달아 쓰지 않는다 | 마침표는 글자 사이에 하나씩만 써 주세요 |
| 한글이나 영문이 들어 있다 | 한글이나 영문을 섞어 주세요 |
| 운영 이름·광장 NPC 이름·욕설과 금지 낱말이 아니다 | 쓸 수 없는 닉네임이에요 |

마지막 줄은 밑줄과 마침표를 뺀 글자, 풀어 쓴 자모를 모은 글자(`운영ㅈㅏ`)로도 본다. 목록은 `packages/shared/src/nicknameWords.ts`에 있다.

- 하루던전·운영자·관리자·admin·official·support·윤슬·모험가·민지·현우·소희는 그대로 쓸 수 없다.
- **운영으로 보이는 이름**: 운영자·운영계정·관리팀·공식계정·고객지원·신고센터·환불팀·어드민·노바팀, 영문 낱말 admin·official·support 같은 말은 어디에 들어 있어도 막는다. 운영·공식·시스템·매니저·스태프·헬프데스크·본사·staff·system·root처럼 다른 말에도 쓰이는 것은 이름 전체가 운영에서 쓰는 말일 때만 막는다(`운영2026`, `하루매니저`는 막고 `정운영`, `수학공식`, `카페매니저`는 쓴다). 영문은 i·l·1·ㅣ, o·0·ㅇ처럼 닮은 글자를 같은 글자로 본다(`officiaI`, `adm1n`, `ㅇfficial`).
- **당첨 안내로 보이는 이름**: `이벤트당첨`, `당첨안내`처럼 이름 전체가 당첨을 알리는 말이면 막는다. `당첨`, `로또당첨`은 쓴다.
- **욕설과 금지 낱말**: 광장 글의 금지 낱말(`plaza.ts` `BANNED_WORDS`)에 욕설·성적·혐오 표현과 영문 욕설을 더한다(`ㅂㅅ`, `ㅆㅂ`). 광장 글에는 더한 목록을 쓰지 않는다 — 긴 글에는 "새끼 고양이 분양", "홍어회 모임"처럼 뜻이 다른 말이 흔하고, 걸리면 글을 올리지 못한다. 글은 신고와 운영자 검수가 따로 있다. 거꾸로 `도시발레`, `고구마약과`처럼 두 낱말이 이어져 생긴 글자는 닉네임에서만 풀어 준다. 광장 글에서 풀면 "이마약방 텔레 문의" 같은 광고가 통과한다.

`profile.nicknameState`:

| 칸 | 값 |
| --- | --- |
| `pick` | 골라야 하면 그 까닭 — `first`(새 계정), `moved`(닉네임으로 옮기면서 이름이 바뀐 계정). 골랐으면 `null` |
| `changedAt` | 마지막으로 바꾼 때. 처음 고른 것과 옮긴 뒤 한 번은 세지 않아 `null`이다. 다음에 바꿀 수 있는 때는 30일 뒤(`nextNicknameChange`) |
| `previous` | 되돌릴 수 있는 바로 앞 닉네임 `{ name, until }`, 없으면 `null`. 임시 닉네임, 되돌리면서 놓은 닉네임, 기한이 지난 닉네임은 싣지 않는다 |

#### `PUT /me/nickname`
정하기·바꾸기·되돌리기. body `{ "nickname": "별빛", "from"?: "모험가384920" }` — zod: 둘 다 `z.string().max(48)`.

`from`은 고르기 화면이 보여 주던 닉네임이다. 앱은 `pick`이 남은 화면에서만 보낸다.

응답 200: `{ "profile": UserProfile }`.

- **처음 고르기**: `pick`이 남아 있으면 30일을 기다리지 않고, 바꾼 것으로 세지도 않는다. 지금 닉네임을 그대로 보내면 "그대로 쓰기"다. 어느 쪽이든 `pick`이 `null`이 된다.
- **고르기를 다시 보낸 것**: 이미 골랐는데 `from`이 왔으면 답이 끊겨 다시 눌렀거나 다른 기기에서 먼저 고른 것이다. `nickname`이 `from`과 같으면("그대로 쓰기") 고른 닉네임을 그대로 두고 200이다. 다른 닉네임이면 한 번만 바꾸기로 세지 않는다(`users.nickname_repick`). 그다음부터와, 한 번이라도 바꾼 뒤에는 `from`을 보내도 센다.
- **바꾸기**: 30일에 한 번. 영문 대소문자만 바꿔도 센다. 이미 고른 닉네임과 똑같은 값이면 아무것도 바꾸지 않고 200이다.
- **되돌리기**: 바꾸기 전 닉네임은 30일 묶여(`nickname_holds`) 다른 사람이 쓰지 못하고, 그 사람만 되돌린다. 30일을 기다리지 않고 `changedAt`도 그대로다. 한 번 바꾼 것을 한 번만 되돌린다 — 되돌리면서 놓은 닉네임도 30일 묶이지만, 다시 가지려면 바꾸기로 센다.
- 확인과 쓰기는 한 트랜잭션이라 같은 닉네임을 동시에 골라도 한 사람만 갖는다.

오류의 `message`는 화면에 그대로 쓴다. 30일을 먼저 보고 그다음 겹침을 본다.

| 상태 · 코드 | 때 |
| --- | --- |
| 400 `invalid_nickname` | 규칙에 맞지 않는다. `message`는 위 표의 거절 말 |
| 409 `nickname_cooldown` | 바꾼 지 30일이 지나지 않았다 — "닉네임은 30일에 한 번 바꿀 수 있어요" |
| 409 `nickname_taken` | 다른 사람이 쓰거나 묶여 있다. 둘을 가르지 않는다 — "지금은 쓸 수 없는 닉네임이에요" |
| 429 `rate_limited` | 1분에 열 번을 넘었다 |
| 503 `nickname_not_ready` | 시행 뒤 채우기가 실패해 닉네임이 없는 사람이 남아 있다. 아무것도 바뀌지 않고, `Retry-After`(초) 뒤에 같은 요청을 다시 보내면 된다 — "닉네임을 준비하고 있어요. 잠시 뒤에 다시 해 주세요" |

#### `POST /me/nickname/release`
새 기기에서 닉네임을 고른 뒤 전 계정으로 로그인했을 때, 두고 온 계정에서 그 닉네임을 푼다. body `{ "token": "두고 온 계정의 토큰" }`, 응답 200 `{ "released": true | false }`. 버킷은 `PUT /me/nickname`과 같다.

두고 온 계정이 비어 있을 때만 푼다 — 로그인을 잇지 않았고, 예시 말고 쓴 기록이 없고, 공유 카드·댓글·광장 글·초대·친구가 없다. 남에게 보인 적이 없는 닉네임이라 묶지 않고, 그 계정은 임시 닉네임으로 돌아간다. 끝났거나 자리를 넘겼거나 고친 토큰, 지금 계정의 토큰이면 `false`이고 아무것도 바뀌지 않는다. 앱은 새 세션을 기기에 적은 뒤에 보낸다 — 로그인 답이 끊겨 그 계정에 남은 사람이 닉네임을 잃지 않게. 이 요청이 닿지 못하거나, 브라우저 저장소가 지워져 토큰을 잃은 계정은 닉네임을 계속 쥔다.

#### `GET /nicknames/:nickname/available`
내가 이 닉네임을 쓸 수 있는지. 응답 200 `{ "available": true }`, `Cache-Control: no-store`. 규칙에 안 맞는 것, 다른 사람이 쓰는 것, 묶인 것은 모두 `false`이고 까닭은 싣지 않는다. 내 닉네임과 내가 되돌릴 수 있는 닉네임은 `true`다. 30일이 지났는지는 보지 않는다 — 앱은 `nicknameState`로 안다. 요청 로그에는 `GET /nicknames/:nickname/available`처럼 길의 모양만 남고 닉네임은 남지 않는다.

### `PUT /me/theme`
인증: 필요. 옷장에서 갈아입기 (테마 3단계).

요청 body:
```json
{ "themeId": "hunter" }
```
zod: `z.object({ themeId: z.string().max(40) })`

- 가진 테마(`profile.ownedThemeIds`)로만 바꾼다. 몇 번이든 바꿀 수 있다.
- 바뀌는 것은 `profiles.theme_id` 하나다. 레벨·경험치·능력치·재화·가방 개수·모은 칭호 키는 그대로이고, 응답 프로필의 이름(능력치·전리품·칭호·클래스)이 새 테마로 나온다. 지난 기록·광장 카드는 쓴 때의 `themeId`를 그대로 지닌다.

응답 200: `{ "profile": UserProfile }` (새 테마로 그린 프로필)

오류:
- 404 `theme_not_found` — 등록되지 않은 테마 id ("아직 없는 테마예요.")
- 403 `theme_locked` — 안 가진 테마. 튜토리얼로 여는 테마는 "튜토리얼을 마치면 열려요.", 유료 자리(`THEME_ACCESS` `paid`, 아직 없음)는 "아직 준비 중인 테마예요."

### `GET /me/quests`
인증: 필요. 퀘스트 판 (`docs/GAME_SYSTEM.md` 19절). 부를 때마다 판을 채운다 — 기간(7일)이 지난 것은 조용히 정리하고, 빈 자리(최대 3)는 그 사람 기록을 보고 고른다. 여러 번 불러도 같은 판이다. 날짜는 서버 날짜(`todayIso`).

응답 200 (`QuestBoard`, `packages/shared/src/quests.ts`):
```json
{
  "quests": [
    {
      "id": "uuid", "slot": "again-move", "kind": "continue", "themeId": "normal",
      "status": "active", "progress": 0, "target": 1, "basis": "move",
      "bonus": { "xp": 20, "stardust": 30 },
      "basisSkill": null,
      "issuedOn": "2026-12-08", "endsOn": "2026-12-14", "completedAt": null
    }
  ],
  "swapAvailable": true,
  "locked": null,
  "today": "2026-12-08"
}
```
- 튜토리얼 전이면 `{ "quests": [], "swapAvailable": false, "locked": "tutorial" }` — 판을 만들지 않는다.
- `quests`에는 진행 중(`active`)과 오늘 달성한 것(`completed`)만 있다. 기간이 지난 것·바꾼 것·숨긴 것은 내려가지 않는다.
- 이름·한 줄 설명은 내려가지 않는다. 앱이 `slot`과 `themeId`(받은 때의 테마)로 테마 글에서 찾는다. 원문은 담지 않는다.
- `basisSkill`(2026-12-08): 넓히기를 그 사람의 숙련도에서 골랐으면 그 취미 id(`running` 등), 아니면 `null`. 앱이 까닭 한 줄을 "러닝 Lv 3에서 이어지는 길이에요"로 그린다(레벨은 앱의 숙련도에서).

### `POST /me/quests/:id/swap`
인증: 필요. "다른 걸로" — 하루에 한 번(퀘스트 셋을 통틀어). 그 퀘스트를 닫고 같은 결의 다른 퀘스트를 바로 그 자리에 준다. 응답 200: `QuestBoard`.

오류: 404 `not_found`(남의 것·없는 것), 409 `quest_closed`(이미 달성·지나감), 409 `swap_used`("오늘은 이미 하나 바꿨어요. 내일 또 바꿀 수 있어요."), 403 `quests_locked`(튜토리얼 전).

### `POST /me/quests/:id/hide`
인증: 필요. 숨기기 — 언제든. 그 자리는 오늘 비워 두고 다음 날 다른 것으로 채운다(숨긴 칸은 14일 동안 다시 주지 않는다). 응답 200: `QuestBoard`. 오류는 swap과 같다(`swap_used` 없음).

### `POST /me/quests/:id/unhide`
인증: 필요. 숨기기 되돌리기 — 앱이 내려 둔 뒤 몇 초 띄우는 "되돌리기" 알림이 부른다(2026-12-10). **오늘 숨긴 것**만, 기간 안이고 그 칸을 다른 퀘스트가 차지하지 않았을 때 진행 중으로 되돌린다. 숨긴 흔적이 남지 않는다 — 비워 둔 자리는 그대로 돌아오고, 그 칸을 물린 칸(14일)으로 세지 않는다. 바꾸기 하루 한 번과는 상관없다. 응답 200: `QuestBoard`(숨기기 전과 같은 판). 오류: 남의 것·없는 것 404 `not_found`, 숨기지 않았거나 지난 날 숨긴 것 409 `quest_not_hidden`, 튜토리얼 전 403 `quests_locked`.

### 계획 (`/me/plans`)
계획 탭(`docs/PRODUCT_SPEC.md` 6.3, 규칙은 `docs/GAME_SYSTEM.md` 20절). 인증: 모두 필요. 남의 계획은 없는 계획처럼 404 `not_found`.

계획 한 칸 (`packages/shared/src/plan.ts`의 `Plan`):
```json
{
  "id": "uuid",
  "date": "2026-12-08",
  "startMin": 1260,
  "endMin": 1290,
  "part": null,
  "act": "guitar",
  "title": "통기타",
  "status": "planned",
  "entryId": null,
  "questId": null,
  "sourceEntryId": null,
  "bonusXp": 0,
  "checkedAt": null,
  "createdAt": "...",
  "updatedAt": "..."
}
```
- `date`·`startMin`·`endMin`은 기기 시각이다(그날 0시부터 분, 끝은 24:00 = 1440까지, 끝이 시작보다 10분 이상 뒤). 계획이 끝났는지는 앱이 기기 시각으로 정한다.
- `part`: 칸으로 고른 계획이면 `morning`(7–9시)·`day`(12–14시)·`evening`(19–21시). 이번 주 저녁 칸은 `evening`.
- `act`: `run`·`walk`·`stretch`·`guitar`·`cook`·`meal`·`study`·`work`·`meet`·`rest`·`sleep`·`other`.
- `status`: `planned`(계획됨) → 묻기 답 `kept`(그대로 했어)·`changed`(바꿔서 했어)·`skipped`(못 했어).
- `entryId`: 그대로 했어·바꿔서 했어로 남긴 기록, 또는 이어 붙인 같은 날 같은 활동 기록.
- `questId`: 퀘스트 시트의 "계획에 넣기"로 넣은 계획이면 그 퀘스트 id, 아니면 `null`. 퀘스트가 바뀌거나 숨겨지거나 기간이 지나도 계획에는 남는다(앱은 판에 있는 퀘스트일 때만 표시를 그린다).
- `sourceEntryId`(2026-12-10): 할 일 기록("스쿼시 치러 갑니다")이 넣은 계획이면 그 기록 id, 계획 탭에서 만들었으면 `null`. 그 기록을 지우면 아직 끝내지 않은 계획은 함께 지워지고, 끝낸 계획은 남아 `null`이 된다.
- `consent`(2026-12-25): 이름을 쓸 때의 외부 AI 동의(`AiConsentView`의 `answerId`), 동의 없이 썼으면 `null`. `result: "kept"`는 이 이름을 기록 원문으로 쓰므로, 그 동의가 지금도 마지막 답일 때만 외부로 간다. 할 일 기록이 넣은 계획은 그 기록의 것을 잇는다.
- `bonusXp`(2026-12-10): 이 계획을 끝낸 기록이 받은 완수 보너스(지금 20, 못 받았으면 0). 보너스는 그 기록의 `xpGained`에 들어 있다 — 계획 행이 보상을 따로 주지는 않는다. 규칙(30분 규칙·하루 두 번·바꿔서 했어는 없음)은 `docs/GAME_SYSTEM.md` 20절.

#### `GET /me/plans?from=yyyy-mm-dd&to=yyyy-mm-dd`
`from`부터 `to`까지(두 날 포함, 62일 안) 계획을 날짜·시작 시각 순으로. 응답 200: `{ "plans": Plan[] }`. 날짜가 틀리거나 범위가 넘치면 400 `validation_error`.

#### `POST /me/plans`
요청 body:
```json
{ "id": "앱이 만든 uuid (선택)", "date": "2026-12-08", "startMin": 1260, "endMin": 1290, "act": "guitar", "title": "통기타" }
{ "date": "2026-12-10", "part": "evening", "act": "run", "title": "러닝" }
```
- `id`를 보내면 같은 id로 다시 보내도 한 칸만 생긴다(오프라인 대기열). 이미 있으면 200으로 그 칸을 돌려준다. 다른 계정의 id면 409 `plan_id_taken`.
- 시각 없이 `part`만 보내면 그 칸의 기본 시각이 들어간다.
- `title`은 1–40자, `questId`는 선택(80자). `questId`는 그 사람의 퀘스트여야 한다 — 없거나 남의 것이면 400 `quest_not_found`.
- `consent`(선택): 이름을 쓸 때의 동의. 다른 날로 옮긴 계획은 앞 계획의 것을 그대로 싣는다. 없으면(옛 앱) 동의 없이 쓴 이름이다.
- 저장하면 튜토리얼 `plan` 단계도 적는다(앱도 따로 보낸다).

응답 201: `{ "plan": Plan }`. 시각이 틀리면 400 `validation_error`.

#### `PATCH /me/plans/:id`
`date`·`startMin`·`endMin`·`part`·`act`·`title`·`questId` 중 바꿀 것만(`questId: null`이면 퀘스트와 떨어진다, 남의 퀘스트면 400 `quest_not_found`). 이름이 달라지면 함께 온 `consent`로 바꾼다(없으면 `null`). 이름이 그대로면 `consent`가 와도 처음 것을 지킨다. `status: "planned"`는 "못 했어"를 되돌릴 때만 쓴다. 기록으로 남긴 계획(`kept`·`changed`)은 409 `plan_recorded`. 응답 200: `{ "plan": Plan }`.

#### `DELETE /me/plans/:id`
계획만 지운다. 그 계획으로 남긴 기록은 그대로 둔다. 응답 200: `{ "ok": true }`.

#### `POST /me/plans/:id/check`
끝난 계획 묻기에 답한다. 요청 제한은 `generate` 버킷을 같이 쓴다.

요청 body:
```json
{ "result": "kept", "early": true }
{ "result": "changed", "text": "소파에서 쉬었다", "early": true }
{ "result": "skipped" }
{ "result": "kept", "autoSave": true }
```
- `planned`에서 한 번만 바뀐다. 이미 답한 계획이면(동시에 두 번, 대기열이 다시 보냄) 200 `{ "plan": Plan, "alreadyChecked": true }`이고 기록·보상은 더 생기지 않는다.
- `skipped` — 기록도 보상도 깎기도 없다. 200 `{ "plan": Plan }`. 시간표에 쉰 시간으로 남는다.
- `kept` — 같은 날 같은 활동 기록(예시 기록 빼고, 가장 이른 것)이 있으면 새로 만들지 않고 그 기록에 잇는다: 200 `{ "plan": Plan, "linked": true }`. 계획을 세우고 30분 뒤에 남긴 기록이면 완수 보너스를 그 기록 경험치에 더하고(저장한 기록이면 프로필에도 바로), `plan.bonusXp`에 적는다. 계획에 퀘스트가 붙어 있으면 그 퀘스트만 이은 기록으로 세어 `quests`(`QuestTouch[]`, 움직인 것이 없으면 칸이 없다)에 싣고, 이은 기록이 이미 저장됐으면 달성 보너스를 그때 한 번 넣는다(아직이면 그 기록을 저장할 때). 없으면 계획 제목으로 한 줄(`"기타 연습 30분"`, 칸 계획이나 숫자가 든 제목은 제목 그대로)을 기록으로 남긴다. 기록 태그 `["plan", "plan:<act>"]`(+ 러닝·걷기·스트레칭은 `workout`, 모임은 `friend`, 퀘스트 계획이면 `quest:<퀘스트 id>` — 신호가 없는 한 줄이어도 그 퀘스트를 센다).
- `changed` — `text`(1–2000자)가 필요하다. 그 한 줄을 기록으로 남긴다(태그 `["plan"]`).
- 기록을 남기면 보통 기록 흐름(`POST /adventures/generate`와 같은 함수 — 번역·능력치·전리품, 프라이버시 경고)을 지난다. 응답 201 `{ "plan": Plan, "generated": GenerateResponse }`. `early: true`면 결과 화면이 먼저 뜨고 늦은 결정은 `GET /adventures/:id/wait`로 받는다. 보상은 `POST /adventures/:id/save` 때 한 번(떠나면 저장).
- `consent`(선택) — 답할 때의 동의, `POST /adventures/generate`의 것과 같다. `kept`는 이름을 쓸 때의 동의와 같아야 외부로 간다. `agreedHere: true`(선택)는 그 계획을 남기는 자리에서 물어 방금 동의했다는 뜻이고, 이때만 이름을 그 전에 썼어도 답의 동의로 보낸다. `changed`는 새로 쓴 글이라 답의 동의만 본다.
- `autoSave: true`(오프라인 대기열이 다시 보낼 때) — 결과 화면 없이 바로 나만 보기로 저장한다. 응답 201 `{ "plan", "generated", "saved": { "adventure", "profileDelta", "inventoryDelta" } }`(`saved`는 `POST /adventures/:id/save` 응답과 같다).
- 기록을 만들다 실패하면 계획은 `planned`로 돌아가고(다시 답할 수 있다) 모험이 안 생긴 기록은 지운다.

오류: 400 `validation_error`(바꿔서 했어인데 `text` 없음 등), 404 `not_found`.

### `POST /entries`
인증: 필요. rawText는 **작성자 본인만** 이후 조회 가능.

요청 body:
```json
{
  "rawText": "비 맞으면서 출근하고 회의 3개, 저녁엔 헬스장 갔어요",
  "moodTags": ["workout"],
  "activityTags": [],
  "attachmentMetadata": [{ "kind": "photo", "label": "오늘의 순간" }],
  "date": "2026-07-05",
  "visibility": "private"
}
```
zod 핵심 제약: `rawText` 1~2000자 필수, `date`는 `yyyy-mm-dd` 정규식, `moodTags`/`activityTags` 최대 10개, `attachmentMetadata` 최대 10개, `visibility`는 `private|friends|public`(기본 `private`).

응답 201:
```json
{
  "entry": { "id": "uuid", "date": "2026-07-05", "rawText": "...", "moodTags": [], "activityTags": [], "attachments": [], "visibility": "private", "privacyStatus": "clean", "createdAt": "..." },
  "privacyWarnings": [{ "kind": "phone", "message": "..." }]
}
```

### `GET /entries`
인증: 필요. 본인 기록만, `date` 내림차순.

응답 200: `{ "entries": [Entry, ...] }` — 능력치 결정기가 기록 종류를 정한 기록은 `kind`(`plan`·`reluctant`·`thought`·`mixed`·`done`)가 붙는다(아래 기록 종류).

### `GET /entries/:id`
인증: 필요. 타인 소유면 **404**(`not_found`) — 존재 자체를 숨긴다.

응답 200: `{ "entry": Entry }`

### `DELETE /entries/:id`
인증: 필요. 기록 지우기 (`docs/GAME_SYSTEM.md` 22절) — 원문·결과·광장 카드(응원·댓글 포함)를 지우고 그 기록이 준 보상(경험치·의뢰 보수·별가루·능력치·전리품·칭호·월드 진행도)을 되돌린다. 경험치를 빼다 레벨이 내려갈 수 있다. 그 기록으로 답한 계획은 답하기 전(`planned`)으로 돌아간다. 서버에는 id만 남는다(`deleted_entries`).

응답 200: `{ "deleted": true, "already": false, "revoked": { "xpLost": 105, "currencyLost": 200, "level": 1, "leveledDown": false } }` — 저장하지 않은 기록·예시 기록이면 `revoked: null`. 같은 id를 다시 지우면 `already: true`. 아직 서버에 없는 uuid면(앱 대기열이 보내는 중) id를 먼저 남기고 200. 남의 기록이면 **404**(존재를 숨긴다). uuid가 아니고 없는 id도 404.

### `POST /adventures/generate`
인증: 필요. 기존 `entryId`를 재사용하거나 새 `rawText`로 즉석 entry를 만든다(둘 중 하나 필수).

요청 body:
```json
{
  "entryId": "uuid (선택)",
  "id": "uuid (선택) — 새로 만들 기록의 id를 앱이 정할 때",
  "writtenAt": "2026-12-08T00:12:00.000Z (선택) — 앱이 이 기기에서 쓴 때",
  "rawText": "entryId 없을 때 필수, 1~2000자",
  "moodTags": [],
  "activityTags": [],
  "attachmentMetadata": [],
  "date": "2026-07-05",
  "localMin": 1085,
  "locale": "ko-KR",
  "early": false
}
```
zod: `.refine((d) => d.entryId || d.rawText, ...)`, `date` 기본값은 오늘(서버 `todayIso()`), `locale`은 리터럴 `ko-KR`만 허용.

`id`(uuid, 선택): 앱이 정한 새 기록 id. 서버에 닿지 못할 때 앱이 만든 기록을 다시 닿았을 때 같은 id로 보낸다(앱의 기록 대기열 `src/state/recordQueue.ts`). 같은 사용자가 같은 id로 다시 보내면 새로 만들지 않고 그 기록의 결과를 **200**으로 준다 — 응답을 못 받고 다시 보내도 기록·보상이 둘이 되지 않는다(기록만 있고 결과가 없으면 이제 만든다). 다른 사용자의 id면 **409** `entry_id_taken`(그 기록에 대해서는 아무것도 알려 주지 않는다). uuid가 아니면 400. **지운 기록의 id면 410** `entry_deleted`(같은 사용자) — 되살리지 않는다. 앱 대기열은 4xx를 받으면 그 일을 버린다. 남이 지운 id면 409. `date`는 쓴 날 그대로 보낸다.

`writtenAt`(ISO 8601 시각, 시간대 `Z`나 `+09:00` 붙임, 선택): 앱이 이 기기에서 쓴 때. 서버에 닿지 못할 때 쓴 기록을 나중에 보낼 때 함께 보낸다. **지난 7일 안이고 미래가 아니면** 그 시각을 기록 시각(entry `createdAt`, 일지의 "오전 9:12")으로 쓰고, 아니면 서버가 받은 때다(기기 시계를 그대로 믿지 않는다 — `server/src/game/recordTime.ts`). 새로 만드는 기록에만 쓰고, `entryId`나 이미 만든 `id`로 다시 보내면 처음 시각을 지킨다. 시각 모양이 아니면 400. 결과(adventure)의 `createdAt`은 만든 때 그대로다.

`localMin`(정수 0–1439, 선택, 2026-12-10): 쓴 때의 기기 시각(그날 0시부터 분). 할 일 기록이 넣는 계획의 기본 시각(다음 10분부터 한 시간)에만 쓴다. 없으면 저녁 칸.

`consent`(선택, 2026-12-25): 이 글을 쓸 때의 외부 AI 동의 — 그때 `AiConsentView.record.answerId`. 기록에 저장하고(`entries.consent_id`) **그 동의가 지금도 마지막 답일 때만** 외부로 보낸다. 없거나 `null`이거나(답하기 전, 거절, 옛 앱) 그사이 거두었으면 서버 안에서 만들고, 나중에 다시 동의해도 이 글은 나가지 않는다. 이미 있던 기록을 다른 `consent`로 다시 보내면 비우고, 비운 것은 다시 채우지 않는다 — 앞 요청이 아직 만드는 중이어도 남은 외부 요청은 나가지 않는다(계획 답을 다시 보낼 때도 같다). 이 기록이 넣은 계획도 같다. 모양이 틀린 값은 오류가 아니라 없는 것으로 본다.

`early: true`(앱이 쓰는 방식, 기본 `false`): 프로바이더가 이야기만 쓰는 경우(`openai`·`mock`)에는 기록·경험치·별가루·프라이버시 경고를 **바로** 저장·응답하고, 능력치와 판타지 번역은 서버가 이어서 채운다. 아직인 부분은 `adventure.pending`(`["stats", "story"]` 중)에 적히고, 그 칸은 그동안 키워드 엔진 값이다. 앱은 `GET /adventures/:id/wait`로 채워진 결과를 받는다. 50ms 안에 끝나는 부분(mock 번역, 꺼진 결정기, 401·429로 막힌 키)은 첫 응답에 함께 실린다. 보상까지 LLM이 정하는 `claude`·`local`은 `early`여도 다 끝난 뒤 한 번에 응답한다.

동작:
1. entry 확보(로드 또는 신규 생성) → `detectPrivacyWarnings(rawText)`(서버가 유일한 판정 주체)
2. `provider.generate(...)`(mock / openai / claude / local)와 능력치 결정기(OpenAI·Jev)를 동시에 호출. 능력치는 결정기 값을 쓰고, 결정기가 넘기면 프로바이더 값을 쓴다(위 "능력치 결정" 참고)
3. 출력 검증 후 `adventures` 테이블에 **`isSaved=false, isShared=false`**로 저장 — 아직 확정 안 된 예시 상태
4. **보상(XP/재화/스탯/인벤토리)은 이 시점에는 적용되지 않는다.** 응답의 `profileDelta`/`inventoryDelta`는 저장/공유 시 반영될 값의 예상치(projection)일 뿐이다.

응답 201:
```json
{
  "adventure": {
    "id": "uuid", "entryId": "uuid", "date": "2026-07-05",
    "title": "비의 성채를 통과한 견습 기사",
    "subtitle": "...", "narrative": ["...", "..."],
    "statDeltas": [{ "key": "will", "label": "의지", "delta": 3, "tone": "gain" }],
    "xpGained": 139, "currencyGained": 160,
    "loot": [{ "id": "rain", "name": "젖은 망토", "rarity": 1, "icon": "🧥", "quantity": 1, "...": "LootItem" }],
    "themeId": "normal",
    "titleSlot": "rain-commute",
    "titleBadge": "비를 뚫고 출근한 자",
    "privacyWarnings": [],
    "shareCardText": "...", "heroTheme": "rain", "visibility": "private"
  },
  "profileDelta": { "xpGained": 139, "currencyGained": 160 },
  "inventoryDelta": [{ "itemId": "rain", "name": "젖은 망토", "quantityAdded": 1 }],
  "privacyWarnings": [],
  "generatedBy": "openai",
  "statsDecidedBy": "openai"
}
```

**테마 (2026-12-07, 테마 1단계)**: 저장은 키로, 이름은 그릴 때 테마에서 찾는다. `loot[].id`는 전리품 변형 id(`packages/shared/src/themes/slots.ts`의 `LootId` 51종 — 칸 id `meal`이거나 `칸.뜻` `meal.soup`), `titleSlot`은 칭호 칸 id(12칸, 칸이 생기기 전 기록이면 `null`), `themeId`는 기록을 쓴 때의 테마다 — 지난 기록은 쓴 때의 테마로 그린다. `name`·`titleBadge`·`statDeltas[].label`은 그 테마 문구로 채워 보내는 호환 필드다(앱은 키로 다시 찾는다). 경험치·레벨·능력치 숫자·전리품 변형·희귀도는 테마와 상관없이 같다.
`statsDecidedBy`는 능력치를 OpenAI가 정했으면 `openai`, Jev가 정했으면 `jev`, 프로바이더 값으로 넘겼으면(결정기 꺼짐 포함) `fallback`이다. 넘김 이유와 점수는 응답에 싣지 않고 서버에만 저장한다.

`early` 응답에서 아직인 부분이 있으면: `adventure.pending: ["stats", "story"]`, `generatedBy: null`(이야기가 아직), `statsDecidedBy: null`(능력치가 아직), `inventoryDelta: []`(전리품은 번역이 고른다).

**전리품 변형 (2026-12-25)**: 프로바이더는 칸(`LootSlot` 15개)까지만 고르고, 서버가 저장 직전에 변형과 희귀도를 굴린다. 한 일이 있는 기록(`done`·`mixed`)은 `loot`가 비지 않는다(맞는 칸이 없으면 하루 조각 `day`·`day.noon`·`day.night`…). 다만 결정기가 종류를 정하지 못했고 원문이 안 한 일뿐이면("청소해야겠다") 종류가 `done`이어도 비어 있을 수 있다(`lootKindOf`). `loot[].turn`은 그날 그 칸에서 쓴 번호(0부터)로, 같은 사용자·날짜·칸·번호면 다시 만들어도 같은 변형이다. 지운 기록의 번호는 비어서 다시 쓰면 돌아온다(하루 조각의 ★1만은 `localMin`을 따라간다). 번호가 생기기 전 기록에는 `turn`이 없다. 요청의 `localMin`은 하루 조각의 아침·낮·밤에도 쓴다(없으면 서버가 받은 때의 한국 시각). 칸 id(`meal`)는 그 칸의 첫 ★1 변형이라 예전에 받은 가방·기록은 그대로 읽힌다. 규칙은 `docs/GAME_SYSTEM.md` 5절.

**튜토리얼 첫 기록 (2026-12-07)**: 아직 튜토리얼 `record`를 끝내지 않은 사용자의 내 한 줄(예시 기록 제외)이면 `adventure.loot`가 비지 않는다 — 한 일이 있는 기록은 아래 빈손 막기로, 한 일이 없는 첫 기록은 `rest` 칸 하나로. 번역이 뒤에 채워 전리품을 다시 골라도 같다. 보상 수치는 그대로다(`docs/GAME_SYSTEM.md` 16절).

**퀘스트 (2026-12-08)**: 서버가 기록을 받을 때 그 사람의 진행 중 퀘스트에 맞춰 보고(하루에 한 번까지 센다), 이 기록이 움직인 퀘스트를 `adventure.quests`에 싣는다 — `[{ "questId", "slot", "themeId", "progress", "target", "completed", "bonus": { "xp", "stardust" } }]`(움직인 것이 없으면 칸이 없다). `early`면 능력치가 뒤이어 온 때 한 번 더 맞춰 보고, 더해진 것은 `GET /adventures/:id/wait`의 `adventure.quests`로 받는다(거두지 않는다). 달성 보너스는 저장·공유 때 기록 보상과 함께 들어간다.

**연속 기록 보너스 (2026-12-10)**: `xpGained`에는 연속 기록 경험치 보너스가 들어 있고, 그 몫이 `adventure.streakBonusXp`다(0이면 칸이 없다). 이 기록 날까지 저장한 기록으로 센 연속 기록(이 기록 자신은 아직 세지 않는다) × 2, 최대 +20 — 기록을 만들 때 한 번 정해 `adventures.streak_bonus_xp`에 남긴다. 키워드 엔진이 경험치에 넣으므로 mock·openai·library가 같고, 경험치를 LLM이 정하는 claude·local에는 서버가 더한다(`docs/GAME_SYSTEM.md` 3절).

**버프권 경험치 (2026-12-11)**: 첫 레벨업 선물의 일주일 경험치 버프권이 켜져 있으면(받은 때부터 7일, 기록을 쓴 때 기준) `xpGained`에 기록 경험치(기본 + 활동, 연속 기록 보너스 뺀 값)의 0.5배(반올림)가 더 들어 있고, 그 몫이 `adventure.boostBonusXp`다(0이면 칸이 없다). 연속 기록 보너스에는 곱하지 않는다. 기록을 만들 때 한 번 정해 `adventures.boost_bonus_xp`에 남긴다(`docs/GAME_SYSTEM.md` 24절).

**숙련도 (2026-12-08)**: `adventure.skillGains`는 이 기록이 기른 숙련도다 — `[{ "hobbyId": "running", "xp": 40, "totalXp": 80 }]`. 원문에서 취미 사전으로 찾고(번역·능력치 결정기와 상관없이, LLM 없음), 기록을 만들 때 한 번 정해 `adventures.skill_gains_json`에 남긴다 — `early`여도 첫 응답에 실린다(능력치 결정기가 할 일·하기 싫음·마음만으로 정하면 능력치가 올 때 `[]`로 바뀐다, 아래 기록 종류). `xp`는 이 기록이 더한 숙련 경험치(같은 날 같은 취미의 둘째는 절반, 셋째부터는 0.2배), `totalXp`는 이 기록까지 그 취미에 모은 값(이미 저장한 기록 + 이 기록)이라 앱이 그때의 레벨·레벨 업·처음 자란 취미를 그린다. 취미가 없는 기록(출근·야근·잠·식사·청소)은 `[]`이고 능력치만 오른다. 한 기록이 기르는 취미는 원문에 나온 차례로 둘까지. 숙련도에는 저장할 때만 들어간다(`profile.skills`는 저장한 기록만 센다). 예시 기록은 `[]`. 숙련도가 생기기 전 기록은 서버가 시작할 때(또는 `npm run skills:backfill`) 저장한 차례로 채운다.

**기록 종류와 한 일이 없는 기록 (2026-12-10)**: 기록마다 종류를 정한다 — `done`(한 일), `plan`(할 일·가는 중, "스쿼시 치러 갑니다"), `reluctant`(하기 싫음·미룸, "일 해야 되는데 너무 귀찮다"), `thought`(생각·마음만), `mixed`(한 일과 할 일이 섞임). 능력치 결정기가 능력치와 **같은 요청**에서 선택 질문으로 답하고(호출은 기록당 한 번), 확신이 0.6 미만이거나 결정기가 꺼졌거나 실패하면 원문 규칙(`entryKindByRules`)으로 정한다. 계획 탭 "그대로 했어"로 남긴 기록은 늘 `done`이다. `plan`·`reluctant`·`thought`이면 프로바이더와 상관없이 `adventure.titleSlot`이 `null`, `titleBadge`가 `""`, `skillGains`가 `[]`이고, `loot`는 키워드 엔진이 그 글에서 잡은 칸(비·힘든 하루)만 남는다(번역이 고른 칸은 걷는다). 능력치는 결정기 답이 있어도 키워드 엔진 값이라 `statsDecidedBy`는 `fallback`(결정 기록 `fallbackReason: "undone"`, 결정기 답은 `previous`에), 경험치는 `RECORD_XP_RULES.undone`이다. `mixed`는 한 일 마디만 센다. 이야기(제목·서사)는 프로바이더 것이고, 번역 묶음은 같은 종류의 씨앗에서만 고른다(`docs/GAME_SYSTEM.md` 23절).
- 결정기가 정한 종류는 `adventure.entryKind`와 `Entry.kind`(`GET /entries`)에 실린다. 원문 규칙으로 정했으면 두 칸이 없다 — 앱이 같은 규칙으로 다시 센다.
- `early`: 첫 응답은 원문 규칙의 종류로 만든 값이다. 결정기가 다른 종류로 답하면 능력치(`stats`)가 올 때 `statDeltas`와 함께 `xpGained`·`currencyGained`·`skillGains`·`titleSlot`·`loot`도 바뀔 수 있고, 이야기(`story`)는 종류가 정해진 뒤 쓴다. 저장 전에는 보상이 들어가지 않으므로 앱은 마지막 값을 쓴다.
- `stat_decision_json`(서버 내부)에는 `entryKind: { "value", "by": "decider" | "rules" | "plan_check" }`와 결정기의 종류 답(`kind: { value, confidence, probabilities }`)이 남는다.

**계획 (2026-12-10)**: `adventure.plan`(없으면 칸이 없다, `docs/GAME_SYSTEM.md` 20절):
- `{ "made": { "id", "title", "date", "startMin", "endMin", "part", "bonusXp": 20 } }` — 할 일 기록이 넣은 계획. `bonusXp`는 끝내면 받을 보너스. 앱은 "언제부터 언제까지"를 물어 `PATCH /me/plans/:id`로 시각을 고친다.
- `{ "done": { "id", "title", "bonusXp": 20 } }` — 이 기록이 끝낸 계획과 받은 완수 보너스(0이면 계획만 끝냈다). 보너스는 `xpGained`에 들어 있다 — 앱은 경험치 칩에서 빼서 따로 보인다. `early`면 능력치와 함께 온다.
- 어떤 계획을 끝냈는지: 서버가 열린 계획(기록 날짜, 새벽 5시 전에 쓴 기록이면 그 앞날까지, 기록보다 먼저 만든 `planned`)의 이름이 기록에 한 일로 적혔는지 보고, 그런 계획이 하나뿐일 때만 잇는다(`docs/GAME_SYSTEM.md` 20절). 열린 계획의 이름·날짜·시각은 외부로 보내지 않는다. `stat_decision_json`에는 `planLink: { "planId", "by": "rules" | "plan_check" | "made", "bonusXp", "noBonus"?: "too_soon" | "daily_cap" | "changed" }`가 남는다(2026-12-25 전 기록에는 결정기 답 `plan`과 `by: "decider"`도 있다).

**회복 드랍 (2026-12-08)**: 이 기록까지 센 피로도(`profile.fatigue`와 같은 계산, 기준일은 요청의 `date`)가 60 이상이면 0.15~0.3 확률로 `adventure.loot`에 회복 칸(`rest`) 하나가 더해지고(없고 네 개 미만일 때), 잠·쉼·몸풀기가 든 기록(일·야근·밤샘·잠 설침이 섞이지 않은)이나 `recorded` 칭호면 `titleSlot`이 `rest`가 된다. 주사위는 entry id 해시라 `early`의 늦게 오는 이야기에도 같다. 첫 기록 전리품 보장 뒤에 얹고, 경험치·별가루·능력치는 그대로다(`docs/GAME_SYSTEM.md` 19절).

### `GET /adventures/:id/wait?pending=stats,story&timeoutMs=20000`
인증: 필요. 타인 소유면 404. 긴 기다림(long-poll): `pending`에 적은 부분 중 하나라도 끝나면, 또는 `timeoutMs`(0~30000, 기본 20000)가 지나면 그때의 모험을 준다. 앱이 아직이라고 아는 부분이 이미 끝났으면 바로 준다. 앱은 돌아온 `adventure.pending`이 빌 때까지 다시 부른다.

응답 200: `{ "adventure": AdventureResult }` (`pending`이 없으면 다 채워진 것)

뒤 작업은 서버 프로세스 메모리에만 있다. 서버가 그사이 다시 시작되면 남은 칸은 키워드 엔진 값으로 끝낸다(이 엔드포인트나 조회·저장 때).

### `GET /adventures`
인증: 필요. 본인 것 중 **`isSaved=true` 또는 `isShared=true`**만 반환(생성만 하고 버려진 임시 결과는 제외). `date desc, createdAt desc` 정렬.

응답 200: `{ "adventures": [AdventureResult, ...] }`

### `GET /adventures/:id`
인증: 필요. 타인 소유면 404.

응답 200: `{ "adventure": AdventureResult }`

### `POST /adventures/:id/save`
인증: 필요. "모험일지에 비공개 저장". 이미 저장돼 있으면 보상 재적용 없이 그대로 반환(`profileDelta: null`). 능력치·번역을 채우는 중이면 끝날 때까지 기다렸다가(번역 시간 초과 25초) 번역이 고른 전리품으로 보상한다.

응답 200(신규 저장):
```json
{ "adventure": AdventureResult, "profileDelta": { "xpGained": 159, "currencyGained": 190, "questBonus": { "xp": 20, "stardust": 30 }, "leveledUp": false, "level": 12, "newTitle": "비를 뚫고 출근한 자" }, "inventoryDelta": [InventoryDelta, ...] }
```
`profileDelta.xpGained`·`currencyGained`는 실제로 들어간 값(기록 보상 + 이 기록이 달성한 퀘스트 보너스 `questBonus`)이다. 퀘스트는 능력치를 올리지 않는다.

### `POST /adventures/:id/share`
인증: 필요. 피드에 공개 게시물 생성(`feed_posts`). 번역을 채우는 중이면 끝날 때까지 기다렸다가 번역된 제목·서사로 카드를 만든다(키워드 엔진 자리값은 광장에 나가지 않는다). 최초 저장이 안 된 모험이면 이 시점에 **1회만** 보상 적용 후 `isSaved=true, isShared=true`로 갱신. 이미 저장된 모험을 공유하면 `profileDelta: null`(중복 지급 방지).

동일한 adventure를 다시 공유해도 `feedPosts.adventureId` 유니크 조회로 기존 post를 재사용한다(중복 게시물 방지). 내린 뒤(`DELETE /adventures/:id/share`) 다시 공유하면 새 post다(응원은 처음부터, 보상은 다시 나가지 않는다).

응답 200:
```json
{
  "adventure": AdventureResult,
  "post": { "id": "uuid", "author": { "name": "별빛", "avatar": "🧑‍🎓", "colorRole": "will" }, "timeAgo": "방금 전", "adventureTitle": "...", "summary": ["...", "...", "..."], "themeId": "normal", "statTags": [{ "key": "will", "delta": 3, "label": "의지 +3", "colorRole": "will" }], "lootTags": [{ "slot": "rain", "label": "젖은 망토", "icon": "🧥" }], "reactions": [{ "type": "blessing", "label": "축복", "count": 1 }, ...], "commentsCount": 0, "imageVariant": "rain", "isMine": true },
  "profileDelta": { "...": "ProfileDelta 또는 null" },
  "inventoryDelta": [ "..." ]
}
```

### `DELETE /adventures/:id/share`
인증: 필요. 광장에서 내리기 — 이 기록의 광장 카드와 그 카드의 응원·댓글을 지우고 `isShared=false`로 둔다. 기록은 일지에 나만 보기로 남고 보상은 그대로다. 두 번 불러도 같다(`removed: false`). 남의 기록이면 404.

응답 200: `{ "adventure": AdventureResult, "removed": true }`

### `GET /feed`
인증: 필요(피드 자체는 공개 콘텐츠지만 라우트는 보호됨). `visibility=public`만, 최신순 50개.

응답 200: `{ "posts": [FeedPost, ...] }` — `summary`/`statTags`/`lootTags`는 항상 sanitize된 판타지 필드만. rawText는 절대 포함되지 않는다(`server/tests/api.test.ts`의 공유 테스트로 검증됨).

`author.name`은 글쓴이의 지금 닉네임이다. 공유·응원 응답의 `post`도 같다. 카드 줄의 `author_name`은 바뀐 약관 시행 전과 앞 버전이 읽는 칸이고, 닉네임을 바꾸면 같이 고친다.

카드는 키로 저장된다: `statTags`는 `{key, delta}`, `lootTags`는 `{slot}`(전리품 변형 id), 그리고 카드의 `themeId`. `label`은 카드 테마로 채운 호환 필드다. 칸이 생기기 전 카드의 `{label: '체력 +2'}`·`{label: '젖은 망토'}`는 서버가 시작할 때 키로 옮기고(`server/src/db/themeBackfill.ts`), 노말 이름표로 키를 찾지 못한 태그('인내 +2' 같은 옛 데모 태그)는 보이지 않는다.

### `POST /feed/:postId/reactions`
인증: 필요.

요청 body: `{ "type": "blessing" | "potion" | "cheer" }`

동작: `(postId, userId, type)` 유니크 인덱스 + `onConflictDoNothing()` — 같은 유저가 같은 타입을 중복 눌러도 카운트가 늘지 않는다(멱등).

응답 200: `{ "post": FeedPost }`

### `DELETE /feed/:postId/reactions/:type`
인증: 필요. `type`은 URL param(`blessing|potion|cheer`), 아니면 400 `validation_error`.

응답 200: `{ "post": FeedPost }`

### `GET /feed/:postId/comments`
인증: 필요.

응답 200:
```json
{ "comments": [{ "id": "uuid", "body": "...", "author": { "name": "민지", "avatar": "🧙‍♀️" }, "createdAt": "..." }] }
```
`author.name`은 쓴 사람의 지금 닉네임이다.

### `POST /feed/:postId/comments`
인증: 필요. 요청 body: `{ "body": "1~300자" }`. 응답 201: `{ "id": "uuid" }`.

### `GET /character`
인증: 필요.

응답 200:
```json
{
  "profile": UserProfile,
  "stats": Stat[],
  "recentUnlocks": [{ "name": "철벽의 수련자", "effect": "방어력이 +5%" }],
  "inventoryPreview": LootItem[4개까지],
  "worldProgress": WorldArea[]
}
```

### `GET /inventory`
인증: 필요.

응답 200:
```json
{ "currency": { "stardust": 1240, "memoryStones": 18 }, "items": LootItem[], "titleKeys": TitleKey[], "titles": string[] }
```

`items`는 변형 id로 저장된 가방을 가방 차례(`BAG_LOOT_ORDER`)로 놓고 프로필 테마 이름으로 채운다. `titles`는 `titleKeys`를 프로필 테마 문구로 바꾼 것이다.

### `GET /inventory/:itemId`
인증: 필요. `itemId`는 전리품 변형 id다(`meal`, `meal.soup`; 옛 id `wet-cloak` 등은 404). 아이템이 카탈로그(`inventory_items`)에 없으면 404. 소유하지 않은 아이템도 조회는 가능하며 `quantity: 0`으로 응답(도감 상세 뷰용).

응답 200:
```json
{ "item": { "id": "rain", "name": "젖은 망토", "description": "...", "rarity": 1, "icon": "🧥", "quantity": 2, "source": "...", "flavorText": "...", "category": "equipment", "colorRole": "gold" } }
```

### `GET /world`
인증: 필요.

응답 200: `{ "areas": WorldArea[] }`

### 광장 사용자 글 (`/plaza/*`)

사용자가 직접 올리는 모임·대회·중고·과외 글(설계 `docs/PRODUCT_SPEC.md` 6.4, 안전 `docs/PRIVACY_AND_SAFETY.md` 7절, 타입 `packages/shared/src/plaza.ts`). 사진 받기(`GET /plaza/photos/:id`)만 빼고 모두 인증이 필요하다. 글·광고 응답에는 연락 방법이 없다.

`PlazaPost`:
```json
{
  "id": "…", "kind": "meetup", "hobbyId": "running", "region": "서울 마포구",
  "title": "토요일 아침 한강 러닝", "body": "…",
  "photos": [{ "id": "…", "path": "/plaza/photos/…", "width": 960, "height": 630 }],
  "detail": { "kind": "meetup", "startsAt": "2026-12-19T07:30", "online": false },
  "state": "open", "author": { "name": "별빛", "isMine": false },
  "createdAt": "…", "updatedAt": "…"
}
```
`detail`은 종류마다 다르다: 모임·대회 `{ startsAt, online }`(그 동네 시각 `YYYY-MM-DDTHH:mm`), 중고 `{ price }`(0이면 나눔), 과외 `{ subject, online, price | null }`. `state`는 `open`·`closed`(마감·판매 완료)·`reviewing`(신고로 숨겨져 운영자 검토 중, 쓴 사람에게만 보임). `author.name`은 쓴 사람의 지금 닉네임이다.

| 메서드 · 경로 | 하는 일 |
| --- | --- |
| `GET /plaza/me` | `{ me: { region, hobbies, recordHobbies, suspended } }` — `recordHobbies`는 내 숙련도의 취미(저장한 기록에서 자란 것, 많이 자란 순 — `profile.skills` 차례). 레벨은 앱이 숙련도에서 붙인다 |
| `PUT /plaza/me` | `{ region?: "서울 마포구", hobbies?: HobbyId[] }` — 동네(시·도 + 시·군·구, 목록 밖은 400)·관심 취미 |
| `GET /plaza/feed` | `{ me, posts: PlazaPost[], ad: PlazaAd \| null }` — 내 동네 → 같은 시·도 → 그 밖, 칸마다 내 취미 먼저, 그다음 새 글. 닫힌 글·지난 모임·숨긴 글·정지된 사람 글·차단(서로)·내가 신고한 글은 빠진다. 100개까지 |
| `GET /plaza/posts/mine` | 내 글 전부(검토 중 포함, 지운 글 제외) |
| `GET /plaza/posts/:id` | 글 하나. 남의 글은 보이는 글만(숨김·차단·정지면 404) |
| `POST /plaza/posts` | `{ hobbyId, region, title, body, contact, photoIds, detail, adultConfirmed }` → 201 `{ post, privacyWarnings }` |
| `PUT /plaza/posts/:id` | 같은 몸체로 고치기(내 글만). 닫힌 글 409 `closed`, 검토 중 409 `reviewing`, 종류 바꾸기 400 `kind_changed` |
| `POST /plaza/posts/:id/close` | 마감·판매 완료(되풀이해도 같음) |
| `POST /plaza/posts/:id/contact` | `{ contact }` — 보이는 글만, 닫힌 글 409. 내 글도 받을 수 있다(고치기용) |
| `POST /plaza/posts/:id/report` | `{ reason: spam\|scam\|banned\|abuse\|minor\|privacy\|other }` — 내 글 400 `own_post`. 서로 다른 3명이면 숨김 |
| `POST /plaza/posts/:id/block` | 쓴 사람 차단(서로 안 보임). 나 자신 400 |
| `GET /plaza/blocks` · `DELETE /plaza/blocks/:id` | 차단 목록(`{ blocks: [{ id, createdAt }] }`, 이름 없음) · 풀기 |
| `POST /plaza/photos` | `{ data: base64 }` (JPEG·PNG, 3MB까지) → 201 `{ photo }`. 서버가 EXIF·GPS·주석을 지우고 저장. 413 `photo_too_large`, 400 `invalid_photo`, 429 `photo_daily_limit`(사람당 하루 30MB — `PLAZA_PHOTO_DAILY_MB`, 한국 시간 하루, 올린 양을 센다). 글에 붙지 않은 사진은 하루 뒤 청소가 지운다 |
| `GET /plaza/photos/:id` | 사진 바이트 — 보이는 글에 붙은 것만(인증 없이, 추측할 수 없는 id로) |

글쓰기 오류 코드(400): `region_required`(만나서 하는 글에 동네 없음), `adult_required`(과외 성인 확인), `invalid_time`·`past_time`, `contact_in_text`(본문에 전화번호·계좌·오픈채팅 — 연락 칸으로), `banned_item`, `banned_word`, `invalid_photos`. 403 `suspended`(정지된 사람), 429 `daily_limit`.

`PlazaAd`(운영자가 넣는 광고 칸 `plaza_ads`): `{ id, advertiser, brandMark, title, meta, why, whyDetail, cta, url }`. 기간 안의 켜진 광고 가운데 내 취미와 맞는 것을 먼저 고른다. 광고를 누르거나 사도 보상은 그대로다.

### 운영자 검수 (`/admin/plaza/*`)

`Authorization: Bearer $ADMIN_TOKEN`(24자 이상). `ADMIN_TOKEN`이 없으면 경로 전체가 404, 틀리면 401. 화면은 아직 없고 `cd server && npm run plaza:admin -- <명령>`으로 쓴다(`PLAZA_API_URL`, 기본 `http://localhost:$PORT`).

| 메서드 · 경로 | 스크립트 | 하는 일 |
| --- | --- | --- |
| `GET /admin/plaza/queue` | `queue` | 숨겨진 글(신고·운영자) — 연락 방법·쓴 사람 id·신고 내역 포함 |
| `GET /admin/plaza/posts/:id` | `show <id>` | 글 하나(지운 글도) |
| `POST /admin/plaza/posts/:id/hide` | `hide <id>` | 숨기기 |
| `POST /admin/plaza/posts/:id/restore` | `restore <id>` | 되살리기 — 쌓인 신고를 풀어 같은 신고로 다시 숨겨지지 않게 |
| `DELETE /admin/plaza/posts/:id` | `delete <id>` | 지우기 — 사진과 쓴 내용(제목·글·연락처)을 지우고 신고 기록이 딸린 줄(쓴 사람 번호·취미·종류·때)만 남긴다 |
| `POST /admin/plaza/users/:userId/suspend` | `suspend <userId> [일수] [이유]` | `{ days = 7, reason }` 정지 — 글쓰기·고치기 403, 그 사람 글은 남에게 안 보임 |
| `POST /admin/plaza/users/:userId/unsuspend` | `unsuspend <userId>` | 정지 풀기 |

### 계정 지키기·첫 레벨업 선물·친구 초대 (2026-12-11)

`server/src/routes/account.ts`. 보상(경험치·능력치·별가루·가방)은 이 길에서 바뀌지 않는다 — 버프권은 그 뒤에 쓰는 기록의 경험치에만 붙는다(`docs/GAME_SYSTEM.md` 24절).

**로그인 = 지금 익명 계정에 제공자 계정을 잇기.** 앱은 제공자 화면에서 받은 OIDC `id_token`만 보내고, 서버가 제공자 공개 키(JWKS)로 서명·`iss`·`aud`·`exp`를 확인해 `sub`만 남긴다(`server/src/accounts/identity.ts`). 이메일·이름·사진은 받지도 저장하지도 않는다. 공개 키는 1시간마다, 또 모르는 kid가 오면 다시 받는다. 받지 못하면 전에 받은 키를 계속 쓴다(제공자가 잠깐 아파도 로그인이 되게 — 그동안은 제공자가 거둔 키도 통한다). 이은 표는 `auth_identities`(제공자, sub, 계정) — 한 제공자 계정은 한 하루던전 계정에만, 한 계정은 제공자마다 하나만.

| 제공자 | JWKS | `iss` | `aud` (환경변수, 쉼표로 여럿) |
| --- | --- | --- | --- |
| `apple` | `https://appleid.apple.com/auth/keys` | `https://appleid.apple.com` | `APPLE_CLIENT_IDS` (번들 id, 웹은 Services ID) |
| `google` | `https://www.googleapis.com/oauth2/v3/certs` | `https://accounts.google.com`·`accounts.google.com` | `GOOGLE_CLIENT_IDS` (iOS·Android·웹 OAuth 클라이언트 id) |
| `kakao` | `https://kauth.kakao.com/.well-known/jwks.json` | `https://kauth.kakao.com` | `KAKAO_CLIENT_IDS` (네이티브 앱 키·REST API 키, OpenID Connect 켜기) |
| `dev` | — | — | `AUTH_DEV_LOGIN=true` + `NODE_ENV`가 production이 아닐 때만. `idToken`(8자 이상)의 해시가 곧 계정 |

`aud`가 비어 있는 제공자는 꺼진다(단추가 나오지 않는다). 목록의 **첫 id가 웹 로그인**에 쓰인다(Google 웹 클라이언트, Apple Services ID, 카카오 REST API 키). 카카오 웹 로그인이 코드를 바꿀 때 콘솔에서 client secret을 켰다면 `KAKAO_CLIENT_SECRET`(비밀값, 서버 환경변수에만).

**nonce (되풀이 막기, `server/src/accounts/nonce.ts`)**: 앱은 로그인을 시작할 때 `POST /auth/nonce`로 받은 값을 제공자 로그인 요청에 싣고, 받은 id_token과 함께 `/auth/link`·`/auth/signin`의 `nonce`로 낸다. 서버는 토큰의 `nonce` 클레임이 그 값(또는 그 SHA-256 — iOS 네이티브 로그인)이고, 서버가 준 값(HMAC 서명)이며, 10분 안이고, 처음 쓰는 것일 때만 받는다(아니면 401 `invalid_identity`). 개발용(`dev`)은 nonce를 보지 않는다. 쓴 nonce는 끝날 때까지 메모리에 둔다 — 서버를 다시 켠 직후 10분 안에는 같은 토큰이 한 번 더 통할 수 있다.

**웹 로그인 (`src/api/webLogin.ts`·`src/state/login.ts`)**: 제공자 화면으로 넘어갔다가 `<웹 주소>/auth/callback`으로 돌아온다(세 콘솔에 등록한 주소). 범위는 `openid`뿐이고 Apple은 비운다. Google은 `response_type=id_token`(# 뒤), Apple은 `code id_token` + `response_mode=fragment`(# 뒤), 카카오는 인가 코드(? 뒤)를 `POST /auth/kakao/token`으로 바꾼다. 요청마다 state를 싣고 기기에 적어 둔 것(`haru.auth.pending`, 10분)과 맞춰 본다. 앱 맨 바깥이 계정을 올리기 전에 마저 하고, 결과 한 줄을 띄운 뒤 시작한 화면으로 돌아간다.

**네이티브 앱의 로그인 (2026-12-25, `server/src/accounts/nativeLogin.ts`·`src/state/login.ts`)**: 기본은 꺼짐이다. 서버에 `AUTH_NATIVE_LOGIN=true`와 `PUBLIC_WEB_URL`이 **둘 다** 있어야 켜진다. `PUBLIC_WEB_URL`은 초대 링크에도 쓰는 값이라 그것만으로는 켜지지 않는다. 꺼져 있으면 `native`가 빈 배열이라 앱에 단추가 나오지 않고, `start`는 404, 켜져 있을 때 받은 `state`도 `go`는 400, `finish`는 401이다. 아래 "남는 위험" 때문에 돌아오는 주소를 https 앱 링크로 바꾸기 전에는(POB-47) 켜지 않는다. 웹 로그인은 이 스위치와 상관없다.

켜면 앱이 시스템 브라우저로 우리 웹 서버의 로그인을 열고, 제공자 토큰 대신 표(ticket) 한 장을 들고 `pob://auth/callback`으로 돌아온다. 새 키·새 네이티브 모듈·새 리다이렉트 주소가 필요 없다(콘솔에 등록한 웹 `/auth/callback`을 그대로 쓴다).
1. 앱 `POST /auth/native/start` → `state`(브라우저로)와 `secret`(앱만).
2. 브라우저 `GET /auth/native/go?state=…` → 제공자 화면 → 웹 `/auth/callback`.
3. 웹 페이지는 앱을 올리지 않고(계정도 만들지 않고) `POST /auth/native/finish` → `ticket`. `pob://auth/callback?state=…&ticket=…`로 넘기고, 넘어가지 않을 때를 위해 "앱으로 돌아가기" 링크를 늘 보인다.
4. 앱은 `/auth/link`·`/auth/signin`에 `{ ticket, secret }`을 낸다.

표는 로그인한 브라우저만, `secret`은 시작한 앱만 가진다. 남에게 로그인 주소를 보내거나 하던 로그인의 `pob://`를 가로채도 하나만으로는 들어가지 못한다. 취소하거나 실패해 돌아올 때는 서명을 뗀 `state`만 싣는다 — 가로채도 그 로그인을 이어서 할 수 없다. `state`는 10분이고 저장하지 않는다(내용과 HMAC 서명을 싣고, 한 번만 마치는 것은 그 안의 nonce가 막는다). 표는 2분, 한 번이고 서버 메모리에 둔다.

**남는 위험 (켜지 않는 까닭)**: 같은 기기의 다른 앱이 이 로그인을 직접 시작하면 `state`·`secret`·표를 모두 가져, 그 사람의 계정에 들어가는 세션을 얻는다. `pob://`로는 부른 앱이 우리 앱인지 알 수 없다(RFC 8252 8.6). 웹에서만 로그인을 이은 사람도 해당한다. `go`가 만드는 주소에는 다시 로그인하거나 계정을 고르게 하는 값(카카오 `prompt=login`, Google `select_account`)이 붙지만 **막아 주지 않는다**. 다른 앱은 `state`에서 nonce를 읽어 그 값이 없는 제공자 주소를 스스로 열 수 있고, 서버는 `go`를 지났는지 알지 못한다. 전에 동의한 사람의 브라우저에 카카오 로그인이 남아 있으면 화면 없이 넘어갈 수 있다. 닫는 길은 돌아오는 주소를 https 앱 링크(Universal Links·App Links)로 바꾸는 것이다(POB-47). 앱 단추는 `GET /auth/providers`의 `native`에 있는 제공자만 나온다. Expo Go는 `pob://`를 받지 못하므로 개발 빌드로 본다.

#### `GET /auth/providers`
인증: 없음. 응답 200 `{ "providers": ["apple", "google"], "webClientIds": { "apple": "<Services ID>", "google": "<웹 클라이언트 id>" } }` — 켜진 제공자만. `webClientIds`는 각 목록의 첫 id(웹 로그인이 제공자 화면에 싣는다, 비밀값 아님). 여기에 `"native": ["google", "kakao"]`(네이티브 앱에서 되는 것)가 함께 온다 — `AUTH_NATIVE_LOGIN=true`와 `PUBLIC_WEB_URL`이 둘 다 있지 않으면 빈 배열이고, 카카오는 서버가 코드를 바꿀 수 있을 때만 든다.

#### `POST /auth/nonce`
인증: 없음(로그인 잇기와 같은 레이트리밋). 응답 200 `{ "nonce", "expiresAt" }` — 10분, 한 번만 쓴다.

#### `POST /auth/kakao/token`
인증: 없음. 카카오 웹 로그인이 돌아온 인가 코드를 id_token으로 바꾼다. body `{ "code", "redirectUri" }` — `redirectUri`는 https(개발은 localhost의 http)이고 길이 `/auth/callback`이어야 한다(아니면 400). 응답 200 `{ "idToken" }`. 카카오를 켜지 않았으면 404 `provider_off`, 카카오가 거절하면 401 `invalid_identity`.

#### `POST /auth/native/start`
인증: 없음. body `{ "provider": "kakao" }`. 응답 200 `{ "state": "native.…", "secret", "expiresAt" }`. 네이티브 로그인이 꺼져 있거나 앱에서 안 되는 제공자면 404 `provider_off`.

#### `GET /auth/native/go?state=…`
인증: 없음. 앱이 연 브라우저를 제공자 화면으로 보낸다(302, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`). 모르거나 끝난 `state`, 꺼진 뒤의 `state`면 400, 너무 잦으면 429와 짧은 글.

#### `POST /auth/native/finish`
인증: 없음. 웹 `/auth/callback`이 부른다. body `{ "state", "idToken" }`(Google·Apple) 또는 `{ "state", "code" }`(카카오). nonce까지 확인하고 응답 200 `{ "ticket" }`. 틀리면 401 `invalid_identity`. 마친 `state`는 다시 쓸 수 없다.

#### `POST /auth/link`
인증: 필요. 지금 계정에 로그인을 잇는다. body `{ "provider": "apple", "idToken": "...", "nonce": "..." }` (`nonce`는 `dev` 말고는 꼭). 네이티브 앱은 대신 `{ "ticket", "secret" }`. `secret`이 틀리면 401이고 그 표는 없어진다.
응답 200 `{ "linked": ["apple"], "already": false, "profile": UserProfile }`. 이미 이은 같은 계정이면 `already: true`.
오류: 404 `provider_off`(꺼진 제공자), 401 `invalid_identity`(확인 실패), 409 `identity_taken`(다른 계정에 이어진 제공자 계정), 409 `provider_taken`(이 계정은 같은 제공자의 다른 계정을 이미 이음).

#### `POST /auth/signin`
인증: 없음. 이은 로그인으로 그 계정에 들어간다(새 기기). body `{ "provider", "idToken", "nonce", "deviceName"? }` 또는 `{ "ticket", "secret", "deviceName"? }`.
응답 200 `{ "token", "userId", "profile" }` — 세션은 `POST /auth/anonymous`와 같은 토큰·갱신 규칙. 이은 적 없는 제공자 계정이면 404 `not_linked`. 앱은 "다른 기기 기록 불러오기"(첫 실행 나이 확인 화면, 캐릭터 화면 맨 아래 `/continue`)에서 부르고, 받은 세션으로 바꾼다 — 그 기기의 지금 익명 세션은 지우지 않고 옛 세션 자리에 남긴다(`src/api/session.ts` adopt). 이 세션은 다른 기기의 세션을 밀어내지 않는다(기기마다 세션 줄이 따로).

#### `POST /auth/kakao/events` — 카카오가 부르는 알림
인증: 본문의 서명. 앱은 부르지 않는다. 카카오 "계정 상태 변경 웹훅"의 `User Unlinked`를 받아 **그 회원번호의 연결 줄(`auth_identities`)만** 지운다(`server/src/accounts/kakaoEvents.ts`, [카카오 문서](https://developers.kakao.com/docs/ko/kakaologin/callback#ssf), 2026-12-25 확인). 계정·기록·쓰던 기기의 세션·받은 버프권은 그대로다. 줄을 지웠을 때만 DB 파일과 WAL에 남은 회원번호도 비운다(`docs/PRIVACY_AND_SAFETY.md` 6.5).

- 요청: `Content-Type: application/secevent+jwt`, 본문 전체가 카카오가 서명한 토큰(SET). 머리 `alg=RS256`·`typ=secevent+jwt`·`kid`, 내용 `iss=https://kauth.kakao.com`·`aud`(`KAKAO_CLIENT_IDS` 가운데 하나)·`sub`(회원번호)·`toe`(일어난 때, 초)·`events`. 서명은 로그인과 같은 카카오 공개 키로 본다.
- 응답 202(빈 본문): 지웠음, 이미 지웠음(중복), 없는 회원번호, 다른 종류의 이벤트.
- 응답 400 `{ "err", "description" }`: `invalid_request`(모양·16KB 넘음), `invalid_key`(서명), `invalid_issuer`, `invalid_audience`. 카카오가 정한 모양이라 다른 API의 오류 모양과 다르다.
- 응답 429 `keys_unavailable`: 카카오 공개 키를 2초 안에 받지 못했거나, 처음 보는 키인데 1분 안에 이미 받아 와서 아직 다시 받지 않았다(카카오가 방금 키를 바꾼 때). 카카오는 202·400이 아닌 답이면 다시 보낸다(5분 2번, 30분 2번, 60분 1번). 응답 404: 카카오를 켜지 않은 서버(`provider_off`)이거나 바뀐 약관의 시행 전(`not_found`). 1분에 IP마다 300번.
- 늦은 알림: `toe`(없으면 `iat`)보다 나중에 그 로그인을 확인했으면(`auth_identities.verified_at`, `/auth/link`·`/auth/signin`이 적는다) 지우지 않는다. 다시 이은 연결을 늦게 온 재전송이 끊지 않는다.
- 지운 것이 그 계정의 하나뿐인 로그인이었으면 `profile.loginLost`가 `"kakao"`가 된다(아니면 `null`). 앱은 다음에 켤 때 한 번 알리고 다시 잇게 한다. 어떤 로그인이든 다시 이으면 `null`로 돌아간다.

#### `POST /me/login-lost/seen`
인증: 필요. "연결이 끊겼어요" 알림을 닫았다. 방금 로그인을 권한 것이라 계정 지키기 카드(`/me/recovery-card`)도 본 것으로 친다. 응답 200 `{ "loginLost": null }`.

#### `POST /me/first-reward/open`
인증: 필요. 첫 레벨업 선물 열기 — 아공간 주머니·겨울 코트(입은 채로)가 들어오고, 버프권은 로그인 전이면 `held`(보관), 로그인한 계정이면 바로 `active`(7일). 이미 열었으면 그대로(같은 값).
응답 200 `{ "firstReward": FirstReward, "profile": UserProfile }`. 첫 레벨업 전(Lv 1이고 튜토리얼 전)이면 409 `not_yet`.

#### `POST /me/first-reward/boost`
인증: 필요. 보관한 버프권 받기 — 받은 때부터 7일. 이미 받았으면 그대로.
응답 200 `{ "firstReward", "profile" }`. 로그인을 잇지 않았으면 403 `login_required`("로그인하면 받아요."), 선물을 안 열었으면 409 `not_opened`.

#### `PUT /me/first-reward/coat`
인증: 필요. body `{ "worn": true }`. 응답 200 `{ "firstReward" }`. 안 열었으면 409 `not_opened`.

`/invites`·`/friends` 네 경로는 닉네임을 고르기 전(`nicknameState.pick`이 남아 있음)이면 409 `nickname_required`("먼저 닉네임을 골라 주세요")다. 기록·광장·로그인은 막지 않는다.

#### `POST /invites`
인증: 필요. 내 친구 초대 코드 — 쓸 수 있는 것이 있으면 그것, 없으면 새로(6자, 헷갈리는 글자 0·O·1·I 없음, 7일, 20명).
응답 200 `{ "code": "K7M2QX", "expiresAt": "...", "url": "https://<PUBLIC_WEB_URL>/i/K7M2QX" | null }`.

#### `GET /invites/:code`
인증: 필요. 초대 미리보기 — 응답 200 `{ "inviterName", "expiresAt", "already" }`(초대한 사람의 닉네임만). 오류 404 `not_found`, 410 `invite_expired`, 409 `invite_full`, 409 `own_invite`. 코드는 대소문자·띄어쓰기를 가리지 않는다.

#### `POST /invites/:code/accept`
인증: 필요(로그인하지 않은 익명 계정도 받는다). 서로 친구가 된다 — 응답 200 `{ "inviterName", "already" }`. 이미 친구면 `already: true`이고 쓴 횟수가 늘지 않는다. 오류는 미리보기와 같다.

#### `GET /friends`
인증: 필요. 응답 200 `{ "friends": [{ "name", "since" }] }` — 닉네임과 맺은 때만(최근 먼저). 친구의 기록·상태·순위는 싣지 않는다. 파티는 아직 없다.

### 내 캐릭터 (`/me/avatar`, `/avatars/*`)

셀카로 그린 캐릭터, 또는 머리·옷 색을 고른 윤슬(규칙 `docs/GAME_SYSTEM.md` 25절, 사진 경계 `docs/PRIVACY_AND_SAFETY.md` 9절, 타입 `packages/shared/src/avatar.ts`). `/me/avatar`는 인증이 필요하고, 그림(`/avatars/*`)은 로그인 없이 받는다.

`AvatarView`:
```json
{
  "current": { "key": "<32자 16진>", "source": "selfie", "themeId": "normal", "picks": null, "createdAt": "…", "coatKey": "<32자 16진>" },
  "job": null,
  "selfiesLeft": 2,
  "selfieOpen": true,
  "selfieAsk": false,
  "coatMaking": false
}
```
`current`가 없으면 윤슬 그대로. `source`는 `selfie`·`picked`(색 고르기면 `picks: { hair, outfit }`). `job`은 `{ state: "making", startedAt }` 또는 `{ state: "failed", reason: "closed"|"limit"|"failed", at }`. `selfieOpen`은 지금 셀카로 그릴 수 있는지(그림 생성이 켜져 있고, 쉬는 중이 아니고, 오늘 상한 안이고, 외부 AI에 동의함) — false면 앱은 색 고르기로 간다. `selfieAsk`가 true면 동의만 받으면 그릴 수 있다: 앱은 카메라를 열기 전에 묻는다(아래 "AI로 보내기"). 이 칸을 모르는 옛 앱은 `selfieOpen: false`만 보고 색 고르기를 연다.

`coatKey`는 첫 레벨업 선물 겨울 코트를 입은 같은 캐릭터 그림의 열쇠(같은 `/avatars/:key/…` 주소), 없으면 `null` — 코트를 입어도 지금 모습으로 그린다. `coatMaking`이면 그리는 중(셀카 캐릭터 약 30초)이라 앱은 다시 묻는다. 서버는 셀카 캐릭터가 완성되면 바로, 그리고 `GET /me/avatar`·`POST /me/first-reward/open`·`PUT /me/first-reward/coat {worn: true}` 때 코트 차림이 없고 필요하면(선물을 아직 열지 않았거나 코트를 입고 있음) 그리기 시작한다(`docs/GAME_SYSTEM.md` 25절).

| 메서드 · 경로 | 하는 일 |
| --- | --- |
| `GET /me/avatar` | `{ avatar: AvatarView }` |
| `POST /me/avatar/selfie` | `{ data: base64 }`(JPEG·PNG, 2MB까지) → 202 `{ avatar }`(`job.state = making`), 약 30초 뒤 `GET`에 새 `current`. 413 `photo_too_large`, 400 `invalid_photo`, 409 `avatar_busy`(그리는 중), 403 `selfie_limit`(셀카로 세 번 만듦), 503 `selfie_closed`. 오류 몸체의 `details.avatar`에 지금 값. 한 시간 다섯 번 |
| `PUT /me/avatar/picks` | `{ hair, outfit }` → 바로 그린다 `{ avatar }`. 기본 색(갈색·파랑)이면 그림 없이 윤슬 그대로. 그리는 중이면 409. 1분 20번 |
| `DELETE /me/avatar` | 윤슬로 돌아가기(그림 파일도 지운다). 그리는 중이면 409 |
| `GET /avatars/:key/:mood@2x.png` · `@3x.png` | 그림(640·960 투명 PNG, 오래 캐시). `mood`는 여섯 모습 키 |
| `GET /avatars/preview/:hair-:outfit/:mood@2x.png` · `@3x.png` | 색 고르기 미리보기(누구에게나 같은 그림, 하루 캐시) |

계정을 지우면(`DELETE /me`) 캐릭터 줄과 그림 파일(코트 차림까지)도 지운다.

### AI로 보내기 (`/me/ai-consent`)

기록과 셀카를 외부 AI로 보내도 되는지 (규칙 `docs/PRIVACY_AND_SAFETY.md` 11절, 글과 타입 `packages/shared/src/aiConsent.ts`). 동의가 없어도 기록·저장·보상은 모두 된다 — 서버가 외부로 보내지 않고 만든다. 이 두 길을 부르지 않는 옛 앱도 그대로 쓴다.

`AiConsentView`:
```json
{
  "record": { "granted": false, "ask": true, "canTurnOn": true, "answer": null, "answerId": null, "decidedAt": null },
  "selfie": { "granted": true, "ask": false, "canTurnOn": true, "answer": "agree", "answerId": "앱이 정한 uuid", "decidedAt": "2026-12-25T09:00:00.000Z" }
}
```
`granted`는 지금 외부로 보내도 되는지, `ask`는 보내기 전에 물어야 하는지(답한 적이 없거나, 동의한 글이 바뀜), `canTurnOn`은 켤 수 있는지다. 서버가 외부로 보내지 않는 설정이거나 나이로 막힌 계정이면 `canTurnOn`과 `ask`가 false다. `answer`는 마지막 답(`"agree"` | `"refuse"`, 답한 적이 없으면 null)이고 켤 수 없는 동안에도 온다 — 남아 있는 동의를 거둘 수 있어야 한다. `answerId`는 그 답의 번호다. 앱은 이것을 두 곳에 싣는다: 다음 동의의 `after`와, 동의하고 쓴 글의 `consent`.

| 메서드 · 경로 | 하는 일 |
| --- | --- |
| `GET /me/ai-consent` | `{ consent: AiConsentView }` (`Cache-Control: no-store`) |
| `PUT /me/ai-consent` | `{ scope: "record"\|"selfie", granted, version?, id?, after? }` → `{ consent }`. `id`는 앱이 누를 때마다 새로 정하는 uuid다 — 같은 `id`가 다시 오면 아무것도 바꾸지 않고 지금 값을 준다. 동의에는 본 글의 판(`AI_CONSENT[scope].version`)과 `after`(누를 때 보이던 `answerId`, 답한 적이 없었으면 `null`)가 필요하다. 판이 지금과 다르면 409 `consent_outdated`, `after`가 지금 마지막 답과 다르거나 없으면 409 `consent_changed`(끊긴 줄 알았던 동의가 뒤의 거절보다 늦게 닿았거나, 다른 기기에서 거절했다), 켤 수 없으면 403 `consent_unavailable`(셋 다 `details.consent`에 지금 값). 이미 같은 판에 동의해 있으면 줄을 더하지 않고 200이다. 끄기(`granted: false`)는 판·`after`와 상관없이 늘 받는다. 셀카에 동의했는데 셀카 캐릭터의 코트 차림이 아직 없으면 바로 그리기 시작한다(`avatar.coatMaking`) |

동의가 없는 기록은 `POST /adventures/generate`의 응답 모양이 그대로고 `statsDecidedBy`가 `fallback`(서버에만 남는 넘긴 이유는 `no_consent`), `generatedBy`가 `library`나 `mock`이다. 동의 없이 셀카를 보내면 503 `selfie_closed`.

### 이상한 결과 알리기 (`/me/ai-reports`)

| 메서드 · 경로 | 하는 일 |
| --- | --- |
| `POST /me/ai-reports` | `{ kind: "story", adventureId, reason }` 또는 `{ kind: "avatar", key, reason }` → 201 `{ report: { id, status } }`. 이유는 `packages/shared/src/aiReport.ts`. 같은 대상에 아직 처리하지 않은 알림이 있으면 200으로 그것을 돌려준다. 남의 기록·없는 기록·지금 것이 아닌 그림은 404, 예시 기록과 색을 고른 캐릭터는 400 `not_reportable`, 이야기가 아직 오는 중이면 409 `story_pending`, 한국 시간 하루 20건을 넘으면 429 `report_daily_limit` |
| `GET /admin/ai-reports?status=open` · `GET /admin/ai-reports/:id` · `POST /admin/ai-reports/:id/close` · `POST /admin/ai-reports/:id/remove` | 운영자 토큰. 목록은 `{ id, kind, reason, status, createdAt, handledAt, title, gone }`, 하나를 보면 `generatedBy`·`themeId`·`content`(제목·부제·서사·공유 문장)·`images`가 더 온다. `gone`이 true면 보기 전에 사용자가 기록을 지웠거나 캐릭터를 바꿔 볼 것이 없다. `docs/OPERATIONS.md` "이상한 AI 결과 알림" |

기록 원문은 받지도 돌려주지도 않는다. 알림에는 글과 그림을 베끼지 않는다 — 볼 때 지금 있는 것을 준다.

## curl 예시

```bash
# 1) 익명 계정 발급
curl -sX POST http://localhost:8787/auth/anonymous \
  -H 'Content-Type: application/json' -d '{"deviceName":"curl-test"}' | tee /tmp/auth.json
TOKEN=$(jq -r .token /tmp/auth.json)

# 2) 프로필 확인
curl -s http://localhost:8787/me -H "Authorization: Bearer $TOKEN"

# 3) 모험 생성 (mock 프로바이더 — 과금 없음)
curl -sX POST http://localhost:8787/adventures/generate \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"rawText":"비 맞으면서 출근하고 회의 3개, 저녁엔 헬스장 갔어요","date":"2026-07-05"}'

# 4) 저장 (보상 1회 적용)
curl -sX POST http://localhost:8787/adventures/<adventureId>/save -H "Authorization: Bearer $TOKEN"

# 5) 공유 (피드 게시)
curl -sX POST http://localhost:8787/adventures/<adventureId>/share -H "Authorization: Bearer $TOKEN"

# 6) 피드 조회
curl -s http://localhost:8787/feed -H "Authorization: Bearer $TOKEN"
```

## 인증 확장 계획 (Future Auth Providers)

2026-12-11부터 로그인은 익명 계정에 제공자 계정을 잇는 방식이다(위 "계정 지키기", `POST /auth/link`·`POST /auth/signin`, `auth_identities` 표). 아래는 그 전의 계획 메모로, 계정 만들기는 지금도 `AnonymousAuthProvider`(`server/src/auth.ts`) 하나다. 확장은 `AuthProvider` 인터페이스를 구현하는 방식으로 한다:

```ts
export interface AuthProvider {
  readonly kind: string;
  authenticate(db: DB, input: { deviceName?: string }): Promise<{ userId: string; isNew: boolean }>;
}
```

향후 프로바이더 추가 시 고려 사항:

- **Apple Sign-In**: `AppleAuthProvider implements AuthProvider` — `input`에 Apple identity token을 추가하고, `authenticate()` 내부에서 Apple JWKS로 검증 후 `users.authProvider = 'apple'`로 기존 계정 매칭(또는 신규 생성). 기존 익명 계정과의 연결(계정 병합)은 별도 `POST /auth/link` 엔드포인트로 설계.
- **Kakao OAuth**: 동일한 패턴. Kakao access token을 서버가 Kakao API로 검증 후 `authProvider = 'kakao'`.
- **Better Auth**: Better Auth를 세션/프로바이더 레이어로 앞단에 두고, `requireUser` 미들웨어가 Better Auth 세션에서 `userId`를 읽도록 교체하는 방식도 가능(현재의 순수 JWT는 Better Auth 도입 전까지의 최소 구현).
- 공통 원칙: `users.authProvider` 컬럼(`server/src/db/schema.ts`)이 이미 프로바이더 종류를 저장하도록 설계되어 있어, 새 프로바이더 추가 시 스키마 변경이 필요 없다. `AnonymousAuthProvider`처럼 `app.ts`에서 `new XxxAuthProvider()`를 라우트에 연결하기만 하면 된다.
- `issueToken`/`requireUser`(JWT 발급·검증)는 프로바이더와 무관하게 공통으로 재사용된다 — 프로바이더는 "누가 이 userId인지"만 증명하고, 세션 관리는 계속 JWT + `sessions` 테이블이 담당.
- **되찾기**: 앱은 서버가 거절한 옛 토큰을 기기에 남겨 둔다(`haru.auth.previous`, 인증 흐름 8). 백업으로 옮긴 기기처럼 자리를 넘긴 토큰도 서명과 세션 줄 해시로 "그 계정에 준 토큰"임은 증명된다 — `POST /auth/link`를 만들 때 소셜 로그인과 이 토큰을 함께 받아 전 계정을 이어 붙이는 길을 둔다(자리를 넘긴 토큰만으로는 계정을 주지 않는다 — 새어 나간 토큰을 막으려고).
