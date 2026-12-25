import { hasBannedWord } from './plaza';

/**
 * 닉네임 규칙 — 서버와 앱이 같이 쓴다. 서버가 막고, 앱은 쓰는 동안 같은 함수로 미리 알려 준다.
 * 닉네임은 앱 전체에서 겹치지 않고 다른 사람에게 보인다(친구 목록·초대·광장). 그래서 개인정보와 운영 이름을 막는다.
 */

export const NICKNAME_MIN = 2;
export const NICKNAME_MAX = 12;

/** 바꾸기는 30일에 한 번, 바꾸기 전 닉네임과 지운 계정의 닉네임도 30일 묶는다 */
export const NICKNAME_PERIOD_MS = 30 * 24 * 60 * 60 * 1000;

/** 서버가 이름을 모를 때 보이는 말이자 임시 닉네임의 앞부분. 한 사람이 가져가면 헷갈려서 묶어 둔다 */
export const NICKNAME_FALLBACK = '모험가';

/** 광장 예시 글을 쓴 NPC (server/src/db/seed.ts) */
export const NPC_NAMES = { 'npc-minji': '민지', 'npc-hyunwoo': '현우', 'npc-sohee': '소희' } as const;

const STAFF_NAMES = ['하루던전', '운영자', '관리자', 'admin', 'official', 'support', '윤슬'];

/** 아무도 가져가지 못하는 이름 — 서버가 nickname_holds에 기한 없이 둔다 */
export const RESERVED_NICKNAMES: readonly string[] = [...STAFF_NAMES, NICKNAME_FALLBACK, ...Object.values(NPC_NAMES)];

/**
 * "광장운영자", "haru_admin"처럼 운영자로 보이는 이름. badminton·supporter는 그대로 쓸 수 있게 영문은 낱말 끝을 본다.
 * i·l·1과 o·0은 눈으로 가리기 어려워 같은 글자로 본다 ("officiaI", "adm1n").
 */
const LOOKS_LIKE_STAFF =
  /하루던전|노바프로토콜|운영[자팀진]|관리[자팀]|고객센터|harudunge[o0]n|n[o0]bapr[o0]t[o0]c[o0][il1]|(?<![a-z])(?:adm[il1]n|[o0]ff[il1]c[il1]a[il1])|(?:adm[il1]n|[o0]ff[il1]c[il1]a[il1]|supp[o0]rt)(?![a-z])/;

/** 겹침 검사용 값 — 한글은 NFC로 합치고 영문은 소문자로 (Jimin과 jimin은 같은 닉네임) */
export function nicknameKey(name: string): string {
  return name.normalize('NFC').replace(/[A-Z]/g, (c) => c.toLowerCase());
}

/** 쓸 수 없는 까닭. 화면에 그대로 쓴다. 쓸 수 있는 모양이면 null (누가 쓰는지는 서버만 안다) */
export function nicknameProblem(input: string): string | null {
  const key = nicknameKey(input);
  if (/\s/.test(key)) return '띄어쓰기는 빼 주세요';
  if (key.includes('@') || key.replace(/\D/g, '').length >= 7) return '전화번호, 계좌, 이메일은 빼 주세요';
  if (/[^a-z0-9가-힣ㄱ-ㅎㅏ-ㅣ_.]/.test(key)) return '한글, 영문, 숫자, 밑줄(_), 마침표(.)만 써 주세요';
  if (key.length < NICKNAME_MIN || key.length > NICKNAME_MAX) return `${NICKNAME_MIN}~${NICKNAME_MAX}자로 적어 주세요`;
  if (key.startsWith('.') || key.endsWith('.') || key.includes('..')) return '마침표는 글자 사이에 하나씩만 써 주세요';
  const letters = key.replace(/[._]/g, '');
  if (/^\d*$/.test(letters)) return '한글이나 영문을 섞어 주세요';
  if (
    RESERVED_NICKNAMES.includes(letters) ||
    LOOKS_LIKE_STAFF.test(key) ||
    LOOKS_LIKE_STAFF.test(letters) ||
    hasBannedWord(letters)
  ) {
    return '쓸 수 없는 닉네임이에요';
  }
  return null;
}

/** 아직 고르지 않은 까닭: 새 계정이라 first, 옮기면서 이름이 바뀌어 moved */
export type NicknamePick = 'first' | 'moved';

/** 프로필에 실리는 내 닉네임 상태 — 본인에게만 간다 */
export interface NicknameState {
  /** 골라야 하면 그 까닭. null이면 고른 것 — 고르기 전에는 친구·파티 화면이 닉네임부터 묻는다 */
  pick: NicknamePick | null;
  /** 마지막으로 바꾼 때. 처음 고른 것과 옮긴 뒤 한 번은 세지 않는다 */
  changedAt: string | null;
  /** 되돌릴 수 있는 바로 앞 닉네임 — 30일 안, 한 번만. 임시 닉네임은 싣지 않는다 */
  previous: { name: string; until: string } | null;
}

/** 다음에 바꿀 수 있는 때 (ms). 지금 바꿀 수 있으면 null */
export function nextNicknameChange(state: Pick<NicknameState, 'pick' | 'changedAt'>, now: number): number | null {
  if (state.pick || !state.changedAt) return null;
  const at = Date.parse(state.changedAt) + NICKNAME_PERIOD_MS;
  return at > now ? at : null;
}
