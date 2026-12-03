import type { ImageSourcePropType } from 'react-native';

import { LOOT_LIBRARY } from './loot';

/**
 * 전리품·재화 픽셀 아이콘 (시안 F).
 *
 * 모든 파일은 256×256 투명 PNG이고, 64×64 픽셀 격자를 4배 최근접 확대한 그림이다.
 * 그래서 64·128·256처럼 64의 정수배 크기로 그리면 픽셀 크기가 고르게 유지된다.
 * 희귀도는 반짝임 개수로만 살짝 드러나므로, 별 표시 같은 희귀도 UI는 앱이 따로 그린다.
 */

type LootId = (typeof LOOT_LIBRARY)[keyof typeof LOOT_LIBRARY]['id'];

/** 키는 LootItem.id. 카탈로그에 새 전리품이 생겨도 아이콘이 없으면 이모지로 대체된다. */
const LOOT_ICONS: Partial<Record<LootId, ImageSourcePropType>> = {
  'wet-cloak': require('../../assets/loot/wet-cloak.png'),
  'meeting-rune': require('../../assets/loot/meeting-rune.png'),
  'gimbap-scroll': require('../../assets/loot/gimbap-scroll.png'),
  'strength-ember': require('../../assets/loot/strength-ember.png'),
  'coffee-grail': require('../../assets/loot/coffee-grail.png'),
  'moon-blanket': require('../../assets/loot/moon-blanket.png'),
  'friendship-shard': require('../../assets/loot/friendship-shard.png'),
  'victory-flag': require('../../assets/loot/victory-flag.png'),
  'wisdom-quill': require('../../assets/loot/wisdom-quill.png'),
  'tidy-charm': require('../../assets/loot/tidy-charm.png'),
};

/** 키는 PlayerProfile의 재화 필드 이름과 같다. */
export const CURRENCY_ICONS = {
  stardust: require('../../assets/loot/currency-stardust.png'),
  memoryStones: require('../../assets/loot/currency-memory.png'),
} as const satisfies Record<'stardust' | 'memoryStones', ImageSourcePropType>;

/**
 * 전리품 id로 아이콘을 찾는다. 서버·LLM이 카탈로그 밖의 id를 줄 수 있으므로
 * 모르는 id는 undefined를 돌려 호출부가 item.icon(이모지)으로 대체하게 한다.
 */
export function lootIconFor(id: string): ImageSourcePropType | undefined {
  return Object.hasOwn(LOOT_ICONS, id) ? LOOT_ICONS[id as LootId] : undefined;
}

const ID_BY_NAME: ReadonlyMap<string, LootId> = new Map(
  Object.values(LOOT_LIBRARY).map((item) => [item.name, item.id]),
);

/** 피드 lootTags처럼 이름만 있는 곳에서 쓴다. 모르는 이름은 undefined. */
export function lootIconForName(name: string): ImageSourcePropType | undefined {
  const id = ID_BY_NAME.get(name);
  return id === undefined ? undefined : LOOT_ICONS[id];
}
