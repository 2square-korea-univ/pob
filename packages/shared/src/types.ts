import type { AgeBand } from './age';
import type { FirstReward } from './firstReward';
import type { NicknameState } from './nickname';
import type { LootId, TitleKey, TitleSlot } from './themes/slots';
import type { ThemeId } from './themes/types';
import type { QuestTouch } from './quests';
import type { Skill, SkillGain } from './skills';
import type { TutorialState } from './tutorial';
import type { RecordPlanLink } from './plan';
import type { EntryKind } from './undone';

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
  /** 화면 이름. 서버가 프로필 테마로 채워 보낸다 (옛 앱 호환). 새 화면은 key로 테마에서 찾는다 */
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
  /** 화면 이름. 서버가 기록 테마로 채워 보낸다 (옛 앱 호환). 새 화면은 key로 테마에서 찾는다 */
  label: string;
  delta: number;
  tone: DeltaTone;
}

export type Rarity = 1 | 2 | 3 | 4 | 5;

export type LootCategory = 'equipment' | 'consumable' | 'memory' | 'title';

/**
 * 전리품 하나. id는 변형 id(themes/slots.ts LootId)이고, 이름·설명·이야기는 서버가 테마로 채워 보낸다(옛 앱 호환).
 * 새 화면은 id로 테마에서 이름과 그림을 찾는다. 이름표에 맞추지 못한 아주 옛 기록의 전리품만 id가 이 밖이다.
 */
export interface LootItem {
  id: LootId | (string & {});
  name: string;
  description: string;
  rarity: Rarity;
  icon: string; // 이모지 아이콘 (원본 일러스트 대체)
  quantity: number;
  source: string; // 획득 조건 서술
  flavorText: string;
  /** 그날 그 칸에서 몇 번째 번호로 굴렸는지 (lootRoll.ts). 다시 굴리기를 막는 데만 쓴다 */
  turn?: number;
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
  /** 바뀐 약관이 시행된 뒤에는 앱 전체에서 겹치지 않는 닉네임 (nickname.ts). 아직 안 골랐으면 "모험가384920" 같은 임시 닉네임 */
  name: string;
  /** 닉네임을 골라야 하는지, 언제 다시 바꿀 수 있는지. 바뀐 약관이 시행되기 전, 서버에 닿기 전, 오프라인이면 없다 */
  nicknameState?: NicknameState;
  avatar: string; // 이모지 아바타 (원본 일러스트 대체)
  /** 지금 테마 (기본 normal). 오늘·캐릭터·가방·계획 화면이 이 테마로 그린다 */
  themeId: ThemeId;
  level: number;
  /** 직업 이름 — 서버가 테마·레벨로 채워 보낸다 (옛 앱 호환). 새 화면은 테마에서 찾는다 */
  className: string; // 예: 탐험가
  streakDays: number;
  xp: number;
  nextLevelXp: number;
  stardust: number; // 별가루 (재화)
  memoryStones: number; // 기억석 (재화)
  /** 능력치 일곱 개 (피로도는 아래 fatigue — 저장하지 않고 기록으로 계산한다) */
  stats: Stat[];
  /**
   * 피로도 0~100 — 최근 기록과 지금 시각으로 서버가 계산한 값 (fatigue.ts, 저장하지 않는다).
   * 애쓴 흔적일 뿐이라 경험치·능력치·별가루를 깎지 않는다. 높으면 회복 드랍(회복 칸 전리품·칭호)이 조금 더 잘 나온다
   */
  fatigue: number;
  /** 모은 칭호 (최근순). 칸 id거나, 칸에 맞추지 못한 옛 칭호 문장 그대로. titleText()로 그린다 */
  titleKeys: TitleKey[];
  /** titleKeys를 프로필 테마 문구로 바꾼 것 (옛 앱 호환) */
  titles: string[];
  inventory: LootItem[];
  worldAreas: WorldArea[];
  /** 튜토리얼 "윤슬과 첫 하루" 진행 (tutorial.ts). 다 끝내면(completedAt) 옷장이 열린다 */
  tutorial: TutorialState;
  /** 갈아입을 수 있는 테마 (노말 + 권리 표, THEME_IDS 차례). 옷장이 이걸 보고 바꾸기를 연다 */
  ownedThemeIds: ThemeId[];
  /**
   * 숙련도 — 저장한 기록에서 자란 취미별 레벨 (skills.ts skillBook, 많이 자란 순). 저장하지 않고 기록에서 센다.
   * 앱은 같은 함수로 일지 기록에서 센다 (오프라인도 같은 사전으로)
   */
  skills: Skill[];
  /** 첫 레벨업 선물 — 아공간 주머니·겨울 코트·경험치 버프권 (firstReward.ts, GAME_SYSTEM 24절). 옛 서버는 보내지 않는다 */
  firstReward?: FirstReward;
  /** 로그인(계정 지키기)으로 이은 곳 — apple·google·kakao (개발용 dev). 비었으면 익명 계정 */
  linkedProviders?: string[];
  /** 고른 나이 구간 (age.ts). null이면 아직 고르지 않았다. 옛 서버면 없음 */
  ageBand?: AgeBand | null;
  ageBandSetAt?: string | null;
  /** 하나뿐이던 로그인을 제공자 쪽에서 끊었으면 그 제공자 — 앱이 한 번 알린다. 옛 서버면 없음 */
  loginLost?: string | null;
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
  /** 결정기가 정한 기록 종류 (docs/GAME_SYSTEM.md 23절). 없으면 원문 규칙(entryKindByRules)으로 정한다 */
  kind?: EntryKind;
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
  /** 쓴 때의 테마. 제목·서사·칭호·전리품 이름·능력치 이름은 이 테마로 그린다 (지금 테마가 바뀌어도 그대로) */
  themeId: ThemeId;
  title: string;
  subtitle: string;
  narrative: string[]; // 줄 단위 서사
  statDeltas: StatDelta[];
  xpGained: number;
  /** xpGained 안에 든 연속 기록 보너스 (GAME_SYSTEM 3절). 없으면 보너스 없이 만든 기록 */
  streakBonusXp?: number;
  /** xpGained 안에 든 경험치 버프 몫 (GAME_SYSTEM 24절, 첫 레벨업 선물). 없으면 버프 없이 만든 기록 */
  boostBonusXp?: number;
  currencyGained: number; // 별가루
  loot: LootItem[];
  /** 오늘의 칭호 칸. 칸이 생기기 전 기록에서 칸에 맞추지 못한 칭호는 null (titleBadge 문장만 있다) */
  titleSlot: TitleSlot | null;
  /** 오늘의 칭호 문장 — 칸이면 기록 테마 문구, 아니면 옛 문장 그대로 */
  titleBadge: string;
  privacyWarnings: PrivacyWarning[];
  shareCardText: string; // 공유용 sanitized 요약
  heroTheme: HeroTheme; // 히어로 일러스트 분위기
  visibility: Visibility;
  /**
   * 아직 서버가 채우는 중인 부분. 없거나 비었으면 다 채워진 결과다.
   * - stats: 능력치 증감(statDeltas)과 기록 종류(entryKind)가 아직이다. 결정기가 원문 규칙과 다른 종류로 답하면
   *   경험치·별가루·숙련도도 이때 바뀐다 (GAME_SYSTEM 23절)
   * - story: 판타지 번역(제목·부제·서사·칭호·공유 문장·전리품·장면 테마)이 아직 키워드 엔진 값이다
   * 프라이버시 경고는 처음부터 확정이다.
   */
  pending?: AdventurePart[];
  /**
   * 이 기록이 움직인 퀘스트 (진행·달성, GAME_SYSTEM 19절). 서버가 기록을 받을 때 정하고, 능력치가 뒤이어 오면 더해질 수 있다.
   * 이 기기에서 만든 기록(오프라인)과 퀘스트가 생기기 전 기록은 없다
   */
  quests?: QuestTouch[];
  /**
   * 이 기록이 기른 숙련도 (취미 id·숙련 경험치·그때까지의 합, GAME_SYSTEM 21절). 기록을 만들 때 정하고, 결정기가 한 일이
   * 아닌 종류로 정하면 능력치와 함께 빈 배열이 된다 (23절).
   * 취미가 없는 기록은 빈 배열, 숙련도가 생기기 전 앱이 만든 기록은 없다
   */
  skillGains?: SkillGain[];
  /**
   * 이 기록과 계획 (GAME_SYSTEM 20절): 할 일 기록이 넣은 계획(made), 이 기록이 끝낸 계획과 완수 보너스(done — xpGained 안에 든다).
   * 계획과 상관없는 기록·이 기기에서 만든 기록은 없다. 능력치(stats)와 함께 채운다 (계획 묻기로 남긴 기록은 처음부터)
   */
  plan?: RecordPlanLink;
  /**
   * 결정기가 정한 기록 종류 (docs/GAME_SYSTEM.md 23절) — 능력치(stats)와 함께 채운다. 없으면 원문 규칙으로 정한 기록이다.
   * 앱은 모습·피로도 계산의 기록에 이 값을 붙인다
   */
  entryKind?: EntryKind;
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
  /** 올린 때의 테마. 카드의 이름표·아이콘은 이 테마로 그린다 (카드에 테마 이름은 띄우지 않는다) */
  themeId: ThemeId;
  author: FeedAuthor;
  timeAgo: string;
  adventureTitle: string;
  summary: string[];
  /** label은 카드 테마로 채운 "체력 +2" (옛 앱 호환) */
  statTags: { key: StatKey; delta: number; label: string; colorRole: ColorRole }[];
  /** label·icon은 카드 테마로 채운 이름과 대체 글자 (옛 앱 호환) */
  lootTags: { slot: LootId; label: string; icon: string }[];
  reactions: Reaction[];
  commentsCount: number;
  imageVariant: HeroTheme;
  isMine?: boolean;
  /** 이 카드를 만든 기록(모험) id — 내 카드에만 온다 (광장에서 내리기) */
  adventureId?: string;
}
