# 하루던전 — 제품 스펙 (Product Spec)

## 1. 컨셉

**하루던전 (HaruDungeon)**은 AI 기반 게이미피케이션 라이프로깅 SNS다. 사용자가 짧은 일상 기록(한 문장이어도 충분)이나 사진/영상을 올리면, 생성형 AI가 그 하루를 아늑한(cozy) 판타지 모험담으로 변환한다. 매일이 RPG풍 모험 일지가 되며, 서사·칭호·스탯 변화·XP/재화·전리품 드랍·수집형 아이템·소셜 반응·캐릭터 성장·월드맵 진행이 하나의 루프로 엮인다.

## 2. 타깃 감정 (Target Emotion)

> "별거 아닌 하루도 이야기로 만들 수 있구나."

지치고, 지루하고, 실패하고, 게으르고, 엉망인 하루도 기억할 가치가 있는 모험으로 대접받는 느낌. 비교나 압박이 아니라 **아늑함, 안도, 잔잔한 축하**가 핵심 정서다. 사용자가 앱을 덮을 때 "오늘도 잘 버텼다"는 느낌을 받아야 한다.

## 3. 핵심 원칙

| # | 원칙 | 설명 |
|---|------|------|
| 1 | 기록 부담 최소화 | 한 문장만 써도 만족스러운 결과물이 나온다 |
| 2 | 성취만 보상하지 않는다 | 휴식, 버티기, 회복, 만남, 식사, 공부, 출퇴근, 청소, 울기, 실패, 재도전 모두 보상 대상 |
| 3 | 비교 아닌 응원 | 리더보드/공격적 랭킹 없음. 축복·포션·응원 등 파티(동료) 느낌의 리액션 |
| 4 | 원본과 공유의 분리 | raw 기록 기본 비공개, 공유는 sanitize된 판타지 요약만 |
| 5 | AI는 진단하지 않는다 | 정신건강 진단 언어 금지, 부드러운 해석만 허용 |

## 4. 코어 루프 (Core Loop)

```
1. 오늘 탭에서 기록 입력 (텍스트 한 줄 + 선택적 사진/영상)
        ↓
2. "오늘의 모험 생성하기" 탭
        ↓
3. AI가 모험으로 변환 (adventureEngine)
        ↓
4. 모험 결과 화면: 서사 제목 + 스토리 + 스탯 변화 + 전리품 드랍 + 칭호 후보
        ↓
5a. "피드에 공유" → sanitize 적용 → 피드에 게시 → 동료들의 응원 리액션
5b. "비공개 저장" → 모험일지에 저장 (raw 원본 그대로 보관)
        ↓
6. 캐릭터 성장 반영 (스탯/XP/레벨/재화/월드 진행도 갱신)
        ↓
7. (다음 날) 1로 복귀 — 스트릭 유지
```

이 루프는 하루 1회를 기본 리듬으로 하되, 하루에 여러 번 기록해도 무방하다(각각 소형 모험으로 처리하거나 하루 통합 모험으로 병합하는 정책은 구현 단계에서 결정).

## 5. 정보 구조 (Information Architecture)

하단 탭 5개:

| 탭 | 역할 |
|----|------|
| **오늘** | 오늘의 기록 입력, "모험 생성하기" 진입점, 오늘의 요약 위젯 |
| **모험일지** | 과거 모험 기록(비공개 저장분 포함) 타임라인, 캘린더/스트릭 뷰 |
| **피드** | 공유된 모험 카드 소셜 피드, 동료(친구) 응원 리액션 |
| **캐릭터** | 캐릭터 시트 — 스탯, 레벨/XP, 칭호, 월드맵 진행도 |
| **가방** | 인벤토리 — 전리품/수집 아이템, 재화(별가루/기억석) 현황 |

모험 결과 화면은 탭 바 바깥의 모달/스택 라우트(`adventure/[id]`)로 존재하며, 오늘 탭에서의 생성 직후와 모험일지/피드에서 과거 항목 재조회 시 모두 진입 가능하다.

## 6. 화면별 스펙 (Screen-by-Screen)

### 6.1 오늘 (Today)
- 오늘 날짜, 현재 스트릭 일수 표시
- 기록 입력 필드 (텍스트, placeholder: "오늘 하루를 한 문장으로 적어도 괜찮아요")
- 선택적 사진/영상 첨부 버튼
- "오늘의 모험 생성하기" CTA 버튼 (primary lavender)
- 오늘 이미 기록했다면 완료 상태 카드로 전환, 재열람/수정 가능

### 6.2 모험일지 (Adventure Log)
- 시간순(최신순) 모험 카드 리스트, 각 카드는 제목/날짜/대표 스탯 변화 요약
- 카드 탭 시 모험 결과 화면으로 이동 (raw 원본 포함, 본인만 열람)
- 캘린더 뷰 토글 옵션 (스트릭 시각화)
- 비공개/공유 상태 배지 표시

### 6.3 피드 (Feed)
- 팔로우한 동료들의 공유된 모험 카드 스트림 (sanitize된 버전만)
- 카드 하단 리액션: 축복, 포션 보내기, 응원 코멘트 (공격적 랭킹/좋아요 수 경쟁 없음)
- 리더보드/정렬 랭킹 UI 없음 — 최신순 또는 "동료 활동" 기준만

### 6.4 캐릭터 (Character)
- 캐릭터 초상 + 레벨/직업 표기 (예: Lv.12 탐험가)
- XP 진행 바 (예: 1,250 / 1,800 XP)
- 스탯 7종 레이더/막대 시각화: 체력, 지성, 감성, 사교, 의지, 회복, 행운
- 피로도 보조 지표 (부드러운 게이지, 실패 표시 아님)
- 보유 칭호 리스트 및 현재 장착 칭호
- 월드맵 진행도 (지역별 % + 잠금 상태)

### 6.5 가방 (Inventory)
- 재화 표시: 별가루, 기억석
- 전리품 그리드 (희귀도 별 1~3+ 아이콘 포함)
- 아이템 탭 시 상세 설명(플레이버 텍스트) 모달
- 수집 진행도(도감형) 옵션

### 6.6 모험 결과 화면 (`adventure/[id]`)
- 모험 제목 (판타지풍 헤드라인)
- 서사 본문 (2~5문장, cozy 톤)
- 스탯 변화 요약 (+/- 배지)
- 전리품 드랍 카드 (희귀도 별 표시, 플레이버 텍스트)
- 칭호 후보/획득 표시
- 하단 CTA: "피드에 공유" / "비공개 저장"

## 7. 데이터 모델 요약

```ts
// 개념적 요약 — 실제 정의는 src/types/index.ts 참고
User {
  id, displayName, streakDays, joinedAt
}

Character {
  userId
  level, xp, xpToNextLevel
  stats: { vitality, intellect, emotion, social, will, recovery, luck } // 0-100
  fatigue // 0-100, 부드러운 표현
  currencies: { starDust, memoryStones }
  titles: Title[]
  equippedTitleId
  worldProgress: { areaId, percent, unlocked }[]
}

RawEntry {
  id, userId, createdAt
  text, mediaUrls?
  visibility: 'private' // 기본값, 항상 비공개 저장
}

Adventure {
  id, rawEntryId, userId, createdAt
  title, narrative
  statDeltas: Partial<Stats>
  fatigueDelta
  xpGained, currencyGained
  loot: LootItem[]
  titleAwarded?: Title
  sharedToFeed: boolean
  sanitizedSummary? // 공유 시에만 생성
}

LootItem {
  id, name, flavorText, rarity: 1 | 2 | 3 | 4 // 별 개수
}

Title {
  id, name, description, earnedAt
}

WorldArea {
  id, name, unlockCondition, progressPercent
}

FeedReaction {
  id, adventureId, fromUserId, type: 'blessing' | 'potion' | 'cheer', comment?
}
```

## 8. 변환 예시 (레퍼런스)

입력: *"비 맞으면서 출근하고 회의 3개, 저녁엔 헬스장 갔어요"*

출력:
- 제목: **"비의 성채를 통과한 견습 기사"**
- 스탯: 체력 +2 / 의지 +3 / 회복 +1 / 피로도 +4
- 드랍: 4종 (예: 젖은 망토, 회의의 룬 조각 x3, 근력의 불씨)
- 칭호: **"비를 뚫고 출근한 자"**

이 예시는 톤/구조 기준으로 삼되, 실제 프롬프트/엔진 로직은 `docs/GAME_SYSTEM.md`와 `src/services/adventureEngine.ts`를 따른다.
