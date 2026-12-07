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
