/**
 * 나이 구간 규칙 한곳 (파티 기획 6.4·6.5). 서버와 앱이 같은 함수를 쓰고 판단은 서버가 한다.
 * 스스로 고르는 값이고 생일은 받지 않는다. null은 아직 고르지 않은 계정(나이 구간이 생기기 전 사용자)이다.
 */
export const AGE_BANDS = ['under14', 'teen', 'adult'] as const;
export type AgeBand = (typeof AGE_BANDS)[number];
type Band = AgeBand | null;

/** 친구 신청이 어디서 왔는지 — 닉네임 검색, 같은 파티, 같은 길드 */
export type FriendContext = 'search' | 'party' | 'guild';

export function isAgeBand(value: unknown): value is AgeBand {
  return typeof value === 'string' && (AGE_BANDS as readonly string[]).includes(value);
}

/** 위로만 바꾼다. 아래로는 지원 문의 */
export function canSetAge(current: Band, next: AgeBand): boolean {
  return current === null || AGE_BANDS.indexOf(current) <= AGE_BANDS.indexOf(next);
}

/** 만 14세 미만은 보호자가 동의해야 쓴다. 동의했는지는 서버가 따로 안다 */
export function needsGuardianConsent(band: Band): boolean {
  return band === 'under14';
}

/** 초대로 맺는 친구와 파티 — 서로 아는 사이라 구간이 달라도 된다. 만 14세 미만은 보호자 동의가 더 필요하다 */
export function canJoinSocial(band: Band): band is AgeBand {
  return band !== null;
}

/**
 * 친구 신청 (초대 받기는 이 규칙이 아니다). 만 14세 미만은 보내지도 받지도 않는다.
 * 모르는 어른이 청소년에게 먼저 다가오지 않게 검색과 길드에서는 같은 구간끼리만, 같은 파티 사람은 구간이 달라도 된다.
 */
export function canFriendRequest(a: Band, b: Band, context: FriendContext): boolean {
  if (a === null || b === null || needsGuardianConsent(a) || needsGuardianConsent(b)) return false;
  return context === 'party' || a === b;
}

/** 닉네임 검색에 나오기 기본값 — 성인만 켬 */
export function searchableByDefault(band: Band): boolean {
  return band === 'adult';
}

/** target이 viewer의 닉네임 검색에 나오는지. searchable은 target이 고른 설정 */
export function searchableBy(viewer: Band, target: Band, searchable = searchableByDefault(target)): boolean {
  return searchable && canFriendRequest(viewer, target, 'search');
}

/** 길드 오프라인 모임 열기 */
export function canHostOffline(band: Band): boolean {
  return band === 'adult';
}

/** 광장 보기. 만 14세 미만은 보호자가 동의해도 닫고 친구·파티 안에서만 나눈다 (2026-12-25 오너 결정) */
export function canReadPlaza(band: Band): boolean {
  return band !== 'under14';
}

/** 광장에 글·사진·댓글·공유 카드를 올리고 연락하기 */
export function canWritePlaza(band: Band): band is 'teen' | 'adult' {
  return band === 'teen' || band === 'adult';
}

/** 과외 글 쓰기 */
export function canOfferLesson(band: Band): boolean {
  return band === 'adult';
}

/**
 * 전에 올린 광장 글을 남에게 보일지. 지우지 않고 감추기만 하고 쓴 사람에게는 늘 보인다.
 * 나이 구간이 생기기 전의 글(고르지 않은 계정)은 그대로 보인다
 */
export function showsPlazaPost(author: Band, kind: string): boolean {
  return canReadPlaza(author) && (kind !== 'lesson' || author === null || canOfferLesson(author));
}

/** 기록 원문·셀카를 해외 AI로 보내도 되는지. 만 14세 미만은 보호자가 동의해도 보내지 않는다 */
export function canUseOverseasAi(band: Band): boolean {
  return band !== 'under14';
}
