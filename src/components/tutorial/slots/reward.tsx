import type React from 'react';

import { FirstLevelReward as Reward } from '@/components/reward/FirstLevelReward';

import type { FirstLevelRewardProps } from './types';

/**
 * 첫 레벨업 보상 자리 — 아공간 주머니·겨울 코트·일주일 경험치 버프권(로그인하면 받기)·친구 초대
 * (src/components/reward/FirstLevelReward.tsx, GAME_SYSTEM 24절). null이면 레벨업 연출 뒤 바로 오늘 탭으로 간다.
 */
export const FirstLevelReward: React.ComponentType<FirstLevelRewardProps> | null = Reward;
