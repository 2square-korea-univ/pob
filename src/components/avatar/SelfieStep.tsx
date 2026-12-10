/**
 * 첫 하루 맨 앞 — 셀카로 내 캐릭터 (첫 하루 흐름의 자리, src/components/tutorial/slots/selfie.tsx).
 * 이미 캐릭터가 있거나 그리는 중이면 바로 넘어간다.
 */
import React, { useEffect, useRef, useState } from 'react';

import type { SelfieStepProps } from '@/components/tutorial/slots/types';
import { useAvatar } from '@/state/Avatar';

import { SelfieFlow } from './SelfieFlow';

export function SelfieStep({ onDone }: SelfieStepProps) {
  const { view } = useAvatar();
  // 처음 열 때 한 번만 본다 — 이 단계에서 캐릭터가 생겨도 단계는 그대로 두고, 단계가 onDone을 부른다
  const [already] = useState(() => view.current !== null && view.job?.state !== 'making');
  const called = useRef(false);
  useEffect(() => {
    if (!already || called.current) return;
    called.current = true;
    onDone();
  }, [already, onDone]);
  if (already) return null;
  return <SelfieFlow onDone={onDone} />;
}
