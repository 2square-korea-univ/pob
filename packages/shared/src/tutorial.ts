import { themedLoot } from './themes';
import type { LootSlot } from './themes/slots';
import type { ThemeText } from './themes/types';
import type { LootItem } from './types';

/**
 * 튜토리얼 "윤슬과 첫 하루" — 새 계정이 여섯 단계를 한 번씩 해 보면 옷장(테마 고르기)이 열린다.
 * 서버(profiles.tutorial_json, POST /me/tutorial)와 앱(오프라인에서 한 단계)이 같은 모양·같은 규칙을 쓴다.
 * 규칙과 화면은 docs/GAME_SYSTEM.md 16절.
 */

/**
 * 여섯 단계, 오늘 탭 목록의 차례.
 * record → result는 기록 한 번에 차례대로 일어나고, 나머지 넷은 차례가 없다.
 * - record: 내 한 줄로 기록 결과가 만들어짐 (서버가 생성 때 적고, 오프라인이면 앱이 보낸다)
 * - result: 기록 결과에서 떨어진 것 하나 줍기 (떨어진 게 없으면 결과를 본 것으로)
 * - plan: 계획 칸 하나 — 이번 주 저녁 칸 고르기, 또는 오늘 계획 칸 눌러 미리 보기 (남은 저녁이 없는 일요일에도 되게)
 * - plaza: 광장 카드 하나 누르기 (광고는 세지 않는다)
 * - journal: 일지에서 기록 줄 누르기
 * - shelf: 캐릭터 화면 전리품 선반 눌러 가방 열기
 */
export const TUTORIAL_STEPS = ['record', 'result', 'plan', 'plaza', 'journal', 'shelf'] as const;
export type TutorialStep = (typeof TUTORIAL_STEPS)[number];

/** profiles.tutorial_json, 그리고 API 프로필의 tutorial */
export interface TutorialState {
  /** 끝낸 단계 → 처음 끝낸 시각 (ISO) */
  steps: Partial<Record<TutorialStep, string>>;
  /** 여섯 단계를 다 끝낸 시각. 여섯이 다 있을 때만 값이 있다 — 이때 무료 테마가 열린다 */
  completedAt: string | null;
  /** 옷장이 열리는 연출을 본 시각 (연출은 한 번만). completedAt이 있을 때만 값이 있다 */
  unlockSeenAt: string | null;
}

/** 단계 하나를 끝냄, 또는 옷장 연출을 봄 — POST /me/tutorial 본문이고, 앱이 못 보낸 것을 쌓아 두는 단위 */
export type TutorialMark = { step: TutorialStep } | { unlockSeen: true };

export const EMPTY_TUTORIAL: TutorialState = { steps: {}, completedAt: null, unlockSeenAt: null };

export function isTutorialStep(value: unknown): value is TutorialStep {
  return typeof value === 'string' && (TUTORIAL_STEPS as readonly string[]).includes(value);
}

export function isTutorialComplete(state: TutorialState): boolean {
  return state.completedAt !== null;
}

export function tutorialDoneCount(state: TutorialState): number {
  return TUTORIAL_STEPS.filter((step) => state.steps[step]).length;
}

/**
 * 지금 이 단계를 안내할 차례인지 (말풍선·탭 점). 끝낸 단계는 아니다.
 * 기록 한 번으로 이어지는 record → result를 먼저 안내하고, 둘이 끝나면 나머지 넷을 한꺼번에 연다.
 * 차례가 아니어도 그 행동을 하면 단계는 끝난다(applyTutorialMark) — 안내만 미룬다.
 */
export function isTutorialStepOpen(state: TutorialState, step: TutorialStep): boolean {
  if (state.steps[step]) return false;
  if (step === 'record') return true;
  if (step === 'result') return !!state.steps.record;
  return !!state.steps.record && !!state.steps.result;
}

const earliest = (a: string | null | undefined, b: string | null | undefined) =>
  a && b ? (a < b ? a : b) : (a ?? b ?? null);

/** 단계가 여섯 다 있으면 completedAt을, 없으면 두 시각 칸을 비운다 (completedAt은 여섯이 다 있을 때만) */
function settle(steps: TutorialState['steps'], completedAt: string | null, unlockSeenAt: string | null): TutorialState {
  const times = TUTORIAL_STEPS.map((step) => steps[step]);
  if (times.some((t) => !t)) return { steps, completedAt: null, unlockSeenAt: null };
  const lastStep = (times as string[]).reduce((a, b) => (a > b ? a : b));
  return { steps, completedAt: completedAt ?? lastStep, unlockSeenAt };
}

/**
 * 표시 하나를 적는다. 이미 적힌 것은 그대로 두므로 같은 표시를 여러 번 보내도 결과가 같다.
 * 옷장 연출을 봤다는 표시는 여섯 단계를 다 끝낸 뒤에만 남는다 (그 전엔 볼 연출이 없다).
 */
export function applyTutorialMark(state: TutorialState, mark: TutorialMark, at: string): TutorialState {
  if ('step' in mark) {
    if (state.steps[mark.step]) return state;
    return settle({ ...state.steps, [mark.step]: at }, state.completedAt, state.unlockSeenAt);
  }
  if (!state.completedAt || state.unlockSeenAt) return state;
  return { ...state, unlockSeenAt: at };
}

/** 둘을 합친다 (서버 값 + 이 기기에서 한 것). 단계·시각마다 먼저 적힌 것. 순서를 바꿔 합쳐도 같다 */
export function mergeTutorial(a: TutorialState, b: TutorialState): TutorialState {
  const steps: TutorialState['steps'] = {};
  for (const step of TUTORIAL_STEPS) {
    const at = earliest(a.steps[step], b.steps[step]);
    if (at) steps[step] = at;
  }
  return settle(steps, earliest(a.completedAt, b.completedAt), earliest(a.unlockSeenAt, b.unlockSeenAt));
}

/** 저장된 값(tutorial_json을 푼 것, 기기에 적어 둔 것) → TutorialState. 모르는 단계·문자열이 아닌 시각은 버린다 */
export function parseTutorial(value: unknown): TutorialState {
  if (typeof value !== 'object' || value === null) return EMPTY_TUTORIAL;
  const raw = value as { steps?: unknown; completedAt?: unknown; unlockSeenAt?: unknown };
  const steps: TutorialState['steps'] = {};
  if (typeof raw.steps === 'object' && raw.steps !== null) {
    for (const [step, at] of Object.entries(raw.steps)) {
      if (isTutorialStep(step) && typeof at === 'string' && at) steps[step] = at;
    }
  }
  const time = (v: unknown) => (typeof v === 'string' && v ? v : null);
  return settle(steps, time(raw.completedAt), time(raw.unlockSeenAt));
}

// ── 첫 기록 전리품 ─────────────────────────────────────────────

/**
 * 튜토리얼 첫 기록(아직 record를 끝내지 않은 사람의 한 줄)에는 전리품이 꼭 하나 떨어진다 — 다음 단계가 "줍기"라서.
 * 활동이 맞지 않아 빈손이면 이 칸을 준다. 어느 테마에서도 "아무도 모르게 해낸 하루"의 물건이라 어떤 한 줄에도 맞고,
 * 쉼(rest)처럼 그 사람이 하지 않았을 수도 있는 일을 말하지 않는다.
 */
export const FIRST_RECORD_LOOT_SLOT: LootSlot = 'done';

/**
 * 한 일이 없는 첫 기록("일 해야 되는데 너무 귀찮다", isUndoneRecord)의 전리품 — 해낸 일 깃발 대신 포근한 쉼의 물건.
 * 하기 싫은 마음을 적은 날에 "해야 할 일을 해내면" 나오는 물건을 주면 이야기와 따로 논다 (docs/GAME_SYSTEM.md 23절)
 */
export const FIRST_UNDONE_RECORD_LOOT_SLOT: LootSlot = 'rest';

/** 튜토리얼 첫 기록의 전리품 — 떨어진 게 있으면 그대로, 빈손이면 FIRST_RECORD_LOOT_SLOT(한 일이 없는 기록이면 쉼) 하나 */
export function withFirstRecordLoot(loot: LootItem[], theme: ThemeText, undone = false): LootItem[] {
  if (loot.length > 0) return loot;
  return [themedLoot(undone ? FIRST_UNDONE_RECORD_LOOT_SLOT : FIRST_RECORD_LOOT_SLOT, 1, theme)];
}

// ── 앱이 못 보낸 표시 (계정별) ──────────────────────────────────

/**
 * 앱이 아직 서버에 보내지 못한 표시 하나와, 그 표시를 한 계정(서버 사용자 id).
 * 표시는 그 계정으로 로그인해 있을 때만 보낸다 — 로그아웃하거나 다른 계정으로 바꿔도 앞 계정이 한 일이 새 계정으로 가지 않는다.
 * account가 null이면 계정이 생기기 전(처음부터 서버에 닿지 못함)에 한 것이고, 처음 닿는 계정이 받는다.
 */
export interface PendingTutorialMark {
  account: string | null;
  mark: TutorialMark;
}

function parseMark(value: unknown): TutorialMark | null {
  const raw = value as { step?: unknown; unlockSeen?: unknown } | null;
  if (raw?.unlockSeen === true) return { unlockSeen: true };
  return isTutorialStep(raw?.step) ? { step: raw.step } : null;
}

const sameMark = (a: TutorialMark, b: TutorialMark) =>
  'step' in a ? 'step' in b && a.step === b.step : 'unlockSeen' in b;

/**
 * 기기에 적어 둔 대기열을 읽는다. 계정을 적기 전 모양(표시만 있는 배열)은 계정을 모르는 표시(null)로 읽는다.
 * 모르는 표시는 버린다.
 */
export function parsePendingTutorialMarks(value: unknown): PendingTutorialMark[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): PendingTutorialMark[] => {
    const owned = item as { account?: unknown; mark?: unknown } | null;
    if (owned && typeof owned === 'object' && 'mark' in owned) {
      const mark = parseMark(owned.mark);
      const account = typeof owned.account === 'string' && owned.account ? owned.account : null;
      return mark ? [{ account, mark }] : [];
    }
    const mark = parseMark(item);
    return mark ? [{ account: null, mark }] : [];
  });
}

/** 대기열 끝에 표시를 더한다. 같은 계정의 같은 표시가 이미 있으면 그대로 둔다 */
export function queueTutorialMark(
  queue: readonly PendingTutorialMark[],
  account: string | null,
  mark: TutorialMark,
): PendingTutorialMark[] {
  if (queue.some((p) => p.account === account && sameMark(p.mark, mark))) return [...queue];
  return [...queue, { account, mark }];
}

/** 이 계정으로 보낼(이 계정 화면에 보일) 표시 — 그 계정이 한 것과 계정이 생기기 전에 한 것. 다른 계정 것은 빼고 차례는 그대로 */
export function pendingTutorialMarksFor(
  queue: readonly PendingTutorialMark[],
  account: string | null,
): PendingTutorialMark[] {
  return queue.filter((p) => p.account === null || p.account === account);
}
