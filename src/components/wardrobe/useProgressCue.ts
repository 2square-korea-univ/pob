import { useState } from 'react';

import { react, type Cue, type Progress } from './director';

/** 화면이 떠 있는 동안 기록을 남기거나 레벨이 오르는 순간을 감정 신호로 바꾼다 */
export function useProgressCue(who: string, openRecord: string | undefined, level: number): Cue | null {
  const [seen, setSeen] = useState<Progress>({ who, openRecord, level });
  const [cue, setCue] = useState<Cue | null>(null);
  if (seen.who !== who || seen.openRecord !== openRecord || seen.level !== level) {
    const { progress, feeling } = react(seen, { who, openRecord, level });
    setSeen(progress);
    if (feeling) setCue((prev) => ({ feeling, key: (prev?.key ?? 0) + 1 }));
  }
  return cue;
}
