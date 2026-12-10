import type React from 'react';

import { SelfieHero as AvatarSelfieHero } from '@/components/avatar/SelfieHero';
import { SelfieStep as AvatarSelfieStep } from '@/components/avatar/SelfieStep';

import type { SelfieHeroProps, SelfieStepProps } from './types';

/**
 * 셀카 캐릭터 자리 (src/components/avatar). null이면 첫 하루는 셀카 단계를 건너뛰고 지금 윤슬 그림을 쓴다.
 */
export const SelfieStep: React.ComponentType<SelfieStepProps> | null = AvatarSelfieStep;
export const SelfieHero: React.ComponentType<SelfieHeroProps> | null = AvatarSelfieHero;
