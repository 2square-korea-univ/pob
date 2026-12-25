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
    changed: '그사이 답이 바뀌었어요. 다시 골라 주세요.',
    failed: '저장하지 못했어요. 잠시 뒤에 다시 눌러 주세요.',
    unsaved: '이 기기에서는 껐어요. 서버에는 아직 저장하지 못해서 연결되면 다시 저장해요.',
    unloaded: '지금은 불러오지 못했어요.',
  },
} as const;

export type ConsentNote = keyof typeof AI_CONSENT_UI.note;

// ── 답 저장 ──

/**
 * 답을 서버에 저장한 결과. changed는 그사이 다른 답(다른 기기의 거절)이 있어 받지 않은 것, failed는 닿지 못했거나 서버 문제 —
 * 서버에는 전에 저장한 답이 그대로 남아 있다
 */
export type SaveResult = 'saved' | 'outdated' | 'changed' | 'unavailable' | 'failed';

export function saveFailure(error: unknown): Exclude<SaveResult, 'saved'> {
  if (error instanceof ApiError && error.code === 'consent_outdated') return 'outdated';
  if (error instanceof ApiError && error.code === 'consent_changed') return 'changed';
  if (error instanceof ApiError && error.code === 'consent_unavailable') return 'unavailable';
  return 'failed';
}

// ── 기록 보내기 전 (한 줄 보내기, 계획 "그대로 했어"·"바꿔서 했어") ──

/**
 * go: 보낸다. 외부로 갈지는 서버가 그 글에 실린 동의(aiConsentKeeper.ts consentOf)로 정한다
 * · agreed: 이 글 앞에서 물어 방금 동의했다. 보낸다
 * · cancel: 아무것도 보내지 않는다
 */
export type AskAnswer = 'go' | 'agreed' | 'cancel';
export type ConsentChoice = 'agree' | 'refuse' | 'close';

/** 보내는 글에 실을 것 */
export interface SendingConsent {
  /** 쓸 때의 동의. null이면 그 뒤에 동의해도 이 글은 나가지 않는다 */
  consent: string | null;
  /** 이 글 앞에서 물어 방금 동의했다 — 계획은 이름을 그 전에 썼어도 보낸다 */
  agreedHere: boolean;
}

/** 기기에 적은 마지막 답 하나 (aiConsentKeeper.ts). 계정과 자료마다 하나다 */
export interface KeptAnswer {
  account: string;
  scope: AiConsentScope;
  /** 서버에 적힌 답의 id. 저장하지 못한 거절이면 적힐 id */
  id: string;
  granted: boolean;
  /** 저장하지 못한 거절이면 false. 동의는 서버가 받은 것만 적는다 */
  saved: boolean;
}

export function parseAnswers(raw: string | null): KeptAnswer[] {
  try {
    const list = JSON.parse(raw ?? '[]') as unknown;
    if (!Array.isArray(list)) return [];
    return (list as (Partial<KeptAnswer> | null)[]).flatMap((r) => {
      const scope = AI_CONSENT_SCOPES.find((s) => s === r?.scope);
      if (!scope || typeof r?.account !== 'string' || typeof r.id !== 'string') return [];
      return [{ account: r.account, scope, id: r.id, granted: r.granted === true, saved: r.saved === true }];
    });
  } catch {
    return [];
  }
}

export const answerOf = (kept: readonly KeptAnswer[], account: string | null, scope: AiConsentScope): KeptAnswer | undefined =>
  kept.find((r) => r.account === account && r.scope === scope);

const without = (kept: readonly KeptAnswer[], account: string, scope: AiConsentScope) =>
  kept.filter((r) => r.account !== account || r.scope !== scope);

/** 이 계정의 이 자료에 적힌 답을 바꾼다 — 다른 계정과 다른 자료의 답은 그대로 */
export const withAnswer = (kept: readonly KeptAnswer[], answer: KeptAnswer): KeptAnswer[] => [
  ...without(kept, answer.account, answer.scope),
  answer,
];

/** 서버에 아직 저장하지 못한 거절 */
export const unsavedOf = (kept: readonly KeptAnswer[], account: string | null): AiConsentScope[] =>
  AI_CONSENT_SCOPES.filter((scope) => answerOf(kept, account, scope)?.saved === false);

/** 서버의 상태를 받은 뒤. 저장하지 못한 거절은 서버가 바로 그 거절을 말할 때까지 남는다 — 서버는 그 앞의 답을 말하고 있다 */
export function answersAfter(kept: readonly KeptAnswer[], account: string, view: AiConsentView): KeptAnswer[] {
  return AI_CONSENT_SCOPES.reduce<KeptAnswer[]>((list, scope) => {
    const { answer, answerId: id } = view[scope];
    const here = answerOf(list, account, scope);
    if (here?.saved === false && here.id !== id) return list;
    return id === null ? without(list, account, scope) : withAnswer(list, { account, scope, id, granted: answer === 'agree', saved: true });
  }, [...kept]);
}

/** 이 기기에서 볼 상태 — 저장하지 못한 거절은 서버가 무어라 하든 거절이다 */
export function viewHere(view: AiConsentView, kept: readonly KeptAnswer[], account: string): AiConsentView {
  const here = { ...view };
  for (const scope of unsavedOf(kept, account)) here[scope] = { ...view[scope], granted: false, ask: false, answer: 'refuse' };
  return here;
}

/** 서버에 닿지 못하는 동안 기기에 적힌 답만으로 본 상태 — 켤 수는 없고, 남아 있는 동의를 끌 수는 있다 (isPaused) */
export const viewOffline = (kept: readonly KeptAnswer[], account: string): AiConsentView =>
  Object.fromEntries(
    AI_CONSENT_SCOPES.map((scope): [AiConsentScope, AiConsentState] => {
      const last = answerOf(kept, account, scope);
      const answer = last ? (last.granted ? 'agree' : 'refuse') : null;
      return [scope, { granted: false, ask: false, canTurnOn: false, answer, answerId: last?.id ?? null, decidedAt: null }];
    }),
  ) as AiConsentView;

/**
 * 묻고 답을 받을 때까지. 상태를 모르면(서버에 닿지 못함) 묻지 않고 보낸다. 동의는 저장해 본 뒤 보내고, 저장하지 못했어도 기록을
 * 붙잡지 않는다(그 글에는 동의가 실리지 않는다). 거절은 기다리지 않는다.
 * 동의했는데 글이 바뀌었거나(outdated) 그사이 다른 답이 있었을 때(changed)만 다시 고르게 한다.
 */
export async function askThen({
  view,
  scope,
  choose,
  agree,
  refuse,
  left,
}: {
  view: AiConsentView | null;
  scope: AiConsentScope;
  /** 시트를 띄우고 누른 것을 준다 (note는 단추 위에 보일 알림) */
  choose: (note: ConsentNote | null) => Promise<ConsentChoice>;
  /** 동의를 저장한다 */
  agree: () => Promise<SaveResult>;
  /** 거절을 저장한다. 기다리지 않는다 */
  refuse: () => void;
  /** 시트를 닫으면 풀린다 — 저장을 기다리는 사이면 답은 저장돼도 보내기는 바로 그만둔다 */
  left: Promise<void>;
}): Promise<AskAnswer> {
  if (!view?.[scope].ask) return 'go';
  const gone = left.then(() => 'left' as const);
  let note: ConsentNote | null = null;
  for (;;) {
    const choice = await choose(note);
    if (choice === 'close') return 'cancel';
    if (choice === 'refuse') {
      refuse();
      return 'go';
    }
    const saved = await Promise.race([agree(), gone]);
    if (saved === 'left') return 'cancel';
    if (saved === 'saved') return 'agreed';
    if (saved !== 'outdated' && saved !== 'changed') return 'go';
    note = saved;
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
  if (saved === 'outdated' || saved === 'changed' || saved === 'failed') return { go: 'again', note: saved };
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
export function afterSettingsAgree(saved: SaveResult): 'list' | 'outdated' | 'changed' | 'failed' {
  return saved === 'saved' || saved === 'unavailable' ? 'list' : saved;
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
