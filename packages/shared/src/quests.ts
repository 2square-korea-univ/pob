import { extractActivities } from './adventureEngine';
import { type HobbyId, hobbyOf } from './hobbies';
import { classifyRecord } from './heroMood';
import type { PlanActKey } from './plan';
import type { ThemeId, ThemeText } from './themes/types';
import type { StatKey } from './types';

/**
 * 퀘스트 — 기록을 보고 주는 작고 다정한 다음 걸음 (docs/GAME_SYSTEM.md 19절).
 * 서버(판 고르기·달성 판정)와 앱(그리기)이 같은 칸·같은 신호를 쓴다.
 *
 * 저장은 칸 id(QuestSlot)로, 이름·한 줄 설명은 그릴 때 받은 때의 테마(ThemeText.quests)에서 찾는다.
 * 칸 id는 저장 키라 이름을 바꾸거나 지우지 않는다.
 */

// ── 결 ────────────────────────────────────────────────────────

/** continue 이어 가기, care 돌보기, widen 넓히기, easy 첫걸음 (기록이 적은 사람) */
export const QUEST_KINDS = ['continue', 'care', 'widen', 'easy'] as const;
export type QuestKind = (typeof QUEST_KINDS)[number];

// ── 신호: 기록 한 건이 무엇을 한 날인지 ──────────────────────────

/**
 * move 몸을 움직임, rest 쉼·잠, meal 끼니, cafe 카페·차, friend 사람과 함께, study 공부·독서, tidy 정리,
 * work 업무·회의 (판을 고를 때 "업무가 몰렸는지"만 본다 — 퀘스트로 권하지 않는다)
 */
export const QUEST_SIGNALS = ['move', 'rest', 'meal', 'cafe', 'friend', 'study', 'tidy', 'work'] as const;
export type QuestSignal = (typeof QUEST_SIGNALS)[number];

/** 키워드 엔진 활동 → 신호 */
const ACTIVITY_SIGNAL: Readonly<Record<string, QuestSignal>> = {
  workout: 'move',
  rest: 'rest',
  meal: 'meal',
  cafe: 'cafe',
  friend: 'friend',
  study: 'study',
  clean: 'tidy',
  work: 'work',
  meeting: 'work',
};

/** 모습 분류(걷기·산책·밥 같은 엔진 밖 낱말도 본다) → 신호 */
const MOOD_KIND_SIGNAL: Readonly<Record<string, QuestSignal>> = {
  exercise: 'move',
  meal: 'meal',
  work: 'work',
  rest: 'rest',
};

/**
 * 키워드 엔진의 친구 낱말(친구·동료·모임·수다·만났)에 없는 "누군가와 함께". 넓히기 퀘스트가 둘이 함께 한 일을 권해서
 * 가족·짝과 한 일도 알아보게 둔다. 보상 계산은 건드리지 않으려고 여기 따로 둔다 (모습 분류의 EXTRA와 같은 까닭).
 */
const TOGETHER = /같이|함께|가족|엄마|아빠|동생|언니|오빠|누나|형이랑|형하고|데이트|애인|남자친구|여자친구|남친|여친/;

/** 능력치 결정 값이 이만큼 오르면 그 신호로 본다 (결정기가 키워드 밖의 쉼·걷기·만남을 알아본 날) */
export const QUEST_STAT_SIGNAL_MIN = 3;
const STAT_SIGNAL: Partial<Record<StatKey, QuestSignal>> = {
  health: 'move',
  recovery: 'rest',
  social: 'friend',
};

export interface QuestRecordInput {
  /** 원문 — 소유자 기기·서버 안에서만 읽는다 */
  rawText: string;
  /** moodTags + activityTags */
  tags?: readonly string[];
  /** 그 기록의 능력치 증감 (결정기 값, 넘겼으면 키워드 엔진 값) */
  statDeltas?: readonly { key: StatKey; delta: number }[];
}

/** 기록 한 건의 신호 (겹치지 않게, QUEST_SIGNALS 차례) */
export function questSignalsOf(record: QuestRecordInput): QuestSignal[] {
  const tags = [...(record.tags ?? [])];
  const found = new Set<QuestSignal>();
  for (const hint of extractActivities(record.rawText, tags)) {
    const signal = ACTIVITY_SIGNAL[hint.id];
    if (signal) found.add(signal);
  }
  for (const kind of classifyRecord({ id: '', date: '', rawText: record.rawText, tags }).kinds) {
    const signal = MOOD_KIND_SIGNAL[kind];
    if (signal) found.add(signal);
  }
  if (TOGETHER.test(record.rawText)) found.add('friend');
  for (const { key, delta } of record.statDeltas ?? []) {
    const signal = STAT_SIGNAL[key];
    if (signal && delta >= QUEST_STAT_SIGNAL_MIN) found.add(signal);
  }
  return QUEST_SIGNALS.filter((s) => found.has(s));
}

// ── 칸 ────────────────────────────────────────────────────────

export const QUEST_SLOTS = [
  // 첫걸음
  'one-line',
  'two-days',
  // 이어 가기
  'again-move',
  'again-study',
  'again-friend',
  'again-cafe',
  'again-tidy',
  // 돌보기
  'rest-well',
  'short-walk',
  'warm-meal',
  'cafe-break',
  'talk-friend',
  // 넓히기
  'move-together',
  'learn-together',
  'cafe-reading',
  'meal-together',
  'tidy-then-rest',
] as const;
export type QuestSlot = (typeof QUEST_SLOTS)[number];

export interface QuestSlotDef {
  kind: QuestKind;
  /** 맞는 기록의 신호 — 모두 있어야 한다. 비었으면 어떤 기록이든 */
  needs: readonly QuestSignal[];
  /** 몇 날 맞는 기록이 있어야 달성인지 (하루에 한 번까지 센다) */
  target: number;
  /** 이어 가기·넓히기: 이 신호를 한 사람에게 준다 */
  bases?: readonly QuestSignal[];
}

export const QUEST_SLOT_DEFS: Readonly<Record<QuestSlot, QuestSlotDef>> = {
  'one-line': { kind: 'easy', needs: [], target: 1 },
  'two-days': { kind: 'easy', needs: [], target: 2 },
  'again-move': { kind: 'continue', needs: ['move'], target: 1, bases: ['move'] },
  'again-study': { kind: 'continue', needs: ['study'], target: 1, bases: ['study'] },
  'again-friend': { kind: 'continue', needs: ['friend'], target: 1, bases: ['friend'] },
  'again-cafe': { kind: 'continue', needs: ['cafe'], target: 1, bases: ['cafe'] },
  'again-tidy': { kind: 'continue', needs: ['tidy'], target: 1, bases: ['tidy'] },
  'rest-well': { kind: 'care', needs: ['rest'], target: 1 },
  'short-walk': { kind: 'care', needs: ['move'], target: 1 },
  'warm-meal': { kind: 'care', needs: ['meal'], target: 1 },
  'cafe-break': { kind: 'care', needs: ['cafe'], target: 1 },
  'talk-friend': { kind: 'care', needs: ['friend'], target: 1 },
  'move-together': { kind: 'widen', needs: ['move', 'friend'], target: 1, bases: ['move', 'friend'] },
  'learn-together': { kind: 'widen', needs: ['study', 'friend'], target: 1, bases: ['study'] },
  'cafe-reading': { kind: 'widen', needs: ['cafe', 'study'], target: 1, bases: ['cafe'] },
  'meal-together': { kind: 'widen', needs: ['meal', 'friend'], target: 1, bases: ['meal'] },
  'tidy-then-rest': { kind: 'widen', needs: ['tidy', 'rest'], target: 1, bases: ['tidy'] },
};

export function isQuestSlot(value: unknown): value is QuestSlot {
  return typeof value === 'string' && (QUEST_SLOTS as readonly string[]).includes(value);
}

/** 이 신호의 기록이 이 칸에 맞는지 */
export function questMatches(slot: QuestSlot, signals: readonly QuestSignal[]): boolean {
  return QUEST_SLOT_DEFS[slot].needs.every((s) => signals.includes(s));
}

// ── 계획에 넣기 (GAME_SYSTEM 19절) ─────────────────────────────

/**
 * 퀘스트를 계획에 넣을 때의 계획 칸 — 계획 활동, 저장할 보통 말 제목(테마와 상관없이), 오늘 칸에 넣을 때 기본 길이.
 * "그대로 했어"면 이 제목이 기록 한 줄이 된다 — 그래서 판타지 이름이 아니라 한 일을 그대로 쓴다.
 * 제목은 현실 행동이라 화면에는 그리지 않는다 — 퀘스트가 판에 있는 동안 계획 탭은 퀘스트 이름으로 그린다(앱 planName).
 * 첫걸음은 어떤 기록이든 끝나서 계획이 필요 없다 — 계획에 넣지 않는다.
 */
export interface QuestPlan {
  act: PlanActKey;
  title: string;
  minutes: number;
}

export const QUEST_PLAN: Readonly<Partial<Record<QuestSlot, QuestPlan>>> = {
  'again-move': { act: 'walk', title: '가볍게 몸 움직이기', minutes: 30 },
  'again-study': { act: 'study', title: '공부하기', minutes: 30 },
  'again-friend': { act: 'meet', title: '사람 만나기', minutes: 60 },
  'again-cafe': { act: 'other', title: '카페 들르기', minutes: 30 },
  'again-tidy': { act: 'other', title: '방 정리하기', minutes: 30 },
  'rest-well': { act: 'rest', title: '푹 쉬기', minutes: 60 },
  'short-walk': { act: 'walk', title: '동네 한 바퀴 걷기', minutes: 30 },
  'warm-meal': { act: 'meal', title: '따뜻한 밥 챙겨 먹기', minutes: 30 },
  'cafe-break': { act: 'other', title: '카페에서 한 잔', minutes: 30 },
  'talk-friend': { act: 'meet', title: '친구랑 수다', minutes: 30 },
  'move-together': { act: 'walk', title: '같이 걷기', minutes: 30 },
  'learn-together': { act: 'study', title: '같이 공부하기', minutes: 60 },
  'cafe-reading': { act: 'study', title: '카페에서 책 읽기', minutes: 60 },
  'meal-together': { act: 'meal', title: '같이 밥 먹기', minutes: 60 },
  'tidy-then-rest': { act: 'rest', title: '정리하고 쉬기', minutes: 60 },
};

/** 이 퀘스트를 계획에 넣을 수 있으면 그 계획 칸 */
export function questPlanOf(slot: QuestSlot): QuestPlan | null {
  return QUEST_PLAN[slot] ?? null;
}

/**
 * 퀘스트를 넣은 계획을 "그대로 했어"로 남긴 기록의 activityTags 꼬리표 ('quest:<퀘스트 id>').
 * 그 기록이 보통 기록 흐름을 탈 때 이 퀘스트는 신호와 상관없이 맞는 기록으로 센다 — 계획한 그 일을 했다고 답했으니.
 */
export const QUEST_RECORD_TAG_PREFIX = 'quest:';

export function questRecordTag(questId: string): string {
  return `${QUEST_RECORD_TAG_PREFIX}${questId}`;
}

/** 기록 꼬리표에서 계획대로 한 퀘스트 id */
export function questIdsOfTags(tags: readonly string[]): string[] {
  return tags.flatMap((t) => (t.startsWith(QUEST_RECORD_TAG_PREFIX) && t.length > QUEST_RECORD_TAG_PREFIX.length ? [t.slice(QUEST_RECORD_TAG_PREFIX.length)] : []));
}

// ── 숫자 ──────────────────────────────────────────────────────

export interface QuestBonus {
  xp: number;
  stardust: number;
}

/** 달성 보너스 — 모든 퀘스트가 같다 (쉬기와 달리기가 같은 값). 능력치는 올리지 않는다 */
export const QUEST_BONUS: QuestBonus = { xp: 20, stardust: 30 };

/** 숫자는 여기서만 고친다 */
export const QUEST_RULES = {
  /** 한 번에 보이는 퀘스트 수 */
  boardSize: 3,
  /** 기간 (받은 날 포함) */
  days: 7,
  /** 기록이 적은지 보는 창과, 그 안에서 기록한 날이 이보다 적으면 첫걸음 */
  fewWindowDays: 14,
  fewBelowDays: 3,
  /** 이어 가기 바탕을 보는 창 */
  continueWindowDays: 7,
  /** 넓히기 바탕을 보는 창과, 그 안에서 이만큼 한 일 */
  widenWindowDays: 30,
  widenMinDays: 2,
  /** 업무가 몰렸는지 보는 창과, 그 안 업무 기록한 날 (그리고 기록한 날의 절반 넘음) */
  workWindowDays: 7,
  workMinDays: 2,
  /** 숨기거나 바꾸거나 기간이 지난 칸을 다시 주지 않는 날 수 */
  cooldownDays: 14,
  /** 달성한 칸을 다시 주지 않는 날 수 (다음 날은 새 것으로) */
  completedCooldownDays: 2,
} as const;

// ── API 모양 ─────────────────────────────────────────────────

/** 판에 보이는 퀘스트 하나 (GET /me/quests) */
export interface Quest {
  id: string;
  slot: QuestSlot;
  kind: QuestKind;
  /** 받은 때의 테마 — 이름·한 줄은 이 테마로 그린다 */
  themeId: ThemeId;
  /** 판에는 진행 중이거나 오늘 달성한 것만 보인다 */
  status: 'active' | 'completed';
  /** 맞는 기록을 센 날 수 */
  progress: number;
  target: number;
  /** 이어 가기·넓히기를 준 까닭 (그 사람이 해 온 일). 첫걸음·돌보기는 null */
  basis: QuestSignal | null;
  /** 넓히기를 그 사람의 숙련도에서 골랐으면 그 취미 — 까닭 한 줄이 "러닝 Lv 3에서 이어지는 길"이 된다 */
  basisSkill: HobbyId | null;
  bonus: QuestBonus;
  /** 받은 날·마지막 날 (yyyy-mm-dd, 마지막 날 포함 7일) */
  issuedOn: string;
  endsOn: string;
  completedAt: string | null;
}

export interface QuestBoard {
  quests: Quest[];
  /** 오늘 "다른 걸로"를 아직 안 썼다 (하루에 한 번) */
  swapAvailable: boolean;
  /** 퀘스트가 아직 열리지 않은 까닭. 튜토리얼 전이면 'tutorial' */
  locked: 'tutorial' | null;
  /** 서버 날짜 (yyyy-mm-dd) */
  today: string;
}

/** 기록 한 건이 움직인 퀘스트 (adventure.quests) — 기록 결과 칩 */
export interface QuestTouch {
  questId: string;
  slot: QuestSlot;
  themeId: ThemeId;
  /** 이 기록까지 센 날 수 */
  progress: number;
  target: number;
  /** 이 기록으로 달성했다 */
  completed: boolean;
  /** 달성했으면 그 보너스, 아니면 0 */
  bonus: QuestBonus;
}

/** 기록이 달성한 퀘스트 보너스의 합 */
export function questBonusOf(touches: readonly QuestTouch[] | undefined): QuestBonus {
  return (touches ?? []).reduce(
    (sum, t) => (t.completed ? { xp: sum.xp + t.bonus.xp, stardust: sum.stardust + t.bonus.stardust } : sum),
    { xp: 0, stardust: 0 },
  );
}

/**
 * 이 기록으로 얻은 경험치 — 기록 경험치에 이 기록이 달성한 퀘스트 보수를 더한다. 저장·공유할 때 프로필 경험치에 들어가는
 * 값과 같다. 캐릭터 "오늘 기록으로 경험치"·일지 한 줄·이번 주 합이 이 값을 써서, 셋이 프로필이 오른 만큼과 맞는다.
 */
export function recordXpOf(adventure: { xpGained: number; quests?: readonly QuestTouch[] }): number {
  return adventure.xpGained + questBonusOf(adventure.quests).xp;
}

// ── 그리기 ────────────────────────────────────────────────────

/** 칸 → 그 테마의 이름·짧은 이름(저녁 칸 아래)·한 줄 (한 줄은 행동 설명 — 화면에서는 questHint로 펼쳤을 때만 보인다) */
export function questText(slot: QuestSlot, theme: ThemeText): { name: string; short: string; line: string } {
  return theme.quests.slots[slot];
}

/** 테마 퀘스트 글의 {n}·{when}·{basis}·{skill}·{level} 자리를 채운다 (모르는 자리는 그대로 둔다) */
export function fillQuestText(template: string, values: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => (key in values ? String(values[key]) : whole));
}

/** 계획에 넣은 퀘스트의 도장 ("목 19시 출발", "목 19시 예약") — when은 "목 19시"·"오늘 22시" */
export function questPlannedLabel(theme: ThemeText, when: string): string {
  return fillQuestText(theme.quests.planned, { when });
}

/** 행동 설명 펼치기의 지금 모양 */
export interface QuestHintView {
  expanded: boolean;
  /** 단추 글 — 접혀 있으면 테마의 hint.show("의뢰 내용"), 펼쳤으면 hint.hide */
  label: string;
  /** 펼쳤을 때만 그 칸의 행동 설명 한 줄. 접혀 있으면 null */
  line: string | null;
}

/**
 * 행동 설명은 접어 둔다 (docs/GAME_SYSTEM.md 19절, 2026-12-08 오너 결정) — "밥을 먹어라·산책해라"를 먼저 내밀지 않는다.
 * 퀘스트가 보이는 곳은 기본으로 이름·까닭 꼬리표·보상만 보여 주고, 뭘 하면 될지 모를 때 작은 단추로 그 자리에서 펼쳐 본다.
 * 펼친 상태는 기억하지 않는다(다시 열면 접혀 있다). 단추 글과 한 줄은 받은 때의 테마로.
 */
export function questHint(slot: QuestSlot, theme: ThemeText, expanded: boolean): QuestHintView {
  return {
    expanded,
    label: expanded ? theme.quests.hint.hide : theme.quests.hint.show,
    line: expanded ? theme.quests.slots[slot].line : null,
  };
}

/**
 * 왜 이 퀘스트인지 — 종이 위 작은 꼬리표 한 줄, 받은 때의 테마 말 ("단련 이어서", "단련 연속", "외공 이어 닦기"). 소유자 화면에서만 쓴다.
 * 돌보기는 몰린 까닭(업무 등)을 짚지 않고 돌아오는 길로만 말한다 (모습 이유와 같은 원칙).
 * 접힌 카드에도 보이는 줄이라 무엇을 하라고 시키지 않는다 — 해 온 일과 이 길의 뜻만 말한다(행동은 questHint).
 * 넓히기를 숙련도에서 골랐으면 그 취미와 지금 레벨로 ("러닝 Lv 3에서"), 레벨을 모르면 이름만.
 */
export function questReason(
  quest: Pick<Quest, 'kind' | 'basis'> & Partial<Pick<Quest, 'basisSkill'>>,
  theme: ThemeText,
  skillLevel?: number,
): string {
  const { reasons, basis } = theme.quests;
  switch (quest.kind) {
    case 'continue':
      // 이어 가기·넓히기는 서버가 늘 바탕을 준다 — 없으면 종이 이름표만 (빈 자리를 남기지 않게)
      return quest.basis ? fillQuestText(reasons.continue, { basis: basis[quest.basis] }) : theme.quests.paper;
    case 'widen':
      if (quest.basisSkill) {
        const skill = hobbyOf(quest.basisSkill).name;
        return skillLevel ? fillQuestText(reasons.widenSkill, { skill, level: skillLevel }) : fillQuestText(reasons.widenSkillName, { skill });
      }
      return quest.basis ? fillQuestText(reasons.widen, { basis: basis[quest.basis] }) : theme.quests.paper;
    case 'care':
      return reasons.care;
    case 'easy':
      return reasons.easy;
  }
}
