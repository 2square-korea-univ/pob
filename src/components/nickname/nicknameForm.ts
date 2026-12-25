import {
  nextNicknameChange,
  NICKNAME_FALLBACK,
  nicknameKey,
  nicknameProblem,
  type NicknameState,
  type UserProfile,
} from '../../../packages/shared/src';

/**
 * 닉네임 입력 칸의 규칙 (서버 docs/API_SPEC.md "닉네임"). RN에 기대지 않아 server/tests/nicknameForm.test.ts가 본다.
 * 쓸 수 있는지는 서버만 안다 — 여기서는 모양만 보고, 저장을 받을지는 서버가 마지막에 정한다.
 */

/** 입력을 멈추고 이만큼 뒤에 한 번 묻는다. 한글은 한 글자를 치는 동안에도 값이 여러 번 바뀐다 (서버는 1분에 10번) */
export const NICKNAME_CHECK_DELAY_MS = 700;

/** 서버 답. unknown은 묻지 못한 것(너무 자주 물음·끊김) */
export type NicknameAnswer = 'available' | 'taken' | 'unknown';

/** 이번 화면에서 받은 답 — nicknameKey로 적는다. 늦게 온 답도 물어본 그 닉네임에만 붙는다 */
export type NicknameAnswers = ReadonlyMap<string, NicknameAnswer>;

export type NicknameField =
  | { kind: 'empty' }
  /** 규칙에 안 맞음 — message는 nicknameProblem의 말 */
  | { kind: 'problem'; message: string }
  /** 지금 닉네임과 글자까지 같음 */
  | { kind: 'same' }
  /** 아직 답을 모름 — name을 서버에 묻는다 */
  | { kind: 'checking'; name: string }
  | { kind: NicknameAnswer };

/** 보낼 닉네임. 키보드 추천 낱말이 뒤에 붙이는 빈칸은 떼고, 가운데 빈칸은 규칙이 알려 주게 둔다 */
export function typedNickname(input: string): string {
  return input.trim().normalize('NFC');
}

export function nicknameField(input: string, current: string, answers: NicknameAnswers): NicknameField {
  const name = typedNickname(input);
  if (!name) return { kind: 'empty' };
  // 지금 닉네임은 이미 서버가 준 것이라 규칙보다 먼저 본다
  if (name === current) return { kind: 'same' };
  const message = nicknameProblem(name);
  if (message) return { kind: 'problem', message };
  const answer = answers.get(nicknameKey(name));
  return answer ? { kind: answer } : { kind: 'checking', name };
}

/** 낼 수 있나. 답을 기다리는 중이거나 묻지 못했어도 막지 않는다. 지금 닉네임은 "그대로 쓰기"로 낸다 */
export function canSendNickname(field: NicknameField): boolean {
  return field.kind === 'available' || field.kind === 'checking' || field.kind === 'unknown';
}

/** 서버가 준 임시 닉네임 ("모험가384920") */
export function isTemporaryNickname(name: string): boolean {
  return name.startsWith(NICKNAME_FALLBACK) && /^\d{6}$/.test(name.slice(NICKNAME_FALLBACK.length));
}

export type NicknameStart = {
  /** 지금 닉네임 */
  name: string;
  /** 입력 칸에 미리 넣을 글 */
  input: string;
} & (
  | { mode: 'pick'; reason: 'first' | 'moved' }
  | { mode: 'change' }
  /** 아직 바꿀 수 없음 — from부터 바꿀 수 있고, previous가 있으면 되돌릴 수 있다 */
  | { mode: 'wait'; from: number; previous: string | null }
);

/** 화면을 열 때 무엇을 보일지 */
export function nicknameStart(profile: Pick<UserProfile, 'name' | 'nicknameState'>, now: number): NicknameStart {
  const { name } = profile;
  const state: NicknameState = profile.nicknameState ?? { pick: null, changedAt: null, previous: null };
  if (state.pick) {
    // 띄어쓰기만 빠진 사람은 그대로 내거나 조금만 고치게
    return { mode: 'pick', reason: state.pick, name, input: isTemporaryNickname(name) ? '' : name };
  }
  const from = nextNicknameChange(state, now);
  if (from === null) return { mode: 'change', name, input: '' };
  const { previous } = state;
  return {
    mode: 'wait',
    name,
    input: '',
    from,
    previous: previous && Date.parse(previous.until) > now ? previous.name : null,
  };
}
