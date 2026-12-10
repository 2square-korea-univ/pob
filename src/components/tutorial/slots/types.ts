import type React from 'react';

/**
 * 첫 하루 흐름(src/app/first-day.tsx)이 다른 조각에 열어 두는 자리 — 셀카 캐릭터와 첫 레벨업 보상.
 * 자리는 slots/selfie.tsx·slots/reward.tsx가 채운다. 비어 있으면(null) 흐름은 그 자리를 건너뛰고 지금 윤슬 그림을 쓴다.
 * 순서와 규칙은 docs/GAME_SYSTEM.md 16절.
 */

/** 셀카 단계 — 첫 하루 맨 앞, 첫 기록 전에만 뜬다. 셀카(시늉) → 이미지로 내 캐릭터 */
export interface SelfieStepProps {
  /** 다음으로 ("조금 전까지 뭐 하다 왔어?"). 찍었든 건너뛰었든 부른다. 이미 캐릭터가 있으면 바로 불러도 된다 */
  onDone: () => void;
}

/**
 * 첫 하루 화면의 주인공 그림 (도착·계획·레벨업). 셀카 캐릭터가 아직 없으면(안 찍음·만드는 중·실패)
 * fallback(지금 윤슬)을 그대로 그린다. 말풍선은 흐름이 그림 위에 따로 띄운다.
 */
export interface SelfieHeroProps {
  /** 그림 상자 크기(pt, 정사각) */
  size: number;
  fallback: React.ReactNode;
}

/** 첫 레벨업 보상 — 레벨업 연출 바로 뒤. 받기(로그인)·친구 초대·파티 권하기는 이 자리 안의 일이다 */
export interface FirstLevelRewardProps {
  /** 오른 레벨 (보통 2) */
  level: number;
  /** 마침 — 첫 하루를 닫고 오늘 탭으로 간다 (거기서 옷장이 열리는 연출) */
  onDone: () => void;
}
