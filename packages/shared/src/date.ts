const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const;

/** ISO 날짜(yyyy-mm-dd) → "2026.07.02 목요일" */
export function formatKoreanDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const mm = String(m).padStart(2, '0');
  const dd = String(d).padStart(2, '0');
  return `${y}.${mm}.${dd} ${WEEKDAYS[date.getDay()]}요일`;
}

/** ISO 날짜 → "7월 2일 (목)" */
export function formatShortKoreanDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return `${m}월 ${d}일 (${WEEKDAYS[date.getDay()]})`;
}

/**
 * ISO 날짜(yyyy-mm-dd)를 로컬 자정 기준 Date로 파싱한다.
 * `new Date(isoDate)`는 UTC 자정으로 해석되어 음수 UTC 오프셋 지역에서 하루가 밀릴 수 있다 —
 * 항상 y/m/d를 분리해 로컬 타임존으로 생성한다.
 */
export function parseIsoDateLocal(isoDate: string): Date {
  const [y, m, d] = isoDate.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** 오늘 날짜를 ISO(yyyy-mm-dd)로 */
export function todayIso(): string {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${mm}-${dd}`;
}

/** 간단한 상대 시간 표기 */
export function timeAgoLabel(createdAtIso: string): string {
  const diffMs = Date.now() - new Date(createdAtIso).getTime();
  const minutes = Math.floor(diffMs / 60000);
  if (minutes < 1) return '방금 전';
  if (minutes < 60) return `${minutes}분 전`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}시간 전`;
  return `${Math.floor(hours / 24)}일 전`;
}

/** ISO 날짜(yyyy-mm-dd)에서 days만큼 옮긴 날짜 (음수면 과거) */
export function shiftIsoDate(isoDate: string, days: number): string {
  const d = parseIsoDateLocal(isoDate);
  d.setDate(d.getDate() + days);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}
