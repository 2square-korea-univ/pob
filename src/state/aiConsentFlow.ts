import { ApiError } from '../api/session';
import {
  AI_CONSENT_SCOPES,
  type AiConsentNotice,
  type AiConsentScope,
  type AiConsentState,
  type AiConsentView,
  type AvatarView,
} from '../../packages/shared/src';

/**
 * 외부 AI로 보내기 전에 묻는 차례 (docs/PRIVACY_AND_SAFETY.md 11절). 막는 곳은 서버고, 여기는 언제 묻고 답마다 무엇을
 * 하는지만 정한다. React Native에 기대지 않는다 — 서버 시험(server/tests/aiConsentApp.test.ts)이 그대로 돌려 본다.
 *
 * 누른 단추만 답이다. 바깥 누르기·뒤로·끌어 내려 닫기는 답이 아니라서 아무것도 저장하지 않고 보내기도 그만둔다.
 */

/** 동의 글(AI_CONSENT)이 아닌 화면 글 — 이름표와 알림, 설정 시트. 동의 글은 여기에도 다시 쓰지 않는다 */
export const AI_CONSENT_UI = {
  to: '받는 곳',
  what: '보내는 것',
  why: '쓰임',
  policy: '개인정보 처리방침',
  close: '닫기',
  settings: {
    /** 동의 글의 AI_CONSENT_LATER가 이 이름으로 부른다 */
    title: 'AI로 보내기',
    scope: { record: '내가 쓴 글', selfie: '셀카' },
    on: '켜짐',
    off: '꺼짐',
    cannot: '지금은 켤 수 없어요',
    /** 동의는 남아 있는데 서버가 외부로 보내지 않는 동안. 끌 수는 있다 */
    paused: '켜짐. 지금은 보내지 않아요',
    // 설정에서는 보낼 글이나 찍을 셀카가 없어 단추 글만 다르다
    agree: '동의하고 켜기',
    refuse: '보내지 않기',
    retry: '다시 불러오기',
  },
  note: {
    outdated: '안내가 바뀌었어요. 앱을 새로 열고 다시 골라 주세요.',
    failed: '저장하지 못했어요. 잠시 뒤에 다시 눌러 주세요.',
    offFailed: '끄지 못해서 아직 켜진 그대로예요. 잠시 뒤에 다시 꺼 주세요.',
    unloaded: '지금은 불러오지 못했어요.',
  },
} as const;

export type ConsentNote = keyof typeof AI_CONSENT_UI.note;

// ── 답 저장 ──

/** 답을 서버에 저장한 결과. failed는 닿지 못했거나 서버 문제 — 서버에는 전에 저장한 답이 그대로 남아 있다 */
export type SaveResult = 'saved' | 'outdated' | 'unavailable' | 'failed';

export function saveFailure(error: unknown): Exclude<SaveResult, 'saved'> {
  if (error instanceof ApiError && error.code === 'consent_outdated') return 'outdated';
  if (error instanceof ApiError && error.code === 'consent_unavailable') return 'unavailable';
  return 'failed';
}

// ── 기록 보내기 전 (한 줄 보내기, 계획 "그대로 했어"·"바꿔서 했어") ──

/**
 * send: 보낸다 (외부로 갈지는 서버가 저장된 동의로 정한다)
 * · home: 거절하고 쓴 글 — 외부로 보내지 말라는 표시(stayHome)를 달아 보낸다. 거절을 저장하지 못했거나 이 글이 쌓였다가
 *   동의한 뒤에 가도 외부로 나가지 않게
 * · cancel: 아무것도 보내지 않는다
 */
export type AskAnswer = 'send' | 'home' | 'cancel';
export type ConsentChoice = 'agree' | 'refuse' | 'close';

/** 묻지 않아도 되면 그 답, 물어야 하면 null. 상태를 모르면(서버에 닿지 못함) 묻지 않고 서버에 맡긴다 */
function settled(state: AiConsentState | undefined): AskAnswer | null {
  if (!state) return 'send';
  if (state.answer === 'refuse') return 'home';
  return state.ask ? null : 'send';
}

// 거절은 기기에도 적는다. 저장이 서버에 닿지 못해도 누른 순간부터 거절이고, 오프라인에서는 서버의 답을 볼 수 없다

/** 기기에 적은 거절 하나 (aiConsentKeeper.ts). saved가 false면 서버에 아직 저장하지 못했다 */
export interface Refusal {
  account: string;
  scope: AiConsentScope;
  saved: boolean;
}

export function parseRefusals(raw: string | null): Refusal[] {
  try {
    const list = JSON.parse(raw ?? '[]') as unknown;
    if (!Array.isArray(list)) return [];
    return (list as (Partial<Refusal> | null)[]).flatMap((r) => {
      const scope = AI_CONSENT_SCOPES.find((s) => s === r?.scope);
      return scope && typeof r?.account === 'string' ? [{ account: r.account, scope, saved: r.saved === true }] : [];
    });
  } catch {
    return [];
  }
}

export const refusalOf = (kept: readonly Refusal[], account: string | null, scope: AiConsentScope): Refusal | undefined =>
  kept.find((r) => r.account === account && r.scope === scope);

/** 이 계정의 이 자료에 적힌 것을 바꾼다. saved가 null이면 지운다 — 다른 계정과 다른 자료의 거절은 그대로 */
export const withRefusal = (kept: readonly Refusal[], { account, scope, saved }: { account: string; scope: AiConsentScope; saved: boolean | null }): Refusal[] => [
  ...kept.filter((r) => r.account !== account || r.scope !== scope),
  ...(saved === null ? [] : [{ account, scope, saved }]),
];

/** 서버의 상태를 받은 뒤. 저장하지 못한 거절은 서버가 거절을 말할 때까지 남는다 — 서버는 그 앞의 답을 말하고 있다 */
export function refusalsAfter(kept: readonly Refusal[], account: string, view: AiConsentView): Refusal[] {
  return AI_CONSENT_SCOPES.reduce<Refusal[]>((list, scope) => {
    if (view[scope].answer === 'refuse') return withRefusal(list, { account, scope, saved: true });
    return refusalOf(list, account, scope)?.saved === false ? list : withRefusal(list, { account, scope, saved: null });
  }, [...kept]);
}

/** 이 기기에서 볼 상태 — 저장하지 못한 거절은 서버가 무어라 하든 거절이다 */
export function viewHere(view: AiConsentView, kept: readonly Refusal[], account: string): AiConsentView {
  const here = { ...view };
  for (const scope of AI_CONSENT_SCOPES) {
    if (refusalOf(kept, account, scope)?.saved === false) {
      here[scope] = { ...view[scope], granted: false, ask: false, answer: 'refuse' };
    }
  }
  return here;
}

/**
 * 묻고 답을 받을 때까지. 동의는 저장해 본 뒤 보낸다(저장이 서버에 닿지 못해도 기록을 붙잡지 않는다). 거절은 기다리지
 * 않는다 — 저장되든 아니든 그 글에는 표시가 붙는다.
 * 동의했는데 글이 바뀌었다는 답(outdated)일 때만 다시 고르게 한다.
 */
export async function askThen({
  view,
  scope,
  refusedBefore,
  choose,
  agree,
  refuse,
  left,
}: {
  view: AiConsentView | null;
  scope: AiConsentScope;
  /** 상태를 받을 수 없는데 기기에 거절이 적혀 있다 — 다시 묻지 않는다 */
  refusedBefore: boolean;
  /** 시트를 띄우고 누른 것을 준다 (note는 단추 위에 보일 알림) */
  choose: (note: ConsentNote | null) => Promise<ConsentChoice>;
  /** 동의를 저장한다 */
  agree: () => Promise<SaveResult>;
  /** 거절을 저장한다. 기다리지 않는다 */
  refuse: () => void;
  /** 시트를 닫으면 풀린다 — 저장을 기다리는 사이면 답은 저장돼도 보내기는 바로 그만둔다 */
  left: Promise<void>;
}): Promise<AskAnswer> {
  const known = refusedBefore ? 'home' : settled(view?.[scope]);
  if (known) return known;
  const gone = left.then(() => 'left' as const);
  let note: ConsentNote | null = null;
  for (;;) {
    const choice = await choose(note);
    if (choice === 'close') return 'cancel';
    if (choice === 'refuse') {
      refuse();
      return 'home';
    }
    const saved = await Promise.race([agree(), gone]);
    if (saved === 'left') return 'cancel';
    if (saved !== 'outdated') return 'send';
    note = 'outdated';
  }
}

// ── 셀카 (카메라 권한을 묻기 전에) ──

type SelfieDoors = Pick<AvatarView, 'selfieOpen' | 'selfieAsk'>;

/**
 * 찍기를 눌렀을 때. 카메라는 'camera'에서만 연다. 내 캐릭터 상태와 동의 상태는 따로 받아 와서 잠깐 어긋날 수 있는데,
 * 어느 한쪽이라도 동의가 없다고 하면 묻고, 어느 한쪽이라도 받지 못했으면 열지 않는다.
 */
export function selfieGate(doors: SelfieDoors | null, consent: AiConsentState | null): 'camera' | 'ask' | 'closed' | 'offline' {
  if (!doors || !consent) return 'offline';
  if (!doors.selfieOpen && !doors.selfieAsk) return 'closed';
  if (!consent.granted) return consent.canTurnOn ? 'ask' : 'closed';
  return doors.selfieAsk ? 'ask' : 'camera';
}

/** 웹은 손짓 뒤 잠깐 동안만 카메라(파일 고르기)를 열어 준다. 늦으면 아무 일도 일어나지 않아 화면이 멈춘 것처럼 보인다 */
export const WEB_GESTURE_MS = 1000;

export const cameraStillOpens = (waitedMs: number): boolean => waitedMs <= WEB_GESTURE_MS;

export type SelfieNext =
  | { go: 'camera' }
  /** 찍기 단추로 — 동의는 저장됐고 한 번 더 누르면 카메라가 열린다 */
  | { go: 'shutter' }
  | { go: 'again'; note: ConsentNote }
  | { go: 'picker'; why: 'closed' };

/** 동의를 누른 뒤. 거절은 여기까지 오지 않고 바로 색 고르기다 — 동의가 없으니 서버가 셀카를 받지 않는다 */
export function afterSelfieAgree({
  saved,
  doors,
  waitedMs,
}: {
  saved: SaveResult;
  /** 동의를 저장한 뒤 새로 받은 내 캐릭터 상태. 받지 못했으면 null */
  doors: SelfieDoors | null;
  /** 누른 뒤 걸린 시간 — 웹에서만 잰다 (앱은 0) */
  waitedMs: number;
}): SelfieNext {
  if (saved === 'outdated' || saved === 'failed') return { go: 'again', note: saved };
  if (saved === 'unavailable' || doors?.selfieOpen === false) return { go: 'picker', why: 'closed' };
  return { go: cameraStillOpens(waitedMs) ? 'camera' : 'shutter' };
}

// ── 설정 (캐릭터 화면 맨 아래) ──

/** 끄기는 되묻지 않는다. 켜기는 같은 글을 읽고 동의를 눌러야 한다 */
export function settingsTap(state: AiConsentState): 'turnOff' | 'ask' | 'none' {
  if (state.granted || isPaused(state)) return 'turnOff';
  return state.canTurnOn ? 'ask' : 'none';
}

/** 동의는 남아 있는데 지금은 외부로 보내지 않는다 (서버가 외부 AI를 쉬거나 나이로 막힌 계정). 다시 열리면 켜지므로 끌 수 있어야 한다 */
export const isPaused = (state: AiConsentState): boolean => !state.canTurnOn && state.answer === 'agree';

/** 켜기를 누른 뒤 — 'list'면 스위치로 돌아가고, 아니면 그 자리에서 알린다 */
export function afterSettingsAgree(saved: SaveResult): 'list' | 'outdated' | 'failed' {
  return saved === 'outdated' || saved === 'failed' ? saved : 'list';
}

// ── 글 놓기 ──

export interface NoticeBlock {
  to: string;
  items: AiConsentNotice['rows'][number][];
}

/** 이어진 줄의 받는 곳이 같으면 한 묶음 — 회사 이름이 두 번 나와 두 곳으로 보이지 않게 */
export function noticeBlocks(rows: AiConsentNotice['rows']): NoticeBlock[] {
  const blocks: NoticeBlock[] = [];
  for (const row of rows) {
    const last = blocks.at(-1);
    if (last?.to === row.to) last.items.push(row);
    else blocks.push({ to: row.to, items: [row] });
  }
  return blocks;
}
