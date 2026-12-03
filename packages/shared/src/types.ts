/**
 * 스탯/태그/아이템에 쓰는 색 역할.
 * 순수 도메인 개념이라 shared에 두고, 모바일 테마가 실제 색값으로 매핑한다.
 */
export type ColorRole =
  | 'health'
  | 'will'
  | 'recovery'
  | 'fatigue'
  | 'mind'
  | 'social'
  | 'luck'
  | 'gold';

/** 7대 능력치 키 + 보조 지표(피로도) */
export type StatKey =
  | 'health' // 체력
  | 'intellect' // 지성
  | 'emotion' // 감성
  | 'social' // 사교
  | 'will' // 의지
  | 'recovery' // 회복
  | 'luck' // 행운
  | 'fatigue'; // 피로도 (보조 지표 — 실패가 아니라 "오늘 많이 움직였다"는 흔적)

export interface Stat {
  key: StatKey;
  label: string;
  value: number; // 0~100
  icon: string; // Ionicons 이름
  colorRole: ColorRole;
}

/**
 * 스탯 변화 톤.
 * gain: 능력치 상승 / gentle: 잔잔한 회복 / effort: 애쓴 흔적(피로도 등, 부정 표현 금지)
 */
export type DeltaTone = 'gain' | 'gentle' | 'effort';

export interface StatDelta {
  key: StatKey;
  label: string;
  delta: number;
  tone: DeltaTone;
}

export type Rarity = 1 | 2 | 3 | 4 | 5;

export type LootCategory = 'equipment' | 'consumable' | 'memory' | 'title';

export interface LootItem {
  id: string;
  name: string;
  description: string;
  rarity: Rarity;
  icon: string; // 이모지 아이콘 (원본 일러스트 대체)
  quantity: number;
  source: string; // 획득 조건 서술
  flavorText: string;
  category: LootCategory;
  colorRole: ColorRole;
}

export interface WorldArea {
  id: string;
  name: string;
  progress: number; // 0~100
  locked: boolean;
  theme: 'castle' | 'mountain' | 'forest' | 'sea';
}

export interface UserProfile {
  id: string;
  name: string;
  avatar: string; // 이모지 아바타 (원본 일러스트 대체)
  level: number;
  className: string; // 예: 탐험가
  streakDays: number;
  xp: number;
  nextLevelXp: number;
  stardust: number; // 별가루 (재화)
  memoryStones: number; // 기억석 (재화)
  stats: Stat[];
  titles: string[]; // 보유 칭호 (최근순)
  inventory: LootItem[];
  worldAreas: WorldArea[];
}

export type Visibility = 'private' | 'shared';

export interface Attachment {
  id: string;
  kind: 'photo' | 'video';
  label: string; // 자리표시 설명 (실제 미디어 없음)
}

export interface DailyEntry {
  id: string;
  date: string; // ISO yyyy-mm-dd
  rawText: string;
  moodTags: string[];
  activityTags: string[];
  attachments: Attachment[];
  visibility: Visibility;
  createdAt: string; // ISO datetime
}

export interface PrivacyWarning {
  kind: 'address' | 'organization' | 'phone' | 'name' | 'medical' | 'financial';
  message: string; // 부드러운 안내 카피
  matched: string; // 감지된 표현 (마스킹해 표시)
}

export interface AdventureResult {
  id: string;
  entryId: string;
  date: string; // ISO yyyy-mm-dd
  title: string;
  subtitle: string;
  narrative: string[]; // 줄 단위 서사
  statDeltas: StatDelta[];
  xpGained: number;
  currencyGained: number; // 별가루
  loot: LootItem[];
  titleBadge: string; // 오늘의 칭호
  privacyWarnings: PrivacyWarning[];
  shareCardText: string; // 공유용 sanitized 요약
  heroTheme: HeroTheme; // 히어로 일러스트 분위기
  visibility: Visibility;
  /**
   * 아직 서버가 채우는 중인 부분. 없거나 비었으면 다 채워진 결과다.
   * - stats: 능력치 증감(statDeltas)이 아직 키워드 엔진 값이다
   * - story: 판타지 번역(제목·부제·서사·칭호·공유 문장·전리품·장면 테마)이 아직 키워드 엔진 값이다
   * 경험치·별가루·프라이버시 경고는 처음부터 확정이다.
   */
  pending?: AdventurePart[];
}

/** 기록 결과 중 서버가 뒤이어 채우는 부분 (POST /adventures/generate의 early) */
export type AdventurePart = 'stats' | 'story';

/** 결과 화면 히어로 카드의 그라디언트 일러스트 분위기 */
export type HeroTheme = 'rain' | 'sunset' | 'forest' | 'night' | 'dawn';

export type ReactionType = 'blessing' | 'potion' | 'cheer' | 'comment';

export interface Reaction {
  type: ReactionType;
  label: string;
  count: number;
}

export interface FeedAuthor {
  name: string;
  avatar: string; // 이모지 아바타
  colorRole: ColorRole;
}

export interface FeedPost {
  id: string;
  author: FeedAuthor;
  timeAgo: string;
  adventureTitle: string;
  summary: string[];
  statTags: { label: string; colorRole: ColorRole }[];
  lootTags: { label: string; icon: string }[];
  reactions: Reaction[];
  commentsCount: number;
  imageVariant: HeroTheme;
  isMine?: boolean;
}
