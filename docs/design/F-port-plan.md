# 시안 F를 앱에 옮기기 — 계획과 공용 기반

2026-12-03. 오너이 시안 F(모던 + 캐릭터 중심, 캐릭터 화풍 고밀도 픽셀)로 확정했다. 이 문서는 옮기는 일을 화면별 레인으로 나눠 병렬로 진행하기 위한 계획이다. 1단계(공용 기반)는 이 브랜치(`noah-noba/f-port-base`)에 들어가 있다.

- 시안 원본: 브랜치 `noah-noba/design-mockups`의 `design/mockups/f-hero/`. 한 장 요약 `design/mockups/shots/f-overview.png`, 화면별 `shots/f-<화면>.png`(780×1688 = 390×844 @2x), 흐름 영상 `f-hero/rec/f-flow.mp4`.
- 서버의 능력치 판정(LLM/Jev)은 이 일에서 건드리지 않는다. 다른 작업으로 진행 중이다.

## 1. 지금 앱과 F 화면 짝짓기

| F 화면 | 시안 파일 | 지금 앱 | 처리 | 레인 |
| --- | --- | --- | --- | --- |
| 오늘 | `today.html` | `src/app/(tabs)/index.tsx` (코지 인사 카드, 입력, 무드 칩, 첨부, 미리보기, 생성 버튼) | **다시 짠다.** 윤슬 무대 + 큰 한 줄 + 모습 태그와 이유 + 접은 능력치 + 아래 한 줄 입력과 마이크. 무드 칩·첨부·AI 미리보기는 F에 없다 | A |
| 기록 결과 | `result.html` | `src/app/adventure/[id].tsx` (히어로 카드, 서사, 스탯 변화, 드랍, 칭호, 저장/공유) | **다시 짠다.** 보낸 한 줄이 윤슬에게 떨어지고 모습이 바뀌는 연출, 얻은 것 칩, 숙련도 줄, 판단 근거, "나만 보기로 저장"·"공유 카드 만들기". 탭 없는 쌓인 화면 그대로 | A |
| 캐릭터 | `character.html` | `src/app/(tabs)/character.tsx` (프로필 카드, 능력치 막대, 해금, 가방 미리보기, 월드맵) | **다시 짠다.** 이름·Lv·칭호 칩, 윤슬 무대(360), "이렇게 된 이유"(타일 + 기록 두 줄), 레벨 카드, 능력치 7 + 피로도, 숙련도 표. **가방 들어가는 길은 남긴다** | B |
| 일지 | `journal.html` | `src/app/(tabs)/journal.tsx` (주간 칸 + 모험 카드 목록) | **다시 짠다.** 주 단위로 한 줄 기록, 그날의 윤슬 타일, 얻은 경험치, 나만 보기/광장에 올림. 오늘 줄을 누르면 기록 결과 | B |
| 계획 (오늘) | `planner.html` | 없음 → `src/app/(tabs)/plan.tsx` 빈 자리 | **새로 만든다.** 위쪽 윤슬(160), 끝난 계획 묻기(그대로/바꿔서/못 했어), 계획과 실제 시간표, 돌아보기 | C |
| 계획 (이번 주) | `planner-week.html` | 없음 | **새로 만든다.** 같은 탭의 "오늘 / 이번 주" 세그먼트. 저녁 칸 채우기, 활동 고르기, 주말 모습 미리보기 | C |
| 광장 | `connect.html` | 없음 → `src/app/(tabs)/plaza.tsx` 빈 자리 | **새로 만든다.** 제목 줄 작은 윤슬 + 말풍선, 분류 칩, 모임·대회·중고·과외 카드, 불러오는 중/빈/오류 상태 | D |
| (옛) 피드 | — | `src/app/(tabs)/feed.tsx` | **숨김.** 탭에서 뺐고 경로만 남겼다(`href: null`). 결과 화면의 공유가 아직 여기로 간다. 광장 방향이 정해지면 지운다 | 정리 |
| 가방 | — (F에 없음) | `src/app/bag.tsx` (탭에서 쌓인 화면으로 옮김) | **둔다.** 자리는 오너 결정 대기. 캐릭터 화면 오른쪽 위 가방 버튼과 "가방" 섹션에서 들어간다. 모양은 옛 코지 테마 그대로 | — |
| 여섯 모습 표 | `states.html` | `src/app/dev/hero.tsx` (개발용, 탭에 없음) | 개발 확인용. `/dev/hero?mood=tired` | 기반 |

내비게이션 (기반에 들어감): 하단 5탭 **오늘 · 계획 · 광장 · 캐릭터 · 일지** (`src/app/(tabs)/_layout.tsx`, `src/components/common/BottomNav.tsx`). 쌓인 화면: `adventure/[id]`(기록 결과), `bag`, `dev/hero`.

## 2. 공용 기반 (이 브랜치에 들어간 것)

레인은 아래 파일을 **읽기만** 한다. 고쳐야 하면 고치지 말고 보고서에 적는다(통합 때 한 번에 고친다).

| 무엇 | 파일 | 쓰는 법 |
| --- | --- | --- |
| 테마 토큰 | `src/theme/f.ts`, `src/theme/fColor.ts` | `fColors`(paper, card, ink, ink2, muted, rule, track, accent, accentInk …), `statColors[StatKey]`, `moodTheme[mood]`(haloA/haloB/dot/tile), `fSpace`('3xs' 2 … '2xl' 64), `fRadius`(card 18, pill, bubble 14, tile 16, chip 8), `fType`(screenTitle 28, name 26, moodLine 22, heading 19, subheading 17, section 16, body 16, bodySm 15, label 14, caption 13, micro 12, figure, pixel), `fMotion`, `mix(a, pct, b)` = CSS `color-mix(in oklab, …)`. 시안 oklch 값을 그대로 적고 hex로 바꾼다 |
| 글꼴 | `src/theme/fFonts.ts`, `assets/fonts/` | 루트에서 로드. IBM Plex Sans KR 400/700(화면 글자), `ArchivoF-Bold`(Archivo 폭 112%·굵기 700 정적본, 숫자), `Galmuri11-Bold`(윤슬의 말·모습 태그·z만). 굵은 글자는 `fontWeight` 대신 `fFonts.bold` |
| 윤슬 | `src/components/hero/` | `<Hero mood variant="stage" size={320} stageHeight={412} />` 오늘 / `stageHeight={360}` 캐릭터 / `stageHeight={340} change={{ from, at: 1500 }} onChanged` 기록 결과 / `size={160} stageHeight={184}` 계획 위쪽 / `variant="mini" size={80}` 광장 제목 줄 / `variant="tile" size={64}` 이유·일지. `MoodTag`(네모 점 + 픽셀 이름), `PixelBubble`(`tail`이면 오른쪽 꼬리), `PixelSprite` |
| 공용 부품 | `src/components/f/index.tsx` | `FCard`, `FButton tone="ink"/"line"`, `GainChip`(`xp`면 연두, `stat`이면 점), `FChip`, `LevelRing`, `LevelPill` |
| 빈 자리 화면 | `src/components/f/FPlaceholder.tsx` | 계획·광장 탭이 지금 쓰는 것. 레인이 화면을 채우면 안 쓴다 |
| 모습 규칙 | `packages/shared/src/heroMood.ts` (앱은 `@/services/heroMood`) | `computeHeroMood`, `computeHeroMoodChange`, `classifyRecord`, `HERO_MOOD_COPY`(name, line, wayBack, alt, hi, motion), `HERO_MOOD_RULES`. 테스트 `server/tests/heroMood.test.ts` |
| 앱 상태 | `src/state/AppState.tsx` | `heroRecords`(모습 계산용 최근 기록), `heroMood`(지금 모습 + rule + evidence + facts), `lastMoodChange`({adventureId, from, to}). online은 `GET /entries`(`api.listEntries`), offline은 데모 기록(야근 두 번 → 지쳐 있음) |
| 공용 목업 | `src/data/fMock.ts` | 숙련도 `SKILLS`(러닝 8, 통기타 3, 요리 4, 영어 회화 2). 서버에 없는 것 — 2026-12-08 숙련도가 진짜 기록에서 쌓이면서(`docs/GAME_SYSTEM.md` 21절) 이 파일은 지웠다 |
| 윤슬 그림 | `assets/themes/<테마>/hero/<모습>@2x.png`(원본 640), `@3x.png`(최근접 확대 960) | 320pt 상자에서 2배 화면은 1:1, 3배 화면은 960으로 1:1. 직접 쓰지 말고 `Hero`를 쓴다 |

윤슬 움직임 규칙 (시안 style.css 픽셀 모드를 그대로 옮김, `src/components/hero/motion.ts`):
- 그림은 늘이거나 돌리지 않고 2px 단위로 한 칸씩 옮긴다(steps(1, end)). 값은 `--u`를 곱해 2px로 반올림.
- 상자는 160 이상이면 160 단위로 내린다(`snapHeroBox`). 160 아래는 640을 나누어떨어지는 80·64·40.
- 모습별: 활기 통통 뛰기(900ms) + 바닥 그림자 줄었다 늘기 / 푹 쉬는 중 누워 숨쉬기(3.6s) + z 셋 / 찌뿌둥 지팡이 걸음(10s 22계단 좌우 + 반쯤에서 돌아섬, 몸 760ms) / 든든하고 느긋 꾸벅(3.4s) + z 하나 / 지쳐 있음 처진 숨(4.6s) + 땀방울 + 구름 / 개운한 회복 기지개(2.8s) + 반짝이 넷.
- 누르면 폴짝(720ms) + 픽셀 말풍선 인사 1.8초 + 화면 읽기 프로그램에 인사 읽어 주기.
- 모습 바뀜: 옛/새 모습이 통째로 깜박이고(480ms, 바뀌는 순간 330ms 전 시작) 바뀌는 순간 반짝이 여덟 개가 튀고 260ms 뒤 폴짝. `mood` prop이 바뀌어도 같은 연출(계획 칸 미리보기). 시스템 "동작 줄이기"가 켜져 있으면 움직이지 않고 바로 새 모습.

## 3. 캐릭터 모습 규칙 (앱 데이터로 계산)

원본: `e-pixel/states.html` "상태 규칙 초안", `f-hero/states.html`. 코드: `packages/shared/src/heroMood.ts`.

**원칙.** 모습은 그림과 제안 한 줄만 바꾼다. `computeHeroMood`는 순수 함수이고 경험치·능력치·재화·연속 기록을 읽지도 바꾸지도 않는다(테스트로 확인). 지치거나 쉰 모습에도 "돌아오는 길"이 한 줄씩 있다(`HERO_MOOD_COPY[mood].wayBack`). 보상 철학은 `docs/GAME_SYSTEM.md` 1장 그대로.

**입력.**
- `records: HeroRecord[]` — `{ id, date(yyyy-mm-dd), createdAt?, rawText?, tags?, signals? }`. 앱은 `GET /entries`(소유자 본인 것만, rawText 포함)를 그대로 넣는다. 새 기록을 만들면 `AppState`가 바로 더한다.
- `today` — 로컬 날짜.
- `fatigue` — `profile.stats`의 `fatigue` 값(0~100).
- 설정: `useMeal`, `useWork`(식사·업무 기록을 모습에 반영할지, 기본 켜짐).

**기록 나누기 (지금 키워드, 나중에 Jev).** `classifyRecord`가 기록 하나를 `{ kinds: ('exercise'|'meal'|'work'|'rest')[], hearty }`로 나눈다. 보상 엔진의 활동 감지(`extractActivities`: workout→운동, meal→식사, work·meeting→업무, rest→휴식)를 먼저 쓰고, 모습에만 필요한 말(걷기·산책·n분 걸었·뛰었·km·스트레칭 / 근무·잔업 …)을 따로 더한다. 보상 계산 키워드는 건드리지 않았다. 휴식만은 따로 더하지 않는다 — 잠·쉼(잤·푹 자·일찍 자·잠들었·꿀잠·숙면·쉬고·쉬는 날·집콕 …)은 보상도 받아야 해서 엔진 rest 키워드에 넣었고, "못 잤다·쉬고 싶다·늦게 잤다" 같은 반대 뜻은 엔진의 `negations`가 걸러 낸다(2026-12-04). `hearty`는 "배부르게·야식·과식·잔뜩 먹" 같은 말을 직접 쓴 경우만. 출퇴근은 업무로 보지 않는다.
**Jev로 바꿀 자리:** 서버나 Jev가 나눈 결과를 `HeroRecord.signals`에 채워 보내면 키워드를 건너뛴다. 또는 `options.classify`에 Jev 분류기를 넣는다. 규칙과 화면은 그대로 둔다.

**규칙 (겹치면 위에서부터).** 숫자는 `HERO_MOOD_RULES`에만 있다.

| 순서 | 모습 | 언제 (`rule`) | 돌아오는 길 |
| --- | --- | --- | --- |
| 1 | 푹 쉬는 중 | 기록이 아직 없음(`no-records`), 또는 마지막 기록 뒤 3일 넘게 지남(`away`) | 한 줄만 남기면 바로 일어나요 |
| 2 | 개운한 회복 | 오늘 운동 기록이 있고, 그 운동을 빼고 계산한 모습이 지쳐 있음·찌뿌둥·든든하고 느긋(`recover`, `previous`에 전 모습) | 오늘 밤 자고 나면 활기로 돌아와요 (그날 하루만) |
| 3 | 지쳐 있음 | 최근 3일(오늘 포함) 기록 중 업무가 절반 넘음(`overwork`), 또는 피로도 70 이상(`high-fatigue`) | 일찍 자는 것도 회복이에요 |
| 4 | 든든하고 느긋 | 최근 2일 모두 든든하게 먹었다고 직접 씀(`hearty`) | 산책 20분이면 가뿐해져요 |
| 5 | 찌뿌둥 | 최근 7일 중 4일 이상 기록했는데 최근 5일 운동 없음(`no-exercise`) | 10분 걷기면 풀려요 |
| 6 | 활기 | 최근 7일 중 4일 이상 기록 + 운동 2번 이상 + 피로도 60 미만(`steady-active`) | 지금처럼 지내면 그대로예요 |
| 7 | 활기 | 위에 아무것도 안 걸림(`default`) | 지금처럼 지내면 그대로예요 |

**화면이 쓰는 법.**
- 오늘: `heroMood.mood`, 이유 한 줄은 `heroMood.evidence`(근거 기록, 최근순)로 만든다(예: steady-active → "어제 걸은 20분 덕분이에요"). 근거가 없으면 `wayBack`.
- 기록 결과: `lastMoodChange.adventureId === adventure.id`이면 `<Hero mood={to} change={{ from }} />`. 다르거나 없으면 바뀜 연출 없이 지금 모습.
- 캐릭터 "이렇게 된 이유": `rule === 'recover'`이면 `previous.evidence`(지쳐 있던 이유) → `evidence`(오늘 운동) 두 줄. 그 밖에는 `evidence` 한두 줄.
- 일지 "그날의 윤슬": 기록 r마다 `computeHeroMood({ records: r까지의 기록, today: r.date })`.
- 계획 "이대로면 …엔 활기예요": 계획 칸을 기록처럼 만든 가짜 기록을 더해 `computeHeroMood`를 돌린다(실제 기록에는 넣지 않는다).

**정해야 할 것 (오너).**
1. 기록이 하나도 없는 첫 화면이 "푹 쉬는 중"이다. 첫인상으로 괜찮은지(한 줄 쓰면 일어나는 연출로 이어진다). 아니면 `no-records`만 활기로 바꾸면 된다.
2. 규칙을 글자 그대로 옮겨서, 최근 3일에 기록이 "야근" 하나뿐이어도 지쳐 있음이 된다. 최소 2건으로 할지.
3. 지금 프로필에는 피로도 값이 없다(`USER_STATS`, 서버 `STARTER_STATS` 모두 7개). 피로도 조건(70 이상 → 지쳐 있음, 60 미만 → 활기)은 값이 들어올 때까지 0으로 계산된다. 서버 능력치 작업에서 피로도를 프로필에 넣는지 확인 필요.

## 4. 병렬 레인

기반 커밋 위에서 레인마다 새 git worktree와 이름 붙은 브랜치(`noah-noba/f-port-<레인>`)를 만든다. 레인끼리 파일이 겹치지 않게 나눴다.

**모든 레인 공통 규칙**
- 고치지 말 것(읽기만): `src/theme/f.ts`, `src/theme/fColor.ts`, `src/theme/fFonts.ts`, `src/components/hero/*`, `src/components/f/*`, `src/components/common/BottomNav.tsx`, `src/app/_layout.tsx`, `src/app/(tabs)/_layout.tsx`, `src/state/AppState.tsx`, `src/api/client.ts`, `packages/shared/*`, `src/data/fMock.ts`, `src/data/mockData.ts`, `package.json`. 필요하면 보고서에 "기반에 필요한 것"으로 적는다. 화면 전용 상태·목업은 레인 폴더에 새 파일로.
- 새 색·글자 크기·간격을 만들지 않는다. 시안 CSS의 `color-mix(in oklab, X p%, Y)`는 `mix(X, p, Y)`로 계산한다. 시안에만 있는 값(시간표 칸 높이 등)은 화면 파일 하단 `StyleSheet.create`에 상수로.
- 카피는 시안 문구를 쓰되 `docs/PRIVACY_AND_SAFETY.md`·`docs/PRODUCT_SPEC.md` 톤(진단·비교·낙인 금지, 실패도 보상). 순위·리더보드 금지. 원문(rawText)은 소유자 화면에서만, 공유는 sanitize된 판타지 요약만.
- 함수형 컴포넌트, TypeScript strict, `any` 금지, 스타일은 파일 하단 `StyleSheet.create`. 눌리는 곳은 44pt 이상, `accessibilityRole`/`accessibilityLabel`.
- 의존성 추가 금지(react-native-svg는 이미 있다). 서버 코드·`.env`·`EXPO_PUBLIC_*` 비밀값 금지. 실제 LLM 호출 금지.
- 완료 기준(모든 레인): `npx tsc --noEmit`, `npm run lint`, `cd server && npm test` 통과. Expo web(`BROWSER=none CI=1 EXPO_PUBLIC_API_BASE_URL=http://localhost:59999 npx expo start --web --port <빈 포트>`)을 390×844, deviceScaleFactor 2로 찍어 시안 `shots/f-<화면>.png`(같은 780×1688)와 나란히 놓은 비교 이미지 + 움직임 있는 화면은 짧은 녹화. 가능하면 iOS 시뮬레이터(Expo Go)에서도 한 장. 로컬 커밋만, push·PR 금지. 보고: 브랜치·커밋, 스크린샷 경로, 시안과 다른 점, 기반에 필요한 것.

**레인 A — 오늘 + 기록 결과 (한 줄 보내기 흐름)**
시안 `f-hero/today.html`, `result.html`, `result.css`, `style.css`(.top/.mood/.stats/.say-line), 비교 `shots/f-today.png`, `shots/f-result.png`, 흐름 `f-hero/rec/f-flow.mp4`. 파일 범위: `src/app/(tabs)/index.tsx`(전부 다시), `src/app/adventure/[id].tsx`(전부 다시), 새 폴더 `src/components/today/`, `src/components/result/`. 오늘: 위쪽에 날짜·달력 버튼(계획 탭으로)·`LevelPill`(캐릭터 탭으로), 가운데 `<Hero mood={heroMood.mood} stageHeight={412}>`(화면 폭 꽉 채움), `fType.moodLine` 큰 한 줄 + `MoodTag` + 이유(`heroMood.evidence`로, 없으면 `wayBack`), 접은 능력치(막대 일곱 개 → 펼치면 4열 표, 피로도 포함), 아래 고정 한 줄 입력(알약, 52)과 마이크 버튼(음성 입력은 아직 없음 → 눌러도 안내만), 키보드 위로 올라오게. 보내면 지금처럼 `generateAdventure(text, [], 0)` → `router.push('/adventure/<id>')`; 무드 칩·첨부·AI 미리보기·옛 인사 카드는 없앤다(`MOOD_CHIPS` 같은 공용 목업은 지우지 말고 안 쓰기만). 기록 결과: 탭 없는 화면, 위 닫기(×)와 `LevelPill`; 보낸 한 줄이 위에서 윤슬에게 떨어지는 칩(시안 `.sent`); `<Hero stageHeight={340} mood={to} change={{ from, at: 1500 }}>`(`lastMoodChange`가 이 모험이면, 아니면 change 없이 `heroMood.mood`); 옛 모습 줄이 사라지고 "A에서 B로 바뀌었어요" + 새 한 줄이 올라오는 시각(모두 `--swap-at` 기준 지연, `onChanged`에 맞춰도 됨); 얻은 것 `GainChip`(xp, 능력치별 — 피로도 +는 같은 모양); "달라진 능력치 전부 보기"(캐릭터 탭); 숙련도 줄(`SKILLS` 러닝)과 판단 근거(보낸 원문 + 능력치 변화 요약, 당장은 `adventure.subtitle`/`statDeltas`로); 아래 `FButton` "나만 보기로 저장"(`savePrivate` → 일지 탭) / line "공유 카드 만들기"(지금은 기존 `shareToFeed` → sanitize 그대로, 이동은 일지 탭으로 바꿔 숨긴 피드로 가지 않게). 칭호·전리품 드랍은 시안에 없으니 화면에서 빼되 데이터·저장 로직은 그대로(가방에 계속 쌓임). 완료 기준: 위 공통 + 오프라인 데모에서 "퇴근하고 한강에서 5km 뛰었다"를 보내면 지쳐 있음 → 개운한 회복 연출이 보이는 녹화, 오늘·결과 각 스크린샷 비교.

**레인 B — 캐릭터 + 일지**
시안 `f-hero/character.html`, `character.css`, `journal.html`, `journal.css`, 비교 `shots/f-character.png`, `shots/f-journal.png`, 녹화 `rec/f-character.mp4`. 파일 범위: `src/app/(tabs)/character.tsx`, `src/app/(tabs)/journal.tsx`(둘 다 다시), 새 폴더 `src/components/sheet/`(캐릭터), `src/components/journal/`. 옛 `src/components/character/*`는 안 쓰게 되면 그대로 두고 보고(정리 단계에서 지운다). 캐릭터: 위 "윤슬" + `Lv 12 탐험가` + 칭호 칩(`profile.titles[0]`), `<Hero stageHeight={360}>` + 한 줄과 `MoodTag`, "이렇게 된 이유" 카드(타일 `variant="tile" size={64}` + 날짜 + 기록 원문 + 모습 칩, 세로 선으로 이은 길 — `heroMood.previous?.evidence` → `heroMood.evidence`; 아래 "여섯 가지 모습과 바뀌는 조건" 링크는 당장 `/dev/hero` 대신 안내 시트나 비활성), 레벨 카드(큰 레벨 숫자, 경험치 a/b 막대, 연속 기록, 별가루, "Lv 13까지 n 남았어요"), 능력치 7개 세로 막대 + "이번 주 오른 값"(연두) + 피로도 줄(높아도 경고색 없이 "많이 움직인 한 주예요" 톤), 숙련도 표(`SKILLS`). **가방 들어가는 길은 남긴다**(오른쪽 위 작은 버튼 또는 아래 줄 → `router.push('/bag')`). 일지: 제목 "일지" + 이어 쓴 날 + "쓴 문장은 나만 봐요. 광장에는 판타지 요약만 올라가요.", 이번 주/지난주 묶음 머리(기록한 날 수, 경험치 합), 줄마다 그날 윤슬 타일(그 기록까지로 계산한 모습) + 시각 + 원문 한 줄 + 모습 태그 + `+n XP` + 나만 보기/광장에 올림. 데이터: `heroRecords`(원문·시각) ↔ `adventures`(entryId로 XP·공개 범위). 오늘 줄을 누르면 `/adventure/<id>`. 원문은 이 화면(소유자)에만. 완료 기준: 공통 + 두 화면 비교 이미지, 캐릭터 화면 녹화(윤슬·타일 움직임), 가방 진입 확인 스크린샷.

**레인 C — 계획 (오늘 / 이번 주)**
시안 `f-hero/planner.html`, `planner-week.html`, `planner.css`, 비교 `shots/f-planner.png`, `shots/f-planner-week.png`, 녹화 `rec/planner*`. 파일 범위: `src/app/(tabs)/plan.tsx`(빈 자리를 채움), 새 폴더 `src/components/plan/`, 새 파일 `src/data/planMock.ts`(계획 목업·상태). 계획 API가 없으니 **당장은 목업 + 화면 로컬 상태**(앱 재시작하면 초기화돼도 됨). 위 "오늘 / 이번 주" 세그먼트 + 날짜. 위쪽 고정 윤슬 `<Hero size={160} stageHeight={184}>` + 한 줄("남은 계획대로면 내일 아침엔 활기예요")과 지금 모습 태그 — 계획 칸을 누르면 그 계획을 가짜 기록으로 더해 `computeHeroMood`로 미리 본 모습으로 `mood`를 바꾼다(Hero가 깜박이며 바꿈, 실제 기록에는 넣지 않음). 오늘: "기타 연습 시간이 끝났어요" 묻기 카드(그대로 했어/바꿔서 했어/못 했어 → 대신 무엇을 했는지 알약 → "기록했어요" + 얻은 것 + 되돌리기; 못 했어도 "쉰 시간으로 남아요"), 계획과 실제 두 줄 시간표(18~23시, 30분 = 25pt, 지금 선), 돌아보기 카드(윤슬 한마디 `PixelBubble` + "내일 21시로 옮기기"). 이번 주: 요일 칸(지난날 바뀜/그대로, 오늘, 남은 칸 누르면 바꿈), 활동 고르기 8개(러닝 체력+3 … 쉬는 날 회복+3 — 쉬는 날도 보상), 주말 모습 미리보기와 능력치 변화 칩, "이 계획으로 정하기". 묻기 카드에서 기록하면 실제 `generateAdventure`를 부를지는 **하지 않는다**(보고서에 연결 방법만 제안). 완료 기준: 공통 + 두 화면 비교, 계획 칸 눌러 윤슬이 바뀌는 녹화.

**레인 D — 광장**
시안 `f-hero/connect.html`, `connect.css`, 비교 `shots/f-connect.png`, `shots/f-connect-states.png`, 녹화 `rec/f-connect.mp4`. 파일 범위: `src/app/(tabs)/plaza.tsx`(빈 자리를 채움), 새 폴더 `src/components/plaza/`, 새 파일 `src/data/plazaMock.ts`. 서버 API가 없으니 **목업**. 제목 줄: "광장" + 위치 버튼("마포구 근처", 누르면 안내만) + 오른쪽 `PixelBubble tail`("5km 뛴 김에 구경 가자!", 나타날 때 톡) + `<Hero variant="mini" size={80}>`. "러닝 Lv8, 통기타 Lv3 기록에 맞춰 골랐어요"(`SKILLS`), 분류 칩(전체·모임·대회·중고·과외, 개수), 카드: 사진 모임 카드(사진은 시안 `design/mockups/photos/`의 CC0/CC BY-SA 이미지를 `assets/plaza/`로 복사, 출처 표기 그대로), 광고 카드("광고" 표시 + "러닝 기록이 있어서 보여요"), 대회 카드(날짜 블록, 마감까지 n일, 파티원 접수), 중고·과외 반쪽 카드 둘, 걷기 모임 카드. 참가자 동그라미 + "+n 함께해요", 카드별 얻을 것 칩 + 버튼(같이 달리기 등 → 지금은 안내 토스트). 상태 셋: 불러오는 중(유령 줄), 빈 상태("취미 더하기"), 오류("다시 불러오기") — 목업 스위치로 볼 수 있게(개발 때만). 순위·인원 비교 문구 금지, 원문 노출 금지. **광고·중고·과외 카드는 제품 원칙과 맞는지 오너 확인 전**이라 화면은 만들되 보고서 첫 줄에 적는다. 완료 기준: 공통 + 광장과 세 상태 스크린샷 비교, 말풍선·작은 윤슬 녹화.

**순서와 정리.** A·B·C·D는 동시에 시작한다. 다 들어오면 통합 한 번: (1) 옛 피드 경로·옛 코지 컴포넌트·`colors/spacing/typography` 중 안 쓰는 것 지우기, (2) 결과 화면 공유를 광장 방향에 맞춰 다시 잇기, (3) `app.json` 바탕색·스플래시(지금 보라)를 F 종이색으로, (4) `CLAUDE.md`·`docs/PRODUCT_SPEC.md`·`docs/DESIGN_SYSTEM.md`의 탭 구조와 토큰을 F로 고치기, (5) `npx expo install --fix`(아래 참고).

## 5. 확인 결과 (기반)

- 테스트: `server` vitest 67개 통과·1개 건너뜀(라이브 LLM), 그중 새 `heroMood.test.ts` 27개, 앱 `tsc --noEmit`·`npm run lint` 통과, `npm run smoke` 21/21.
- Expo web 390×844 @2x: 오늘 자리에 윤슬(오프라인 데모 → 지쳐 있음), `/dev/hero`에서 여섯 모습·누르면 인사·모습 바뀜·작은 윤슬·계획 160·타일. 시안 `f-today.png`와 나란히 비교.
- iOS 시뮬레이터(iPhone 17, iOS 26.5, Expo Go SDK 57): 오늘 화면 윤슬, 3배 화면에서 픽셀 경계 또렷, 여섯 모습 전환·찌뿌둥 걸음·인사 녹화.
- 스크린샷·녹화: `docs/design/f-port/verify/`.

**주의 — 의존성.** 처음 Expo Go에서 윤슬 애니메이션이 시작되자마자 앱이 꺼졌다(worklets 직렬화에서 SIGSEGV). 프로젝트가 `react-native-worklets 0.10.0`/`react-native-reanimated 4.5.0`인데 Expo Go는 0.10.1/4.5.1이어서 JS와 네이티브가 어긋난 것. 두 개만 Expo 기대 버전으로 올려 해결했다. `npx expo install --check`가 다른 19개(expo 57.0.2 → 57.0.34, react-native 0.86.0 → 0.86.3 등)도 올리라고 한다 — 레인과 충돌하지 않게 통합 단계에서 한 번에 올리는 것을 권한다.

## 6. 통합 결과 (2026-12-04)

브랜치 `noah-noba/f-port` = 기반 + main(Jev) + 레인 A(오늘·결과) · B(캐릭터·일지) · C(계획) · D(광장) + 전리품 픽셀 아이콘. 합칠 때 충돌은 없었다.

**정해진 것.**
- 탭 다섯: 오늘 · 계획 · 광장 · 캐릭터 · 일지. 옛 피드 탭·`bag` 화면·옛 코지 컴포넌트·옛 테마(`colors/spacing/typography`)는 지웠다.
- 가방: 캐릭터 화면 "최근 전리품" 선반(5개 + 별가루·기억석, 새로 들어온 것 연두 점) → 누르면 가방 시트. 탭으로 올릴지는 써 보고 다시.
- 전리품 줍기: 기록 결과에서 모습이 바뀐 뒤 이번 전리품·별가루가 윤슬 발밑에 떨어지고, 눌러 주우면 위로 날아가며 "근력의 불씨를 주웠어요". 줍기는 연출이고 보상은 저장할 때 그대로 들어간다. 동작 줄이기면 놓여 있고 누르면 바로 들어간다. 바닥 자리는 4칸(별가루가 있으면 한 칸은 별가루).
- 전리품·재화 그림은 픽셀 아이콘(`assets/themes/<테마>/loot/`, 64pt).
- 결과 화면에서 고르지 않고 떠나면(닫기·뒤로·웹 브라우저 뒤로) 나만 보기로 저장.
- 공유 카드 만들기 → 광장에 판타지 요약만 → 광장 탭으로. 광장 맨 위에 "내 이야기" 카드(최근 3개). 다른 사람 이야기는 아직 광장에 보이지 않는다.
- 모습 규칙: 지쳐 있음은 최근 3일 업무 기록 2건 이상일 때만. 기록 0건 → 푹 쉬는 중. 서버 스타터 팩 예시 기록은 `starter` 태그로 모습 계산에서 빠지고 일지에는 "예시 기록". 피로도 조건은 꺼 둠. 계획 탭 "지금 모습" = 앱 모습, 미리보기는 계획만 더해 같은 규칙, 이번 주 예보도 같은 규칙. 시간표는 목업.
- 광장의 광고·중고·과외 카드는 둔다. 광고는 "광고" 표시와 광고주가 맨 앞, 보상에 영향 없음. `CLAUDE.md`·`docs/PRODUCT_SPEC.md`의 옛 "응원 중심" 원칙을 이 방향으로 고쳤다.
- 온라인에서 `GET /entries`가 실패하거나 연결 중이면 모습 계산용 기록은 빈 배열 + 상태(`heroRecordsStatus`), 데모 기록을 섞지 않는다. 데모 기록은 오프라인일 때만.

**고친 버그.**
- 동작 줄이기에서 윤슬 인사 말풍선이 안 보이던 것.
- 웹에서 결과 화면 → 브라우저 뒤로 가기에 새 기록·모습이 사라지던 것. 원인: expo-router가 첫 방문 때 남긴 기록(경로 키 없음)으로 루트를 다시 세워 Provider가 통째로 다시 올라왔다. 세션 스냅숏으로 상태를 이어 가고, 고르지 않고 떠났으면 나만 보기로 저장한다.
- 연결 중·`GET /entries` 실패 때 데모 기록이 남던 것.

**확인.** 앱 `tsc --noEmit`·`npm run lint`, `server` 테스트 109개 통과(4개 건너뜀: 라이브 LLM), 스모크 21/21, 서버 타입체크. Expo web 390×844 @2x와 iOS 시뮬레이터(Expo Go 57.0.9, 전용 기기를 만들어 쓰고 지움). 비교 이미지는 `docs/design/f-port/final/`, 녹화·낱장 스크린샷과 레인 녹화는 저장소 밖 허브(`design/mockups/_hub/f-port/`)로 옮겼다.

**남은 일.**
- 가방을 탭으로 올릴지는 써 보고 다시.
- 광장에 다른 사람 이야기(서버 `feed`의 남의 글)를 보일지, 보인다면 리액션을 어떻게 할지.
- 광장 카드(모임·대회·중고·과외·광고)와 계획 시간표는 목업 — 서버 API가 필요하다.
- 피로도를 프로필에 넣으면 피로도 조건을 켠다. → 2026-12-08 켰다 (`profile.fatigue`, `docs/GAME_SYSTEM.md` 19절).
- 모습 분류는 키워드 — Jev가 활동을 나눠 주면 그 결과로 바꾼다(`HeroRecord.signals` 자리).
- 전리품 아이콘은 64pt 밖 크기(재화 32pt)에서 iOS 3배 화면에 살짝 흐리다. 필요하면 픽셀 그림 방식으로.
- expo-router 웹 첫 기록 문제는 앱에서 우회했다. expo-router가 고치면 세션 스냅숏을 걷어 낼 수 있다.
