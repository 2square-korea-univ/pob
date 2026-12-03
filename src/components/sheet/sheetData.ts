/**
 * 캐릭터 화면 숫자 — 저장·공유된 모험(adventures)에서 "오늘 얻은 경험치"와 "이번 주 오른 능력치"를 센다.
 * 프로필 값(level, xp, stats)은 그대로 쓰고, 여기서는 더하기만 한다.
 */
import type { AdventureResult, StatKey } from '@/types';
import { parseIsoDateLocal } from '@/utils/date';

import { dayNumber } from './recordText';

/** 이번 주(월요일부터 오늘까지)에 들어가는 날인지 */
export function inThisWeek(isoDate: string, today: string): boolean {
  const weekday = parseIsoDateLocal(today).getDay(); // 0 = 일
  const monday = dayNumber(today) - ((weekday + 6) % 7);
  const n = dayNumber(isoDate);
  return n >= monday && n <= dayNumber(today);
}

/** 오늘 저장한 모험들의 경험치 합 */
export function todayXp(adventures: readonly AdventureResult[], today: string): number {
  return adventures.filter((a) => a.date === today).reduce((sum, a) => sum + a.xpGained, 0);
}

/** 이번 주 오른 능력치 (피로도는 뺀다 — 피로도는 따로 보여 준다) */
export function weekStatGains(
  adventures: readonly AdventureResult[],
  today: string,
): Partial<Record<StatKey, number>> {
  const gains: Partial<Record<StatKey, number>> = {};
  for (const a of adventures) {
    if (!inThisWeek(a.date, today)) continue;
    for (const d of a.statDeltas) {
      if (d.key === 'fatigue' || d.delta <= 0) continue;
      gains[d.key] = (gains[d.key] ?? 0) + d.delta;
    }
  }
  return gains;
}

/** 피로도 이름과 한 줄. 높아도 경고가 아니라 "많이 움직였다"는 흔적으로 말한다. */
export function fatigueCopy(value: number): { level: string; note: string } {
  if (value >= 60) return { level: '높은 편', note: '많이 움직인 한 주예요. 오늘 밤 푹 자면 내려가요.' };
  if (value >= 30) return { level: '보통', note: '꾸준히 움직인 한 주예요. 푹 자면 가뿐해져요.' };
  return { level: '가벼움', note: '몸이 가벼운 한 주예요.' };
}
