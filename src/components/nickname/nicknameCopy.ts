import { NICKNAME_MAX, NICKNAME_MIN, NICKNAME_PERIOD_MS, toward } from '../../../packages/shared/src';

import type { NicknameField, NicknameStart } from './nicknameForm';

/** 닉네임 화면의 글 — 테마마다 같은 말. 규칙에 안 맞을 때의 말은 서버와 같이 쓰는 nicknameProblem에 있다 */

const PERIOD_DAYS = NICKNAME_PERIOD_MS / (24 * 60 * 60 * 1000);

export const NICKNAME_COPY = {
  label: '닉네임',
  placeholder: '새 닉네임',
  /** 오늘 탭 카드 */
  pickAgain: '닉네임을 새로 골라 주세요',
  pickAction: '고르기',
  /** 친구 초대 앞 */
  pickForFriends: '닉네임 먼저 정하기',
  /** 입력 칸 위 */
  shownTo: '광장 글과 초대에 보여요. 실명은 빼 주세요',
  changeNote: `바꾸면 ${PERIOD_DAYS}일 동안 그대로 써요`,
  /** 이름을 윗줄에 둔 버튼 */
  now: '지금 닉네임',
  keep: '그대로 쓰기',
  before: '이전 닉네임',
  restore: '되돌리기',
  /** 못 바꿨을 때 (서버가 까닭을 준 것은 그 말 그대로) */
  offline: '서버에 닿으면 바꿀 수 있어요',
  failed: '닉네임을 저장하지 못했어요. 잠시 뒤에 다시 해 주세요',
};

export function sheetTitle(start: NicknameStart): string {
  return start.mode === 'pick' ? '닉네임 정하기' : '닉네임 바꾸기';
}

/** 옮기면서 이름이 바뀐 까닭과 지금 이름 */
export function movedLine(name: string): string {
  return `이제 한 닉네임은 한 사람만 써요.\n지금은 ${toward(name)} 보여요`;
}

export function fieldLine(field: NicknameField): string {
  switch (field.kind) {
    case 'empty':
      return `한글, 영문, 숫자로 ${NICKNAME_MIN}~${NICKNAME_MAX}자`;
    case 'problem':
      return field.message;
    case 'same':
      return '지금 닉네임이에요';
    case 'checking':
      return '확인하는 중';
    case 'available':
      return '쓸 수 있어요';
    case 'taken':
      return '지금은 쓸 수 없는 닉네임이에요';
    case 'unknown':
      return '쓸 수 있는지 확인하지 못했어요';
  }
}

/** 주 버튼 */
export function sendLabel(picking: boolean, sending: boolean): string {
  if (sending) return picking ? '정하는 중' : '바꾸는 중';
  return picking ? '정하기' : '바꾸기';
}

export const keepLabel = (name: string) => `${name} 그대로 쓰기`;
/** 화면에는 이름을 윗줄에, 버튼에는 "되돌리기"만 둔다. 읽어 주는 말에는 이름까지 */
export const restoreLabel = (name: string) => `${toward(name)} 되돌리기`;

/** "1월 24일부터 바꿀 수 있어요" (기기 날짜). 그날이 되면 시각까지 — 날짜만 쓰면 이미 되는 것처럼 읽힌다 */
export function waitLine(from: number, now: number): string {
  // 서버는 초까지 재니 분을 올려 적는다
  const at = new Date(Math.ceil(from / 60_000) * 60_000);
  const day =
    at.toDateString() === new Date(now).toDateString()
      ? `오늘 ${at.getHours()}시${at.getMinutes() ? ` ${at.getMinutes()}분` : ''}`
      : `${at.getMonth() + 1}월 ${at.getDate()}일`;
  return `${day}부터 바꿀 수 있어요`;
}

export function doneToast(picking: boolean): string {
  return picking ? '닉네임을 정했어요' : '닉네임을 바꿨어요';
}
