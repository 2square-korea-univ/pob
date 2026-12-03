import React from 'react';

import { FPlaceholder } from '@/components/f/FPlaceholder';

/** 광장 탭 — 빈 자리. 광장 레인이 시안 F connect.html로 채운다. */
export default function PlazaScreen() {
  return (
    <FPlaceholder
      title="광장"
      line="내 기록에 맞춘 모임과 소식이 올 자리예요"
      sub="곧 열려요. 비교 대신 응원으로 채울게요."
    />
  );
}
