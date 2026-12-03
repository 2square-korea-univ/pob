import React from 'react';

import { FPlaceholder } from '@/components/f/FPlaceholder';

/** 계획 탭 — 빈 자리. 계획 레인이 시안 F planner.html / planner-week.html로 채운다. */
export default function PlanScreen() {
  return (
    <FPlaceholder
      title="계획"
      line="오늘 계획과 실제를 나란히 놓는 자리예요"
      sub="곧 열려요. 지금은 오늘 화면에서 한 줄을 남겨 주세요."
    />
  );
}
