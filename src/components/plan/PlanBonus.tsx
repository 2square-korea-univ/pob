/**
 * 계획 완수 보너스 칩 (docs/GAME_SYSTEM.md 20절) — 계획을 만들 때는 "끝내면 +20"(테두리), 끝낸 기록에서는
 * 경험치 칩 옆에 받은 보너스(오늘 얻은 것이라 연두)를 따로.
 */
import React from 'react';

import { GainChip } from '@/components/f';

export function PlanBonusChip({ xp, got = false, size = 'sm' }: { xp: number; got?: boolean; size?: 'sm' | 'md' }) {
  return (
    <GainChip
      size={size}
      icon="calendar"
      xp={got}
      label={got ? `계획 +${xp}` : `끝내면 +${xp}`}
      a11yLabel={got ? `계획 완수 보너스 경험치 +${xp}` : `계획을 끝내면 경험치 +${xp}`}
    />
  );
}
