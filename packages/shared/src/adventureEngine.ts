import { makeLoot, LootKey } from './loot';
import { detectPrivacyWarnings } from './privacy';
import {
  AdventureResult,
  DailyEntry,
  HeroTheme,
  LootItem,
  StatDelta,
  StatKey,
  UserProfile,
} from './types';

/**
 * 모험 생성 목 엔진.
 *
 * 실제 서비스에서는 이 파일 전체가 LLM 호출(프롬프트 + 구조화 출력)로 교체된다.
 * 지금은 키워드 기반의 결정적(deterministic) 규칙으로 동일한 입력에 동일한 모험을 만든다.
 * 공개 함수 시그니처는 미래의 AI 구현과 동일하게 유지한다:
 *   generateAdventureFromEntry(entry, userProfile) → AdventureResult
 */

// ── 활동 감지 ────────────────────────────────────────────────

export interface ActivityHint {
  id: string;
  label: string;
  matched: string;
}

interface ActivityDef {
  id: string;
  label: string;
  keywords: string[];
  /**
   * 키워드를 찾기 전에 원문에서 지우는 반대 뜻 표현 ("못 잤다", "쉬고 싶다").
   * 키워드가 '잤'처럼 활용 어간이라 부정문에도 걸리기 때문에 둔다.
   */
  negations?: RegExp[];
  /** 무드/활동 칩 id와 매칭 */
  chipIds?: string[];
  /** 제목의 무대 후보: "비의 성채를 통과한 ..." */
  place?: { name: string; verb: string; priority: number; heroTheme: HeroTheme };
  /** 제목의 주인공 후보 */
  actor?: { name: string; priority: number };
  narrative?: string;
  deltas: Partial<Record<StatKey, number>>;
  loot?: LootKey;
  badge?: { text: string; priority: number };
}

const ACTIVITIES: ActivityDef[] = [
  {
    id: 'rain',
    label: '비',
    keywords: ['비 ', '비를', '비가', '비 맞', '우산', '장마', '소나기', '빗속'],
    place: { name: '비의 성채', verb: '통과한', priority: 10, heroTheme: 'rain' },
    narrative: '빗속의 돌길을 걸으며 흔들림 없이 성채의 문을 지나갔어요.',
    deltas: { will: 1 },
    loot: 'wetCloak',
  },
  {
    id: 'commute',
    label: '출퇴근',
    keywords: ['출근', '퇴근', '지하철', '버스', '통근', '출장'],
    actor: { name: '견습 기사', priority: 10 },
    narrative: '낯선 시선 속에서도 당신은 스스로를 믿고 나아갔죠.',
    deltas: { health: 1, will: 1, fatigue: 1 },
    badge: { text: '성실한 여정의 기사', priority: 3 },
  },
  {
    id: 'meeting',
    label: '회의',
    keywords: ['회의', '미팅', '발표', '보고'],
    narrative: '원탁 회의에서 정신력은 흔들렸지만, 끝까지 자리를 지켜냈습니다.',
    deltas: { fatigue: 2 },
    loot: 'meetingRune',
    badge: { text: '원탁을 견뎌낸 자', priority: 4 },
  },
  {
    id: 'meal',
    label: '식사',
    keywords: ['저녁', '점심', '아침밥', '김밥', '맛집', '먹었', '식사', '한 끼', '야식'],
    narrative: '따뜻한 한 끼가 회복의 두루마리처럼 몸을 데워 주었어요.',
    deltas: { recovery: 1 },
    loot: 'gimbapScroll',
  },
  {
    id: 'workout',
    label: '운동',
    keywords: ['헬스', '운동', '요가', '러닝', '달리기', '뛰었', '달렸', '조깅', '수영', '등산', '필라테스'],
    chipIds: ['workout'],
    place: { name: '단련의 산맥', verb: '오른', priority: 6, heroTheme: 'sunset' },
    actor: { name: '수련자', priority: 6 },
    narrative: '밤의 단련장에서 다시 불씨를 피워냈습니다.',
    deltas: { health: 1, will: 1, fatigue: 1 },
    loot: 'strengthEmber',
    badge: { text: '단련의 산맥을 오른 자', priority: 5 },
  },
  {
    id: 'cafe',
    label: '카페',
    keywords: ['카페', '커피', '라떼', '아메리카노'],
    chipIds: ['cafe'],
    narrative: '성배 가득한 따뜻한 마나가 오후의 안개를 걷어냈어요.',
    deltas: { emotion: 1, recovery: 1 },
    loot: 'coffeeGrail',
    badge: { text: '성배의 감별사', priority: 2 },
  },
  {
    id: 'friend',
    label: '친구',
    keywords: ['친구', '동료', '모임', '수다', '만났', '만나서'],
    chipIds: ['friend'],
    place: { name: '모닥불의 광장', verb: '거닌', priority: 5, heroTheme: 'night' },
    actor: { name: '길동무', priority: 5 },
    narrative: '모닥불 곁에서 나눈 웃음이 서로의 갑옷 틈을 데워 주었습니다.',
    deltas: { social: 2, emotion: 1 },
    loot: 'friendshipShard',
    badge: { text: '모닥불의 동료', priority: 5 },
  },
  {
    id: 'rest',
    label: '휴식',
    // '잤'은 자다의 과거형 어간이라 "잤다·잤어·푹 잤고·12시간 잤음"을 다 잡는다.
    // '잠'은 넣지 않는다 — '잠깐·잠시·잠실'에 걸린다.
    keywords: [
      '쉬었', '쉬고', '푹 쉬', '쉬는 날', '휴식', '집콕',
      '잤', '푹 자', '일찍 자', '잠들었', '낮잠', '늦잠', '꿀잠', '숙면',
      '아무것도', '누워', '침대', '뒹굴',
    ],
    negations: [
      // 못 잤다 · 잘 못 잤다 · 안 자고 · 못 쉬었다 ('동안 잤다'는 남기려고 앞이 띄어쓰기일 때만)
      /(?:^|\s)(?:잘?못|안) ?(?:잤|자|잠들|쉬)/g,
      // 잠들지 못했다 · 쉬지도 못했다 · 쉬지 않고
      /(?:잠들|자|쉬)지 ?(?:도 ?)?(?:못|않)/g,
      // 늦게 잤다 — 늦게 잠든 날 ('늦게까지 잤다'는 늦잠이라 남는다)
      /늦게 ?(?:잤|자)/g,
      // 쉬고 싶다 · 자고 싶다 — 아직 못 쉰 날
      /(?:자|쉬)고 ?싶/g,
    ],
    chipIds: ['tired'],
    place: { name: '달잠의 숲', verb: '거닌', priority: 7, heroTheme: 'forest' },
    actor: { name: '여행자', priority: 4 },
    narrative: '달잠의 숲에서 천천히 숨을 고르며 잃었던 기력을 되찾았어요. 회복도 성장입니다.',
    deltas: { recovery: 2, emotion: 1 },
    loot: 'moonBlanket',
    badge: { text: '달잠의 숲의 수호자', priority: 6 },
  },
  {
    id: 'study',
    label: '공부',
    keywords: ['공부', '강의', '독서', '책 읽', '과제', '시험', '스터디'],
    place: { name: '지혜의 서고', verb: '거닌', priority: 6, heroTheme: 'dawn' },
    actor: { name: '서기', priority: 6 },
    narrative: '지혜의 서고에서 한 장 한 장, 조용히 힘을 모았습니다.',
    deltas: { intellect: 2, fatigue: 1 },
    loot: 'wisdomQuill',
    badge: { text: '서고의 필경사', priority: 4 },
  },
  {
    id: 'work',
    label: '업무',
    keywords: ['야근', '업무', '마감', '프로젝트', '일이 많', '일했'],
    place: { name: '마감의 언덕', verb: '넘어선', priority: 8, heroTheme: 'sunset' },
    actor: { name: '서기', priority: 5 },
    narrative: '노을의 언덕에서 마감의 용과 마주했지만, 기록은 힘이 되어 주었어요.',
    deltas: { will: 2, intellect: 1, fatigue: 2 },
    loot: 'victoryFlag',
    badge: { text: '마감의 용을 상대한 자', priority: 7 },
  },
  {
    id: 'clean',
    label: '정리',
    keywords: ['청소', '빨래', '설거지', '정리', '집안일'],
    narrative: '어질러진 던전을 정화하자, 공간에 좋은 기운이 돌기 시작했습니다.',
    deltas: { recovery: 1, will: 1 },
    loot: 'tidyCharm',
    badge: { text: '정화의 손길', priority: 3 },
  },
  {
    id: 'hardday',
    label: '힘든 하루',
    keywords: ['힘들', '울었', '눈물', '지쳤', '망했', '실패', '엉망', '포기'],
    chipIds: ['tired'],
    narrative: '흔들리는 마음을 안고도 하루의 끝까지 걸어냈어요. 그것만으로 충분한 모험이었습니다.',
    deltas: { emotion: 2, recovery: 1 },
    badge: { text: '그럼에도 걸어간 자', priority: 8 },
  },
];

/** 원문 + 선택 칩에서 활동 힌트를 추출한다. */
export function extractActivities(rawText: string, tags: string[]): ActivityHint[] {
  const hints: ActivityHint[] = [];
  for (const def of ACTIVITIES) {
    const text = (def.negations ?? []).reduce((t, re) => t.replace(re, ' '), rawText);
    // 키워드의 공백은 의도적 — '비 '는 '준비'·'비빔' 같은 오탐을 막는다. trim하지 말 것.
    const keyword = def.keywords.find((k) => text.includes(k));
    const chip = def.chipIds?.find((c) => tags.includes(c));
    if (keyword || chip) {
      hints.push({ id: def.id, label: def.label, matched: keyword?.trim() ?? chip ?? '' });
    }
  }
  return hints;
}

/** 잡힌 활동이 떨어뜨리는 전리품 key. 활동 표 순서, 겹치지 않게. */
export function lootKeysForActivities(hints: ActivityHint[]): LootKey[] {
  const keys: LootKey[] = [];
  for (const def of ACTIVITIES) {
    if (def.loot && hints.some((h) => h.id === def.id) && !keys.includes(def.loot)) {
      keys.push(def.loot);
    }
  }
  return keys;
}

// ── 무드 추론 ────────────────────────────────────────────────

export type MoodTone = 'tired' | 'bright' | 'calm' | 'proud';

export interface MoodHint {
  tone: MoodTone;
  /** 진단이 아닌 부드러운 해석 한 줄 */
  reading: string;
}

/** 감정을 진단하지 않는다 — "기운이 느껴져요" 수준의 부드러운 해석만. */
export function inferMood(rawText: string, moodTags: string[]): MoodHint {
  const tired =
    moodTags.includes('tired') || /피곤|지쳤|힘들|졸려|야근|눈물|울었/.test(rawText);
  const bright = /좋았|행복|신나|재밌|즐거|웃었|설렜/.test(rawText);
  const proud = /해냈|끝냈|완주|성공|합격|드디어/.test(rawText);
  if (proud) {
    return { tone: 'proud', reading: '오늘 기록에서는 단단한 성취의 기운이 느껴져요.' };
  }
  if (tired) {
    return { tone: 'tired', reading: '오늘 기록에서는 조금 지친 기운이 느껴져요. 그래도 끝까지 걸어냈네요.' };
  }
  if (bright) {
    return { tone: 'bright', reading: '오늘 기록에서는 반짝이는 기운이 느껴져요.' };
  }
  return { tone: 'calm', reading: '오늘 기록에서는 잔잔하고 고요한 기운이 느껴져요.' };
}

// ── 보상 계산 ────────────────────────────────────────────────

export const STAT_LABELS: Record<StatKey, string> = {
  health: '체력',
  intellect: '지성',
  emotion: '감성',
  social: '사교',
  will: '의지',
  recovery: '회복',
  luck: '행운',
  fatigue: '피로도',
};

export interface RewardBundle {
  xpGained: number;
  currencyGained: number;
  statDeltas: StatDelta[];
  loot: LootItem[];
}

/** 활동/무드 힌트를 XP·재화·스탯·전리품으로 환산한다. 휴식도 동일하게 보상한다. */
export function calculateRewards(
  activityHints: ActivityHint[],
  moodHint: MoodHint,
  userProfile: UserProfile,
): RewardBundle {
  const totals = new Map<StatKey, number>();
  const loot: LootItem[] = [];

  const defs = activityHints
    .map((h) => ACTIVITIES.find((a) => a.id === h.id))
    .filter((d): d is ActivityDef => !!d);

  for (const def of defs) {
    for (const [key, amount] of Object.entries(def.deltas) as [StatKey, number][]) {
      totals.set(key, (totals.get(key) ?? 0) + amount);
    }
    if (def.loot && !loot.some((l) => l.id === def.loot)) {
      loot.push(makeLoot(def.loot));
    }
  }

  // 아무 활동도 감지되지 않아도 "기록한 것" 자체를 보상한다.
  if (totals.size === 0) {
    totals.set('emotion', 1);
    totals.set('recovery', 1);
  }
  if (moodHint.tone === 'tired' && !totals.has('recovery')) {
    totals.set('recovery', 1);
  }

  const statDeltas: StatDelta[] = [...totals.entries()].map(([key, delta]) => ({
    key,
    label: STAT_LABELS[key],
    delta,
    tone: key === 'fatigue' ? 'effort' : key === 'recovery' ? 'gentle' : 'gain',
  }));
  // 스탯 표준 순서로 정렬 — 피로도는 항상 마지막에, 하루의 결론이 "애썼다"로 끝나도록.
  const order = Object.keys(STAT_LABELS) as StatKey[];
  statDeltas.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));

  const xpGained = 50 + defs.length * 15 + Math.min(userProfile.streakDays, 10) * 2;
  const currencyGained = 60 + defs.length * 20;

  return { xpGained, currencyGained, statDeltas, loot: loot.slice(0, 4) };
}

// ── 제목/서사 조합 ───────────────────────────────────────────

/** 결정적 선택을 위한 간단한 문자열 해시 */
function hashString(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (hash * 31 + text.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

const DEFAULT_PLACES: { name: string; verb: string; heroTheme: HeroTheme }[] = [
  { name: '고요한 초원', verb: '거닌', heroTheme: 'dawn' },
  { name: '작은 별의 마을', verb: '지나온', heroTheme: 'night' },
  { name: '바람의 다리', verb: '건넌', heroTheme: 'sunset' },
];

const CLOSING_LINES: Record<MoodTone, string> = {
  tired: '오늘도 한 걸음, 더욱 단단한 기사가 되었습니다.',
  bright: '반짝이는 하루의 조각들이 모험 일지에 별처럼 박혔습니다.',
  calm: '고요한 하루도, 기록되는 순간 이야기가 됩니다.',
  proud: '오늘의 승리는 조용했지만, 일지에는 크게 남았습니다.',
};

/** 받침 유무에 따라 목적격 조사 을/를 선택 */
function objectParticle(word: string): '을' | '를' {
  const code = word.charCodeAt(word.length - 1);
  if (code < 0xac00 || code > 0xd7a3) return '를';
  return (code - 0xac00) % 28 > 0 ? '을' : '를';
}

function composeTitle(
  defs: ActivityDef[],
  seed: number,
): { title: string; heroTheme: HeroTheme } {
  const place = defs
    .map((d) => d.place)
    .filter((p): p is NonNullable<ActivityDef['place']> => !!p)
    .sort((a, b) => b.priority - a.priority)[0];
  const actor = defs
    .map((d) => d.actor)
    .filter((a): a is NonNullable<ActivityDef['actor']> => !!a)
    .sort((a, b) => b.priority - a.priority)[0];

  const fallbackPlace = DEFAULT_PLACES[seed % DEFAULT_PLACES.length];
  const chosenPlace = place ?? fallbackPlace;
  const chosenActor = actor?.name ?? '조용한 모험가';
  return {
    title: `${chosenPlace.name}${objectParticle(chosenPlace.name)} ${chosenPlace.verb} ${chosenActor}`,
    heroTheme: place?.heroTheme ?? fallbackPlace.heroTheme,
  };
}

function composeBadge(defs: ActivityDef[], hints: ActivityHint[]): string {
  // 특별 조합: 비 + 출퇴근 → 그날의 대표 칭호
  const has = (id: string) => hints.some((h) => h.id === id);
  if (has('rain') && has('commute')) return '비를 뚫고 출근한 자';
  const badge = defs
    .map((d) => d.badge)
    .filter((b): b is NonNullable<ActivityDef['badge']> => !!b)
    .sort((a, b) => b.priority - a.priority)[0];
  return badge?.text ?? '오늘을 기록한 자';
}

function composeNarrative(defs: ActivityDef[], hints: ActivityHint[], mood: MoodHint): string[] {
  const has = (id: string) => hints.some((h) => h.id === id);
  const lines: string[] = [];
  for (const def of defs) {
    if (!def.narrative) continue;
    // 특별 조합: 회의 + 운동은 하나의 회복 서사로 잇는다.
    if (def.id === 'meeting' && has('workout')) {
      lines.push('세 번의 원탁 회의에서 정신력은 흔들렸지만, 밤의 단련장에서 다시 불씨를 피워냈습니다.');
      continue;
    }
    if (def.id === 'workout' && has('meeting')) continue;
    lines.push(def.narrative);
  }
  if (lines.length === 0) {
    lines.push('눈에 띄는 사건은 없었지만, 당신은 오늘이라는 길을 끝까지 걸었습니다.');
  }

  // 마무리 — 기사도의 하루(출퇴근/단련)에는 기사의 다짐으로 맺는다.
  const closing =
    (has('commute') || has('workout')) && mood.tone !== 'bright' && mood.tone !== 'proud'
      ? '오늘도 한 걸음, 더욱 단단한 기사가 되었습니다.'
      : CLOSING_LINES[mood.tone];

  return [...lines.slice(0, 3), closing, '내일의 모험도 당신과 함께할게요.'];
}

// ── 메인 엔트리 ──────────────────────────────────────────────

/**
 * 하루 기록 → 모험 결과.
 * 미래에는 이 함수 본문이 LLM 호출로 교체된다 (시그니처 유지).
 */
export function generateAdventureFromEntry(
  entry: DailyEntry,
  userProfile: UserProfile,
): AdventureResult {
  const seed = hashString(entry.rawText + entry.date);
  const hints = extractActivities(entry.rawText, [...entry.moodTags, ...entry.activityTags]);
  const mood = inferMood(entry.rawText, entry.moodTags);
  const defs = hints
    .map((h) => ACTIVITIES.find((a) => a.id === h.id))
    .filter((d): d is ActivityDef => !!d);

  const { title, heroTheme } = composeTitle(defs, seed);
  const narrative = composeNarrative(defs, hints, mood);
  const rewards = calculateRewards(hints, mood, userProfile);
  const titleBadge = composeBadge(defs, hints);
  const privacyWarnings = detectPrivacyWarnings(entry.rawText);

  return {
    id: `adv-${entry.id}`,
    entryId: entry.id,
    date: entry.date,
    title,
    subtitle: mood.reading,
    narrative,
    statDeltas: rewards.statDeltas,
    xpGained: rewards.xpGained,
    currencyGained: rewards.currencyGained,
    loot: rewards.loot,
    titleBadge,
    privacyWarnings,
    shareCardText: `${title} — ${narrative[0]}`,
    heroTheme,
    visibility: 'private',
  };
}
