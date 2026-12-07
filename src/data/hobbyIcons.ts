/**
 * 취미 → 선 아이콘 (숙련도 줄). 취미 사전은 공용(packages/shared/src/hobbies.ts), 그림 고르기만 앱에 둔다.
 */
import type { LineIconName } from '@/components/f/LineIcon';
import type { HobbyId } from '../../packages/shared/src';

export const HOBBY_ICON: Record<HobbyId, LineIconName> = {
  running: 'route',
  walking: 'sun',
  cycling: 'route',
  swimming: 'route',
  fitness: 'route',
  yoga: 'leaf',
  climbing: 'route',
  racket: 'route',
  dance: 'music',
  guitar: 'music',
  piano: 'music',
  singing: 'mic',
  drawing: 'pen',
  photo: 'spark',
  cooking: 'pot',
  coffee: 'cup',
  reading: 'book',
  english: 'chat',
  language: 'chat',
  boardgame: 'people',
  plants: 'leaf',
  crafts: 'pen',
  coding: 'book',
};
