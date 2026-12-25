import { hobbiesInText, hobbyOf } from './hobbies';
import { lootWordSlots, saysPartingOrGrief } from './lootWords';
import { detectPrivacyWarnings } from './privacy';
import { streakBonusXp } from './streak';
import { getThemeText, themedLoot } from './themes';
import type { ActivityId, LootSlot, TitleSlot } from './themes/slots';
import type { ThemeText } from './themes/types';
import { doneTextOf, type EntryKind, isUndoneKind, recordIntent } from './undone';
import {
  AdventureResult,
  DailyEntry,
  HeroTheme,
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

/** 보고를 마친 말·보고거리 — "보고 끝", "보고 3건", "보고 준비" */
const REPORT_ENDED = '(?:(?:잘|무사히)\\s)?(?:끝|마[치쳤침무])|완료|준비|때문|자료|\\d+\\s?건|건(?=\\s|$|이|으|도)';
/** 앞에 윗사람이나 보고거리가 있을 때 "보고" 뒤에 올 수 있는 말 */
const REPORTED = `$|[.,!~]|${REPORT_ENDED}|드[렸리려림]|올[렸려리림]|했|함(?![가-힣])|해[서야]?(?=\\s|$)|하[고는며러느기]`;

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
    loot: 'commute',
    badge: { slot: 'commute', priority: 3 },
  },
  {
    id: 'meeting',
    label: '회의',
    keywords: ['회의', '미팅', '발표'],
    // "보고"는 일로 하는 보고만 — "영화 보고", "장 보고 옴", "함께 보고"는 아니다 (시험 lootWords.test.ts).
    // 띄어 쓴 "보고 했다"는 "레시피 보고 했다"와 같은 꼴이라, 앞에 윗사람이나 보고거리가 있을 때만 센다
    phrases: [
      /보고(?:서(?!\s?(?:\S{1,4}\s)?(?:울|웃|눈물|감동))|회|를|드[렸리려림]|한(?=\s|$)|할|했|함(?![가-힣])|해(?=[서야도]?(?:\s|$))|하[고는며러느기]|올[렸려리림])/,
      /(?:업무|주간|월간|일일|분기|실적|성과|결산|매출|예산|출장|회의|경과|구두|서면)\s?보고(?!\s?싶)|중간보고/,
      new RegExp(`(?:임원|대표|팀장|부장|과장|차장|사장|상무|전무|본부장|실장|상사|고객사|거래처|이사(?=님))님?\\s?보고\\s?(?=${REPORTED}|들어[갔가감])`),
      new RegExp(`(?:결과|상황|현황|진행)\\s?보고\\s?(?=${REPORTED})`),
      new RegExp(`(?:^|[.!?\\n]\\s?|(?:오늘은?|오전에?|오후에?|아침에?)\\s)보고\\s?(?=${REPORT_ENDED})`),
      /(?:(?<!함)께|한테|에게)\s?보고(?!\s?(?:싶|배[우운웠]))/,
      /(?<!(?:책|강의|영화|영상|드라마|유튜브|전시|뉴스|기사)(?:를|을)?\s?)보고\s?(?:내용|자료)/,
    ],
    deltas: { fatigue: 2 },
    loot: 'meeting',
    badge: { slot: 'meeting', priority: 4 },
  },
  {
    id: 'meal',
    label: '식사',
    keywords: ['아침밥', '김밥', '맛집', '먹었', '식사', '한 끼', '야식'],
    // 약을 먹은 것은 끼니가 아니다 ("약과 먹었다"·"약밥"은 끼니다)
    negations: [/(?:약(?![과밥간식])|소화제|진통제|해열제|영양제|비타민|유산균)(?:을|를|도|만)?\s?(?:(?:챙겨|미리|또|잘|(?:한|두|세|\d)\s?(?:알|봉지?|포))\s)?먹[가-힣]*/g],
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
    // "일 3시간 함" — 일한 시간을 쓴 기록
    phrases: [/(?:^|\s)일\s?(?:\d+(?:\.\d+)?|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s?시간/],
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
    // 안 힘들었다 · 힘들지 않았다 · 실패 없이 · 포기 안 했다 · 웃겨서·기뻐서 난 눈물 ("안 좋아서 울었다"는 힘든 날이다)
    negations: [
      /(?:^|\s)안\s?힘들[가-힣]*|힘들지\s?(?:는\s?|도\s?)?않[가-힣]*/g,
      /(?:실패|눈물)(?:가|이|는|도)?\s?없[가-힣]*|포기(?:는|하지)?\s?(?:안|않)[가-힣]*/g,
      /(?<!안\s?)(?:웃겨|웃다가?|기뻐|좋아|합격해|감동해|행복해)서?\s?(?:\S{1,4}\s)?(?:울었|눈물)[가-힣]*/g,
    ],
    chipIds: ['tired'],
    deltas: { emotion: 2, recovery: 1 },
    loot: 'hard',
    badge: { slot: 'hard-day', priority: 8 },
  },
];

/** 활동의 반대 뜻 표현을 지운다 (doneText는 안 한 일 마디를 이미 지운 글) */
function negated(def: ActivityDef | undefined, doneText: string): string {
  return (def?.negations ?? []).reduce((t, re) => t.replace(re, ' '), doneText);
}

/**
 * 그 활동을 찾을 글 — 안 한 일 마디("운동 가야 하는데 귀찮아", undone.ts)와 반대 뜻 표현("못 잤다", "쉬고 싶다")을 지운 원문.
 * 피로도가 잠·쉼을 엔진과 같은 기준으로 보게 내보낸다
 */
export function activityText(id: ActivityId, rawText: string): string {
  return negated(
    ACTIVITIES.find((a) => a.id === id),
    doneTextOf(rawText),
  );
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
  const doneText = doneTextOf(rawText);
  const found = ACTIVITIES.map((def) => {
    const text = negated(def, doneText);
    // 키워드의 공백은 의도적 — '비 '는 '준비'·'비빔' 같은 오탐을 막는다. trim하지 말 것.
    const keyword =
      def.keywords.find((k) => text.includes(k)) ?? def.phrases?.map((re) => text.match(re)?.[0]).find(Boolean);
    const chip = def.chipIds?.find((c) => tags.includes(c));
    const time = keyword || chip ? undefined : def.timeWords?.find((w) => text.includes(w));
    return { def, matched: keyword?.trim() ?? chip ?? time, onlyTime: !!time };
  });
  // 때 낱말만 잡힌 활동은 다른 활동 낱말이 없을 때만 — 취미 사전의 취미도 활동이다(요리는 식사와 어울려 빼지 않는다)
  const busy =
    found.some((f) => f.matched && !f.onlyTime) || hobbiesInText(doneText).some((id) => id !== 'cooking');
  return found
    .filter((f) => f.matched && (!f.onlyTime || !busy))
    .map((f) => ({ id: f.def.id, label: f.def.label, matched: f.matched! }));
}

/** 기록 한 건이 떨어뜨리는 전리품 칸 수 */
const MAX_LOOT_SLOTS = 4;
/** 하루 어디에나 있는 칸 — 다른 칸이 넷을 채우면 빠지게 맨 뒤로 보낸다 (출근 없이 되는 날이 드물다) */
const BACKGROUND_SLOTS: readonly LootSlot[] = ['hard', 'commute'];

/** 겹친 칸을 빼고 늘 나오는 칸을 뒤로 */
function orderSlots(slots: readonly LootSlot[]): LootSlot[] {
  const unique = [...new Set(slots)];
  return [
    ...unique.filter((slot) => !BACKGROUND_SLOTS.includes(slot)),
    ...BACKGROUND_SLOTS.filter((slot) => unique.includes(slot)),
  ];
}

/** 잡힌 활동이 떨어뜨리는 전리품 칸. 활동 표 순서(출퇴근·힘든 하루는 뒤), 겹치지 않게. */
export function lootSlotsForActivities(hints: ActivityHint[]): LootSlot[] {
  return orderSlots(
    ACTIVITIES.flatMap((def) => (def.loot && hints.some((h) => h.id === def.id) ? [def.loot] : [])),
  );
}

/**
 * 한 일이 있는 기록의 전리품 칸 — 활동 → 취미 사전 → 전리품 낱말표(lootWords.ts) 차례로 넷까지.
 * 취미와 낱말표는 전리품만 고른다. 활동 표에 낱말을 더하면 경험치·능력치·칭호까지 바뀌기 때문이다.
 * 다투거나 헤어진 날, 누군가를 떠나보낸 날에는 친구 칸을 뺀다. 어느 칸도 없으면 빈 배열이고, 하루 조각은 굴림(lootRoll.ts)이 채운다.
 */
export function lootSlotsForRecord(rawText: string, hints: ActivityHint[]): LootSlot[] {
  const doneText = doneTextOf(rawText);
  return orderSlots([
    ...lootSlotsForActivities(hints),
    ...hobbiesInText(rawText).map((id) => hobbyOf(id).loot),
    ...lootWordSlots(doneText),
  ])
    .filter((slot) => slot !== 'friend' || !saysPartingOrGrief(doneText))
    .slice(0, MAX_LOOT_SLOTS);
}

// ── 한 일이 없는 기록 ─────────────────────────────────────────

/** 한 일이 아닌 활동 — 날씨와 마음. 이것만 잡힌 기록은 한 일이 없는 기록이다 */
const NOT_A_DEED: readonly string[] = ['rain', 'hardday'];

/**
 * 원문 규칙으로 정한 기록 종류 (docs/GAME_SYSTEM.md 23절). 결정기가 정하지 못했을 때 쓴다 — 생각·마음만(thought)은 내지 않는다.
 * 한 일(활동·취미·"면접 봤다"처럼 지난 일)이 하나라도 남으면 한 일 — 지운 마디(안 한 일·앞으로 할 일)가 있으면 섞임.
 * 남은 한 일이 없으면 하기 싫은 마음·해야 할 일·안 한 일은 reluctant, 가는 중·할 거야·하고 싶다는 plan.
 */
export function entryKindByRules(rawText: string, tags: readonly string[] = []): EntryKind {
  const intent = recordIntent(rawText);
  const deeds =
    intent.saidDone ||
    extractActivities(rawText, [...tags]).some((h) => !NOT_A_DEED.includes(h.id)) ||
    hobbiesInText(intent.doneText).length > 0;
  if (deeds) return intent.skipped ? 'mixed' : 'done';
  if (intent.reluctant) return 'reluctant';
  return intent.planned ? 'plan' : 'done';
}

/**
 * 한 일이 없는 기록 — 하기 싫은 마음·해야 할 일·안 한 일·앞으로 할 일만 적었다 ("일 해야 되는데 너무 귀찮다", "스쿼시 치러 갑니다").
 * kind는 결정기가 정한 종류, 없으면 원문 규칙(entryKindByRules). "귀찮았지만 운동했다"는 운동한 기록이다.
 * 이런 기록은 칭호를 주지 않고(titleSlot null), 날씨·마음 밖의 전리품을 떨구지 않는다(settleUndone).
 */
export function isUndoneRecord(rawText: string, tags: readonly string[] = [], kind?: EntryKind): boolean {
  return isUndoneKind(kind ?? entryKindByRules(rawText, tags));
}

/**
 * 전리품을 굴릴 때의 종류 — 원문 규칙이 "한 일"로 본 기록 가운데 안 한 일만 적은 글("청소해야겠다", "수영 못 감")은 할 일로 친다.
 * 경험치·칭호의 종류는 그대로 두고, 빈손 채우기와 ★3만 막는다. "약속 취소"는 그날 있었던 일이라 채운다.
 * 결정기나 계획 답하기("그대로 했어")가 정한 종류(kind)는 그대로 쓴다
 */
export function lootKindOf(rawText: string, tags: readonly string[] = [], kind?: EntryKind): EntryKind {
  if (kind) return kind;
  const { skipped, doneText } = recordIntent(rawText);
  return skipped && doneText.trim() === '' && tags.length === 0 && !/취소/.test(rawText) ? 'plan' : entryKindByRules(rawText, tags);
}

/** 한 일이 없는 기록에서 잡힌 활동 — 날씨·힘든 하루만 남긴다 (결정기가 안 한 일로 본 "스쿼시 치러 감"의 운동은 빼고) */
function undoneHints(hints: ActivityHint[]): ActivityHint[] {
  return hints.filter((h) => NOT_A_DEED.includes(h.id));
}

/**
 * 한 일이 없는 기록이면 칭호를 지우고 전리품은 날씨·힘든 하루 칸만 남긴다.
 * 번역(OpenAI)·번역 묶음이 이야기에 맞춰 고른 칭호·전리품("마감의 용을 상대한 자", 해낸 일 깃발)도 여기서 걷어서
 * 키워드 엔진과 같은 판단을 낸다. kind는 결정기가 정한 종류(없으면 원문 규칙). 한 일이 있는 기록은 그대로 돌려준다.
 */
export function settleUndone<T extends Pick<AdventureResult, 'loot' | 'titleSlot' | 'titleBadge'>>(
  result: T,
  rawText: string,
  tags: readonly string[] = [],
  kind?: EntryKind,
): T {
  if (!isUndoneRecord(rawText, tags, kind)) return result;
  const slots: readonly string[] = lootSlotsForActivities(undoneHints(extractActivities(rawText, [...tags])));
  return { ...result, titleSlot: null, titleBadge: '', loot: result.loot.filter((l) => slots.includes(l.id)) };
}

// ── 무드 추론 ────────────────────────────────────────────────

export type MoodTone = 'tired' | 'bright' | 'calm' | 'proud';

export interface MoodHint {
  tone: MoodTone;
  /** 진단이 아닌 부드러운 해석 한 줄 */
  reading: string;
}

/** 한 일이 없는 기록의 해석 한 줄 — "끝까지 걸어냈네요"처럼 해낸 일로 읽지 않는다 */
const UNDONE_MOOD: Record<'plan' | 'reluctant' | 'thought', MoodHint> = {
  plan: { tone: 'calm', reading: '길을 나서기 전의 한 줄이에요. 다녀오면 또 적어 줘요.' },
  reluctant: { tone: 'tired', reading: '오늘 기록에서는 조금 무거운 마음이 느껴져요. 적어 둔 것만으로 충분해요.' },
  thought: { tone: 'calm', reading: '마음속 생각을 적어 둔 하루예요.' },
};

/**
 * 감정을 진단하지 않는다 — "기운이 느껴져요" 수준의 부드러운 해석만.
 * kind가 한 일이 없는 종류(isUndoneKind)면 그 종류의 한 줄이다
 */
export function inferMood(rawText: string, moodTags: string[], kind: EntryKind = 'done'): MoodHint {
  if (kind === 'plan' || kind === 'reluctant' || kind === 'thought') return UNDONE_MOOD[kind];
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

/**
 * 기록 한 건의 경험치. 숫자는 여기서만 고친다 (docs/GAME_SYSTEM.md 3절·23절).
 * 연속 기록 보너스(streak.ts)는 따로 더한다.
 */
export const RECORD_XP_RULES = {
  /** 기록 한 건의 기본 — "기록한 것" 자체를 보상한다 */
  base: 50,
  /** 잡힌 활동 하나마다 */
  perActivity: 15,
  /**
   * 한 일이 없는 기록(isUndoneRecord — 하기 싫은 마음·해야 할 일·안 한 일·앞으로 할 일·생각만)의 경험치. 활동 몫(날씨·힘든 하루)은 더하지 않는다.
   * 섞인 기록(mixed)은 한 일 마디 몫(base + 활동)에 이만큼을 더한다. 2026-12-10 오너 답 "+10쯤으로" — 모든 생성 경로가 이 값을 쓴다.
   * 할 일 기록이 만든 계획을 끝내면 계획 완수 보너스(plan.ts PLAN_BONUS_RULES)가 따로 붙는다.
   */
  undone: 10,
} as const;

/** 기록 종류별 기록 경험치 (연속 기록 보너스 빼고) — 한 일은 base + 활동, 한 일이 없으면 undone, 섞이면 둘 다 */
export function recordXpFor(kind: EntryKind, activityCount: number): number {
  if (isUndoneKind(kind)) return RECORD_XP_RULES.undone;
  const done = RECORD_XP_RULES.base + activityCount * RECORD_XP_RULES.perActivity;
  return kind === 'mixed' ? done + RECORD_XP_RULES.undone : done;
}

export interface RewardBundle {
  xpGained: number;
  currencyGained: number;
  statDeltas: StatDelta[];
}

/**
 * 활동/무드 힌트를 XP·재화·스탯으로 환산한다. 휴식도 동일하게 보상한다 (전리품은 lootSlotsForRecord).
 * 테마는 이름표(능력치 이름)만 정한다 — 숫자·키는 테마와 무관하다.
 */
export function calculateRewards(
  activityHints: ActivityHint[],
  moodHint: MoodHint,
  userProfile: Pick<UserProfile, 'streakDays'>,
  theme: ThemeText = getThemeText(null),
  kind: EntryKind = 'done',
): RewardBundle {
  const totals = new Map<StatKey, number>();

  const defs = activityHints
    .map((h) => ACTIVITIES.find((a) => a.id === h.id))
    .filter((d): d is ActivityDef => !!d);

  for (const def of defs) {
    for (const [key, amount] of Object.entries(def.deltas) as [StatKey, number][]) {
      totals.set(key, (totals.get(key) ?? 0) + amount);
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

  const xpGained = recordXpFor(kind, defs.length) + streakBonusXp(userProfile.streakDays);
  const currencyGained = 60 + defs.length * 20;

  return { xpGained, currencyGained, statDeltas };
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
  kind: EntryKind,
): string[] {
  // 한 일이 없는 기록 — 머뭇거린 하루·나서기 전·생각만 적은 하루로 쓴다
  // (날씨·힘든 하루 줄도 "통과했다"로 읽히지 않게 쓰지 않는다)
  const undoneLine =
    kind === 'plan' ? theme.engine.planDay : kind === 'thought' ? theme.engine.thoughtDay : kind === 'reluctant' ? theme.engine.undoneDay : null;
  if (undoneLine) return [undoneLine, theme.engine.closings.calm, theme.engine.signOff];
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
  // 결정기가 정한 종류가 있으면 그 값, 없으면 원문 규칙 (docs/GAME_SYSTEM.md 23절)
  const kind = entry.kind ?? entryKindByRules(entry.rawText, tags);
  const undone = isUndoneKind(kind);
  const found = extractActivities(entry.rawText, tags);
  const hints = undone ? undoneHints(found) : found;
  const mood = inferMood(entry.rawText, entry.moodTags, kind);
  const defs = hints
    .map((h) => ACTIVITIES.find((a) => a.id === h.id))
    .filter((d): d is ActivityDef => !!d);

  // 한 일이 없는 기록은 무대·주인공도 잡힌 활동("비의 성채를 통과한")으로 고르지 않는다
  const { title, heroTheme } = composeTitle(undone ? [] : defs, seed, theme);
  const narrative = composeNarrative(defs, hints, mood, theme, entry.rawText, tags, kind);
  const rewards = calculateRewards(hints, mood, userProfile, theme, kind);
  // 전리품은 칸까지만 — 빈손 채우기·희귀도·변형은 저장하는 쪽이 마지막에 굴린다 (lootRoll.ts)
  const lootSlots = undone ? lootSlotsForActivities(hints) : lootSlotsForRecord(entry.rawText, hints);
  // 한 일이 없는 기록은 칭호가 없다
  const titleSlot = undone ? null : titleSlotForActivities(hints);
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
    loot: lootSlots.map((slot) => themedLoot(slot, 1, theme)),
    titleSlot,
    titleBadge: titleSlot ? theme.titles[titleSlot] : '',
    privacyWarnings,
    shareCardText: `${title} — ${narrative[0]}`,
    heroTheme,
    visibility: 'private',
  };
}
