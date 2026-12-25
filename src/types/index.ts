/**
 * 도메인 타입은 packages/shared로 이동했다 (서버와 공유).
 * 모바일 코드의 기존 '@/types' import를 깨지 않기 위한 re-export.
 */
export * from '../../packages/shared/src/types';
export type { LootId, LootSlot, TitleKey, TitleSlot } from '../../packages/shared/src/themes/slots';
export type { ThemeId } from '../../packages/shared/src/themes/types';
