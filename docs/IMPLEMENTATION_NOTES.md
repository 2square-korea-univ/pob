# 구현 노트 (Implementation Notes)

MVP 프로토타입 구현 기록. 2026-07-04 기준.

## 스택 및 구조

- **Expo SDK 57 / React Native 0.86 / TypeScript strict / Expo Router** (`src/app` 디렉토리 convention)
- 추가 의존성: `expo-linear-gradient`, `@expo/vector-icons`, `eslint` + `eslint-config-expo` (lint 도입 시 자동 설치). 그 외 무거운 의존성 없음.
- 백엔드/인증/결제/실제 AI API 없음 — 전부 로컬 목(mock).

```
src/
  app/                # Expo Router 라우트
    (tabs)/           # 오늘(index) · journal · feed · character · bag
    adventure/[id]    # 모험 결과 화면 (모험일지 상세로도 재사용)
  components/         # common · adventure · feed · character · inventory
  data/               # loot.ts (전리품 원장) · mockData.ts (시드 데이터)
  services/           # adventureEngine.ts (목 AI) · privacy.ts (목 개인정보 감지)
  state/AppState.tsx  # React Context 전역 상태
  theme/              # colors · typography · spacing
  types/index.ts      # 도메인 타입 전부
  utils/date.ts       # 한국어 날짜 포맷
```

## 주요 설계 결정

1. **목 엔진의 결정성** — `adventureEngine.ts`는 키워드 규칙 + 문자열 해시 시드로 같은 입력에 항상 같은 모험을 만든다. 공개 함수 시그니처(`generateAdventureFromEntry(entry, profile)`)는 미래 LLM 구현과 동일하게 유지 → 이 파일 하나만 교체하면 실제 AI로 전환 가능.
2. **대표 변환 예시 재현** — 스펙의 캐노니컬 입력("비 맞으면서 출근하고 회의 3개, 저녁엔 헬스장 갔어요")이 제목·서사·스탯(체력+2/의지+3/회복+1/피로도+4)·드랍 4종·칭호까지 스펙과 동일하게 재현되는 것을 스크립트로 검증했다.
3. **원본/공유 분리** — `pendingAdventure`(생성 직후 미저장 상태)와 저장된 `adventures[]`를 구분. 공유 시 `sanitizeForSharing()`을 거친 판타지 요약만 `FeedPost`가 된다. 프라이버시 경고는 생성 결과 화면에서 부드러운 카피로만 노출.
4. **일러스트 없이 분위기 만들기** — 저작권 있는 이미지 대신 `HeroScene`(LinearGradient + MaterialCommunityIcons 실루엣 + 비/별 파티클)으로 5가지 테마(rain/sunset/forest/night/dawn)의 풍경을 그린다. 아이템 아이콘은 이모지.
5. **SDK 57 특이사항** — expo-router 57은 `@react-navigation/*`를 내장(vendored)한다. 커스텀 탭바 타입은 `expo-router/build/react-navigation/bottom-tabs`에서 가져온다. 또한 `eslint-config-expo` 57의 `react-hooks/refs` 규칙 때문에 `useRef(new Animated.Value()).current` 대신 RN의 `useAnimatedValue()`를 사용했다.

## 검증 결과 (실행한 명령)

| 명령 | 결과 |
| --- | --- |
| `npx tsc --noEmit` (`npm run typecheck`) | ✅ 통과 (에러 0) |
| `npm run lint` (`expo lint`) | ✅ 통과 (에러 0 — `react-hooks/refs` 25건 수정 후) |
| `npx expo export --platform web` | ✅ 번들 성공, 13개 라우트 정적 렌더 성공 |
| 엔진 검증 스크립트 (esbuild 번들 후 node 실행) | ✅ 15/15 체크 통과 (제목/칭호/스탯 순서/드랍 순서/서사/프라이버시 감지/결정성/'준비·비빔' 오탐 회귀) |
| 코드 리뷰 (Opus 리뷰어) | ✅ 5건 발견 → 전부 수정: PressableScale 레이아웃 스타일 전달(flex 행 분배), '비 ' 키워드 trim 오탐, 가방 3열 그리드 폭, 스탯 행 flexWrap, 생성 버튼 연타 가드 |

## 알려진 한계 / 가정

- **상태 비영속** — 전부 인메모리. 앱 재시작 시 시드 데이터로 초기화 (MVP 의도).
- **미디어 첨부는 자리표시** — 실제 사진/영상 선택 없음. 예시 썸네일 2개 고정.
- **댓글은 목 시트** — 목 댓글 2개 + "응원 남기기" 토스트만.
- **길드 탭은 안내 카드** — 길드 기능은 컨셉 카드로만 존재.
- **실명 감지는 휴리스틱** — 성씨 + 호칭 패턴만 감지. 실서비스에서는 NER 필요.
- **레벨업 없음** — XP는 누적되지만 레벨업 연출은 미구현 (nextLevelXp 초과 시 바만 가득 참).
- **iOS 시뮬레이터/실기기 확인 미실시** — 이 환경에서는 web 정적 렌더까지만 검증. `npm run ios`로 확인 권장.

## 2단계: 풀스택 (2026-07-05 기준)

MVP 프로토타입(1단계, 전부 로컬 목/인메모리)을 실제 백엔드가 있는 풀스택 구조로 확장했다. 상세 API 계약은 `docs/API_SPEC.md`, 배포는 `docs/SELF_HOSTING_MAC_MINI.md` 참고.

### 이번 단계에서 만든 것

- **`packages/shared`(신규 워크스페이스)** — 1단계에서 `src/services/adventureEngine.ts`, `src/services/privacy.ts`, `src/types/index.ts`에 있던 순수 로직(도메인 타입, 모험 생성 엔진, 전리품 카탈로그, 프라이버시 감지기, 날짜 유틸)을 그대로 옮겼다. 모바일 쪽 원래 파일들은 이제 `export * from '../../packages/shared/src/...'`로 재수출만 한다 — 기존 `@/types`, `@/services/*` import 경로를 깨지 않기 위함.
- **`server`(신규 워크스페이스)** — Hono API 서버. Drizzle ORM + better-sqlite3로 영속 스토리지, zod로 요청 검증, `hono/jwt` 기반 익명 인증, mock/claude 두 LLM 프로바이더. 라우트 전체는 `server/src/app.ts`.
- **모바일 연동** — `src/api/client.ts`(fetch 래퍼, AsyncStorage 토큰 보관, 일반 요청 8초 타임아웃 — 단 `/adventures/generate`는 실제 LLM 응답 시간을 고려해 130초)와 `src/state/AppState.tsx`(online/offline 모드 전환, 낙관적 업데이트 후 서버 동기화)를 추가해 화면 코드는 그대로 두고 데이터 소스만 서버로 교체했다.

### 주요 설계 결정

1. **보상은 저장/공유 시점에 적용, 생성 시점 아님** — `POST /adventures/generate`는 미확정 결과(`isSaved=false, isShared=false`)만 만들고 XP/재화/스탯/인벤토리를 건드리지 않는다. `POST /adventures/:id/save` 또는 `/share`에서 처음 저장될 때 한 번만 `applyAdventureRewards()`(`server/src/game/rewards.ts`)가 실행된다. 이렇게 해야 "생성만 해보고 버리는" 탐색적 사용에서 보상이 새지 않는다. 이미 저장된 모험을 다시 save/share하면 `profileDelta: null`로 응답해 중복 지급을 막는다(`server/tests/api.test.ts`의 "저장 시 보상이 1회만 적용된다" 테스트로 검증).
2. **스타터팩 방식 익명 계정** — 별도 로그인/회원가입 없이 `POST /auth/anonymous` 한 번으로 계정이 생기고, `createStarterData()`(`server/src/game/starter.ts`)가 즉시 Lv.12 프로필 + 인벤토리 8종 + 월드 지역 4개 + 시드 모험일지 3건을 채운다. 첫 실행부터 화면이 비어 보이지 않게 하려는 데모 목적의 선택이며, 실서비스 전환 시 Lv.1 온보딩으로 바꿀 자리로 코드에 주석을 남겨뒀다.
3. **`seedReactionsJson` 방식** — 피드 게시물의 리액션 카운트를 "실제 reactions 테이블 집계 + seed_reactions_json에 저장된 기본값"의 합으로 계산한다(`server/src/game/serialize.ts`의 `feedPostRowToFeedPost`). NPC 데모 게시물에 그럴듯한 초기 리액션 수(예: 축복 27개)를 주면서도, 실제 유저 리액션은 별도 테이블에 정규화해 멱등 추가/삭제가 가능하게 하는 절충안이다.
4. **`packages/shared`의 `type: "module"` 이슈 해결** — shared 패키지는 `"type": "module"`, `main`/`types`가 컴파일 안 된 `src/index.ts`를 직접 가리킨다(별도 build 단계 없음). 서버(`tsx`/`esbuild`, ESM)와 모바일(Metro, TS transpile)이 각자의 번들러로 TS 소스를 직접 읽으므로 dist 빌드가 필요 없다. 서버 tsconfig의 `include`에 `../packages/shared/src/**/*.ts`를 명시적으로 추가해 타입체크 범위에 포함시켰다.
5. **expo-router 57 vendored react-navigation** — 1단계부터 있던 이슈지만 이번 단계에서도 유효: expo-router 57은 `@react-navigation/*`를 내장(vendored)하므로 커스텀 탭바 타입은 `expo-router/build/react-navigation/bottom-tabs`에서 가져와야 하고, 별도로 `@react-navigation/*`를 설치하면 버전 충돌이 난다.

### 검증 결과

| 영역 | 명령 | 결과 |
| --- | --- | --- |
| 서버 | `npm run typecheck` (`tsc --noEmit`) | ✅ 통과 |
| 서버 | `npm test` (vitest) | ✅ 19/19 통과 (`api.test.ts`, `privacy.test.ts`, `provider.test.ts`) — mock 프로바이더만 사용, 과금 없음 |
| 서버 | `npm run db:migrate` + `npm run db:seed` | ✅ 마이그레이션 적용 + NPC 피드 시드 성공 |
| 서버 | `curl` 스모크: `/health`, `/auth/anonymous`, `/adventures/generate`(mock), `/adventures/:id/share`, `/feed`, `/character` | ✅ 전부 기대한 형태로 응답 |
| 모바일 | `npx tsc --noEmit` | ✅ 통과 |
| 모바일 | `npm run lint` (`expo lint`) | ✅ 통과 |
| 모바일 | `npx expo export --platform web` | ✅ 웹 번들 성공 |
| 리뷰 | Opus 리뷰어 (보안/동시성 집중) | ✅ 6건 발견 → 전부 수정: ①save/share 원자적 플립 + `feed_posts.adventureId` unique로 더블탭 이중 보상/포스트 중복 차단(동시성 회귀 테스트 추가, vitest 20/20) ②보상 적용을 better-sqlite3 동기 트랜잭션으로 감싸 lost-update 방지 ③connecting 중 생성도 서버 우선(+single-flight ensureSession) ④401 시 익명 세션 1회 재발급 ⑤낙관적 피드 포스트를 서버 포스트로 교체 ⑥LLM 폴백 로그에 에러 메시지만 기록 |

### 한계

- ~~오프라인 모드는 자동 재동기화가 없다~~ — 2026-12-09에 고쳤다(아래 "오프라인에서 쓴 기록 지키기"). 서버에 닿지 못할 때 쓴 기록은 기기 대기열에 쌓이고, 오프라인인 동안 1분마다·앱으로 돌아올 때 다시 닿았는지 보고 보낸다.
- **단일 서버 · 단일 SQLite** — 수평 확장이나 다중 인스턴스 동시 쓰기를 고려하지 않은 구조. 맥미니 1대 셀프호스팅 전제.
- **익명 계정은 토큰 분실 시 복구 불가** — 이메일/전화번호 등 복구 수단이 없어, 토큰을 잃으면(기기 분실, 웹 스토리지 초기화) 새 익명 계정으로 시작한다. 30일 만료로는 잃지 않는다(2026-12-09 토큰 갱신, 아래). `docs/API_SPEC.md`의 "인증 확장 계획"이 향후 해결 방향.
- **미디어 업로드 미구현** — `attachmentMetadata`는 스키마상 받지만 실제 파일 업로드/스토리지 연동은 없다(자리표시 메타데이터만).
- ~~댓글 UI는 목 시트 유지~~ — 목 시트는 없어졌고, 부르는 화면이 없던 댓글 쓰기 API는 2026-12-25에 닫았다(POB-50). 읽기(`GET /feed/:postId/comments`)만 남아 있다.

## RC0 하드닝 (2026-07-05)

프로덕션 배포 전 안정성/보안 강화 라운드. 신규 기능 추가가 아니라 기존 서버의 견고성을 높이는 데 집중했다.

### 이번 라운드에서 하드닝한 것

1. **env/model 분리** — `ANTHROPIC_MODEL`(기본 `claude-opus-4-8`) env var를 신규 추가(`server/src/env.ts`). `LLM_PROVIDER=claude`일 때만 사용되며, 값만 바꾸면 재빌드 없이 서버 재시작만으로 모델 전환이 가능하다.
2. **프로덕션 안전장치** — `NODE_ENV=production`에서 `JWT_SECRET`이 기본값(`dev-secret-change-me`)이면 `process.exit(1)`로 기동 자체를 막는다(경고에서 하드 실패로 격상). `CORS_ORIGIN=*`인 채로 프로덕션에서 뜨면 강한 경고 로그를 남긴다.
3. **레이트 리밋** — 인메모리 고정 윈도우 리미터(`server/src/middleware/rateLimit.ts`) 추가. `auth`(IP당 5분 10회), `generate`(유저당 1분 8회), `reaction`(유저당 1분 60회), `comment`(유저당 1분 20회) 4개 버킷. 초과 시 429 `rate_limited`. 단일 프로세스 전제(다중 인스턴스 확장 시 별도 스토어 필요), 테스트/스모크에서는 `rateLimits: false`로 끌 수 있다.
4. **요청 본문 크기 제한** — `Content-Length` 64KB 초과 요청을 라우트 진입 전에 413 `payload_too_large`로 조기 차단(`server/src/app.ts`). `Content-Length` 없는 청크 전송은 각 라우트의 zod 필드 길이 제한(`rawText.max(2000)` 등)이 최종 상한 역할을 계속한다.
5. **SQLite `busy_timeout`** — `busy_timeout = 5000`(5초) pragma 추가(`server/src/db/index.ts`). 기존 `journal_mode = WAL` + `foreign_keys = ON`에 이어, 동시 쓰기 충돌 시 즉시 `SQLITE_BUSY`로 실패하지 않고 잠시 대기 후 재시도하게 한다.
6. **셀프체크 스모크 테스트** — `npm run smoke`(`server/scripts/smoke.ts`) 신규 추가. 임시 sqlite 파일 + mock 프로바이더만 사용(과금 없음)해 21단계로 헬스체크 → 인증 → entry/모험 생성 → 저장(중복 시도 포함, 이중 보상 없음 검증) → 공유(중복 시도 포함, 피드 포스트 중복 생성 없음 검증) → 피드 rawText/민감정보 미노출 검증 → 리액션 → 캐릭터/인벤토리까지 실제 HTTP 요청으로 확인한다.
7. **FallbackProvider 테스트 추가** — `server/tests/fallback.test.ts`로 Claude 프로바이더 실패 시 mock으로 자동 폴백하는 경로를 회귀 테스트에 포함(`server/src/llm/index.ts`).
8. **백업 파일명 수정** — `npm run db:backup`(`server/src/db/backup.ts`)이 실제로 `<DB 파일과 같은 디렉터리>/backups/haru-dungeon-YYYYMMDD-HHmmss.sqlite`에 저장되는 것을 확인/정리. better-sqlite3의 온라인 백업 API로 WAL 중에도 안전하게 스냅샷을 뜬다.
9. **피드 빈 상태** — 피드에 게시물이 없을 때 "아직 피드에 모험이 없어요.\n첫 모험을 공유해 볼까요?" 안내 카피 추가(`src/app/(tabs)/feed.tsx`). 빈 화면이 아니라 다음 행동을 유도하는 부드러운 카피로 처리.
10. **`.env.example` 2종 + `.env` git-ignore** — 루트 `.env.example`(모바일, `EXPO_PUBLIC_API_BASE_URL` + 기기별 값 안내 주석)과 `server/.env.example`(서버, 전체 env var 설명 주석 포함) 신규 추가. 루트 `.gitignore`에 `.env`/`.env*.local`(단 `.env.example`은 예외) 규칙 추가로 실수 커밋을 방지.

### 검증 결과

| 명령 | 결과 |
| --- | --- |
| `cd server && npm run typecheck` | ✅ 통과 (에러 0) |
| `cd server && npm test` | ✅ 23/23 통과 (`api.test.ts`, `privacy.test.ts`, `provider.test.ts`, `fallback.test.ts`, `rateLimit.test.ts`) — mock 프로바이더만 사용, 과금 없음 |
| `cd server && npm run smoke` | ✅ 21/21 단계 통과 — 임시 sqlite, mock 프로바이더, 과금 없음. 중복 저장/공유 시 이중 보상 없음과 피드 응답에 rawText/민감정보 문자열이 전혀 없음을 별도 검증 |

## 로컬 LLM 프로바이더 추가 (2026-07-05)

`LLM_PROVIDER=local` — 로컬 OpenAI 호환 서버(mlx-lm / llama.cpp / LM Studio 등)로 모험을 생성하는 세 번째 프로바이더. 과금·API 키 없이 실제 LLM 서사를 쓸 수 있다.

### 설계 결정

- **`response_format: json_schema`를 신뢰하지 않는다** — 로컬 서버 구현마다 지원이 제각각(실측: mlx 계열 서버가 스키마를 무시하고 bare 값을 반환). 대신 `json_object` + 시스템 프롬프트에 명시적 JSON 형식 지시(`LOCAL_JSON_FORMAT_INSTRUCTIONS`)를 사용한다.
- **관대한 파싱 + 정규화 + zod 검증 3단계** (`server/src/llm/localProvider.ts`):
  1. `extractJsonObject()` — Qwen류 thinking 모델의 `<think>` 블록, 마크다운 코드펜스, 앞뒤 잡담 제거 후 JSON 추출.
  2. `normalizeLocalOutput()` — 소형 모델의 복구 가능한 이탈을 고친다: enum 변형(rarity "희귀"→`rare`, tone `gain`→`positive` 등 shared 톤 이름 포함), 문자열 숫자, 복구 불가 스탯 키는 해당 항목만 드랍(모험 전체를 버리지 않음), 복구 불가 heroTheme은 필드 제거로 서버 `inferHeroTheme` 폴백에 위임. 실측에서 라이브 모델이 rarity enum을 벗어나 검증 실패한 사례를 계기로 추가.
  3. 최종 안전망은 기존 zod 스키마 검증 — 통과 못 하면 `FallbackProvider`가 mock으로 폴백.
- **모델 자동 발견** — `LOCAL_LLM_MODEL`이 비어 있으면 `GET /v1/models`의 첫 모델을 사용하고 인스턴스에 캐시. env: `LOCAL_LLM_BASE_URL`(기본 `http://localhost:8766/v1`), `LOCAL_LLM_TIMEOUT_MS`(기본 120초).
- **`generatedBy: "local"`** — adventures.generated_by는 자유 텍스트 컬럼이라 마이그레이션 불필요.
- **모바일 클라이언트 타임아웃 분리** — `src/api/client.ts`의 `/adventures/generate` 요청만 130초 타임아웃(`GENERATE_TIMEOUT_MS`)을 쓴다. 서버 측 로컬 LLM 타임아웃(기본 120초) + mock 폴백 응답까지 기다릴 수 있게 하기 위함이며, 나머지 요청은 기존 8초를 유지한다. `GenerateResponse.generatedBy` 타입에도 `'local'`이 추가됐다.

### 검증 결과

| 명령 | 결과 |
| --- | --- |
| `cd server && npm run typecheck` | ✅ 통과 |
| `cd server && npm test` | ✅ 33 통과 + 라이브 1 skip — 신규 `tests/localProvider.test.ts`(fetch 주입, 네트워크 없음) 포함 |
| `RUN_LOCAL_LLM_TESTS=true npx vitest run tests/localProvider.test.ts` | ✅ 11/11 — localhost:8766의 Qwen3.6-35B-A3B-4bit로 실제 생성, 스키마 유효 (~10초) |
| E2E (`LLM_PROVIDER=local`로 서버 기동 → `/adventures/generate`) | ✅ 한국어 코지 판타지 서사 정상 생성, `generatedBy: local`, 무기력한 하루도 회복 서사로 변환(제품 원칙 2 준수) |
| E2E 폴백 (죽은 포트로 `LOCAL_LLM_BASE_URL` 지정) | ✅ `[llm] local 프로바이더 실패 → mock 폴백` 로그와 함께 정상 응답 |

## RC1 감사(audit) 및 수정 (2026-07-05)

전체 저장소를 수용 기준(acceptance criteria) 대비 다차원 감사(멀티에이전트, 발견마다 3렌즈 교차 검증)한 뒤 확정된 결함만 수정했다.

### 수정 내역

- **[major] 프로덕션 부팅 크래시** — `server/src/db/index.ts`의 마이그레이션 폴더 경로가 소스 파일 기준이라 esbuild 번들(`dist/index.js`)에서 깨졌다. 소스 기준 경로가 없으면 `process.cwd()/drizzle`로 폴백하도록 수정. `npm run build && npm run start:prod` 실부팅 + `/health` 응답으로 검증 완료.
- **익명 계정 기본 이름 실명 제거** — `server/src/auth.ts`가 모든 신규 익명 계정에 개발자 실명을 부여했고 이 값이 공유 시 `feed_posts.authorName`으로 공개됐다. 기본값을 '모험가'로 교체(실명은 프라이버시 원칙상 공유 콘텐츠에서 제외 대상).
- **`POST /auth/anonymous` body 생략 허용** — `parseBody`(`server/src/errors.ts`)가 빈 body에서 zod `.default()`가 적용되기 전에 400을 반환하던 문제 수정. 빈 body는 `undefined`로 검증해 스키마 기본값이 동작한다.
- **프라이버시 감지기 확장** — `packages/shared/src/privacy.ts`에 유선전화(02/0[3-6]x/070)와 카드번호 형태(4-4-4-4, 15~16연속 숫자) 감지 추가. `docs/PRIVACY_AND_SAFETY.md` 감지 표에 "실제 범위" 컬럼을 추가해 MVP 정규식 계층의 한계(실명은 성+호칭 패턴만, 의료는 시설/키워드만)를 정직하게 문서화.
- **캐릭터/가방 API 연동** — `GET /character`/`GET /inventory`가 데드 코드였고 캐릭터 화면 '최근 해금'이 항상 목 데이터였다. 화면 포커스 시 `refreshCharacter()`/`refreshInventory()`(온라인 전용, 실패 무해)로 서버 값을 반영하고, 해금 카드는 서버 `recentUnlocks` → 보유 칭호 → 목 데이터 순 폴백.
- **리액션 낙관적 업데이트 수렴** — 성공 시 서버의 실제 포스트로 교체(서버는 유저당 1회 중복 제거), 실패 시 낙관적 증가를 롤백(0 미만 방지). 연타로 카운트가 무한히 부풀던 문제 해소.
- **저장/공유 실패 시 세션 내 자동 재시도** — 거짓 안내('나중에 다시 시도돼요')였던 토스트를 실제 재시도 큐(id+action 중복 제거, `refreshFromServer`/생성 성공 시 flush)로 뒷받침. 서버 save/share가 멱등이라 재시도는 안전. 한계: 앱 재시작 시 큐 소실(주석으로 명시).
- **피드 '인기 모험' 탈경쟁화** — 반응 수 정렬(순위 매기기)을 제거하고 "응원받은 모험만 최신순"으로 변경. 비교 아닌 응원 중심 원칙 준수, 칩 자체는 유지.
- **오늘 화면 작성기 기본값 제거** — 예시 문장이 실제 입력값으로 서버에 제출되던 것을 placeholder로 이동. 빈 입력은 기존의 부드러운 안내 토스트가 처리.
- **주간 스트립 타임존 버그** — date-only 문자열의 UTC 파싱으로 음수 UTC 오프셋 지역에서 하루가 밀리던 문제를 `parseIsoDateLocal()`(shared) 신설로 수정.
- **기타** — 빈 파일 `src/env.ts` 삭제, 문서의 stale 경로/타임아웃 서술 정정(`docs/PRIVACY_AND_SAFETY.md`, 이 문서, `docs/API_SPEC.md`).

### 검증 결과

| 명령 | 결과 |
| --- | --- |
| `cd server && npm run typecheck` | ✅ 통과 |
| `cd server && npm test` | ✅ 40 통과 + 라이브 1 skip (mock 전용, 과금 없음) |
| `cd server && npm run build` | ✅ 통과 |
| `cd server && npm run smoke` | ✅ 21/21 통과 |
| `npm run build && npm run start:prod` 실부팅 (스크래치 DB, 8901 포트) | ✅ `/health` 정상 응답 — major 수정 검증 |
| `npx tsc --noEmit` (루트) | ✅ 통과 |
| `npm run lint` (루트) | ✅ 통과 |
| `db:migrate` + `db:seed` (스크래치 DB) → 서버 기동 → `/health`/`/auth/anonymous`/`/feed` | ✅ 전부 정상 |

## 능력치 결정을 Jev로 (2026-12-03)

제품 결정: 기록 한 건의 능력치 증감을 TypeSafe의 결정 모델 **Jev**로 정한다. 그림자 운영 없이 바로 바꾼다. 제목·서사·칭호·전리품은 지금처럼 `LLM_PROVIDER`(claude / local / mock)가 쓴다. 근거는 `docs/experiments/jev-vs-claude-2026-12-03.md`(특히 6·7절).

### 먼저 고친 것: 음수 delta가 +1로 뒤집히던 문제

`outputToAdventureResult()`의 `clampInt(delta, 1, 5)`가 음수·0을 +1로 끌어올려, Claude가 낸 "12시간 잠 → 피로도 −5"가 **피로도 +1**로, "운 날 감성 −2"가 **감성 +1**로 저장됐다. 1 미만은 클램프 전에 버리고, Claude·로컬 프롬프트에 "delta는 1~5 양의 정수만, 줄어든 능력치는 빼라"를 적었다. 이 수정은 Jev가 넘긴 경우(프로바이더 값을 쓸 때)에도 그대로 적용된다.

### 설계 결정

- **결정기는 프로바이더와 따로 둔다** (`server/src/llm/jev/`). `createApp`에 `statDecider`를 주입하고, `/adventures/generate`가 `provider.generate()`와 `statDecider.decide()`를 `Promise.all`로 동시에 부른다. Claude 서사(약 20초) 동안 Jev(약 3초)가 끝나므로 claude 경로는 지연이 늘지 않는다. mock·local 경로는 Jev 시간만큼(p50 약 3초, 최대 10초) 늘어난다. `decide()`는 던지지 않고, 못 정하면 `statDeltas: null`을 돌려준다.
- **넘길 때 Claude를 따로 부르지 않는다.** 실험 7절은 "Claude로 넘긴다"였지만, 이번 결정은 "그 기록을 쓴 프로바이더의 statDeltas를 쓴다"이다. mock이면 키워드 엔진 값, claude면 같은 호출에서 이미 나온 값이라 호출이 늘지 않는다.
- **질문은 실험 영어판과 바이트 단위로 같다** (`questions.ts`, `JEV_QUESTIONS_VERSION = 'en-2026-12-03'`). 실험 때와 달리 무드·활동 태그가 있으면 `<mood_tags>`/`<activity_tags>`에 이스케이프해 넣는다(없으면 실험과 같은 `(none)`).
- **규칙** (`decider.ts`의 `JEV_RULE`): 점수 1.5 이상만 반영, 증가량은 반올림한 단계(1~5), 최대 5개, 2개 미만이면 0.5 이상에서 큰 순서로 채움, 피로도 tone `fatigue`·회복 tone `neutral`(키워드 엔진과 같음)·나머지 `positive`, 결과는 능력치 표준 순서. 실험 `analyze.ts`의 `jevToAppDeltas`와 같은 규칙이다.
- **넘김 이유**: `call_failed`(네트워크 오류·HTTP 오류), `timeout`(10초), `invalid_response`(JSON 아님, `model`이 `typesafe/jev-`로 시작하지 않음, 8문항 중 빠짐·refusal, 점수 0~5 밖, 확신도 0~1 밖), `low_confidence`(점수 1.5 이상 중 확신도 0.4 미만), `no_stats`(0.5 이상이 하나도 없음 — "기록한 것 자체를 보상한다" 원칙상 빈 결과를 두지 않으려고 추가), `disabled`(꺼짐).
- **결정 기록 저장**: `adventures.stat_decision_json`(마이그레이션 `0002`, nullable — 이전 모험은 null). `decidedBy`, `fallbackReason`, `route`, 응답 `model`, `questions`, `rule`, `latencyMs`, `costMicro`, 능력치별 `score`·`confidence`·`probabilities[6]`, `lowConfidence`, 짧은 `error`. 단계별 확률까지 남기는 이유: 확신도는 "몇 단계인지"에 대한 확신이라(실험 5절), 나중에 "2단계 이상일 확률" 같은 다른 기준을 계산하려면 확률이 필요하다. 응답 본문은 원문을 되울릴 수 있어 오류 메시지에 넣지 않는다. API 응답에는 `statsDecidedBy`(`jev` | `fallback`)만 싣는다.
- **경로 설정** `JEV_PROVIDER=treg|openrouter|off`(기본 `treg`). 고른 경로의 키(`TREG_TOKEN` / `OPENROUTER_API_KEY`)가 없으면 자동으로 꺼진다 — 키 없는 개발 환경·테스트는 과금이 없다. 빈 값(`JEV_PROVIDER=`)은 기본값으로 본다. Treg는 `POST https://treg.to/call/openrouter.ai-judge.decide`에 `X-Treg-Token`, 본문 해시 `Idempotency-Key`(재시도 이중 과금 방지), `X-Treg-Route-Max-Cost: 0.001`을 붙이고 비용은 `X-Treg-Cost-Micro` 헤더에서 읽는다. OpenRouter 직접은 `POST https://openrouter.ai/api/alpha/decisions`(Decisions API)에 `Authorization: Bearer`로 같은 본문을 보내고 비용은 `usage.cost`에서 읽는다 — 구현과 가짜 응답 테스트만 했고 실제 키로는 아직 부르지 않았다.
- **테스트 기본값은 꺼짐**: `createApp`에 `statDecider`를 넘기지 않으면 `DisabledStatDecider`. 스모크(`npm run smoke`)는 `JEV_PROVIDER=off`로 고정하고 토큰 env를 지운다.

### 검증 결과

| 명령 | 결과 |
| --- | --- |
| `cd server && npm run typecheck` | ✅ 통과 |
| `cd server && npm test` | ✅ 71 통과 + 라이브 4 skip — 신규 `tests/jev.test.ts` 29개(네트워크 없음, 과금 없음): 요청 본문이 실험 영어판과 바이트 단위로 같음, 실험에서 받은 실제 응답 20건의 규칙 결과가 보고서 2절 표와 모두 같음, 확신도 넘김은 r16 하나(보고서 7절), 정상·확신도 낮음·시간 초과·HTTP/네트워크 실패·검증 실패 7종·no_stats·비용 기록, 두 경로의 주소·헤더, 설정, API 경로(Jev 값 저장, 넘김 시 키워드 엔진 값, 음수 delta 버림) |
| `cd server && npm run smoke` | ✅ 21/21 |
| `cd server && npm run build` → `node dist/index.js` (스크래치 DB) | ✅ `JEV_PROVIDER=off` → "능력치 결정: 꺼짐", `treg`+토큰 → "능력치 결정: Jev typesafe/jev-1.14 (Treg 경유…)", 마이그레이션으로 `stat_decision_json` 생성 |
| `npx tsc --noEmit`, `npm run lint` (루트) | ✅ 통과 |
| `RUN_LIVE_LLM_TESTS=true npx vitest run tests/jev.live.test.ts` (Treg 실제 호출 3번) | ✅ 대표 예시 → jev "체력+3 지성+2 사교+2 의지+2 피로도+3"(보고서 r13과 같음, 3.96초, 73µ$) / "주말이라 알람 끄고 12시간 잤다" → jev "회복+5"(피로도 0.01, 뒤집힘 없음, 3.29초, 73µ$) / "버텼다." → fallback(low_confidence, 의지 3.39·확신도 0.33, 2.20초, 72µ$). 합계 218µ$ |

## 시안 F 옮기기 통합 (2026-12-04)

화면 전체를 시안 F로 바꿨다: 다섯 탭(오늘·계획·광장·캐릭터·일지), 픽셀 캐릭터 윤슬과 여섯 모습 규칙(`packages/shared/src/heroMood.ts`), 기록 결과의 모습 바뀜 연출과 떨어진 전리품 줍기, 캐릭터 화면 선반 + 가방 시트, 광장(목업 카드 + 내 이야기). 계획·결정·남은 일은 `docs/design/F-port-plan.md` 6장, 시안 비교 이미지는 `docs/design/f-port/final/`.

설계 결정 몇 가지:
- **스타터 예시 기록은 모습 계산에서 뺀다** — 서버 스타터 팩이 새 계정에 심는 기록에 `activityTags: ['starter']`를 달고(`server/src/game/starter.ts`), `computeHeroMood`가 이 태그를 건너뛴다. 새 계정의 첫 모습이 남의 예시 야근 기록으로 정해지지 않게.
- **웹 뒤로 가기와 세션 스냅숏** — expo-router(57.0.32)는 첫 방문 기록을 경로 키 없이 남겨, 그 기록으로 돌아오면 루트를 새 키로 다시 세운다(루트 레이아웃·`AppStateProvider`가 내려갔다 올라옴). `AppState`가 모듈 수준 스냅숏으로 상태를 이어 가고, 결과 화면을 고르지 않고 떠난 채로 다시 올라왔으면 나만 보기로 저장한다.
- **앱이 꺼져도 떠나면 저장** (2026-12-09) — 스냅숏은 앱 종료·웹 새로고침을 넘지 못해, 결과 화면에서 앱이 꺼지면 의뢰는 "완수"인데 기록·보상·의뢰 보수가 사라졌다. 결과가 열리면 기록 id를 계정 꼬리표와 함께 기기에 적어 두고(`haru.result.unsaved`, `src/state/unsavedResults.ts`), 서버가 저장·공유를 받아 주면 지운다. 다음에 앱이 서버에 닿으면 남은 기록을 나만 보기로 저장하고 "지난번 기록을 일지에 나만 보기로 저장했어요"를 한 번 띄운다. 서버 save가 한 번만 보상하므로 다시 보내도 안전하다. 검사 `server/tests/unsavedResults.test.ts`.
- **줍기는 연출** — 전리품은 저장할 때 서버가 그대로 가방에 넣는다. 화면의 줍기는 보상을 바꾸지 않는다.

| 확인 | 결과 |
|------|------|
| `npx tsc --noEmit`, `npm run lint` (루트) | ✅ 통과 |
| `cd server && npm run typecheck` | ✅ 통과 |
| `cd server && npm test` | ✅ 109 통과 + 4 skip(라이브) — 새 테스트: 지쳐 있음 업무 2건 기준, 스타터 기록 제외(단위 + API), 모습 이유 한 줄(`heroMoodText`) |
| `cd server && npm run smoke` | ✅ 21/21 |
| Expo web 390×844 @2x (mock 서버, `JEV_PROVIDER=off`) | ✅ 기록 0건 첫 화면, 지쳐 있음 → 개운한 회복, 줍기, 선반·시트, 다섯 탭, 동작 줄이기, 오프라인 뒤로 가기 |
| iOS 시뮬레이터 (Expo Go 57.0.9, 전용 기기 만들어 쓰고 지움) | ✅ 같은 흐름 녹화 |

## OpenAI 판타지 번역 + 능력치 결정 (2026-12-04)

승현 님 결정(2026-12-04): OpenAI API 크레딧($200, 2026-12-14까지)을 써서 기록을 판타지로 번역하고, 능력치도 Jev 대신 OpenAI로 정한다. Jev 코드는 그대로 두고 끈다(`JEV_PROVIDER` 기본 `off`). 원칙·결정 경로·크레딧이 끝난 뒤는 `docs/GAME_SYSTEM.md` 11~13절.

설계 결정:
- **번역과 보상을 나눈다** — OpenAI는 제목·서사·한 줄·칭호·공유 문장·전리품만 쓴다. 경험치·별가루와 기본 능력치는 늘 키워드 엔진 값이라, 어느 경로로 가도 보상 크기가 같다.
- **매번 새로** — 요청마다 "장면 여는 방식" 8가지 중 하나와 "장면 재료" 32개 중 둘을 무작위로 고르고, 사용자의 최근 이야기 4개(스타터 예시 제외)를 넣어 겹치지 않게 한다. 번역은 temperature 1(추론 모델은 effort low), 능력치는 temperature 0.
- **능력치 점수는 logprobs 기대값** — 단계 숫자만 받고 그 토큰의 logprobs로 단계 확률을 얻어 Jev와 같은 "기대값 점수 + 분포 확신도"를 만든다. 확신도를 글로 받으면 능력치 사이에 끼는 숫자가 흔들려 같은 기록 두 번 결과가 덜 같았다(luna 21/33 → 24/33).
- **크레딧이 끝나면** — 401·`insufficient_quota`는 서버를 멈추지 않는다. 경고를 한 번 크게 남기고 10분 동안 부르지 않고 바로 mock·키워드 엔진으로 넘긴다. 잠깐 몰린 429·시간 초과·검증 실패는 그 요청만 넘긴다.
- **generatedBy는 실제로 만든 쪽** — 이전에는 `FallbackProvider`가 넘겨도 감싼 프로바이더 이름(`openai`)이 저장됐다. 크레딧이 끝난 뒤 모든 mock 기록이 `openai`로 남지 않게 `generateAdventure()`가 실제 프로바이더를 돌려준다.
- **공유 문장 누출 검사** — 원문에서 찾은 이름·회사·전화번호·의료 낱말이 번역 결과에 그대로 나오면 그 번역을 버리고 mock으로 넘긴다(`leakedPrivacyKinds`). 원문은 OpenAI로 가지만 `store: false`, 프로필 이름은 보내지 않는다.

모델 고르기(`scripts/experiments/openai-eval/`, 기록 33개 × 두 번): 번역 `gpt-6.2-sol`(기록당 $0.0088, 7.7초, 가장 재치 있음), 능력치 `gpt-6.1-terra`(기록당 $0.0005, Jev와 완전히 같음 6/20·능력치당 평균 차이 0.24, 키워드 엔진은 0/20·0.81). 평가·개발 비용은 합쳐 약 $1.53. 비교 페이지와 보고서는 git 밖(`design/mockups/_hub/openai/`)에 둔다.

### 검증 결과

| 확인 | 결과 |
|------|------|
| `cd server && npm run typecheck` | ✅ 통과 |
| `cd server && npm test` | ✅ 169 통과 + 6 skip(라이브·로컬 LLM) — 새 `tests/openai.test.ts` 22개(가짜 응답만, 과금 없음): 정상, 요청 모양(strict 스키마·전리품 enum·`store: false`·이름 안 보냄), 장면 씨앗, 500·시간 초과·검증 실패 7종 → mock(`generatedBy: mock`), 이름·회사 누출 → mock, 빈 전리품, `insufficient_quota` 경고 한 번·10분 쉼, 401, 잠깐 429는 안 쉼, API 201 + mock·키워드 저장, 능력치 logprobs 점수·자기 보고·확신도 넘김·실패 이유, 확신도 공식(Jev 응답과 평균 차이 0.047), 결정 경로 연쇄와 설정, API 저장·지어낸 전리품(PR #5) |
| `cd server && npm run smoke` | ✅ 21/21 (`STAT_DECIDER=keyword`, 키 비움) |
| `cd server && npm run build` | ✅ |
| `npx tsc --noEmit`, `npm run lint` (루트) | ✅ 통과 |
| 실제 서버(`LLM_PROVIDER=openai`, 키 있음) → `/auth/anonymous` → `/adventures/generate` → `/save` 2건 | ✅ 201(6~7초)·200, DB `generated_by=openai`, `stat_decision_json` = openai·gpt-6.1-terra·logprobs. "버스를 타기 위해 열심히 뛰었다" → 「바람마차에 한 발 차이」 |
| 실제 서버, 틀린 키 | ✅ 401 경고 한 번 → 번역 mock·능력치 키워드 엔진, 두 번째 요청은 부르지 않고 바로 넘김, `generated_by=mock`, 저장 200 |
| `RUN_LIVE_LLM_TESTS=true npx vitest run tests/openai.live.test.ts` | ✅ 2/2 — 같은 기록 두 번 → 「고래 등에 막차 타기」/「휘파람보다 반 발 먼저」, 능력치 terra 2.3초 311µ$. 합계 약 $0.017 |

## 기록 결과: 판타지 번역 장면 + 먼저 오는 것부터 (2026-12-04)

기록 결과 화면의 주인공을 번역 장면으로 바꿨다. 보낸 한 줄이 윤슬에게 닿으면 그 한 줄이 작게 남고, 아래에서 판타지 제목이 뒤섞인 픽셀 글자로부터 한 글자씩 풀려 나온 뒤 서사(두세 문장, 120자가 넘으면 네 줄로 접음)와 새 칭호가 올라온다(`src/components/result/StoryScene.tsx`). 그다음이 모습 변화와 얻은 것, 전리품이다. 순서와 시간은 `docs/GAME_SYSTEM.md` 12절, 화면 스펙은 `docs/PRODUCT_SPEC.md` 6.2.

설계 결정:
- **두 단계 생성 (먼저 오는 것부터)** — OpenAI 번역이 7~9초 걸려서, `POST /adventures/generate`에 `early: true`면 키워드 엔진 값(경험치·별가루·자리 채움 능력치)으로 바로 답하고 능력치 결정과 번역을 서버 뒤에서 돌린다(`adventure.pending`, DB `stats_pending`·`story_pending`). 앱은 `GET /adventures/:id/wait`(롱 폴)로 기다려 도착한 것부터 보여 준다. 스트리밍은 버렸다: 번역은 JSON 한 덩어리를 검증(zod·누출 검사)한 뒤에야 쓸 수 있어 조각을 먼저 보여 줄 수 없고, 능력치는 번역과 따로 온다. 대신 "옮기는 중" 연출만 두는 안은 화면 자체가 7~9초 늦게 열려 버렸다.
- **바로 끝나는 건 첫 응답에** — mock·꺼 둔 결정기·막힌 키처럼 바로 끝나는 일은 50ms 안에 끝나면 첫 응답에 실린다. 그래서 mock·오프라인에서는 기다림 연출이 아예 나오지 않고, 번역 장면을 먼저 보여 준 뒤 모습을 바꾼다(어색한 빈 말풍선 없음).
- **저장·공유는 끝까지 기다린다** — 번역 중에 "나만 보기로 저장"을 눌러도 서버가 남은 일을 기다렸다가 번역된 전리품을 가방에 넣는다. 공유 카드는 번역이 끝나야 만들 수 있다(광장에 자리 채움 제목이 올라가지 않게). 서버가 그 사이 다시 시작됐으면 `pending`을 키워드 값으로 정리한다.
- **이야기를 말하지 않는 프로바이더는 예전대로** — `storyOnly`가 아닌 claude·local은 `early`를 무시하고 한 번에 답한다.
- **일지 한 줄** — 일지 행은 쓴 한 줄 아래에 그날의 번역 제목을 작게(갈무리11) 보여 준다. 쓴 한 줄은 소유자만 본다. 광장 카드는 그대로 번역 요약만.
- **번역 규칙 다듬기** — 숫자가 둘 이상이면 판타지 단위로 바꾸는 건 하나만, 나머지는 말로. `victoryFlag`는 맞는 전리품이 없을 때만 혼자, 서버도 다른 전리품이 있으면 뺀다(`pickStoryLoot`). sol 33개 × 두 번 다시 평가($0.62): 깃발 21/66 → 8/66, 지어낸 단위가 겹치던 d02가 하나로.

실제로 잰 시간(`LLM_PROVIDER=openai`, 기록 4개, 로컬 서버): 첫 응답 60~69ms, 능력치 2.3~2.9초, 번역 6.8~7.8초. 예전 한 번에 받는 방식은 6.9~8.9초 동안 오늘 탭의 보내기 버튼이 돌다가 결과 화면이 열렸고, 결과 화면에는 번역이 없었다. 이제 결과 화면은 0.1초 만에 열리고, 능력치가 오면(2.3~2.9초) 0.3초 뒤 모습이 바뀌고 그 0.5초 뒤 얻은 것이, 7~8초에 번역이 풀려 나온다(아래 "모습은 능력치와 함께"). 녹화(웹 390×844, iOS 시뮬레이터, 실제 OpenAI 기록 3개)와 비교 이미지는 git 밖 `design/mockups/_hub/f-port/translation/`, 평가 보고는 `design/mockups/_hub/openai/report.md`.

### 검증 결과

| 확인 | 결과 |
|------|------|
| `npx tsc --noEmit`, `npm run lint` (루트) | ✅ 통과 |
| `cd server && npm run typecheck`, `npm run build` | ✅ 통과 |
| `cd server && npm test` | ✅ 180 통과 + 6 skip(라이브·로컬 LLM) — 새 테스트 11개(가짜 OpenAI만, 과금 없음): mock은 첫 응답에 다 옴, 느린 OpenAI는 능력치 → 번역 차례로, 오래된 `pending`으로 기다리면 바로 답함, 번역 중 저장은 번역된 전리품으로, 공유는 번역 제목으로, 번역 실패 → mock, 서버 재시작 뒤 남은 `pending` 정리, claude·local은 한 번에, 숫자 규칙·깃발 규칙 프롬프트, `pickStoryLoot` |
| `cd server && npm run smoke` | ✅ 22/22 (`early` 생성 + `wait` 포함) |
| 가짜 OpenAI 서버(번역 7.5초·능력치 2.7초로 늦춤)로 웹 화면 | ✅ 기다림 말풍선·픽셀 점 → 모습 → 얻은 것 → 제목 풀림 → 서사·새 칭호 → 전리품. 빠른 경우(mock)는 번역 장면 먼저, 오프라인도 확인 |
| 실제 OpenAI로 웹 390×844, iOS 시뮬레이터 각 기록 3개 녹화 | ✅ 위 흐름 + 줍기 + 나만 보기로 저장 → 일지에 번역 제목. 긴 한 줄은 말줄임 |
| 번역 다시 평가 (`scripts/experiments/openai-eval/`, sol 66회) | ✅ $0.62, 실패 0 |

### 모습은 능력치와 함께 (2026-12-04)

처음 넣었을 때는 윤슬 그림이 능력치와 상관없이 1.5초에 바뀌었고(바뀌기 330ms 전부터 깜박임), 모습 칩·한 줄은 바뀌는 순간 사라지기 시작해 220ms 뒤에 새로 올라왔다. 그래서 1~2초 사이에 그림은 새 모습인데 칩·한 줄은 옛 모습인 장면이 생겼다. 이제 능력치가 올 때까지 셋 다 옛 모습으로 기다리고, 온 뒤 윤슬이 깜박이는 동안(`FLICK_LEAD_MS`) 옛 칩·한 줄이 사라져 바뀌는 순간(`moodSwapAt`) 셋이 함께 새 모습이 된다. 얻은 것은 그 0.5초 뒤, 모습이 바뀌는 기록의 전리품도 바뀐 뒤에 떨어진다. mock·넘김은 능력치가 첫 응답에 함께 오므로 예전 시각표(번역 장면 → 2.6초에 바뀜) 그대로다.

| 확인 | 결과 |
|------|------|
| `npx tsc --noEmit`, `npm run lint` (루트), 서버 typecheck·test·smoke | ✅ (아래 PR 본문) |
| 가짜 OpenAI(능력치 2.7초·번역 7.5초) 웹 100ms 간격 | ✅ 3.0초까지 셋 다 '푹 쉬는 중', 바뀌는 순간 100ms 안에 셋 다 '활기', 얻은 것 0.5초 뒤 |
| mock, 넘김(OpenAI에 닿지 않음) | ✅ 번역 장면 먼저, 2.6초 즈음 셋이 함께 바뀜 |
| iOS 시뮬레이터 | ✅ 1.5초에 셋 다 옛 모습, 바뀐 뒤 셋 다 새 모습 |

### 오늘 탭은 결과 화면이 열려 있는 동안 옛 모습 (2026-12-04)

iOS에서 보내기를 누르면 결과 화면이 미끄러져 덮기 전 약 0.2초 동안 오늘 탭의 윤슬·한 줄·칩이 새 모습으로 먼저 비쳤다(`noteRecord`가 기록을 모습 계산에 바로 더해서). 이제 오늘 탭은 `pendingAdventure`가 있는 동안 그 기록을 빼고 `computeHeroMood`로 모습을 계산한다. 결과를 닫으면 `pendingAdventure`가 비어 새 모습이 되고, 오늘 탭 윤슬은 `flickOnChange={false}`라 깜박이지 않고 글과 함께 바로 바뀐다(깜박이면 330ms 동안 그림만 옛 모습이라 글과 어긋났다). 캐릭터·계획 탭은 그대로 앱의 모습을 쓴다 — 결과 화면에서 "캐릭터 보기"로 쌓아 열어도 결과 화면과 같은 새 모습이다. iOS 시뮬레이터 녹화로 보내기·닫기 순간을 0.1초 간격으로 확인했다.


## 번역 묶음: 남는 OpenAI 크레딧으로 판타지 번역 미리 만들기 (2026-12-07)

OpenAI 크레딧이 2026-12-14에 끝나면 번역이 키워드 엔진 문장으로 돌아간다. 그 전에 남은 크레딧으로 흔한 일상 기록의 번역을 미리 만들어 두고(`server/translations/<테마>/library.jsonl`), OpenAI가 안 될 때 가장 가까운 씨앗의 변주를 준다. 규칙은 `docs/GAME_SYSTEM.md` 14절.

- **만든 것**: 씨앗 1,141개(분류 39개, gpt-6.1-terra 1,014개 + 손으로 쓴 짧은 기록 127개), 노말 번역 8,056개(씨앗당 평균 7.1개, 6.55MB). 테마 몫으로 상태창 823개·하루강호 808개(씨앗 300개 × 3, 기획 초안의 세계관 블록). 테마 묶음은 아직 서버가 읽지 않는다.
- **비용**: 토큰 × Batch 가격(gpt-6.2-sol 입력 $1·출력 $5 / 100만 토큰)으로 $47.23 + 씨앗 $0.20 = **$47.43**. 캐시 적중은 없었다.
- **걸러진 비율**: 노말 6.5%(564/8,620). 서버 검사(길이·형식, 원문 민감 표현 누출, 번역문의 개인정보·의료 낱말, 닳은 표현, 현실 낱말, 아라비아 숫자)로 걸린 것은 87개(1.0%)이고, 나머지 477개는 같은 씨앗 변주끼리 제목이 거의 같은 것이었다. 상태창 8.6%, 하루강호 10.2%.
- **항목에 넣지 않은 것**: 전리품 id와 칭호. 이야기만 묶음에서 오고 보상·전리품·칭호는 키워드 엔진이다. 칭호 문장은 나중에 칸 체계로 옮길 수 있게 `ref.titleBadge`에만 둔다.
- **고르는 법**: 씨앗이 기록에 얼마나 담겼는지(낱말 길이 무게, 활용 차이 허용, 군말 제외)로 고르고, 최근 60개 이야기 제목은 피한다. 80% 이상 + 숫자 일치면 통째로, 그보다 덜하면 제목 + 수량 없는 한 문장, 60% 미만이면 mock. 평가 기록 33개 중 25개(통째로 21), 짧은 기록 포함 표본 83개 중 72개가 묶음에서 나왔다.
- **알려진 약점**: 여러 일이 섞인 긴 기록은 짧은 씨앗 하나(예: "퇴근")에 걸려 중심 사건이 빠질 수 있다. 줄임말 위주 기록("오운완 하체 조지고…")은 맞는 씨앗이 적다.

### 검증 결과

| 확인 | 결과 |
|------|------|
| `npx tsc --noEmit`, `npm run lint` (루트) | ✅ 통과 |
| `cd server && npm run typecheck`, `npm run build` | ✅ 통과 |
| `cd server && npm test` | ✅ 195 통과 + 6 skip(라이브·로컬 LLM). 새 `tests/library.test.ts` 15개: 고르기·최근 피하기·다 받았으면 가장 오래된 것·숫자 다르면 짧게·맞는 씨앗 없으면 mock·활동이 다르면 안 고름·jsonl/gz 읽기·429 크레딧 끝 → 묶음(OpenAI 한 번만 부름)·같은 기록 세 번이면 세 번 다른 제목 |
| `cd server && npm run smoke` | ✅ 22/22 |
| 실제 서버를 틀린 OpenAI 키로(`LLM_PROVIDER=openai`, 401) 띄워 기록 10개 | ✅ 10개 모두 `generatedBy: library`, 경고 한 번, 능력치는 키워드 엔진으로 넘김 |
| 같은 사람이 "커피 마심" 세 번 | ✅ 「잔 바닥까지 고소해」「잔 속에 켠 등불」「기차가 따라 준 한 잔」 |
| 표본 비교 페이지(git 밖 디자인 허브 `_hub/library/`) | ✅ sloplint 0 FAIL, 375px 폭에서 읽힘 |

## 번역 묶음 매칭: 중심 활동 먼저 (2026-12-07)

크레딧이 끝나면(2026-12-14) 묶음이 주된 번역이 될 수 있어서, 여러 일이 섞인 긴 기록·줄임말 기록이 짧은 씨앗 하나에 걸리던 약점을 고쳤다. "퇴근하고 한강에서 5km 뛰었다"가 '퇴근'에, "오운완 하체 조지고 단백질 쉐이크까지 ㄹㅇ 뿌듯"이 '뿌듯함'에 걸렸었다. 규칙은 `docs/GAME_SYSTEM.md` 14절 "중심 활동 먼저".

- `server/src/llm/library/concepts.ts`: 줄임말 사전(기록 뒤에 표준 표현을 덧붙임)과 활동 표(순서가 중심성). 키워드 엔진의 활동 12개는 보상용이고 우선순위가 없어서 따로 둔다. 활동마다 흔한 표현("러닝 달리기 뛰었다")을 두어 "5km 뛰었다"가 "러닝함" 씨앗을 통째로 담게 하되, 대상이 갈리는 활동(먹은 것·본 것·산 것)에는 두지 않는다.
- `library.ts`: 중심 활동이 있으면 그 활동이 있는 씨앗만, 없으면 예전 낱말 맞추기 + 긴 기록 길이 보정. 활용 규칙("놓침" ↔ "놓쳤다")은 다음 글자가 과거형이거나 낱말이 끝나거나 어미가 이어질 때만 받는다("심심"이 "점심시간"에 걸리던 것).
- OpenAI는 부르지 않았다 (과금 $0).

### 잰 값

`scripts/translation-library/matching.ts` — 기록마다 고정 난수로 5번 뽑아, 고른 씨앗의 분류(씨앗을 만들 때 붙은 것)가 그 기록의 중심 활동으로 쳐 줄 분류인지 센다. 기록은 `matchingRecords.ts`.

| 기록 | 전: 맞음 / 다른 활동 / mock | 후: 맞음 / 다른 활동 / mock |
|------|------|------|
| 사전을 만들며 본 60개 | 47.0% / 26.3% / 26.7% | **98.3%** / 1.7% / 0.0% |
| 사전을 다 고친 뒤 쓴 30개 | 50.0% / 10.0% / 40.0% | **70.0%** / 10.0% / 20.0% |
| (참고) 예전 표본 83개, 묶음에서 고른 수 | 72 | 82 |
| (참고) OpenAI 평가 기록 33개, 묶음에서 고른 수 | 25 | 33 |

60개는 사전을 만들며 본 기록이라 높게 나올 수밖에 없다. 처음 보는 기록에서는 70%로, 남은 약점은 사전에 없는 낱말(등원·하원·아들, 동기, 야간 근무, 반품, 코딩 테스트)과 순서 판단(“김장 도와드림. 허리 아픔”이 가족보다 아픔으로)이다. "다른 활동"으로 센 것 중 일부는 분류가 어긋난 것이다("혼자 저녁 먹음" 씨앗이 연애·데이트 분류, "이직 생각"이 일·직장 일상 분류).

| 확인 | 결과 |
|------|------|
| `cd server && npm test` | ✅ 200 통과 + 6 skip. 새 테스트 5개: 달리기 기록은 '퇴근' 대신 '러닝함', 줄임말 기록은 '뿌듯함' 대신 근력 운동, 하지 않은 일은 활동이 아님, 중심 활동 씨앗이 없으면 mock, 활동 없는 긴 기록은 한 낱말 씨앗으로 안 고름 |

## 테마 1단계: 뼈대 옮기기, 노말을 첫 테마 묶음으로 (2026-12-07)

테마(노말·상태창·하루강호)를 얹을 뼈대를 만들고, 지금 화면을 첫 테마 묶음 "노말"로 옮겼다. 화면은 옮기기 전과 같아야 한다. 규칙은 `docs/GAME_SYSTEM.md` 15절, 비교 이미지는 `docs/design/theme-stage1/`.

### 설계 결정

- **저장은 키로, 이름은 그릴 때.** 칸 id(전리품 10·칭호 12, `packages/shared/src/themes/slots.ts`)와 능력치 키만 저장한다. 칸 id는 노말 이름이 아니라 "어떤 하루에서 나오나"로 지어(`rain`, `rain-commute`) AI에게 칸을 고르게 할 때도 뜻이 전해진다. API는 옛 앱을 위해 이름(`name`·`titleBadge`·`label`)도 채워 보낸다.
- **테마 묶음 = 글(ThemeText, 공용) + 그림(ThemeLook, 앱) + 서사 프롬프트(ThemePrompt, 서버).** 모든 칸이 `Record`라서 새 테마가 칸 하나를 빠뜨리면 타입 검사에서 걸리고, 나머지(금지어·길이·그림 규격·보상 무관)는 묶음 검사 테스트가 본다.
- **지난 기록은 쓴 때의 테마로**: `adventures.theme_id`·`feed_posts.theme_id`. 윤슬은 "지금의 나"라 기록 결과 화면에서도 지금 테마(`useAppTheme`)로 그린다.
- **키워드 엔진은 문장표만 테마로 뺐다.** 어느 활동이 잡히는지, 무엇을 주는지(경험치·능력치·전리품 칸·칭호 칸)는 엔진에 고정이고 제목·서사 문장만 `ThemeText.engine`에서 온다. 그래서 테마가 달라도 보상은 같다.
- **번역 프롬프트는 두 층**: 공통 규칙(뼈대 번역·말투·길이) 뒤에 테마 블록(세계, 그 테마의 전리품·칭호 칸 목록, 번역 연습). 모델은 칸 id만 고르고(strict JSON enum), 이름은 기록 테마에서 채운다. 노말 프롬프트의 바뀐 곳은 세계 블록이 뒤로 간 것, 칭호를 지어 쓰는 대신 칸을 고르는 것, 전리품 목록이 칸 id + 현실 말 "언제"가 된 것뿐이고, 번역 연습은 글자 하나 다르지 않다.
- **번역 묶음은 사용자 테마 → 노말 → mock** (번역 묶음 워커와 맞춤). 묶음 항목의 `ref.titleBadge`는 읽지 않는다. 상태창 사용자의 기록이 상태창 묶음에 맞지 않으면 노말 세계 이야기가 나간다 — 테마 세계가 섞이는 자리라 2단계에서 다시 볼 것.
- **옛 데이터**: 마이그레이션 `0004_theme_slots`(가방 옛 id → 칸 id, 카탈로그를 칸 10행으로, `theme_entitlements` 테이블, 테마·칭호 열)와 서버 시작 때 도는 `db/themeBackfill.ts`(옛 기록의 전리품·칭호, 프로필 칭호, 광장 카드 태그를 키로 — 여러 번 돌아도 같다). 노말 문구와 같은 옛 칭호만 칸으로 옮기고, 스타터 팩의 '철벽의 수련자'처럼 칸에 없는 것은 옛 칭호로 문장 그대로 둔다(캐릭터 화면 대표 칭호가 그대로 보이도록). `title_keys_json`이 null이면 아직 안 옮긴 행이다.
- **가방 차례**: 옮기기 전 가방은 옛 id의 알파벳 차례(인덱스 차례)로 나왔다. 칸 id로는 차례가 달라져서 `BAG_ORDER`에 옛 차례를 적어 두고 서버가 그 차례로 놓는다.
- **일부러 바꾼 것**: 가방 설명의 "얻는 길"이 현실 말로("…보내면 드랍" → "…보내면"). 광장 데모 카드의 노말 이름표로 키를 찾을 수 없는 태그('인내 +2', '용의 비늘 조각')는 보이지 않는다(내 카드는 모두 옮겨짐).
- **앱의 깜빡임 막기**: 마지막 테마 id를 기기(`haru.theme.id`)에 적어 두고 서버 프로필이 오기 전에 쓴다. 기기 값을 읽는 것이 첫 그림 뒤라 노말이 아닌 테마에서는 한 프레임 노말이 보일 수 있다 — 2단계에서 스플래시 동안 읽도록 볼 것.

### 검증 결과

| 확인 | 결과 |
|------|------|
| `cd server && npm test` | ✅ 263 통과 + 6 skip(라이브·로컬 LLM). 새 테스트: 엔진 골든 47개(옮기기 전 엔진이 낸 45개 기록의 제목·서사·보상·전리품·칭호가 노말 테마와 같음, mock 경로 포함), 묶음 검사 9개, 옛 데이터 옮기기 9개, 번역 묶음 테마 고르기 |
| `cd server && npm run typecheck` / 루트 `npx tsc --noEmit` / `npm run lint` | ✅ 오류 0 |
| `cd server && npm run smoke` | ✅ 22/22 |
| 옛 데이터 옮기기 (`tests/themeMigration.test.ts`) | ✅ 옮기기 전 코드로 만든 DB(사용자 4·기록 7·가방 9줄·광장 카드 5)를 0004 + 채우기로 옮긴 뒤, 가방·프로필·캐릭터·일지·기록 결과·광장 응답이 옮기기 전 응답(픽스처)과 같다. 가방 9줄이 모두 칸 id, 카탈로그 10행, FK 온전, 채우기 = 프로필 1·기록 6·카드 5, 두 번째 채우기 = 0 |
| 화면 비교 iOS 시뮬레이터 8장·웹 390×844 17장 | ✅ 다른 것은 기록 시각, 애니메이션·알림 프레임, 일부러 뺀 "드랍"뿐 (`docs/design/theme-stage1/README.md`) |
| 번역 묶음 매칭 (`scripts/translation-library/matching.ts`) | ✅ #11과 같은 값(따로 둔 30개에서 맞음 70.0%) |
| OpenAI 실제 호출 (`RUN_LIVE_LLM_TESTS=true npx vitest run tests/openai.live.test.ts`) | ✅ 번역 2번 + 능력치 1번, 약 $0.021. 칭호 칸 `commute`·`workout`, 전리품 칸 `workout`, 이름은 노말에서 채워짐 |

## 테마 3단계: 옷장 — 테마 고르기와 갈아입기 (2026-12-07)

튜토리얼(2단계)을 마치면 열리는 옷장에서 노말·상태창·하루강호를 고르고 몇 번이든 갈아입는다. 규칙은 `docs/GAME_SYSTEM.md` 15절 "옷장", API는 `docs/API_SPEC.md`의 `PUT /me/theme`.

### 설계 결정

- **가진 테마의 정본은 서버 권리 표.** 프로필 `ownedThemeIds` = 노말 + `theme_entitlements`. 튜토리얼 여섯째 단계에서 서버가 상태창·하루강호를 넣는다(2단계). 앱은 여섯째를 막 끝내 프로필이 아직 옛 값일 때 `useTutorial().completed`로 튜토리얼 테마를 가진 것으로 보고, 갈아입기는 서버가 다시 확인한다. 유료 테마는 `THEME_ACCESS`의 `paid` 자리와 "준비 중" 문구만 있다.
- **바뀌는 것은 `profiles.theme_id` 하나.** 숫자·칸은 저장이 키라서 그대로이고, 이름·그림은 그릴 때 새 테마에서 찾는다(1단계). 지난 기록·광장 카드는 쓴 때 테마로 그리고, 지금 테마와 다를 때만 "○○ 테마로 쓴 기록" 한 줄(기록 결과, 내 광장 카드 — 남의 카드에는 붙이지 않는다).
- **테마는 프로필 하나가 정본, 기기 값은 첫 그림용.** 1단계는 기기 테마를 첫 그림 뒤에 읽어 한 프레임 노말이 비칠 수 있었다. 이제 `_layout`이 스플래시 동안 `haru.theme.id`를 읽고(800ms 상한) 그 값으로 첫 프로필을 만든다. `ThemeProvider`는 프로필 테마만 받고, 바뀔 때마다 기기에 적는다.
- **갈아입기는 낙관적으로.** 화면이 먼저 바뀌고 `PUT /me/theme`을 보낸다. 닿지 못하면 이 실행 동안 다시 보내고(서버 프로필을 받아도 갈아입은 테마를 지킨다), 서버가 거절하면 되돌리고 "아직 열리지 않은 옷이에요". 앱을 다시 켜면 서버 테마가 정본이다(못 보낸 테마를 기기에 쌓지는 않았다).
- **윤슬은 모습 바뀜과 같은 깜박임으로 갈아입는다.** `Hero`가 테마(`ThemeLook`)가 바뀌어도 깜박이고, 무대 빛·배경은 바뀌는 순간 새 옷을 따른다. 테마에 배경 그림이 있으면(상태창 도시, 하루강호 산수) 빛 대신 그것을 그린다.
- **해금 연출은 모습을 건드리지 않는다.** 디자인 4.3은 윤슬이 활기로 옷장을 여는 장면이지만, 연출 동안 모습을 바꾸면 #8에서 고친 "모습 이름표와 그림이 어긋남"이 다시 생긴다. 그래서 지난 기록의 모습 그대로 서 있고, 옷장이 옆에 툭 떨어지며 말풍선으로 "새 옷이 왔어! 입어 볼래?"라고 한다. 동작 줄이기에서는 떨어지는 움직임 없이 놓여 있다.
- **번역 묶음은 사용자 테마에서만.** 1단계의 "테마 묶음 → 노말 묶음 → mock"을 "테마 묶음 → 그 테마 문장표의 mock"으로 바꿨다. 기록은 테마를 지니고 다시 쓰지 않으니, 상태창 전리품 이름 옆에 노말 서사가 붙은 기록이 영영 남는 것보다 짧아도 세계가 맞는 키워드 엔진 이야기가 낫다.
- **공통 번역 규칙은 세계 중립으로.** '판타지 세계·판타지 단위'라는 말이 상태창(지금의 도시) 번역에 금화·정령·룬을 끌어왔다. 공통 규칙은 "맨 아래 세계 블록이 그리는 세계", "그 세계의 단위"로 쓰고, 세계 블록이 현실 낱말·단위에서 앞선다고 적었다. 상태창·하루강호 `avoid`에 다른 세계 소품을 더하고, 상태창 묶음에서 걸리는 79개를 뺐다(762 → 683). Claude·로컬 프롬프트도 같은 공통 규칙 + 테마 블록 두 단이다(`buildThemeBlock`을 `prompts/themes`로 옮겨 함께 쓴다). 번역 묶음 스크립트의 초안 블록 파일(`themeBlocks.ts`)은 지웠다.

### 검증 결과

| 확인 | 결과 |
|------|------|
| `cd server && npm test` | ✅ 349 통과 + 6 skip. 새 테스트: 옷장 7개(새 계정은 노말만·잠김 403·없는 테마 404, 권리 표, 튜토리얼 여섯 단계 → 두 테마, 왕복 노말 → 상태창 → 하루강호 → 노말에 레벨·경험치·연속 기록·재화·능력치·가방 개수·칭호 키가 그대로이고 이름은 지금 테마·기록과 카드는 쓴 때 테마, 같은 기록은 어느 테마든 보상이 같음, 남의 권리 표), 번역 묶음은 사용자 테마에서만(맞는 씨앗이 없는 상태창 기록 = 상태창 mock), Claude·로컬 프롬프트의 세계가 기록 테마를 따름 |
| `cd server && npm run typecheck` / 루트 `npx tsc --noEmit` / `npm run lint` | ✅ 오류 0 |
| `cd server && npm run smoke` | ✅ 23/23 |
| OpenAI 실제 호출 (기록 4개 × 세 테마 = 12번, gpt-6.2-sol, $0.125) | ✅ 바꾼 공통 규칙으로 상태창 번역에 판타지 소품 0(셔틀·호출 차량·업무 던전·퀘스트·컵라면), 하루강호는 객잔·장부방·삯마차, 테마 검사(`storyProblems`)에 걸린 것 0 |
| 웹 390×844 녹화 (Playwright, 빈 DB, 번역 묶음 → mock, 과금 없음) | ✅ 새 계정 Lv 1 → 잠긴 옷장·미리 입어 보기 → 튜토리얼 여섯 단계를 화면에서 → 오늘 탭 해금 연출 → 상태창 → 기록·결과·광장·캐릭터·가방 → 하루강호 → 광장 카드와 지난 결과에 "상태창 테마로 쓴 기록" → 노말. 세 테마에서 Lv 1, 능력치 12·11·10·10·14·11·10, 가방 1·1·1 그대로 |
| iOS 시뮬레이터 녹화 (iPhone 17, Expo Go) | ✅ 잠긴 옷장 → 튜토리얼 완료(서버 `POST /me/tutorial`) 뒤 다시 켜면 해금 연출 → 상태창(도시 배경) → 기록·결과·광장·캐릭터·가방 → 하루강호 → 하루강호로 다시 켜기: 로딩 화면 다음 첫 그림이 빈 무대, 그다음 바로 하루강호 윤슬(노말이 비치지 않음) → 노말. 가방은 세 테마에서 같은 세 칸 ×1, 재화 200·0, 칭호 2 |

녹화와 장면 사진은 git 밖 디자인 허브 폴더(`_hub/themes/stage3/`)에 두었다.

## 밤 첫 화면: 스플래시에서 앱까지 밤 바탕으로 잇기 (2026-12-08)

테마 바탕(#20) 뒤에 남은 일. 밝은 기기에서 밤에 앱을 열면 노말 낮 종이색 스플래시가 앱이 뜰 때까지 남았다가, 윤슬이 빠진 종이색 한 장(화면 뒤 바탕) 뒤 밤 화면으로 한 번에 바뀌었다. 규칙은 `docs/GAME_SYSTEM.md` 18절 "첫 화면".

### 원인

- 네이티브 스플래시(`app.json` expo-splash-screen)는 스토리보드 그림 한 장이라 기기 모드(밝은·다크)만 안다. 시각과 고른 테마는 모른다.
- `_layout`은 글꼴 + 마지막 테마 + 장면 풀기(최대 1.2초)가 끝날 때까지 스플래시를 붙잡고, 끝나면 페이드 없이 내렸다. 그 순간 앱 첫 그림이 아직 칠해지지 않아 화면 뒤 바탕(`RCTRootViewBackgroundColor`, 밝은 종이색 하나 — 다크 모드에서도)이 한 프레임 비쳤다.
- 웹은 기본 HTML에 바탕색이 없어서 앱이 뜨기 전 흰 화면이었다.

### 설계 결정

- **네이티브 스플래시 색은 그대로 둔다.** 낮과 밤 사이 중간색으로 바꾸면 가장 흔한 낮 실행이 매번 바뀐다. 낮은 지금처럼 종이색에서 그대로 잇는다.
- **iOS는 밤이면 네이티브가 먼저 밤 모습으로** (`modules/night-splash`, 로컬 Expo 모듈 — `./modules`는 기본으로 자동 연결된다). 앱 델리게이트 구독자가 루트 뷰를 꾸민 뒤 expo-splash-screen이 붙인 스플래시 뷰 하나에 `overrideUserInterfaceStyle = .dark`를 0.4초 크로스페이드로 건다. 스토리보드의 바탕·그림이 이름 붙은 색·에셋이라 다크 모습(= `app.json` splash.dark, 노말 밤 바탕)으로 다시 칠해진다. 기기 모드는 건드리지 않는다. 덕분에 밝은 모드 밤에도 종이색은 시스템이 그리는 확대 애니메이션 동안(약 0.4초)만 보이고, JS를 기다리지 않는다(개발 빌드는 번들을 받는 2초 남짓 내내 밤 바탕).
- **JS가 같은 그림으로 이어받는다** (`src/components/common/BootSplash.tsx`). 지금 네이티브와 똑같은 그림(노말 바탕 — 다크 모드이거나 네이티브가 밤으로 옮겼으면 밤 — + 가운데 노말 윤슬 160pt)을 그리고, 윤슬 그림이 풀리면 네이티브를 200ms 겹쳐 내린다. 그다음 테마를 읽자마자 고른 테마 × 지금 때 바탕·윤슬로 520ms 옮기고, 앱이 뒤에서 두 프레임 그려지면 280ms에 걷힌다. 같은 색·같은 윤슬이면(노말 낮) 옮기지 않고 곧바로 걷힌다. 화면 뒤 바탕도 테마를 알자마자 앱 바탕으로 칠한다. 애니메이션은 불투명도만(네이티브 드라이버).
- **`_layout`은 테마를 읽은 즉시 알린다.** 예전에는 장면을 다 푼 뒤 테마를 넘겼다. 이제 `lastTheme`은 읽자마자, 장면 풀기는 따로 기다린다 — 스플래시가 장면을 기다리는 동안 이미 그 테마 바탕으로 옮겨 가 있다.
- **웹은 HTML 머리에서 칠한다** (`src/app/+html.tsx`, 정적 렌더링 때 만든다). 테마마다 낮·밤 `page` 색(앱의 `lookOf`와 같은 값)과 시각별 밤 표를 스크립트에 넣어, 첫 칠 전에 `localStorage`의 마지막 테마, 지금 시각(개발 중이면 `?hour=`), 브라우저 다크 모드로 바탕색을 고른다. 마지막 테마 키 `haru.theme.id`는 `src/theme/firstPaint.ts` 한 곳에 둔다.
- **버린 것**: 시스템 런치 스냅숏 파일(`Library/SplashBoard`)을 갈아 끼우는 방법은 문서에 없는 경로라 iOS 판마다 깨질 수 있어 쓰지 않았다. 창 전체를 밤에 다크 모드로 덮어쓰는 방법은 키보드·알림까지 어두워져서 쓰지 않았다.
- **남는 것**: 시스템이 앱 아이콘에서 확대하는 동안은 iOS가 스토리보드를 그리므로 밝은 모드 밤에도 종이색이다(약 0.4초). Android·Expo Go는 네이티브 모듈이 없어 JS가 뜬 뒤 종이색에서 밤 바탕으로 낮춘다(Android는 녹화하지 않았다). 개발 중 앱 다시 불러오기(⌘R)에서는 네이티브가 밝은 스플래시를 다시 띄워 200ms 겹쳐 넘긴다.

### 검증 결과

| 확인 | 결과 |
|------|------|
| `cd server && npm test` | ✅ 새 `tests/firstPaint.test.ts` 8개: `app.json` 스플래시 색·그림·크기와 화면 뒤 바탕이 노말 낮·밤 바탕·윤슬 160pt, 밤 시각표 = 장면 때 고르기, iOS 모듈의 밤 시각·이름이 JS와 맞음, 웹 스크립트가 세 테마 × 낮·밤 × 밝은·다크 모드와 테마 없음·저장소 막힘·`?hour=`(개발 중에만)에서 앱 첫 그림과 같은 색 |
| iOS 녹화 (iPhone 17 시뮬레이터, iOS 26.5, 개발·배포용 빌드 각 12가지) | ✅ 밝은·다크 모드 × 낮·밤(시간대 `TZ`로 흉내: 낮 13시, 밤 23시) × 노말·상태창·하루강호. 프레임 밝기로 보면 밝은 모드 밤은 확대 애니메이션 뒤 곧바로 어두워지고 다시 밝아지지 않음, 낮은 어두워지는 프레임 없음, 다크 모드는 처음부터 끝까지 어두움. 윤슬 자리는 넘기는 동안 움직이지 않음 |
| `cd server && npm run typecheck` / 루트 `npx tsc --noEmit` / `npm run lint` | ✅ 오류 0 |
| `cd server && npm run smoke` | ✅ 23/23 |
| `npx expo export -p web` | ✅ 모든 정적 페이지 머리에 첫 칠 스크립트, 배포용에는 `?hour=` 줄이 빠짐 |
| 웹 녹화 (Playwright 390×844, 12가지) | ✅ 첫 응답 직후 바탕이 노말 #f5efe3/#15141f, 상태창 #f0eef8/#181e36, 하루강호 #f6eedf/#1e1c2a로 경우마다 맞고 흰 프레임 없음 |

녹화와 프레임 띠는 git 밖 디자인 허브 폴더(`_hub/splash/`)에 두었다.

## 피로도 켜기 (2026-12-08)

피로도(0~100)를 최근 기록과 지금 시각으로 계산해 캐릭터 화면 능력치 카드 아래에 보이고, 꺼 두었던 모습 규칙의 피로도 조건과 회복 드랍을 켰다. 규칙은 `docs/GAME_SYSTEM.md` 19절, API는 `docs/API_SPEC.md`의 `GET /me`(`profile.fatigue`)·`POST /adventures/generate`(회복 드랍).

### 설계 결정

- **저장하지 않는다.** 피로도는 기록의 순수 함수(`packages/shared/src/fatigue.ts`)라서 표·마이그레이션이 없다. 서버 `loadUserProfile`이 그때그때 계산해 `profile.fatigue`로 보내고, 앱은 윤슬 모습을 계산할 때 같은 함수로 계산한다. 시간이 지나면 저절로 내려가야 하는데, 저장하면 그 값을 누가 언제 다시 쓸지가 새 문제가 된다.
- **연속 감쇠 + 기록마다 상한.** 반감기 36시간, 기록 하나는 45까지만 올린다(야근 38). 그래서 야근 한 번으로는 지쳐 있음 문턱(70)에 닿지 않고, 사흘 내리 야근하면 넘는다. 잠은 그 시점 값을 절반, 쉼 0.7배, 돌봄 0.8배, 산책·스트레칭은 6을 뺀다. 숫자는 시뮬레이션으로 맞췄다(야근 1번 38 → 다음 날 아침 31, 3일 77, 그 뒤 잠 31, 매일 출근 5일 52, 매일 달리기 7일 13).
- **기록의 때.** 기록 날짜의 정오와 36시간 넘게 어긋나지 않으면 `createdAt`, 아니면 그날 21시로 본다(며칠 뒤 몰아 쓴 기록이 오늘 밤 기록이 되지 않게). 스타터 예시 기록·앞날짜·10일 넘은 기록은 세지 않는다.
- **앱은 오프라인에서도 같은 식으로 계산한다(마지막 값을 쓰지 않는다).** 모습이 이미 기록과 시각으로 계산되고, 그 계산이 피로도를 쓰므로 두 값이 따로 놀 수 없다. 서버 값은 기록 목록을 못 받았을 때만 쓴다. 시계는 렌더 안에서 `Date.now()`를 부르지 않게(React 컴파일러 순수성) 상태로 두고 30분마다·앱이 앞으로 올 때·기록 직후 고친다.
- **모습 규칙은 뜻을 지킨다.** 지쳐 있음은 일한 기록 2건 규칙에 "또는 피로도 70 이상"을 더했다. 개운한 회복은 운동에 더해 "지쳐 있을 때 오늘 자거나 쉰 기록"으로도 된다. 일·야근·밤샘·잠 설침이 섞인 기록("야근하고 바로 잤다", "못 자고 뒹굴었다")은 세지 않는다 — 모습은 돌아왔는데 피로도는 오르는 일이 없게(리뷰에서 찾았다). 회복 칭호와 이유 줄("푹 잔")도 같은 판정을 쓴다. 활기는 피로도 60 아래일 때만. 이유 줄은 지친 까닭을 짚지 않고 돌아오는 길(잠·쉼·운동)을 말한다.
- **회복 드랍은 칸 안에서만, 보상은 그대로.** 피로도 60에서 15%, 90 이상 30%. 주사위는 기록 id의 해시라 같은 기록은 늘 같은 결과다(테스트는 `recoveryRoll`을 바꿔 끼운다). 테마의 회복 칸(`rest`) 전리품을 하나 얹고, 쉰 기록이거나 칭호가 평범할 때만 칭호를 회복 칭호로 바꾼다. 첫 기록 전리품 보장(#17) 뒤에 얹고, 카탈로그 밖 아이템은 만들지 않는다(#5). 경험치·능력치·별가루는 피로도 때문에 바뀌지 않는다.
- **결과 화면의 엔진 피로도 칩은 뺐다.** 키워드 엔진은 애쓴 기록에 `fatigue +1·+2`를 실어 왔는데, 이제 화면의 피로도는 계산한 수라 칩과 엇갈린다(달리기 칩 +1, 실제 74 → 80). 능력치 판단 근거(`SkillBasis`)는 원래 피로도를 빼고 있었다.
- **개운한 회복 큰 한 줄을 잠에도 맞게.** "땀 흘리고 나니 개운해요!"는 잠으로 회복한 날 어색해서 노말 "한결 개운해졌어요!", 하루강호 "숨 고르고 나니 기혈이 뚫렸어요!"로 바꿨다(상태창 "회복 게이지가 꽉 찼어요!"는 그대로).

### 검증 결과

| 확인 | 결과 |
|------|------|
| `cd server && npm test` | ✅ 새 테스트 43개: `fatigue.test.ts` 34(못 잔 기록·지침의 반대 뜻·야근 섞인 잠의 칭호 포함, 야근 1번·3일 연속·잠 뒤·운동 뒤·며칠 쉼, 하루 안 감쇠, 스타터·앞날짜·오래된 기록 제외, 몰아 쓴 기록, 모습 규칙, 회복 드랍 확률·칸·칭호·첫 기록 보장), `fatigueApi.test.ts` 9(`profile.fatigue`, 보상 동일, 가방 저장, early 경로) |
| `cd server && npm run typecheck` / 루트 `npx tsc --noEmit` / `npm run lint` | ✅ 오류 0 |
| `cd server && npm run smoke` | ✅ 23/23 |
| 웹 390×844 (Playwright, mock, 과금 없음) | ✅ 세 테마 × 야근 1·2·4번: 피로도 33·53·74, 모습 활기 → 지쳐 있음 → 지쳐 있음. 회복 한 줄(잠·5km·산책) 뒤 개운한 회복, 피로도 37·80·68 |
| iOS 시뮬레이터 (iPhone 17, Expo Go) | ✅ 세 테마, 한 계정에 야근을 하루씩 더하며 21 → 41~42 → 74, 지쳐 있음 → 잠·달리기·쉼 → 개운한 회복, 37·80·52. 서버 값과 앱 값이 같다 |

사진은 git 밖 디자인 허브 폴더(`_hub/fatigue/`)에 두었다.

## 광장 사용자 글: 모임·대회·중고·과외를 직접 올리기 (2026-12-08)

광장 목업 카드(`src/data/plazaMock.ts`, `assets/plaza/`)를 지우고, 사용자가 올린 글로 바꿨다. 설계는 `docs/PRODUCT_SPEC.md` 6.4, 안전은 `docs/PRIVACY_AND_SAFETY.md` 7절, API는 `docs/API_SPEC.md` "광장 사용자 글".

### 설계 결정

- **광장은 따로 떼어 둔다.** 규칙은 `packages/shared/src/plaza.ts`(+ 동네 목록 `plazaRegions.ts`), 서버는 `server/src/plaza/`(라우트·사진)와 `server/src/db/plazaSchema.ts`, 앱은 `src/api/plaza.ts`·`src/app/plaza/`·`src/components/plaza/`. 함께 쓰는 파일(`app.ts`·`schema.ts`·`client.ts`)에는 한두 줄만 걸었다 — 같은 때 도는 다른 작업과 덜 부딪히게.
- **글 종류는 판별 유니온.** `detail`이 `{ kind: 'meetup' | 'race', startsAt, online } | { kind: 'used', price } | { kind: 'lesson', subject, online, price }`라서 "중고인데 날짜가 있는 글" 같은 모양이 타입에서 막힌다. DB에는 `detail_json`과, 지난 모임을 거르려고 `starts_at`을 따로 둔다.
- **글 상태는 두 축.** 쓴 사람의 닫기(`closed_at`, 마감·판매 완료)와 운영자 검수(`moderation`: visible·hidden·removed)는 서로 다른 사람이 바꾸므로 한 칸에 섞지 않는다. 화면 상태(`open`·`closed`·`reviewing`)는 서버가 둘에서 만든다.
- **차례에 인기는 없다.** `plazaTier`가 가까움(내 동네·같은 시·도·그 밖) × 취미가 맞는지로 칸을 정하고, 칸 안은 새 글 순이다. 조회수·반응·인원 수는 모으지도 않는다.
- **고른 까닭 한 줄은 진짜 값만.** "러닝 Lv8, 통기타 Lv3"의 숙련도 레벨은 아직 목업 값이라 쓰지 않고, 서버가 내 기록(예시 기록 빼고)에서 취미 낱말로 찾은 `recordHobbies`만 말한다("통기타, 러닝 기록에 맞춰 골랐어요"). 카드 한 줄도 차례를 정한 규칙과 같은 것만 말한다.
- **연락 방법은 따로 받는다.** 목록·글 응답에 연락 칸이 아예 없고 `POST /plaza/posts/:id/contact`로만 나간다. 그래서 "목록에서 실수로 연락처가 새는" 길이 없다. 본문의 전화·계좌·오픈채팅은 막고 연락 칸으로 보낸다 — 공개 본문에 연락처가 있으면 이 문을 둔 뜻이 없어서.
- **사진은 서버가 다시 지운다.** 앱이 다시 저장하면서 EXIF가 빠지지만, 앱을 거치지 않은 요청도 있으므로 서버가 바이트를 직접 훑어 메타데이터 세그먼트·청크를 버린다(의존성 없이 JPEG 세그먼트·PNG 청크 걷기, 픽셀은 그대로). 앱의 `expo-image`는 웹에서 인증 머리글을 못 보내므로 사진은 추측할 수 없는 id + "보이는 글에 붙은 것만"으로 지킨다.
- **신고 3건 숨김 → 운영자.** 서로 다른 사람 3명의 풀리지 않은 신고. 되살리면 그때까지의 신고를 풀어 같은 신고로 다시 숨겨지지 않게 하고, 신고한 사람에게는 계속 안 보인다. 검토 중인 글은 고칠 수 없다(운영자가 신고된 그대로 보도록). 운영자 화면은 아직 없고 `ADMIN_TOKEN` + `npm run plaza:admin`.
- **보상은 기록에서만.** 글 올리기·연락하기·광고는 경험치·능력치·전리품을 바꾸지 않는다. 테스트가 프로필 숫자가 그대로인지 본다.
- **광고는 서버 칸.** 목업 광고(바람결 스포츠 겨울 러닝 장갑)를 `plaza_ads`로 옮겼다(마이그레이션 `0007_plaza_posts`가 넣는다). 기간 안의 켜진 광고 중 내 취미와 맞는 것을 먼저.
- **튜토리얼 "광장 둘러보기"는 글이 없어도 마칠 수 있게.** 목업일 때는 카드가 늘 있었지만 이제 빈 광장일 수 있다. 글 하나 열기에 더해 글 올리기·(빈 광장의) 취미 더하기도 마친 것으로 친다.

### 실제 화면에서 찾아 고친 것

- 모임 카드 전체가 단추인데 안에 "같이 하기" 단추가 또 있어 웹에서 `<button>` 안 `<button>` 경고 → "자세히 보기 ›" 표시로.
- 광장 제목 줄 뒤 장면 띠(140pt)가 제목 줄보다 길어 목록 첫 줄("기록에 맞춰 골랐어요")을 덮었다 → 처음 자리를 띠 아래로 띄운다(스크롤하면 띠 밑으로 들어간다).
- 주소 감지가 "화상으로 30분"을 주소("○○로 + 숫자")로 봤다 → 숫자 뒤에 시간·거리·횟수 단위가 오면 주소로 보지 않는다(기록에도 똑같이 적용, 테스트 추가).
- 검토 중(신고로 숨겨진) 글을 쓴 사람이 고칠 수 있었다 → 409 `reviewing`, 화면에서도 고치기를 감춘다.
- 광장 개인정보 알림이 기록 화면 말투("모험의 무대는 비밀로 해도 좋아요")였다 → 광장 말로(`PLAZA_PRIVACY_MESSAGE`: "광장에는 시·구까지만 적고, 정확한 장소는 연락해서 정해요").
- iOS에서 4032px HEIC를 고르면 줄이는 데 몇 초 걸려 사진이 안 붙은 것처럼 보였다 → 고른 장 수만큼 "사진을 준비하는 중" 자리를 먼저 그리고, 끝날 때까지 올리기를 잠근다.

### 검증 결과

| 확인 | 결과 |
|------|------|
| `cd server && npm test` | ✅ 537 통과 / 6 건너뜀(라이브). 새 테스트 27개: `plaza.test.ts` 26(공용 규칙 6 — 지역·연락처·금지 품목·알림·취미 찾기·차례, 사진 메타데이터 3 — JPEG EXIF·PNG 글 덩어리·깨진 파일, API 17 — 쓰기·연락·보상 그대로·지역·성인 확인·막기·고치기·닫기·신고 3건·차단·운영자·토큰 없음·하루 글 수·찾기·광고·사진 3), `privacy.test.ts` 1(시간·거리 단위 앞 "~로 + 숫자"는 주소가 아니다) |
| `cd server && npm run typecheck` / 루트 `npx tsc --noEmit` / `npm run lint` | ✅ 오류 0 |
| `cd server && npm run smoke` | ✅ 27/27 (광장 글 쓰기·목록에 연락 방법 없음·연락하기·보상 그대로 4개 추가) |
| 웹 390×844 (Playwright, mock·키워드 엔진, 과금 없음) | ✅ 세 테마 × 낮·밤, 차례마다 27장: 동네 고르기 → 글쓰기(본문 전화번호 막기, GPS 사진) → 다른 계정이 찾기("통기타, 러닝 기록에 맞춰 골랐어요") → 연락하기(안전 안내 → 연락 방법) → 신고 3건 숨김(쓴 사람에게는 검토 중) → `plaza:admin restore` → 과외(성인 확인·미성년 안내) → 차단(서로 안 보임) |
| 사진 메타데이터 | ✅ GPS·기기 이름을 넣은 원본(`exif:GPSLatitude` 등 6줄) → 서버에 저장된 파일은 웹 6차례·iOS 2장 모두 EXIF·GPS 0줄 |
| iOS 시뮬레이터 (Expo Go) | ✅ 처음 동네 고르기 → 글쓰기(사진 2장, "위치가 포함됨") → 올린 글이 광장 맨 위 → 과외 글 연락하기(안전 안내 → 연락 방법) → 다크 모드 바탕 |
| 하루 글 수 | ✅ 새 계정 네 번째 글에 "오늘은 광장에 올릴 수 있는 글을 다 썼어요. 내일 다시 올려 주세요." |

## 숙련도를 진짜 기록으로 쌓기 (2026-12-08)

목업이던 숙련도(`src/data/fMock.ts`의 `SKILLS` — 러닝 8, 통기타 3…)를 지우고, 기록에서 자라는 취미별 레벨로 바꿨다. 규칙은 `docs/GAME_SYSTEM.md` 21절, API는 `docs/API_SPEC.md`의 `GET /me`(`profile.skills`)·`POST /adventures/generate`(`adventure.skillGains`)·`GET /me/quests`(`basisSkill`).

### 설계 결정

- **숙련도는 표가 없다 — 기록에 남기고 센다.** 기록 한 건의 숙련 경험치(`SkillGain[]`)를 기록을 만들 때 정해 `adventures.skill_gains_json`(마이그레이션 `0008_skills`)에 두고, 사용자의 숙련도는 저장한 기록의 값을 더한다(`packages/shared/src/skills.ts`의 `skillBook`). 서버(프로필·광장·퀘스트)와 앱(캐릭터·계획·광장·오프라인)이 같은 기록에서 같은 함수로 세므로 따로 맞출 값이 없고, 더하기만 해서 레벨이 깎일 길이 없다. "같은 날 둘째는 절반"은 기록을 만들 때의 저장된 기록으로 정해 두어서, 나중에 다시 세도 결과가 흔들리지 않는다.
- **사전과 규칙, LLM 없음.** 광장의 취미 22개를 `packages/shared/src/hobbies.ts`로 옮기고 코딩을 더해 23개. 헷갈리는 낱말은 막는 말과 짝지었다(뛰었다 + 버스·지각, km + 걷기·자전거, 걸었다 + 출근길). 낱말 앞뒤 몇 글자의 "못·안·내일·취소·하고 싶·하기로"는 하지 않은 일로 본다. 한 기록이 기르는 취미는 원문 차례로 둘까지.
- **OpenAI 취미 칸은 넣지 않았다.** 번역은 늦게 오는데(early) 숙련도는 첫 응답에 보여야 하고, 켜진 때와 꺼진 때(크레딧 끝) 같은 한 줄이 다른 숙련도가 되며, 프롬프트를 바꾸면 실제 호출로 다시 평가해야 해서다. 사전에 낱말을 더하는 쪽으로 키운다.
- **`profile.skills`로 싣는다.** `GET /me/skills`를 따로 두지 않았다 — 숙련도를 쓰는 화면(캐릭터·계획·광장·퀘스트)이 모두 이미 프로필을 받는다. 광장 `recordHobbies`도 숙련도 차례가 되었다(예전: 원문 낱말을 기록 수로 셈).
- **넓히기 퀘스트는 숙련도 먼저.** 30일 안에 2일 이상 자란 숙련도 중 퀘스트 신호가 있는 취미(러닝 → `move`…)가 기록 신호보다 앞선다. 퀘스트에 `basis_skill`을 남기고 까닭 한 줄은 그릴 때의 레벨로("걷기·등산 Lv 2에서 이어지는 길이에요").
- **옛 기록은 서버가 시작할 때 채운다.** 사용자마다 만든 차례로, 그 기록을 만든 때 저장돼 있던 기록 위에 쌓는다 — 지금 만드는 기록과 같은 규칙. 빈 칸만 채우므로 여러 번 돌아도 같다. `npm run skills:backfill`·`npm run db:migrate`도 같은 함수.
- **계획 활동 고르기는 한 짝인 활동만.** 러닝·걷기·스트레칭(요가·필라테스)·통기타·요리만 숙련도와 1:1이라 "Lv"를 붙인다. 공부·모임처럼 여러 취미에 걸친 활동은 붙이지 않는다.

### 실제 화면에서 찾아 고친 것

- "처음으로 된장찌개 끓여 봤다"가 요리로 잡히지 않았다 → 음식 이름 + 끓였·만들·볶았·말았을 요리로(라면·국밥 같은 끼니는 빼고, 테스트 추가).
- 하루강호 숙련도 표의 "오늘 레벨 업"이 보이지 않았다 — `accentInk`(강조색 위 글자색)를 카드 위에 써서, 노말에서만 우연히 읽혔다 → 강조색 바탕 알약으로.

### 검증 결과

| 확인 | 결과 |
|------|------|
| `cd server && npm test` | ✅ 555 통과 / 6 건너뜀(라이브). 새 `skills.test.ts` 18개 — 같은 뜻 낱말, 일상(출근·야근·잠·식사·청소·라면), 다른 뜻·하지 않은 일, 둘까지·계획 꼬리표·예시 기록, 경험치 규칙, 같은 날 줄이기 [30, 15, 6, 6], 곡선, 결과 줄, 숙련도 묶음, API(새 계정 빈 값, 결과 + 레벨 업, early, 같은 날·일상, 원문 없음, 광장 차례), 넓히기(순수·API), 채우기 멱등 |
| `cd server && npm run typecheck` / 루트 `npx tsc --noEmit` / `npm run lint` | ✅ 오류 0 |
| `cd server && npm run smoke` | ✅ 29/29 (숙련도 2개 추가: 기록 → `skillGains`, `profile.skills`·일상 없음·원문 없음) |
| 대비 검사 `server/tests/surfaces.test.ts` | ✅ 새 글자는 기존 짝(ink2/card, muted/card, accentInk/accent, ink/track) — 쓰는 곳을 `CONTRAST_RULES`에 적었다 |
| 채우기 | ✅ 확인용 DB(기록 160, 사용자 17)의 `skill_gains_json`을 비우고 `skills:backfill` → 155개가 만들 때 값과 같고, 다른 5개는 사전을 넓히기 전에 만든 요리 기록. 두 번째 실행은 0개 |
| 웹 390×844 (Playwright, mock·키워드 엔진, 과금 없음) | ✅ 세 테마: 새 계정 빈 숙련도 → 러닝 +40 새 취미 → 같은 날 +23 레벨 업 → 통기타 새 취미 → 출근·회의는 숙련도 없음 → 캐릭터 표(요리 쉬는 중) → 계획 "러닝 Lv 2" → 광장 "걷기·등산 Lv 2, 러닝 Lv 2, 통기타 Lv 1에 맞춰 골랐어요" → 넓히기 "걷기·등산 Lv 2에서 이어지는 길이에요" → 밤 바탕 표. 콘솔 오류 0 |
| 오프라인 | ✅ 서버 요청을 막고 "퇴근하고 수영 1시간 했다" → 앱이 만든 결과에 "수영 숙련도 Lv 1 · 새 취미 +40" |
| iOS 시뮬레이터 (전용 기기, Expo Go) | ✅ 한 계정으로 노말(빈 표 → +40 → 레벨 업 → 표 → 계획 → 광장 → 넓히기), 상태창(통기타 스킬 +45, 표, 광장), 하루강호(일상 기록 숙련도 없음, 수련 표, 넓히기, 광장). 기기는 지웠다 |

사진은 git 밖 디자인 허브 폴더(`_hub/skills/`)에 두었다.

## 토큰이 끝나도 같은 계정 (2026-12-09)

익명 토큰은 30일에 끝나는데 새로 받는 길이 없었고(`issueToken`은 `/auth/anonymous`에서만), 앱은 401을 받으면 토큰을 지우고 새 익명 계정을 만들었다. 그래서 설치 30일 뒤 모든 사용자가 기록·가방·레벨을 조용히 잃었다. 웹에서 서버 시계를 31일 당겨 그대로 재현했다(`GET /me 401 → POST /auth/anonymous`, 빈 일지·Lv 1).

### 설계 결정

- **갱신은 끝난 토큰도 받는다.** 익명 계정은 토큰이 곧 열쇠라서, 서명 + 세션 줄의 토큰 해시가 맞고 그 세션의 마지막 토큰이면 기한 없이 같은 계정의 새 토큰을 준다(`POST /auth/refresh`, `server/src/auth.ts`). 한 달 넘게 앱을 열지 않은 사람도 기록이 남는다.
- **갱신하면 옛 세션은 자리를 넘긴다.** `sessions`에 `used_at`·`rotated_at`·`replaced_by`·`revoked_at`(마이그레이션 `0009_token_refresh`). 넘긴 토큰은 1분만 API에 받고(겹쳐 날아간 요청), 다시 갱신하지 못한다 — 새어 나간 옛 토큰으로 계정을 가져가지 못하게. 요청마다 세션 줄을 본다(예전에는 서명만 봤다).
- **응답을 잃어도 잠기지 않는다.** 갱신 응답이 앱에 닿지 못했거나 적기 전에 앱이 꺼지면 앱에는 옛 토큰만 남는다. 다음 토큰이 한 번도 쓰이지 않았으면 같은 옛 토큰으로 다시 받고, 받지 못한 토큰은 거둔다. 이미 쓰였으면 401 `token_replaced`.
- **새 계정은 둘일 때만.** 앱(`src/api/session.ts`)은 토큰이 하루 넘게 묵었으면 열 때 미리 갱신하고, 401이면 갱신한 뒤 한 번 더 보낸다. 새 익명 계정은 토큰이 없을 때(처음 설치)와 서버가 갱신을 401로 거절할 때만 만든다. 닿지 않거나 5xx·429면 토큰을 그대로 두고 오프라인으로. 웹 탭 둘이 토큰을 나눠 쓰므로 갱신 전·거절 뒤에 저장소를 다시 읽는다.
- **토큰은 키체인에.** `expo-secure-store`(`src/api/tokenStore.ts`, 잠금을 한 번 푼 뒤 읽힘). 예전 AsyncStorage 값은 처음 읽을 때 옮기고 옮긴 뒤에만 지운다. 키체인을 읽지 못하면 던진다 — 없다고 보고 새 계정을 만들지 않게. 웹은 localStorage 그대로. Face ID는 쓰지 않아 권한 문구를 넣지 않았다(`faceIDPermission: false`). 개발 빌드는 네이티브 모듈이 늘어 다시 빌드해야 한다(Expo Go에는 들어 있다).
- **소셜 로그인 연결은 넣지 않았다.** 기기를 잃었을 때의 복구는 계정 연결(따로 정한다)이 맡는다.

### 검증 결과

| 확인 | 결과 |
|------|------|
| `server/tests/tokenRefresh.test.ts` (시계만 당김, mock) | ✅ 11개 — 갱신 후 옛 토큰 1분 뒤 401, 31일 뒤 끝난 토큰으로 같은 계정·기록·경험치, 응답 유실 뒤 다시 받기, 다음 토큰을 쓴 뒤 옛 토큰 거절, 겹친 갱신은 하나만 삶, 위조 토큰. 앱 세션: 설치 → 기록 → 31일 뒤 다시 열기에서 `/auth/anonymous` 없음, 하루 묵으면 미리 갱신, 켜 둔 채 끝나도 401 → 갱신 → 다시 보냄, 닿지 않으면 토큰 그대로, 다른 서버면 그때만 새 계정. 갱신을 끄면 앱 쪽 5개가 실패한다 |
| 웹 390×844 (서버 시계 +31일) | ✅ 고치기 전: `GET /me 401 → POST /auth/anonymous`, 빈 일지. 고친 뒤: `GET /me 401 → POST /auth/refresh 200 → GET /me 200`, 같은 계정·일지 |
| iOS 시뮬레이터 (Expo Go) | ✅ 예전 앱이 AsyncStorage에 둔 토큰이 키체인으로 옮겨지고 AsyncStorage에서 사라짐, 같은 계정. 서버 시계 +31일 뒤 다시 켜도 같은 계정·일지(세션 하나가 자리를 넘기고 사용자 수 그대로) |

## 오프라인에서 쓴 기록 지키기 (2026-12-09)

서버에 닿지 못할 때 쓴 기록은 메모리에만 있었다. 그래서 앱을 다시 켜면 사라졌고, 서버가 돌아와도 보내지 않았다(그 세션은 다시 켤 때까지 오프라인). 저장·공유 재시도도 메모리에만 있었다. 서버가 만든 기록을 결과 화면에서 고르지 않고 앱이 꺼진 경우는 #30(`unsavedResults`)이 맡는다. 여기서는 이 기기에서 만든 기록을 맡는다.

### 설계 결정

- **결과가 나오는 순간 기기에 쌓는다.** `src/state/recordQueue.ts`(`haru.record.outbox`): 원문·감정 태그·날짜·이 기기에서 만든 결과를 "나만 보기"로 쌓는다. 공유를 고르면 공유로 올린다(내리지는 않는다). 결과 화면에서 고르지 않고 앱이 꺼져도 남는다 — 고르지 않고 떠나면 나만 보기, 결과 화면 규칙과 같다.
- **계정 꼬리표.** 계획·튜토리얼 대기열과 같게 그때의 계정을 적고 그 계정으로만 보낸다. 계정이 생기기 전(처음부터 서버에 닿지 못함)에 쓴 것은 처음 닿는 계정이 받는다.
- **같은 id로 보낸다.** 앱이 기록 id(uuid)를 정하고, 서버는 `POST /adventures/generate`의 `id`로 그 기록을 만든다. 같은 id로 다시 보내면 이미 만든 결과를 200으로 준다 — 응답을 잃고 다시 보내도 기록·보상이 하나. 다른 계정이 쓴 id는 409. 그다음 고른 대로 저장·공유한다(저장·공유는 원래 한 번만 보상한다). 이야기·보상은 서버가 다시 정한다(오프라인 결과는 키워드 엔진 자리값).
- **다시 닿기.** 오프라인인 동안 1분마다·앱으로 돌아올 때 `GET /health`(3초)를 보고, 닿으면 앱을 열 때와 같은 길(`connect`: 세션 → 저장 전 기록 → 목록)로 서버 데이터로 바꾼다. 오프라인 데모 기록은 걷어 낸다. 오프라인에서 기록을 쓸 때도 먼저 짧게 본다. 결과 화면이 떠 있는 동안은 고를 때까지 기다린다.
- **보내기는 화면을 바꾼 뒤에.** 번역이 붙으면 한 건에 몇 초씩 걸려서, 앱을 열거나 다시 닿으면 서버 데이터를 먼저 보여 주고 그다음 대기열을 보낸다. 다 보내면 프로필·일지·광장을 다시 받은 뒤에 대기열에서 뺀다(그사이 일지에서 잠깐 사라지지 않게). 온라인인데 보내다 끊겨 남은 것은 앱으로 돌아올 때 다시 보낸다.
- **보내기 전에도 보인다.** 일지·모습·숙련도는 서버(또는 데모) 목록에 이 계정의 대기열을 얹어 보여 준다. 서버가 같은 기록으로 만든 결과가 오면 얹지 않는다.
- **공유는 미리 놓지 않는다.** 오프라인에서 공유하면 광장에 아직 아무것도 올라가지 않았으므로 미리 놓지 않고 "연결되면 광장에 판타지 요약만 올릴게요"라고 말한다.
- **닿지 않을 때의 말.** 서버에 닿지 못하면 fetch가 브라우저·기기의 원문 오류(웹 "Failed to fetch", iOS "Network request failed")를 던져서, 광장 글쓰기·연락하기가 그 영어 원문을 그대로 보였다. 보내기(`src/api/http.ts`)가 이것을 `NetworkError`("서버에 닿지 않아요…", 시간 초과면 "서버가 답하지 않아요…")로 바꾸고, 화면은 `userMessage(오류, 그 화면의 말)`로 서버의 4xx 안내와 이 말만 보인다(5xx·앱 안의 오류는 그 화면의 말). `NetworkError`는 `ApiError`가 아니라서 쌓아 둔 일을 지우는 판단(4xx)에 걸리지 않는다. 시험 `server/tests/networkError.test.ts`.

### 검증 결과

| 확인 | 결과 |
|------|------|
| `server/tests/recordQueue.test.ts` | ✅ 9개 — 같은 기록 하나로·공유로 올리기, 계정 나누기, 일지·모습에 얹기, 틀린 값 버리기, uuid 모양. API: 같은 id로 다시 보내면 200·같은 결과·보상 한 번·기록 하나, 다른 계정 id는 409(원문 없음), uuid 아님 400 |
| 웹 390×844 (mock) | ✅ 서버를 끈 채 셋(저장·공유·결과 화면에서 끔) → 다시 켜도 일지에 셋 → 서버를 켜고 60초 뒤 "연결되어 못 보낸 기록 3개를 일지에 보냈어요" → 서버 기록 셋, 공유한 것은 광장 카드 하나 |
| 웹 — 앱을 닫았다 열기 | ✅ 서버를 끈 채 기록·저장 → 앱 닫기 → 서버 켜기 → 앱 열기 2초 뒤 "연결되어 못 보낸 기록 1개를…", 서버에 있음 |
| iOS 시뮬레이터 (Expo Go) | ✅ 서버를 끈 채 기록 → 결과 화면에서 앱 종료 → 다시 켜면 일지·모습에 있음 → 서버를 켜고 1분 안에 서버에 저장됨 |

### 남은 것

- ~~보낸 기록의 시각은 서버가 받은 때다~~ — 2026-12-09에 고쳤다. 대기열이 쓴 때(`writtenAt`)를 함께 보내고, 서버는 지난 7일 안이고 미래가 아니면 그 시각을 기록 시각으로 쓴다(`server/src/game/recordTime.ts`, 시험 `recordQueue.test.ts`).


## 셀카로 그린 내 캐릭터 (2026-12-11)

첫 하루 맨 앞에서 셀카를 찍으면 그 사람을 닮은 윤슬 그림체 캐릭터를 그려 윤슬 자리에 넣는다. 규칙은 `docs/GAME_SYSTEM.md` 25절, 사진 경계는 `docs/PRIVACY_AND_SAFETY.md` 9절.

### 잰 것 (운영 OpenAI 키, 가상 인물 셀카 5장 — 셀카는 Codex 이미지 생성으로 만든 가상 인물)

| 방법 | 장당 | 시간 | 결과 |
| --- | --- | --- | --- |
| **한 장에 여섯 모습 (3×2), medium** | **$0.064** (입력 약 3,000 · 출력 약 1,400 토큰) | **27~29초** + 자르기 3초 | 다섯 명 모두 여섯 칸이 나왔고 얼굴·옷이 칸끼리 같다. 고른 방법 |
| 같은 것, low | $0.027 | 13초 | 바탕 얼룩이 많고 테두리가 물러 다시 찍어 보이는 품질이 아니다 |
| 기본 한 장 + 표정 변형 5장, medium | $0.074 × 6 = $0.44 | 29초 × 2(변형을 동시에 보내도) = 최소 56초 | 장마다 얼굴이 흔들린다 |

- 단가: 입력 글 $5, 입력 그림 $8, 출력 그림 $30 / 100만 토큰(`imageCostMicro`). 시간 초과는 $0.08로 넘치게 센다.
- 시험에 쓴 돈 약 $0.49.
- 시안: 디자인 허브 `_hub/tutorial/selfie/`(다섯 명 × 여섯 모습, low·변형 비교, 색 고르기).

### 설계 결정

- **견본을 함께 보낸다.** 글 안내만으로는 그림체·비율이 흔들려서 윤슬 여섯 모습을 칸에 맞춰 놓은 견본(`style-sheet.png`)을 두 번째 그림으로 보낸다. 털모자는 윤슬의 것이라 그리지 말라고 하고, 머리·안경·피부는 사진을 따른다.
- **자르기는 서버가 결정적으로.** 자홍 바탕 빼기(색상 275~335) → 테두리 분홍 걷기(두 번) → 갇힌 작은 분홍 조각 지우기 → 조각을 칸 가운데로 나누기 → 윤슬의 그 모습과 같은 키·바닥·발 가운데에 놓기 → 3px 격자로 다시 찍기(아홉 점의 가운데 값에 가장 가까운 실제 점) → 정수 최근접 확대로 @3x. 그래서 앱의 발 자리 보정·무대·장면을 그대로 쓴다. 칸이 비었거나 사람이 너무 작으면 실패(횟수는 세지 않는다).
- **PNG 쓰기는 필터 4 하나로.** 자동 필터는 5~8초, 필터 4는 같은 크기로 약 3배 빠르다. 단계 사이에 `setImmediate`로 양보해 다른 요청을 막지 않는다.
- **앱은 다 받은 뒤에 바꾼다.** 여섯 장 중 하나라도 못 받으면 윤슬 그대로 — 모습이 바뀔 때 빈칸이 비치지 않게.
- **사진은 메모리에서만.** 받은 바이트 → `stripImageMetadata` → 이미지 API → 버림. 디스크·DB·로그에 쓰지 않는다(시험이 디스크·DB에 사진 바이트가 없는지 본다).

### 확인

| 검사 | 결과 |
| --- | --- |
| `cd server && npm test` | 아래 PR 본문 |
| `server/tests/avatar.test.ts` (15) | 자르기 자리·격자·자홍 없음, 빈 칸 실패, 202 → 그림 열두 장·사진 안 남음·비용, 다시 찍기 새 열쇠·옛 그림 지움·세 번 상한, 시간 초과·망가진 그림은 실패(횟수 안 셈), 크레딧 끝 → 닫힘, 하루 몫·전체 상한, 색 고르기는 틀 자리만, 계정 지우기 |

## 내 캐릭터도 첫 레벨업 코트를 입는다 (2026-12-11)

셀카(또는 색 고르기) 캐릭터가 있으면 첫 레벨업 선물 겨울 코트를 입어도 코트가 보이지 않아 튜토리얼 보상이 비어 보였다. 같은 캐릭터가 코트를 입은 여섯 모습을 따로 두어 코트를 입으면 그것으로 그린다. 규칙은 `docs/GAME_SYSTEM.md` 25절.

### 잰 것 (운영 OpenAI 키, 앞서 그린 가상 인물 캐릭터 두 명)

| 방법 | 비용 | 시간 | 결과 |
| --- | --- | --- | --- |
| 픽셀 덧그림 (윤슬 코트 그림에서 바뀐 점만 내 캐릭터 위에) | $0 | 바로 | 선 모습은 작게 보면 그럴듯하지만 파란 소매가 비치고(활기·회복의 올린 팔) 떨어진 점이 남는다. 누운 모습은 윤슬 목도리·얼굴 점이 내 캐릭터 머리 위에 붙어 깨진다 |
| **코트 입힌 시트 다시 그리기 (내 캐릭터 시트 + 코트 차림 윤슬 시트, `gpt-image-2` medium)** | **$0.067** (입력 3,328 · 출력 1,372 토큰) | **25~27초** | 두 사람(긴 머리·안경, 짧은 머리) 모두 얼굴·머리·자세가 그대로고 코트만 입었다. 지금 자르기(`cutSheet`)가 그대로 맞는다. 고른 방법 |

- 시험에 쓴 돈 약 $0.13.
- 고르기 캐릭터는 과금 없이: 코트 차림 윤슬에도 칸 지도를 두고 머리색만 옮긴다. 코트도 갈색이라 올린 소매가 머리로 잡혀서, 머리는 노말 윤슬 머리 칸에서 12점 안만 둔다(`scripts/avatar/make_kit.py`).

### 설계 결정

- **언제 그리나.** 선물 화면은 셀카 1~3분 뒤에 오고 그리기는 30초라, 셀카 캐릭터가 완성되면 바로 이어 그린다(선물을 아직 열지 않았으면 곧 받으니). 열고 벗어 둔 계정은 입을 때. 선물 열기·코트 입기·`GET /me/avatar`도 없으면 시작하게 해 서버가 다시 켜졌거나 이전 계정도 따라온다.
- **한 번만, 안 되면 지금 모습.** 한 캐릭터(열쇠)에 한 번, 안 되면 그날은 다시 그리지 않는다(`coat_failed_at`). 크레딧·키로 닫혀 못 그린 것은 열리면 그린다. 그리는 동안 다시 찍으면 옛 것은 버리고 새 캐릭터 것을 그린다.
- **같은 하루 몫.** 코트 그리기도 셀카 몫($2)·전체 상한($5)·그 사람 비용에 더한다. 새 사람 한 명이 약 $0.13이라 하루 15명쯤에서 셀카가 닫히고 색 고르기로 간다.
- **앱은 다 받은 뒤에.** 코트 차림 여섯 장을 다 받아 둔 뒤에만 `hero.coatImages`로 끼우고, 그 전에는 코트를 입어도 지금 내 캐릭터(윤슬 코트 그림으로 돌아가지 않는다).

### 확인

| 검사 | 결과 |
| --- | --- |
| `server/tests/avatar.test.ts` (21) | 시트 다시 모으기 → 자르기 왕복, 셀카 뒤 코트 차림(보낸 두 시트·열두 장·비용), 벗어 두면 안 그리고 입으면 한 번, 실패하면 그날 안 그림·닫혔다 열리면 그림, 그리는 중 다시 찍기, 고르기 코트(머리 칸만), 하루 몫에 코트 포함, 지우기·계정 지우기에 코트 그림까지 |
| 로컬 웹 (가짜 그림 생성이 실제로 그린 코트 시트를 돌려줌) | 첫 하루 셀카 → 오늘 탭 주머니 → 선물에서 코트 줍기 → 내 캐릭터가 코트로 갈아입음. 벗으면 파란 옷 |

## 전리품 15칸·51종과 빈손 막기 (2026-12-25, POB-32)

한 일을 적었는데 떨어지는 것이 없는 기록이 60%였고(번역 묶음의 씨앗 1,141개로 셈), 열 종을 다 모으면 새로 볼 것이 없었다. 칸을 10 → 15로, 테마마다 그림을 10 → 51장으로 늘리고 한 일 기록마다 최소 하나가 떨어지게 했다. 규칙은 `docs/GAME_SYSTEM.md` 5절.

### 설계 결정

- **칸과 변형을 나눴다.** AI·번역 묶음·키워드 엔진은 칸(뜻)까지만 고르고, 변형·별은 저장 직전에 한곳(`rollLoot`)에서 굴린다. AI에게 51종을 보이면 프롬프트가 길어지고 별을 지어낼 수 있다.
- **칸 id를 첫 ★1 변형으로 그대로 썼다.** 가방·기록·광장 카드의 저장 키가 바뀌지 않아 옮길 것이 없다. 옛 전리품의 별은 모두 ★1로 보인다(전에는 칸마다 별이 적혀 있었다).
- **씨앗은 글이 아니라 사용자 + 날짜 + 칸 + 번호다.** 글을 고쳐 가며 별을 다시 굴리는 길이 없고, 늦게 오는 이야기(12절 early)로 다시 만들어도 같다. 번호를 "그날 그 칸의 개수"로 세면 두 기록 중 첫째를 지우고 다시 쓸 때 둘째 것을 한 번 더 받는다. 그래서 번호를 전리품과 함께 저장하고 비어 있는 가장 작은 번호를 쓴다. 하루 조각의 때도 서버가 받은 시각이 아니라 기록에 적힌 때라 바뀌지 않는다.
- **개운한 회복의 물약은 이레에 하나다.** 야근하고 자는 생활이면 며칠마다 ★3이 나와 드문 물건이 아니게 된다. "귀찮다" 한 줄로 지쳐 보였다가 풀린 것도 빼고, 돌아온 날의 등불은 쉬고 온 한 번에 하나다.
- **오프라인으로 켰으면 신호 없이 굴린다.** 앱을 켤 때부터 서버에 못 닿으면 지난 기록을 모른다. 데모 기록을 사용자의 기록으로 세지 않고, 처음·오랜만·회복 신호도 쓰지 않는다. 다시 닿으면 서버가 정한 것으로 바뀐다.
- **낱말표는 활동 표와 따로 둔다**(`lootWords.ts`). 활동 표에 낱말을 더하면 경험치·능력치·칭호가 함께 바뀐다. 픽스처(`engine-golden.json`)는 전리품만 다시 떴고 나머지 값은 그대로다.
- **"보고"는 일로 하는 보고만 회의로 센다.** "영화 보고", "장 보고 옴"이 회의의 룬 조각을 떨어뜨렸다(씨앗에서 "보고"로만 잡힌 26건 중 19건). 활동 표의 낱말을 고쳐서 이런 기록은 능력치·이야기도 회의로 치지 않는다.
- **희귀도 표시는 그림에서 만든다**(`server/scripts/loot-marks.ts`). 물건 가장자리를 따라 둘레를, 발밑 폭에 맞춰 고리를 그린다. 한 가지 금색으로는 낮 바탕에서 갈색 그림자로 보여 밝은 금빛에 어두운 테두리를 둘렀다.
- **줍기 자리는 좁은 화면에서 안으로 당긴다.** 셋과 별가루가 함께 떨어지면 폭 320에서 양끝이 24pt씩 잘렸다(`LootDrop.tsx` `slotsFor`).
- **파티 그림은 넣어만 두었다.** `assets/party/`(응원 셋 × 테마, 좋은 소식 넷, 초대 미리보기), 열쇠와 이름은 `packages/shared/src/party.ts`, 그림은 `src/theme/packs/party.ts`. 화면(POB-40)이 부르기 전에는 앱에 실리지 않는다.
- **그림은 Codex 이미지 생성(구독)으로** 시트를 뽑아 64칸 격자로 잘랐다. 자홍 바탕이 남은 칸은 칸 단위로 고쳤다. 세 테마가 같은 변형 id를 쓰지만 물건은 테마마다 다르다(`rest.mask`: 안대·헤드폰·안대).

### 되돌릴 때

옛 서버는 새 변형(`meal.soup` 등)과 새 칸을 모른다. 그 전리품이 든 기록과 가방은 이름을 찾지 못하고, 기록을 지울 때 가방 수도 어긋날 수 있다. 문제가 생기면 옛 커밋으로 돌리기보다 고쳐서 앞으로 올린다.

### 확인

| 검사 | 결과 |
| --- | --- |
| `server/tests/lootRoll.test.ts` | 씨앗 1,141개 × 세 테마에서 한 일 기록 빈손 0, 다시 굴려도 같은 변형, 별 비율, ★3 신호 다섯, 하루 한 번 |
| `server/tests/lootRollApi.test.ts` | 저장·가방·다시 쓰기, 옛 가방(`meal` 여러 개) 유지, 테마를 갈아입어도 같은 변형 |
| `server/tests/themePacks.test.ts`·`lootCatalog.test.ts` | 세 테마 × 51종 그림·이름·설명 빠짐 0, 256px 투명 PNG, 테마끼리 같은 이름 없음 |
| `server/tests/lootWords.test.ts` | 낱말표가 맞히는 문장과 맞히면 안 되는 문장, "보고"가 회의인 문장과 아닌 문장 |
| `server/tests/lootMarks.test.ts`·`bagGroups.test.ts` | 희귀도 표시 60장이 지금 그림에서 만든 것인지, 가방 묶음의 차례·폭, 파티 그림 규격 |
