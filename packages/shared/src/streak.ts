import { shiftIsoDate } from './date';

/**
 * 연속 기록 — 저장한 기록이 있는 날이 오늘(또는 어제)부터 거꾸로 며칠 이어지는지.
 * 저장하지 않고 기록 날짜로 그때그때 센다 (숙련도·피로도와 같게). 아직 오늘 기록이 없어도 어제까지 이어졌으면
 * 그 수를 그대로 보여 준다 — 아침에 앱을 열자마자 0으로 떨어지지 않게. 이틀 이상 비면 0이고, 끊겼다는 말은 쓰지 않는다.
 * 예시 기록(스타터 팩)과 오늘보다 뒤 날짜는 부르는 쪽에서 빼고 넘긴다.
 */
export function streakDays(recordDates: Iterable<string>, today: string): number {
  const days = new Set(recordDates);
  let day = days.has(today) ? today : shiftIsoDate(today, -1);
  let n = 0;
  while (days.has(day)) {
    n += 1;
    day = shiftIsoDate(day, -1);
  }
  return n;
}
