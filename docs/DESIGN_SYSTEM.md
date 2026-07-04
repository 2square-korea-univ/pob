# 하루던전 — 디자인 시스템 (Design System)

## 1. 비주얼 아이덴티티

**Cozy fantasy RPG + 모던 모바일 SNS**, 프리미엄 스타트업 퀄리티. 소프트 크림, 라벤더, 스카이블루, 민트, 소프트핑크, 웜골드를 기반으로 한 따뜻하고 부드러운 팔레트. 라운드 카드, 은은한 그림자, 잔잔한 스파클 이펙트, 마법적인 라인 아이콘.

**절대 지양할 스타일**: 다크판타지, 사이버펑크, 유아용 장난감 UI, SaaS 대시보드 느낌, 인스타그램 클론 느낌.

## 2. 컬러 토큰

| 토큰 | 값 | 용도 |
|------|-----|------|
| `background` | `#FAF6EC` (소프트 크림) | 전체 배경 |
| `sky` gradient | `#BFDCF5` → `#EAF3FC` | 상단 배경/히어로 그라디언트 |
| `card` | `#FFFDF6` (아이보리) | 카드 배경 |
| `primary` | `#7C6AE8` (라벤더) | 주요 CTA, 강조 |
| `primaryLight` | `#A99BF5` | 보조 강조, 비활성 강조 |
| `primaryDark` | `#4B4390` (인디고) | 진한 강조, 프레스 상태 |
| `text` | `#3A3560` (네이비-퍼플) | 본문 텍스트 |
| `textSecondary` | `#8B87A8` | 보조 텍스트, 캡션 |
| `accentGold` | `#E0A83C` | 희귀도 별, XP, 재화 강조 |
| `mint` | `#BFE8D2` | 성공/회복 계열 강조 |
| `pink` | `#F6C6CF` | 감성/소셜 계열 강조 |

색상 사용 원칙:
- 배경은 항상 크림 계열 유지, 순백(`#FFFFFF`)이나 순검정 사용 지양
- 희귀도 별(★)은 항상 `accentGold` 사용, 다른 색으로 대체 금지
- 경고/에러 색상(빨강 계열)은 사용을 최소화하고, 사용하더라도 채도를 낮춰 부드럽게 (공격적 느낌 금지)
- 그라디언트는 하늘/새벽 분위기를 낼 때만 사용 (sky 토큰), 남용 금지

## 3. 타이포그래피

- 폰트: 시스템 한글 산세리프 (iOS: Apple SD Gothic Neo, Android: Roboto/시스템 기본)
- 본문 `line-height`: **1.5**
- 위계 (예시 스케일, 실제 값은 `src/theme/` 참고 후 일치시킬 것):

| 레벨 | 용도 | 대략적 크기 | 굵기 |
|------|------|------------|------|
| Display | 모험 결과 제목 | 24–28px | Bold |
| Title | 화면 타이틀, 카드 제목 | 18–20px | SemiBold |
| Body | 본문, 서사 텍스트 | 15–16px | Regular |
| Caption | 보조 텍스트, 타임스탬프 | 12–13px | Regular |
| Label | 배지, 태그 | 11–12px | Medium |

- 한글 특성상 자간(letter-spacing)은 과도하게 좁히지 않는다.

## 4. Spacing / Radius / Shadow

**Spacing 스케일** (4px 기준 배수 권장): 4 / 8 / 12 / 16 / 20 / 24 / 32

**Radius**:
| 토큰 | 값 | 용도 |
|------|-----|------|
| `radius.sm` | 16 | 소형 카드, 배지 |
| `radius.md` | 20 | 일반 카드 |
| `radius.lg` | 24 | 대형 카드, 모달 |
| `radius.pill` | 999 | 버튼, 태그, 칩 |

**Shadow**: 은은하고 낮은 대비의 그림자만 사용 (예: `shadowOpacity: 0.06–0.1`, `shadowRadius: 8–16`, 어두운 hard shadow 금지). 카드가 살짝 떠 있는 느낌을 주되 화면을 무겁게 만들지 않는다.

## 5. 컴포넌트 인벤토리

`src/components/{common,adventure,feed,character,inventory}` 구조에 대응.

### common
- `PrimaryButton` — 라벤더 배경, pill radius, 굵은 라벨
- `Card` — 아이보리 배경, radius.md, 은은한 그림자
- `Badge` / `Tag` — pill 형태, 상태별 색상(민트=긍정, 골드=희귀도, 핑크=소셜)
- `Avatar`
- `SectionHeader`
- `EmptyState` — 따뜻한 일러스트 + 부드러운 카피

### adventure
- `AdventureCard` — 모험일지/피드 공용 카드 (제목, 날짜, 스탯 요약)
- `StatDeltaBadge` — 스탯 변화 표시 (+/- 아이콘 배지)
- `LootCard` — 전리품 카드 (희귀도 별, 플레이버 텍스트)
- `TitleBanner` — 칭호 획득 배너
- `NarrativeBlock` — 서사 본문 블록

### feed
- `FeedPostCard` — sanitize된 공유 카드
- `ReactionBar` — 축복/포션/응원 버튼 (좋아요 수 경쟁 없음)
- `ReactionSentAnimation` — 잔잔한 스파클 애니메이션

### character
- `StatRadarChart` / `StatBarList` — 스탯 7종 시각화
- `XPProgressBar`
- `FatigueGauge` — 부드러운 표현의 피로도 게이지
- `TitleList`
- `WorldMapProgress` — 지역별 진행도 + 잠금 상태

### inventory
- `CurrencyDisplay` — 별가루/기억석
- `LootGrid`
- `LootDetailModal`
- `CollectionProgress` — 도감형 수집 진행도

## 6. Visual Do / Don't

| Do | Don't |
|----|-------|
| 크림/라벤더/골드 중심의 따뜻한 팔레트 | 순백/순검정 배경, 채도 높은 원색 남용 |
| 둥근 카드, 은은한 그림자, 여백 넉넉히 | 각진 하드 엣지 카드, 진한 드롭섀도우 |
| 잔잔한 스파클/반짝임 이펙트 | 과도한 파티클, 네온 글로우 |
| 희귀도 별은 항상 골드 | 희귀도 색상 임의 변경 |
| 부드러운 라인 아이콘 (마법적 톤) | 각지고 날카로운 아이콘, 유아용 3D 아이콘 |
| 리액션은 축복/포션/응원 등 온화한 표현 | 좋아요 수 경쟁, 랭킹 배지, 공격적 색상 강조 |
| 실패/휴식 카드도 카드 톤 통일 (동일한 따뜻함) | 실패/피로 상태에 빨강/경고색 남용 |

## 7. 참고

- 실제 코드 상 토큰 값은 `src/theme/`(또는 `src/constants/theme.ts`)를 단일 진실 공급원(source of truth)으로 삼는다. 이 문서와 코드 값이 어긋나면 코드를 갱신하거나 이 문서를 갱신하여 항상 동기화할 것.
- 아이콘은 `@expo/vector-icons`의 Ionicons를 기본으로 사용한다.
