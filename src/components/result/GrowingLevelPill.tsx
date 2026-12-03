import React, { useEffect, useState } from 'react';
import { Easing } from 'react-native';

import { LevelPill } from '@/components/f';

const FILL_MS = 700;
const easeOut = Easing.bezier(0.16, 1, 0.3, 1);

/**
 * 레벨 알약 — 기록 결과에서는 오늘 얻은 경험치만큼 고리가 차오른다 (시안 .lv .fg ring-fill 700ms).
 * 공용 LevelPill은 값만 받으므로 여기서 프레임마다 값을 넘긴다. run이 false면 처음부터 끝 값.
 */
export function GrowingLevelPill({
  level,
  from,
  to,
  delay,
  run,
  onPress,
}: {
  level: number;
  from: number;
  to: number;
  delay: number;
  run: boolean;
  onPress: () => void;
}) {
  const [progress, setProgress] = useState(run ? from : to);

  useEffect(() => {
    if (!run) return;
    let frame = 0;
    let start = 0;
    const tick = (t: number) => {
      if (!start) start = t;
      const k = Math.min(1, (t - start) / FILL_MS);
      setProgress(from + (to - from) * easeOut(k));
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    const timer = setTimeout(() => {
      frame = requestAnimationFrame(tick);
    }, delay);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [from, to, delay, run]);

  return <LevelPill level={level} progress={run ? progress : to} onPress={onPress} />;
}
