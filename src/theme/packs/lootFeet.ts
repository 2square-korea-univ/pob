import type { LootSlot, ThemeId } from '../../../packages/shared/src';

/**
 * 전리품 그림 아래 빈 줄 수 (64칸 기준). 그림마다 물건 아래에 투명한 줄이 4~14칸 있어서,
 * 장면 소품처럼 바닥·선반에 놓을 때 이만큼 내려 보이는 바닥을 자리에 맞춘다.
 * 그림만 담은 표라 묶음 검사(server/tests/themePacks.test.ts)가 PNG에서 다시 재어 맞는지 본다.
 */
export const LOOT_FOOT_CELLS: Readonly<Partial<Record<ThemeId, Record<LootSlot, number>>>> = {
  normal: { rain: 4, meeting: 8, meal: 10, workout: 5, cafe: 5, rest: 8, friend: 11, done: 6, study: 5, tidy: 5 },
  hunter: { rain: 6, meeting: 8, meal: 7, workout: 7, cafe: 5, rest: 11, friend: 5, done: 5, study: 5, tidy: 5 },
  murim: { rain: 9, meeting: 11, meal: 6, workout: 12, cafe: 5, rest: 14, friend: 5, done: 7, study: 5, tidy: 5 },
};
