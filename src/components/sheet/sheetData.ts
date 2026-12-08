/**
 * 캐릭터 화면 숫자 — 저장·공유된 모험(adventures)에서 "오늘 얻은 경험치"와 "이번 주 오른 능력치"를 센다.
 * 프로필 값(level, xp, stats)은 그대로 쓰고, 여기서는 더하기만 한다.
 */
import { recordXpOf } from '../../../packages/shared/src';
import { FATIGUE_RULES } from '@/services/heroMood';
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

/** 오늘 저장한 모험들의 경험치 합 — 달성한 퀘스트 보수까지 (프로필 경험치가 오른 만큼, 일지 합과 같다) */
export function todayXp(adventures: readonly AdventureResult[], today: string): number {
  return adventures.filter((a) => a.date === today).reduce((sum, a) => sum + recordXpOf(a), 0);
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

/**
 * 피로도 줄의 말 (docs/GAME_SYSTEM.md 19절). 높아도 경고가 아니라 애쓴 흔적으로, 낮아도 칭찬하지 않는다 —
 * 어느 쪽이 좋다는 순위 없이 며칠이 어땠는지와 숫자가 움직이는 길만 말한다. 높을 때는 회복 드랍을 알려 준다.
 * 구간은 회복 드랍이 시작하는 값(FATIGUE_RULES.recoveryDrop.from)에 맞춘다.
 */
export function fatigueCopy(value: number): { level: string; note: string } {
  if (value >= FATIGUE_RULES.recoveryDrop.from) {
    return { level: '많이 애씀', note: '애쓴 흔적이 쌓였어요. 이럴 땐 회복 전리품이 더 잘 떨어져요.' };
  }
  if (value >= 30) return { level: '꾸준', note: '애쓰고 쉬기를 오간 며칠이에요. 자고 나면 조금씩 내려가요.' };
  return { level: '잔잔', note: '느긋하게 흘러간 며칠이에요. 애쓴 날엔 오르고, 쉬면 내려가요.' };
}
