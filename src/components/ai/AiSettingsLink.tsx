import React, { useState } from 'react';

import { DocLink } from '@/components/legal/LegalLinks';
import { AI_CONSENT_UI } from '@/state/aiConsentFlow';

import { AiSettingsSheet } from './AiSettingsSheet';

/** 캐릭터 화면 맨 아래 "AI로 보내기" → 쓴 글·셀카 스위치 */
export function AiSettingsLink() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <DocLink label={AI_CONSENT_UI.settings.title} role="button" onPress={() => setOpen(true)} />
      <AiSettingsSheet visible={open} onClose={() => setOpen(false)} />
    </>
  );
}
