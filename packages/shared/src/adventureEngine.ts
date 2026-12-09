import { hobbiesInText } from './hobbies';
import { detectPrivacyWarnings } from './privacy';
import { streakBonusXp } from './streak';
import { getThemeText, themedLoot } from './themes';
import type { ActivityId, LootSlot, TitleSlot } from './themes/slots';
import type { ThemeText } from './themes/types';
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
 *   generateAdventureFromEntry(entry, userProfile, theme) → AdventureResult
 *
 * 규칙(어느 활동이 잡히는지, 무엇을 주는지, 우선순위)은 여기 고정이고 모든 테마가 같다.
 * 문장(무대·주인공·서사·칭호·이름표)은 테마 글(ThemeText)에서 꺼낸다 — 테마가 보상을 바꿀 수 없다.
 */

// ── 활동 감지 ────────────────────────────────────────────────

export interface ActivityHint {
  id: string;
  label: string;
  matched: string;
}

interface ActivityDef {
  id: ActivityId;
  label: string;
  keywords: string[];
  /**
   * 키워드를 찾기 전에 원문에서 지우는 반대 뜻 표현 ("못 잤다", "쉬고 싶다").
   * 키워드가 '잤'처럼 활용 어간이라 부정문에도 걸리기 때문에 둔다.
   */
  negations?: RegExp[];
  /** 키워드처럼 잡는 표현 (띄어쓰기·조사가 갈리는 것) */
  phrases?: RegExp[];
  /**
   * 때를 말하는 낱말 ("점심", "저녁"). 다른 활동 낱말(활동 표의 키워드·취미 사전)이 하나도 없을 때만 이 활동으로 본다 —
   * "점심에 회사 근처 산책", "저녁에 스트레칭"은 그때 한 일이 주인공이다 (2026-12-09 점검)
   */
  timeWords?: string[];
  /** 무드/활동 칩 id와 매칭 */
  chipIds?: string[];
  /** 제목의 무대 후보 ("비의 성채를 통과한 ..."). 이름·동사는 테마 engine.places */
  place?: { priority: number; heroTheme: HeroTheme };
  /** 제목의 주인공 후보. 이름은 테마 engine.actors */
  actor?: { priority: number };
  deltas: Partial<Record<StatKey, number>>;
  loot?: LootSlot;
  badge?: { slot: TitleSlot; priority: number };
}

const ACTIVITIES: ActivityDef[] = [
  {
    id: 'rain',
    label: '비',
    keywords: ['비 ', '비를', '비가', '비 맞', '우산', '장마', '소나기', '빗속'],
    place: { priority: 10, heroTheme: 'rain' },
    deltas: { will: 1 },
    loot: 'rain',
  },
  {
    id: 'commute',
    label: '출퇴근',
    keywords: ['출근', '퇴근', '지하철', '버스', '통근', '출장'],
    actor: { priority: 10 },
    deltas: { health: 1, will: 1, fatigue: 1 },
    badge: { slot: 'commute', priority: 3 },
  },
  {
    id: 'meeting',
    label: '회의',
    keywords: ['회의', '미팅', '발표', '보고'],
    deltas: { fatigue: 2 },
    loot: 'meeting',
    badge: { slot: 'meeting', priority: 4 },
  },
  {
    id: 'meal',
    label: '식사',
    keywords: ['아침밥', '김밥', '맛집', '먹었', '식사', '한 끼', '야식'],
    // "저녁 먹고", "점심은 국밥먹엇고", "저녁은 챙겨 먹음", "점심밥" — 때 낱말 뒤 가까이에 먹는 말이 오면 식사다
    phrases: [/(?:점심|저녁)[^,.!?\n]{0,8}?(?:먹|드셨|드시|밥)/],
    timeWords: ['저녁', '점심'],
    deltas: { recovery: 1 },
    loot: 'meal',
  },
  {
    id: 'workout',
    label: '운동',
    keywords: ['헬스', '운동', '요가', '러닝', '달리기', '뛰었', '달렸', '조깅', '수영', '등산', '필라테스'],
    chipIds: ['workout'],
    place: { priority: 6, heroTheme: 'sunset' },
    actor: { priority: 6 },
    deltas: { health: 1, will: 1, fatigue: 1 },
    loot: 'workout',
    badge: { slot: 'workout', priority: 5 },
  },
  {
    id: 'cafe',
    label: '카페',
    keywords: ['카페', '커피', '라떼', '아메리카노'],
    chipIds: ['cafe'],
    deltas: { emotion: 1, recovery: 1 },
    loot: 'cafe',
    badge: { slot: 'cafe', priority: 2 },
  },
  {
    id: 'friend',
    label: '친구',
    keywords: ['친구', '동료', '모임', '수다', '만났', '만나서'],
    chipIds: ['friend'],
    place: { priority: 5, heroTheme: 'night' },
    actor: { priority: 5 },
    deltas: { social: 2, emotion: 1 },
    loot: 'friend',
    badge: { slot: 'friend', priority: 5 },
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
    // 'sleep'·'rest'는 계획 칩 — "잠"·"쉬기"처럼 짧은 제목의 계획을 그대로 했어로 남긴 기록도 잠·쉼이다 (plan.ts)
    chipIds: ['tired', 'sleep', 'rest'],
    place: { priority: 7, heroTheme: 'forest' },
    actor: { priority: 4 },
    deltas: { recovery: 2, emotion: 1 },
    loot: 'rest',
    badge: { slot: 'rest', priority: 6 },
  },
  {
    id: 'study',
    label: '공부',
    keywords: ['공부', '강의', '독서', '책 읽', '과제', '시험', '스터디'],
    place: { priority: 6, heroTheme: 'dawn' },
    actor: { priority: 6 },
    deltas: { intellect: 2, fatigue: 1 },
    loot: 'study',
    badge: { slot: 'study', priority: 4 },
  },
  {
    id: 'work',
    label: '업무',
    keywords: ['야근', '업무', '마감', '프로젝트', '일이 많', '일했'],
    // 계획 칩 — "일"·"근무" 같은 짧은 제목의 계획을 그대로 했어로 남긴 기록도 업무다 (plan.ts)
    chipIds: ['work'],
    place: { priority: 8, heroTheme: 'sunset' },
    actor: { priority: 5 },
    deltas: { will: 2, intellect: 1, fatigue: 2 },
    loot: 'done',
    badge: { slot: 'work', priority: 7 },
  },
  {
    id: 'clean',
    label: '정리',
    keywords: ['청소', '빨래', '설거지', '정리', '집안일'],
    deltas: { recovery: 1, will: 1 },
    loot: 'tidy',
    badge: { slot: 'tidy', priority: 3 },
  },
  {
    id: 'hardday',
    label: '힘든 하루',
    keywords: ['힘들', '울었', '눈물', '지쳤', '망했', '실패', '엉망', '포기'],
    chipIds: ['tired'],
    deltas: { emotion: 2, recovery: 1 },
    badge: { slot: 'hard-day', priority: 8 },
  },
];

/** 그 활동의 반대 뜻 표현("못 잤다", "쉬고 싶다")을 지운 원문 — 피로도가 잠·쉼을 엔진과 같은 기준으로 보게 */
export function activityText(id: ActivityId, rawText: string): string {
  const def = ACTIVITIES.find((a) => a.id === id);
  return (def?.negations ?? []).reduce((t, re) => t.replace(re, ' '), rawText);
}

/** 쉼 활동 낱말 중 잠 — 잠·쉼 첫 문장(engine.restOpenings)에서 잔 날과 쉰 날을 가른다 */
const SLEEP_KEYWORDS = ['잤', '푹 자', '일찍 자', '잠들었', '낮잠', '늦잠', '꿀잠', '숙면'];

/**
 * 원문에 잠·쉼 낱말이 있으면 그 갈래 ("못 잤다"·"쉬고 싶다" 같은 반대 뜻은 지우고 본다).
 * 낱말이 없으면 계획 칩('sleep'·'rest')이 정한다 — "잠" 계획도 잔 기록처럼 연다.
 * 지침 칩만으로 잡힌 쉼("야근하고 울었다" + 지침)은 null — 쉬었다고 쓰지 않았다
 */
function restOpeningKind(rawText: string, tags: readonly string[]): 'sleep' | 'rest' | null {
  const text = activityText('rest', rawText);
  const rest = ACTIVITIES.find((a) => a.id === 'rest')!;
  if (rest.keywords.some((k) => text.includes(k))) {
    return SLEEP_KEYWORDS.some((k) => text.includes(k)) ? 'sleep' : 'rest';
  }
  return tags.includes('sleep') ? 'sleep' : tags.includes('rest') ? 'rest' : null;
}

/** 원문 + 선택 칩에서 활동 힌트를 추출한다. */
export function extractActivities(rawText: string, tags: string[]): ActivityHint[] {
  const found = ACTIVITIES.map((def) => {
    const text = activityText(def.id, rawText);
    // 키워드의 공백은 의도적 — '비 '는 '준비'·'비빔' 같은 오탐을 막는다. trim하지 말 것.
    const keyword =
      def.keywords.find((k) => text.includes(k)) ?? def.phrases?.map((re) => text.match(re)?.[0]).find(Boolean);
    const chip = def.chipIds?.find((c) => tags.includes(c));
    const time = keyword || chip ? undefined : def.timeWords?.find((w) => text.includes(w));
    return { def, matched: keyword?.trim() ?? chip ?? time, onlyTime: !!time };
  });
  // 때 낱말만 잡힌 활동은 다른 활동 낱말이 없을 때만 — 취미 사전의 취미도 활동이다(요리는 식사와 어울려 빼지 않는다)
  const busy =
    found.some((f) => f.matched && !f.onlyTime) || hobbiesInText(rawText).some((id) => id !== 'cooking');
  return found
    .filter((f) => f.matched && (!f.onlyTime || !busy))
    .map((f) => ({ id: f.def.id, label: f.def.label, matched: f.matched! }));
}

/** 잡힌 활동이 떨어뜨리는 전리품 칸. 활동 표 순서, 겹치지 않게. */
export function lootSlotsForActivities(hints: ActivityHint[]): LootSlot[] {
  const slots: LootSlot[] = [];
  for (const def of ACTIVITIES) {
    if (def.loot && hints.some((h) => h.id === def.id) && !slots.includes(def.loot)) {
      slots.push(def.loot);
    }
  }
  return slots;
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

/** 능력치 표준 순서 — 피로도는 항상 마지막 */
export const STAT_KEYS: readonly StatKey[] = [
  'health',
  'intellect',
  'emotion',
  'social',
  'will',
  'recovery',
  'luck',
  'fatigue',
];

export interface RewardBundle {
  xpGained: number;
  currencyGained: number;
  statDeltas: StatDelta[];
  loot: LootItem[];
}

/**
 * 활동/무드 힌트를 XP·재화·스탯·전리품으로 환산한다. 휴식도 동일하게 보상한다.
 * 테마는 이름표(능력치 이름·전리품 이름)만 정한다 — 숫자·키·칸은 테마와 무관하다.
 */
export function calculateRewards(
  activityHints: ActivityHint[],
  moodHint: MoodHint,
  userProfile: Pick<UserProfile, 'streakDays'>,
  theme: ThemeText = getThemeText(null),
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
      loot.push(themedLoot(def.loot, 1, theme));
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
    label: theme.stats[key],
    delta,
    tone: key === 'fatigue' ? 'effort' : key === 'recovery' ? 'gentle' : 'gain',
  }));
  // 스탯 표준 순서로 정렬 — 피로도는 항상 마지막에, 하루의 결론이 "애썼다"로 끝나도록.
  statDeltas.sort((a, b) => STAT_KEYS.indexOf(a.key) - STAT_KEYS.indexOf(b.key));

  const xpGained = 50 + defs.length * 15 + streakBonusXp(userProfile.streakDays);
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

/** 무대가 잡히지 않은 날의 장면 분위기. 이름·동사는 테마 engine.defaultPlaces의 같은 자리 */
const DEFAULT_PLACE_THEMES: readonly [HeroTheme, HeroTheme, HeroTheme] = ['dawn', 'night', 'sunset'];

/** 받침 유무에 따라 목적격 조사 을/를 선택 */
function objectParticle(word: string): '을' | '를' {
  const code = word.charCodeAt(word.length - 1);
  if (code < 0xac00 || code > 0xd7a3) return '를';
  return (code - 0xac00) % 28 > 0 ? '을' : '를';
}

function composeTitle(
  defs: ActivityDef[],
  seed: number,
  theme: ThemeText,
): { title: string; heroTheme: HeroTheme } {
  const placeDef = defs
    .filter((d) => d.place)
    .sort((a, b) => b.place!.priority - a.place!.priority)[0];
  const actorDef = defs
    .filter((d) => d.actor)
    .sort((a, b) => b.actor!.priority - a.actor!.priority)[0];

  const fallback = seed % DEFAULT_PLACE_THEMES.length;
  const chosenPlace = placeDef
    ? theme.engine.places[placeDef.id as keyof ThemeText['engine']['places']]
    : theme.engine.defaultPlaces[fallback];
  const chosenActor = actorDef
    ? theme.engine.actors[actorDef.id as keyof ThemeText['engine']['actors']]
    : theme.engine.defaultActor;
  return {
    title: `${chosenPlace.name}${objectParticle(chosenPlace.name)} ${chosenPlace.verb} ${chosenActor}`,
    heroTheme: placeDef?.place?.heroTheme ?? DEFAULT_PLACE_THEMES[fallback],
  };
}

/** 그날의 칭호 칸. 비 + 출퇴근은 특별 조합, 아무것도 없으면 'recorded' */
export function titleSlotForActivities(hints: ActivityHint[]): TitleSlot {
  const has = (id: string) => hints.some((h) => h.id === id);
  if (has('rain') && has('commute')) return 'rain-commute';
  const badge = hints
    .map((h) => ACTIVITIES.find((a) => a.id === h.id)?.badge)
    .filter((b): b is NonNullable<ActivityDef['badge']> => !!b)
    .sort((a, b) => b.priority - a.priority)[0];
  return badge?.slot ?? 'recorded';
}

function composeNarrative(
  defs: ActivityDef[],
  hints: ActivityHint[],
  mood: MoodHint,
  theme: ThemeText,
  rawText: string,
  tags: readonly string[],
): string[] {
  const has = (id: string) => hints.some((h) => h.id === id);
  // 잠·쉼 기록은 잠·쉼 첫 문장으로 연다 — 활동 표 차례로는 "퇴근하고 푹 잤다"가 출퇴근 줄로 시작했다 (2026-12-10 점검)
  const restKind = has('rest') ? restOpeningKind(rawText, tags) : null;
  const lines: string[] = restKind ? [theme.engine.restOpenings[restKind]] : [];
  for (const def of defs) {
    // 특별 조합: 회의 + 운동은 하나의 회복 서사로 잇는다.
    if (def.id === 'meeting' && has('workout')) {
      lines.push(theme.engine.meetingAndWorkout);
      continue;
    }
    if (def.id === 'workout' && has('meeting')) continue;
    lines.push(theme.engine.narratives[def.id]);
  }
  if (lines.length === 0) {
    lines.push(theme.engine.emptyDay);
  }

  // 마무리 — 애쓴 하루(출퇴근/단련)에는 다짐으로 맺는다.
  const closing =
    (has('commute') || has('workout')) && mood.tone !== 'bright' && mood.tone !== 'proud'
      ? theme.engine.effortClosing
      : theme.engine.closings[mood.tone];

  return [...lines.slice(0, 3), closing, theme.engine.signOff];
}

// ── 메인 엔트리 ──────────────────────────────────────────────

/**
 * 하루 기록 → 모험 결과. theme은 문장과 이름표만 정한다 (기본 노말).
 * 미래에는 이 함수 본문이 LLM 호출로 교체된다 (시그니처 유지).
 */
export function generateAdventureFromEntry(
  entry: DailyEntry,
  userProfile: Pick<UserProfile, 'streakDays'>,
  theme: ThemeText = getThemeText(null),
): AdventureResult {
  const seed = hashString(entry.rawText + entry.date);
  const tags = [...entry.moodTags, ...entry.activityTags];
  const hints = extractActivities(entry.rawText, tags);
  const mood = inferMood(entry.rawText, entry.moodTags);
  const defs = hints
    .map((h) => ACTIVITIES.find((a) => a.id === h.id))
    .filter((d): d is ActivityDef => !!d);

  const { title, heroTheme } = composeTitle(defs, seed, theme);
  const narrative = composeNarrative(defs, hints, mood, theme, entry.rawText, tags);
  const rewards = calculateRewards(hints, mood, userProfile, theme);
  const titleSlot = titleSlotForActivities(hints);
  const privacyWarnings = detectPrivacyWarnings(entry.rawText);

  return {
    id: `adv-${entry.id}`,
    entryId: entry.id,
    date: entry.date,
    themeId: theme.id,
    title,
    subtitle: mood.reading,
    narrative,
    statDeltas: rewards.statDeltas,
    xpGained: rewards.xpGained,
    ...(streakBonusXp(userProfile.streakDays) > 0 ? { streakBonusXp: streakBonusXp(userProfile.streakDays) } : {}),
    currencyGained: rewards.currencyGained,
    loot: rewards.loot,
    titleSlot,
    titleBadge: theme.titles[titleSlot],
    privacyWarnings,
    shareCardText: `${title} — ${narrative[0]}`,
    heroTheme,
    visibility: 'private',
  };
}
