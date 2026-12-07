import type { HeroRecord } from './heroMood';

/**
 * 서버 스타터 팩이 새 계정에 심는 예시 기록의 태그 (entries.activityTags).
 * 일지에 보여 줄 수는 있지만 모습·피로도 계산에는 넣지 않는다 — 기록이 없는 첫 화면은 푹 쉬는 중, 피로도 0.
 */
export const STARTER_RECORD_TAG = 'starter';

export function isStarterRecord(record: Pick<HeroRecord, 'tags'>): boolean {
  return record.tags?.includes(STARTER_RECORD_TAG) ?? false;
}
