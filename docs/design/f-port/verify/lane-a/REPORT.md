# 레인 A 보고 — 오늘 + 기록 결과

2026-12-04. 브랜치 `noah-noba/f-port-today` (기반 `noah-noba/f-port-base` d68519f 위). 로컬 커밋만, push·PR 안 함.

## 한 것

- **오늘** `src/app/(tabs)/index.tsx` 전부 다시. 위 날짜·달력(계획 탭)·`LevelPill`(캐릭터 탭), 화면 폭 윤슬(`stageHeight 412`), 큰 한 줄 + `MoodTag` + 이유 한 줄, 접은 능력치(막대 7개 → 4열 표, 피로도 포함), 아래 고정 한 줄 입력(알약 52)과 마이크. 키보드가 올라오면 입력 줄이 따라 올라온다. 보내면 `generateAdventure(text, [], 0)` → `/adventure/<id>`. 무드 칩·첨부·AI 미리보기·옛 인사 카드는 뺐다(`MOOD_CHIPS` 등 목업은 그대로 둠).
- **기록 결과** `src/app/adventure/[id].tsx` 전부 다시. 탭 없는 화면, 닫기(×)와 레벨 알약. 보낸 한 줄이 위에서 윤슬에게 떨어지고(1100ms), 1.5초에 옛 모습 → 새 모습으로 깜박이며 바뀐다(`Hero change`). 옛 모습 줄이 사라지고 "지쳐 있음 › 개운한 회복" + 새 한 줄 → 얻은 것 칩 → "달라진 능력치 전부 보기" → 숙련도 줄·Jev 판단 근거가 시안 시각표(`--swap-at` 기준) 그대로 올라온다. 레벨 고리는 오늘 얻을 경험치만큼 차오른다. 아래 "나만 보기로 저장"(`savePrivate` → 일지) / "공유 카드 만들기"(`shareToFeed` 그대로, sanitize된 요약만 → 일지). 칭호·전리품은 화면에서만 뺐다(저장·가방은 그대로).
- 새 폴더: `src/components/today/`(TodayTop, StatsFold, SayLine, LineIcon, moodLine), `src/components/result/`(SentLine, MoodShift, SkillBasis, GrowingLevelPill, PrivacyNote, stage, skillMock).

## 확인 결과

- `npx tsc --noEmit` 통과, `npm run lint` 통과, `cd server && npm test` 67 통과·1 건너뜀(라이브 LLM).
- Expo web 390×844 @2x (포트 19101, 오프라인 데모 `EXPO_PUBLIC_API_BASE_URL=http://localhost:59999`):
  - 오늘(지쳐 있음 "일찍 자는 것도 회복이에요") → "퇴근하고 한강에서 5km 뛰었다" → 결과에서 지쳐 있음 → 개운한 회복 → 닫으면 오늘이 개운한 회복 "오늘 뛴 5km 덕분이에요".
  - 결과에서 "달라진 능력치 전부 보기" → 캐릭터, 뒤로 → 결과가 그대로(저장·공유를 마저 고를 수 있음).
  - 닫기(×) → 나만 보기로 저장되어 일지에 올라감. "나만 보기로 저장" → `/journal`. "공유 카드 만들기" → `/journal` + "판타지 요약만 공유했어요. 쓴 문장은 나만 봐요".
  - 모습이 그대로일 때(두 번째 줄 "저녁에 기타 30분 연습했다") 칩 하나 + 통기타 숙련도 줄.
  - 일지에서 공유한 기록을 다시 열면 연출·버튼 없이 "광장에 올린 기록이에요". 없는 id는 "이 기록을 찾지 못했어요".
  - 달력 → `/plan`, 레벨 알약 → `/character`.
- 기록 0개 첫 화면: mock 서버(포트 19111, 임시 DB)에서 한 사용자의 기록을 지우고 확인 — "푹 쉬는 중 / 담요 덮고 푹 자는 중이에요 / 한 줄만 남기면 바로 일어나요" → "점심 먹고 20분 산책했다" → 결과에서 푹 쉬는 중 › 활기로 일어남.
- iOS 시뮬레이터(iPhone 17, iOS 26.5, Expo Go): 오늘 화면, 입력칸 눌러 키보드 위로 올라옴, 보내기 → 결과 바뀜 연출 녹화.

## 스크린샷·녹화 (이 폴더)

| 파일 | 내용 |
| --- | --- |
| `today-vs-mockup.jpg` | 시안 f-today(활기) · 시안 흐름 녹화(지쳐 있음) · 앱 오늘(지쳐 있음) |
| `result-vs-mockup.jpg` | 시안 f-result · 시안 흐름 녹화 결과 · 앱 결과(지쳐 있음 → 개운한 회복) |
| `first-run-and-after.jpg` | 기록 0개 첫 화면 · 첫 기록 결과(푹 쉬는 중 → 활기) · 보낸 뒤 오늘(개운한 회복) |
| `today-states-and-save.jpg` | 능력치 펼침 · 한 줄 쓰는 중 · 모습 그대로일 때 · 저장 → 일지 |
| `edge-cases.jpg` | 기록 없음 · 공유 → 일지 · 다시 연 공유 기록 |
| `ios-typed-and-result.jpg` | iOS 키보드 위 입력 줄 · iOS 결과 |
| `web-flow-tired-to-recover.mp4` | 웹: 쓰기 → 보내기 → 지쳐 있음 → 개운한 회복 |
| `web-first-run-rest-to-lively.mp4` | 웹: 기록 0개 → 첫 줄 → 푹 쉬는 중 → 활기 |
| `ios-flow-tired-to-recover.mp4` | iOS: 같은 흐름 |

## 시안과 다른 점

1. 웹 스크린샷에는 상태 표시줄(54pt)이 없어 내용이 시안보다 42pt 위에 있다. iOS에서는 시안 위치와 맞는다.
2. 한 줄을 쓰면 마이크 자리가 보내기 화살표로 바뀐다. 시안은 엔터로만 보내는데, 폰에서 보내는 길이 눈에 보이게 했다. 키보드 '전송'으로도 보낸다.
3. 이유 한 줄: 활기(꾸준히 움직임)와 개운한 회복만 근거 기록으로 "어제 걸은 20분 덕분이에요"를 만들고, 나머지 모습(푹 쉬는 중·지쳐 있음·찌뿌둥·든든하고 느긋, 근거 없는 활기)은 돌아오는 길(`wayBack`)을 쓴다. 시안 흐름 녹화의 지쳐 있음 화면과 같고, 지친 까닭("야근 두 번")을 짚지 않으려는 것. 계획서는 "evidence로 만든다"였으니 확인 부탁.
4. 판단 근거에 문구별 색 밑줄이 없다. 지금은 보낸 원문 인용 + `statDeltas` 요약(피로도 제외, 시안과 같음). 원문이 없는 옛 기록이면 `subtitle`. 밑줄은 Jev가 문구↔능력치를 돌려줄 때.
5. 숙련도 줄은 원문에 맞는 취미가 있을 때만 그린다(뛰었·러닝·km → 러닝, 기타 → 통기타, 요리 → 요리, 영어·회화 → 영어 회화). 오늘 오른 값(+120 등)은 `src/components/result/skillMock.ts`의 자리 숫자. 맞는 취미가 없으면 줄이 없다(없는 성장을 지어내지 않게).
6. 얻은 것 칩: 시안은 "+139"만 Archivo 굵게, "XP"·"체력"은 보통인데 공용 `GainChip`은 글자 한 덩어리라 통째로 같은 글꼴. 글자 14(시안 13).
7. 모습 칩(지쳐 있음 › 개운한 회복): 시안은 Galmuri11 보통, 앱에는 Galmuri11-Bold만 있어 굵다.
8. 아래 두 버튼 글자 16(시안 15) — 공용 `FButton` 고정값.
9. 모습이 그대로일 때(전과 같은 모습): 깜박임 없이 지금 모습 칩 하나 + 한 줄, 보낸 한 줄이 닿는 즈음(900ms)부터 얻은 것이 올라온다. 시안에는 없는 경우.
10. 일지에서 다시 연 기록은 연출 없이 그 기록 뒤의 모습 + "나만 보는 기록이에요 / 광장에 올린 기록이에요" 한 줄, 버튼 없음.
11. 시안에 없는 것: 공유 전 안내 카드(원문에 숨기면 좋을 정보가 감지될 때만, `PRIVACY_AND_SAFETY.md` 기본 문구), 기록을 못 찾을 때 화면.
12. 능력치 펼침 표의 피로도는 프로필에 값이 없어 "—".
13. 움직임 줄이기가 켜져 있으면 떨어지는 줄·깜박임·올라옴 없이 끝난 모습을 바로 보여 준다(바뀐 내용 "A › B"는 그대로). 웹에서 `prefers-reduced-motion: reduce`로 확인.

## 기반에 필요한 것

1. **AppState 토스트 문구**: `shareToFeed`가 "모험이 피드에 공유되었어요 ✨"를 띄운다. 숨긴 피드를 가리켜서 결과 화면이 바로 다른 문구로 덮어쓴다(`showToast` 연달아 호출). 통합 때 AppState 문구를 공유 카드·광장 기준으로 바꾸면 덮어쓰기를 지울 수 있다. `savePrivate`의 "모험일지에 소중히 보관했어요 📖"도 F 톤(이모지 없이, '일지')으로.
2. **`GainChip`**: 숫자 부분만 Archivo로 쓰게(예: `label` 대신 `figure` + `unit`), 결과 화면 크기 변형(글자 13, 줄 30). 지금은 `style`로 높이·좌우만 맞췄다.
3. **Galmuri11 Regular** 글꼴(결과 화면 모습 칩).
4. **`FButton` 글자 15** 변형 또는 지금대로 16 유지 결정.
5. **선 아이콘 묶음**: 시안 `<symbol>`을 `src/components/today/LineIcon.tsx`에 옮겼다(mic, calendar, close, chev, lock, share, route + 시안에 없는 send, shield). 다른 레인도 시안 아이콘을 쓰면 `components/f`로 올리는 것을 권한다. 탭바는 Ionicons.
6. **이유 한 줄 생성기** `moodReasonLine`(`src/components/today/moodLine.ts`): 캐릭터 화면(레인 B) "이렇게 된 이유"와 문구 규칙을 맞추려면 `packages/shared/src/heroMood.ts` 옆으로.
7. **`Hero.tsx`·`PixelParts.tsx`의 `pointerEvents` prop**: 웹에서 "props.pointerEvents is deprecated" 경고. `style.pointerEvents`로.
8. **iOS 입력칸 주의**: 처음엔 iOS(Expo Go, RN 0.86)에서 입력칸을 눌러도 포커스가 안 잡혔다. 그때 입력칸에 `outlineStyle/outlineWidth`(웹 포커스 고리 지우기)가, 감싼 View에 `overflow: 'hidden'`이 있었다. 둘 다 치우고(아웃라인은 웹에만, 포커스 고리는 겹친 테두리 View로) 고쳤다. 둘 중 어느 것이 원인인지는 따로 가르지 않았다. 다른 레인에 입력칸이 있으면 같은 주의.
9. **서버 스타터 팩**(`server/src/game/starter.ts`): 새 익명 사용자에게 예시 기록 3개를 심어서 온라인 첫 화면이 "푹 쉬는 중"이 아니라 활기(default)로 뜬다. 기록 0개 첫 화면은 임시 DB에서 기록을 지워 확인했다. 첫인상을 푹 쉬는 중으로 하려면 스타터 기록을 빼거나 모습 계산에서 빼야 한다(서버 일이라 손대지 않음).
10. 이 레인에서 더 안 쓰게 된 옛 것: `src/components/adventure/AdventureHeroCard`, `StatDeltaCard`, `TitleBadge`, `src/components/common/PrimaryButton`, `SectionTitle`(이 브랜치 기준 다른 사용처 없음), `previewLine`·`MOOD_CHIPS`·`EXAMPLE_ENTRY_TEXT`. 정리 단계에서.

## 승현 님이 정할 것

1. **닫기(×)·뒤로·밀어 닫기 = 나만 보기로 저장.** 저장·공유를 고르지 않고 결과를 떠나면 나만 보기로 저장한다(원문 기본 비공개, 한 줄만 써도 보상). 옛 앱은 저장 전 상태로 남아 일지에 경험치 없이 떠 있었다. 대안은 그 옛 동작.
2. 이유 한 줄 규칙(다른 점 3).
3. 서버 스타터 기록 때문에 온라인 첫 화면이 푹 쉬는 중이 아닌 것(기반 9).
