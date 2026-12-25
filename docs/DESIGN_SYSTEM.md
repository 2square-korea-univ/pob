# 하루던전 — 디자인 시스템 (시안 F)

2026-12-04부터 앱 전체가 시안 F(모던 + 캐릭터 중심)를 따른다. 토큰의 진실 공급원은 코드 `src/theme/f.ts`이고, 이 문서는 그 뜻과 쓰는 법을 적는다. 시안 원본은 `design/mockups/f-hero/`(브랜치 `noah-noba/design-mockups`), 옮기는 계획과 결정은 `docs/design/F-port-plan.md`.

## 1. 비주얼 아이덴티티

**조용한 화면 틀 + 색을 가진 캐릭터.** 밝은 종이 바탕에 잉크 글자, 카드는 얇은 테두리로만 나눈다. 종이 색은 테마마다(노말 따뜻한 종이, 상태창 옅은 남보라, 하루강호 한지)이고 밤(20–05시)·다크 모드에는 밤 바탕이 된다 — `docs/GAME_SYSTEM.md` 18절. 색은 픽셀 캐릭터 윤슬, 능력치 점, 그리고 연두 하나가 가진다. 연두(`accent`)는 **오늘 얻은 것**(+XP, 지금 모습, 새로 들어온 전리품 점)에만 쓴다.

**지양**: 다크판타지, 사이버펑크, 유아용 장난감 UI, SaaS 대시보드, 인스타그램 클론 느낌. 그라데이션 남용, 그림자 덩어리, 경고색(빨강)으로 사람을 몰아세우는 표현.

## 2. 색 (`useF().fColors`, `moodTheme`)

색은 테마 바탕을 따른다. 부품은 `useFStyles(makeStyles)`로 스타일을, `useF()`로 `fColors`·`fType`을 받는다(`src/theme/surface.tsx`). 테마 꾸러미의 여덟 색에서 나머지를 만드는 법과 밤 값은 `src/theme/palette.ts`, 꾸러미가 없는 테마는 아래 시안 F 낮 값(`F_DAY`). 시안 CSS의 `oklch()` 값을 `oklch()` 헬퍼로 hex로 바꿔 쓴다(`src/theme/fColor.ts`). 시안의 `color-mix(in oklab, X p%, Y)`는 `mix(X, p, Y)`.

```ts
const Card = () => {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF(); // 글·아이콘 색을 JSX에서 쓸 때
  ...
};
const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({ ... }); // 파일 맨 아래
```

| 토큰 | 용도 |
|------|------|
| `paper` / `pageDeep` | 화면 바탕 (테마 `page`) / 아래로 갈수록 짙어지는 색 (입력창·탭 근처). 화면 맨 바깥은 `Page` |
| `card` / `tabBar` | 카드·입력칸·시트 안 칸 / 탭바 |
| `ink` / `ink2` / `muted` | 글자 / 보조 글자 / 비활성 탭·캡션 |
| `solid` / `onSolid` / `accentOnSolid` | 주된 단추·알림·고른 칩의 꽉 찬 바탕과 그 위 글자·강조 글자 (잉크 판 — 밤에는 밝은 판에 바탕색 글자) |
| `rule` / `track` | 테두리·구분선 / 막대 바탕·눌림 |
| `accent` / `accentInk` | 연두와 그 위 글자 — 오늘 얻은 것에만 |
| `halo`, `haloWarm`, `floor`, `spark`, `sweat`, `cloud` | 윤슬 무대(빛, 발밑 그림자, 반짝이, 땀, 구름) |
| `gold` | 전리품 ★4의 반짝임 |
| `scrim` | 시트 뒤 가림막 (잉크 32%) |
| `glass` | 장면 위에 뜨는 알약 바탕 (카드색 86%) — 오늘 날짜·달력, 캐릭터 이름·옷장 |
| `note` / `noteEdge` / `noteInk` | 퀘스트 의뢰서 종이 바탕·테두리·글 (`src/theme/questPaper.ts`, 테마 × 낮·밤) — 종이 카드, 계획 칸·저녁 칸의 퀘스트 칸, 표식 받침 |
| `noteBand` / `noteBandInk` / `noteRod` | 상태창 종이의 띠와 그 위 글, 하루강호 두루마리 축 |

능력치 색(`fColors.stats`, 밤에는 밝힌 값)은 체력·지성·감성·사교·의지·회복·행운·피로도 8가지로 점·막대·칩에만 쓴다. `statColors`(낮 값)는 바탕과 상관없는 그림(옷장 나무색, 윤슬 반짝)에만. 피로도는 회색이다 — 높아도 경고색을 쓰지 않는다. 모습별 무대 빛은 `moodTheme`.

## 3. 글자 (`fFonts`, `fType`)

| 글꼴 | 쓰는 곳 |
|------|---------|
| IBM Plex Sans KR (보통·굵게) | 화면 틀의 모든 글자. 굵은 글자는 `fontWeight`가 아니라 굵은 글꼴 이름으로 |
| Archivo (폭 112%) | 숫자 — 경험치, 레벨, 개수 (`fType.figure`, `tabular-nums`) |
| 갈무리11 (굵게·보통, 부분 글꼴) | 윤슬의 말풍선, 모습 태그, 지난 모습 이름표. 화면 틀 글자에는 쓰지 않는다 |

크기는 시안 CSS에서 쓰인 값만: 화면 제목 28, 캐릭터 이름 26, 큰 한 줄 22, 제목 19, 상태 카드 제목 17, 섹션 16, 본문 16/15, 라벨 14, 캡션 13, 작은 글자 12, 픽셀 12.

기기 글자 크기는 1.35배까지만 따른다(`FONT_SCALE_MAX`, `src/theme/fontScale.ts`) — iOS 일반 설정의 가장 큰 칸까지는 커지고, 접근성 크기(AX1~)에서 날짜 알약·탭 이름·Lv 칩이 잘리지 않게 그 위로는 키우지 않는다. 그래서 글은 react-native가 아니라 `@/components/common/ScaledText`의 `Text`·`TextInput`으로 쓴다(린트가 막는다).

## 4. 간격·모서리·움직임

- 간격 `fSpace`: 2 · 4 · 8 · 12 · 16 · 24 · 40 · 64
- 모서리 `fRadius`: 카드 18, 알약 999, 말풍선 14, 타일 16, 칩 8
- 틀 `fLayout`: 기준 폭 390, 탭바 60, 누르는 곳 최소 44
- 움직임 `fMotion`: 120 / 220 / 420ms. 윤슬의 움직임은 2px 단위 스텝(`src/components/hero/`). **동작 줄이기**면 연출 없이 결과 상태를 바로 보여 준다(말풍선·떨어진 전리품은 그대로 보인다)

## 5. 픽셀 그림

- 윤슬: 여섯 모습 × @2x/@3x 픽셀 그림(`assets/themes/<테마>/hero/`) + 부분 스프라이트(반짝이·z·땀). `<Hero mood stageHeight>`(무대), `variant="tile"`(일지 타일), `variant="mini"`(광장 제목 줄)
- 전리품·재화 아이콘: `assets/themes/<테마>/loot/<변형 id>.png`(테마당 51장)·`currency/<재화>.png`, 64칸 격자를 4배로 키운 256px 투명 PNG. 변형 → 그림은 테마 묶음의 `ThemeLook`(`src/theme/packs/`), 그리는 자리는 `LootIcon`·`CurrencyIcon`(이름표에 없는 옛 항목은 이모지). **64pt(64의 배수)로 그린다** — iOS는 그림을 부드럽게 줄여서 그 밖의 크기에서는 픽셀이 흐려진다. 희귀도는 글 없이 그림 뒤에 까는 표시로: ★2 발밑 고리, ★3 둘레(`assets/themes/<테마>/loot-marks/<변형 id>.png`, 밝은 금빛 + 어두운 금빛 테두리 한 칸이라 낮·밤 바탕에서 같은 그림), ★4는 반짝임(`gold`)을 더한다
- 퀘스트 표식·보상: `assets/themes/<테마>/quest/token.png`(64칸 ×4, 32·64pt)·`token-small.png`·`stardust-small.png`(16칸 ×4, 16pt), 경험치 `assets/images/xp.png`·`xp-small.png`. 그리는 자리는 `QuestToken`·`QuestReward`(`src/components/quest/QuestArt.tsx`)
- 장면: 테마마다 장소 둘 × 낮·밤 WebP(`assets/themes/<테마>/scenes/`, 1pt 격자) — 오늘·캐릭터 위쪽을 채운다. 장면 위 글은 `glass` 알약에 얹고, 큰 한 줄은 흐림이 끝난 종이 위에 둔다. 규칙은 `docs/GAME_SYSTEM.md` 17절
- 그림 위에 글자를 얹지 않는다. 그림에는 `accessibilityLabel`(윤슬은 모습 설명 `alt`)을 단다

## 6. 공용 부품

| 부품 | 위치 | 설명 |
|------|------|------|
| `FButton` | `src/components/f` | 잉크/선 버튼, 크기 lg 52 · md 46 · sm 40, 아이콘·완료 상태 |
| `GainChip` | 〃 | "+94 XP"(연두), "체력 +2"(능력치 점). 숫자만 Archivo |
| `LevelRing` | 〃 | 레벨 고리 — 잉크 호(지금까지) + 연두 호(오늘 얻은 몫) |
| `LineIcon` | 〃 | 선 아이콘 한 벌(시안 SVG 그대로) |
| `Hero`, `PixelBubble`, `MoodTag`, `MoodBadge` | `src/components/hero` | 윤슬, 픽셀 말풍선, 모습 태그(점 + 이름), 일지·계획의 모습 이름표 |
| `AppColumn`, `useAppWidth`, `MODAL_COLUMN` | `src/components/common` | 넓은 화면의 웹은 앱 전체를 가운데 폰 폭 한 줄(최대 440pt, 가장 큰 아이폰 폭)에 둔다. 바깥은 `pageDeep`, 한 줄 양옆은 `rule` 1pt. 화면·알림·아래 고정 단추는 루트 `_layout`의 `AppColumn` 안이고, 모달은 `document.body`에 붙으므로 시트마다 `MODAL_COLUMN`을 단다(가림막은 화면 전체). 그림·장면 크기는 창 폭 대신 `useAppWidth()`로 잰다. iOS 앱과 폰 폭 웹(홈 화면 PWA)은 그대로 (`src/theme/appColumn.ts`, 시험 `server/tests/appColumn.test.ts`) |
| `KeyboardRoom`, `FormScroll` | `src/components/common` | 입력 칸이 든 시트와 화면. `KeyboardRoom`이 키보드만큼 아래를 비우고, `FormScroll`이 칸에 들어갈 때와 자리가 줄 때 입력 묶음(칸·상태 줄·버튼, `useKeepVisible`)을 보이는 자리로 옮긴다. 아래에 떠 있는 버튼 줄은 `covered`로 뺀다 |
| `Toast` | `src/components/common` | 잉크 알약, 이모지 없이. 탭바·입력줄 위에 뜬다 |
| `SheetGrab`, `useSheetDrag` | `src/components/sheet` | 아래에서 올라오는 시트의 손잡이 + 제목 줄. 잡고 아래로 밀면 따라 내려오고, 96pt 넘게 내리거나 휙 놓으면 닫는다(규칙 `sheetDrag.ts`). 움직임 줄이기면 튕기지 않고 바로 제자리로. 퀘스트·광장·가방·옷장·모습 규칙 시트가 쓴다 |
| `BottomNav` | 〃 | 다섯 탭: 오늘·계획·광장·캐릭터·일지 |
| `LootIcon`, `LootShelf`, `BagSheet` | `src/components/bag` | 전리품 그림(희귀도 표시 포함), 캐릭터 화면 선반, 가방 시트(같은 칸끼리 한 카드) |
| `LootDrop` | `src/components/result` | 기록 결과의 떨어진 전리품 줍기 |
| `QuestCard`, `QuestToken`, `QuestReward`, `QuestStamp` | `src/components/quest` | 퀘스트 의뢰서 종이(바탕 테마마다 양피지·상태창 창·두루마리)와 그 조각 — 표식, 보상 그림 줄, 계획 도장. 글은 `ThemeText.quests`에서만 |
| `NicknameSheet` | `src/components/nickname` | 닉네임 고르기·바꾸기·되돌리기 시트. `NicknameEditor`를 담는다 |
| `NicknameEditor` | 〃 | 닉네임 입력 칸 — 쓰는 동안 규칙과 쓸 수 있는지를 알려 주고 저장한다. 시트, 친구 초대 카드, 초대 링크 화면이 같이 쓴다. 12자 닉네임은 버튼에 넣지 않고 윗줄에 둔다("이전 닉네임 …" / "되돌리기") |
| `NicknameCard` | 〃 | 오늘 탭의 고르기 카드 — 닉네임으로 옮기면서 이름이 바뀐 계정에만 |
| `NicknameLine` | 〃 | 캐릭터 화면의 내 닉네임 한 줄 — 누르면 `NicknameSheet` |
| `StoryScene` | `src/components/result` | 기록 결과의 번역 장면: 쓴 한 줄(캡션) → 뒤섞인 픽셀 글자에서 풀려 나오는 판타지 제목(갈무리11 22) → 서사(15, 네 줄 넘으면 접음) → 새 칭호 알약. 번역이 아직이면 픽셀 점 셋 |

새 색·글자 크기·간격을 만들지 않는다. 시안에만 있는 치수(시간표 칸 높이 등)는 화면 파일 하단 `StyleSheet.create`에 상수로 둔다.

## 7. Do / Don't

| Do | Don't |
|----|-------|
| 연두(테마 강조색)는 오늘 얻은 것 하나에만 | 연두를 장식·브랜드 색으로 쓰기 |
| 색은 `useF()`·`useFStyles()`의 `fColors`로 | 부품에 `#fff`·`rgba()`·회색을 직접 적기 (밤·테마 바탕에서 흰 판이 뜬다) |
| 장면·띠 위 글은 알약(`glass`)에 | 장면 그림 위에 맨 글자 |
| 지친 날도 돌아오는 길로 말하기("일찍 자는 것도 회복이에요") | 지친 까닭(야근 등)을 짚거나 경고색으로 표시 |
| 광고는 "광고" 표시와 광고주를 카드 맨 앞에 | 광고를 보상·윤슬의 말과 엮기 |
| 숫자는 Archivo, 픽셀 글꼴은 윤슬의 말에만 | 화면 제목에 픽셀 글꼴 |
| 누르는 곳 44pt 이상, `accessibilityRole`/`accessibilityLabel` | 그림만 있는 버튼에 라벨 없이 |
| 순위 없이 "함께해요" | 좋아요 수 경쟁, 랭킹 배지, 인원 비교 |
