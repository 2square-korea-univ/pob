import { useEffect, useMemo } from 'react';
import { useWindowDimensions } from 'react-native';

import { recentLoot } from '@/components/bag/bagData';
import { useAppState } from '@/state/AppState';
import { lastScenePlace, rememberScenePlace } from '@/theme/sceneArt';
import { useSceneTime } from '@/theme/sceneClock';
import { useAppTheme } from '@/theme/ThemeContext';
import {
  SCENE_PROP_COUNT,
  scenePlaceFor,
  toLootSlot,
  type HeroMood,
  type LootSlot,
  type SceneTime,
} from '../../../packages/shared/src';

import { sceneStageHeight, type HeroScene } from './Hero';

/** 선반 칸이 없는 옛 전리품을 건너뛰고도 셋을 채우려고 넉넉히 본다 */
const LOOT_LOOKAHEAD = 12;

export interface HeroSceneSetup {
  /** Hero에 넘길 장면 (지금 테마에 장면이 없으면 null → 빛 무대) */
  scene: HeroScene | null;
  /** 장면 무대 높이 (장면이 없으면 null → 화면의 원래 높이) */
  stageHeight: number | null;
  time: SceneTime;
}

/**
 * 오늘·캐릭터가 같이 쓰는 장면 준비: 때(기기 시각), 놓을 전리품(최근 주운 것 셋), 무대 높이.
 * 기록을 받는 중(waiting)에는 윤슬을 숨기고 마지막으로 그린 장소를 그린다. 받고 나면 그 장소를 적어 둔다.
 *
 * reachTop: 무대가 화면 맨 위에서 떨어진 거리 (머리말 높이). 무대 높이는 nominalTop(머리말만 있을 때)으로
 * 정해서, 튜토리얼 카드처럼 머리말이 길어져도 무대는 그대로 두고 장면만 위로 더 늘린다.
 */
export function useHeroScene({
  mood,
  waiting,
  reachTop,
  nominalTop,
}: {
  mood: HeroMood;
  waiting: boolean;
  reachTop: number;
  nominalTop: number;
}): HeroSceneSetup {
  const { look } = useAppTheme();
  const time = useSceneTime();
  const { width } = useWindowDimensions();
  const { adventures, profile } = useAppState();

  const loot = useMemo(() => {
    const slots: LootSlot[] = [];
    for (const item of recentLoot(adventures, profile.inventory, LOOT_LOOKAHEAD)) {
      const slot = toLootSlot(item.id);
      if (slot && !slots.includes(slot)) slots.push(slot);
      if (slots.length === SCENE_PROP_COUNT) break;
    }
    return slots;
  }, [adventures, profile.inventory]);

  useEffect(() => {
    if (!waiting) rememberScenePlace(scenePlaceFor(mood));
  }, [waiting, mood]);

  const on = !!look.scenes;
  const scene = useMemo<HeroScene | null>(
    () => (on ? { time, loot, reachTop, hiddenPlace: waiting ? lastScenePlace() : undefined } : null),
    [on, time, loot, reachTop, waiting],
  );
  return { scene, stageHeight: on ? sceneStageHeight(width, nominalTop) : null, time };
}
