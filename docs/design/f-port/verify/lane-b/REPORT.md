# 레인 B — 캐릭터 + 일지 보고

2026-12-04. 브랜치 `noah-noba/f-port-sheet` (기반 `noah-noba/f-port-base` d68519f 위). 로컬 커밋만, push·PR 안 함.

## 한 일

- `src/app/(tabs)/character.tsx` 다시 짬: 이름 "윤슬" + Lv·직업, 대표 칭호 칩(`profile.titles[0]`), 가방 버튼(오른쪽 위 → `/bag`), `<Hero stageHeight={360}>` + 한 줄 + `MoodTag` + 이유 한 줄, "이렇게 된 이유" 카드(타일 64 + 날짜 + 원문/요약 + 모습 이름표, 세로 선), 돌아오는 길, "여섯 가지 모습과 바뀌는 조건" 안내 시트, 레벨 카드(고리: 잉크 = 어제까지, 연두 = 오늘 몫), 능력치 7 세로 막대 + 이번 주 오른 값 + 피로도 줄, 숙련도 표(`SKILLS`).
- `src/app/(tabs)/journal.tsx` 다시 짬: 제목 + 이어 쓴 날 + "쓴 문장은 나만 봐요…", 주 단위 묶음(이번 주/지난주/n주 전, 날 수·경험치 합), 줄마다 그날 윤슬 타일·시각·원문·모습 이름표·`+n XP`·나만 보기/광장에 올림/저장 전. 오늘 줄만 눌러서 `/adventure/<id>`.
- 새 폴더 `src/components/sheet/`(SheetTop, WhyCard, LevelCard, StatsCard, SkillsCard, MoodRulesSheet, MoodBadge, SecHead, `recordText.ts`, `sheetData.ts`), `src/components/journal/`(JournalDayRow, `journalWeeks.ts`).
- 데이터: 일지는 `heroRecords`(원문·시각)를 `adventures`의 `entryId`로 이어 XP·공개 범위를 붙이고, 아직 저장 안 한 `pendingAdventure`는 "저장 전"으로 보여 준다. 줄마다 모습은 `computeHeroMood({ records: 그 기록까지(7일 창), today: r.date })`. 분류는 한 번만 해서 `signals`로 넘긴다. 캐릭터의 오늘 경험치·이번 주 능력치 상승은 저장된 `adventures`에서 센다.
- 옛 `src/components/character/*`는 이제 안 쓴다. 지우지 않았다(정리 단계).

## 확인

- `npx tsc --noEmit` 통과, `npm run lint` 통과, `cd server && npm test` 67 통과·1 건너뜀(라이브 LLM).
- Expo web 390×844 @2x (포트 19102, 오프라인 데모). 옛 오늘 화면에서 "퇴근하고 한강에서 5km 뛰었다" → 비공개 저장 → 일지·캐릭터를 Playwright로 찍음.
  - `character-vs-mockup.png`, `journal-vs-mockup.png` — 시안 `shots/f-character.png`, `f-journal.png`와 나란히
  - `web-flow-character-journal.mp4` — 기록 → 일지 → 캐릭터(윤슬·타일 움직임, 누르면 인사) → 가방 → 조건 시트 → 일지 오늘 줄 → 결과
  - `bag-from-character.png` 가방 진입, `mood-rules-sheet.png` 조건 시트, `character-why-scrolled.png`
  - `character-offline-demo-start.png`, `journal-offline-demo-start.png` — 기록 전 데모 상태(지쳐 있음)
- iOS 시뮬레이터(iPhone 17, iOS 26.5, Expo Go 57.0.9, 레인 B 전용 기기를 만들어 쓰고 지움): `ios-character.jpg`, `ios-journal.jpg`. 오른쪽 위 파란 톱니는 Expo Go 개발 버튼.

## 시안과 다른 점

1. 위 안전 영역: web은 inset 0이라 시안(54)보다 위에 붙는다. iOS에서는 시안과 같은 자리.
2. 오른쪽 위에 가방 버튼을 더했다(시안에 없음, 계획 지시). 칭호 칩은 그만큼 왼쪽으로.
3. "Jev가 최근 기록에서 찾았어요" → "최근 기록에서 찾았어요". 지금 판정은 키워드라서, 그리고 앱 어디에도 Jev 소개가 없어서.
4. 칭호 칩 "바꾸기"는 아직 기능이 없어 토스트 안내("대표 칭호 바꾸기는 곧 열려요. 모은 칭호는 가방에 있어요.").
5. "여섯 가지 모습과 바뀌는 조건"은 `states.html` 대신 앱 안 안내 시트. 맨 위에 "모습은 그림과 한 줄 제안만 바꿔요. 경험치와 능력치는 그대로예요."
6. 이유 카드의 연두 이름표는 오늘 기록이 든 줄에만(시안 규칙: 연두는 오늘 것). 지쳐 있음처럼 오늘 기록이 없는 모습은 회색.
7. 피로도: 프로필에 값이 없어 "–" / "아직 없음" / "기록이 쌓이면 여기에 피로도가 보여요."로 보인다(0으로 보이지 않게). 값이 들어오면 30 미만 "가벼움", 60 미만 "보통", 그 위 "높은 편" — 경고색 없음.
8. 일지 줄의 모습은 규칙으로 계산한 값이라 시안 그림과 다를 수 있다. 예: 데모의 "야근하고 편의점 김밥으로 저녁" 날은 시안에서 지쳐 있음이지만 규칙상(최근 3일 중 업무 1/2, 절반 초과 아님) 활기.
9. 지난주 이전 묶음 머리는 "n주 전", 5주 넘으면 "M월 D일 주".
10. 모습 이름표 글꼴: 시안은 지난 모습을 Galmuri 보통 굵기로 쓰는데 앱에는 Bold만 있어 모두 Bold.
11. 능력치 막대 윗모서리: 시안은 둥근 막대를 scaleY로 줄여 위가 거의 평평, 앱은 둥근 모서리 그대로.

## 기반에 필요한 것

1. **이유 한 줄 함수 하나로**: 캐릭터 모습 아래 "오늘 한강 5km 덕분이에요"를 `src/components/sheet/recordText.ts`의 `moodReasonLine`이 만든다. 오늘 화면(레인 A)도 같은 걸 만들 것이라 통합 때 `packages/shared`(또는 `src/services`)로 하나만 남기길. 같은 파일의 `formatRecordWhen`·`formatDateRange`·`moodTrail`·`moodConditions`도 후보.
2. **`MoodBadge`(픽셀 이름표, 회색/연두)** 는 캐릭터·일지가 같이 쓴다. `src/components/hero`의 `MoodTag` 옆으로 옮기는 게 맞다.
3. **가림막(scrim) 색 토큰**: 조건 시트 뒤 가림막에 토큰이 없어 `fColors.floor`(잉크 14%)를 빌렸다. `fColors.scrim` 같은 토큰 제안.
4. **`LevelRing`에 오늘 몫(연두) 호**: 캐릭터 레벨 카드 고리(64, 잉크 + 연두 두 겹)를 화면 쪽에 따로 그렸다. 공용 `LevelRing`에 `today` 값을 받게 하면 합칠 수 있다.
5. **Galmuri11 보통 굵기**: 시안은 지난 모습 이름표를 보통 굵기로 쓴다. 필요하면 `fFonts.pixelRegular`.
6. **오프라인 데모 기록과 짝이 되는 모험**: `seedHeroRecords`(seed-rec-1~3)와 `SEED_ADVENTURES`(entry-seed-*, 7월)의 id가 안 맞아, 데모 일지에는 XP·공개 범위가 비어 있다. 시안 일지처럼 보이려면 `mockData.ts`에 seed-rec-*와 entryId가 같은 모험을 더하면 된다.
7. **`AppState` 기록 상태**: (a) 처음 `connecting` 동안과 `GET /entries`가 실패했을 때 `heroRecords`가 데모 기록으로 남아, 온라인 사용자도 일지에 데모 줄을 잠깐(또는 계속) 본다. 온라인에서 entries를 못 받으면 빈 배열 + 상태값을 두는 게 맞다. (b) 피로도가 프로필에 없다(계획 3장 결정 3과 같은 이야기).
8. **`GET /entries`는 전부를 준다**: 일지는 7일 창으로 줄마다 계산해 오래 써도 느려지지 않게 했지만, 서버 응답 크기는 기록 수만큼 커진다. 나중에 기간·페이지 인자가 필요.
9. **결과 화면 진입**: 일지 오늘 줄은 `/adventure/<id>`로 간다. 이미 저장한 모험을 다시 열 때 결과 화면(레인 A)이 "나만 보기로 저장" 버튼을 어떻게 보여 줄지 맞춰 봐야 한다.
