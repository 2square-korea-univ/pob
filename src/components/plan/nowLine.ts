/**
 * 계획과 실제 표의 자리 (pt) — 한 시간 높이, 시 글자, 지금 시각 알약.
 * 알약은 지금 시각 선에 걸쳐 위아래로 뜨고, 시 글자는 시 선 바로 아래에 붙어서 정시 전후에는 둘이 겹친다.
 * 알약이 정확한 시각을 보여 주므로 그때는 덮이는 시 글자를 감춘다 (달력 앱처럼).
 * RN에 기대지 않는 순수 모듈이라 서버 테스트(server/tests/planNowLine.test.ts)가 본다.
 */

export const HOUR_HEIGHT = 56;
/** 시 글자: 시 선에서 top만큼 아래, 높이는 fType.micro 줄 높이 */
export const HOUR_LABEL = { top: 2, height: 14 } as const;
/** 지금 시각 알약: 선에서 lift만큼 올라가 height만큼 */
export const NOW_TAG = { lift: 11, height: 20 } as const;

/** 지금 시각 알약이 덮는 시 글자의 순번(dayStart 시가 0) — 겹치지 않으면 null */
export function hourHiddenByNow(nowMin: number, dayStart: number, hours: number): number | null {
  const tagTop = ((nowMin - dayStart) * HOUR_HEIGHT) / 60 - NOW_TAG.lift;
  const tagBottom = tagTop + NOW_TAG.height;
  for (let h = 0; h < hours; h++) {
    const labelTop = h * HOUR_HEIGHT + HOUR_LABEL.top;
    if (tagTop < labelTop + HOUR_LABEL.height && tagBottom > labelTop) return h;
  }
  return null;
}
