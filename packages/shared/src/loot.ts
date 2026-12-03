import { LootItem } from './types';

/**
 * 전리품 라이브러리.
 * 일상 활동이 판타지 아이템으로 번역된 원장(ledger).
 * 엔진과 목 데이터가 함께 참조한다.
 */
export const LOOT_LIBRARY = {
  wetCloak: {
    id: 'wet-cloak',
    name: '젖은 망토',
    description: '비 오는 날의 여정에서 얻는 장비',
    rarity: 1,
    icon: '🧥',
    quantity: 1,
    source: '비 오는 날 바깥 여정을 마치면 드랍',
    flavorText: '회색 하늘 아래에서도 목적지를 향한 자에게 주어지는 망토.',
    category: 'equipment',
    colorRole: 'mind',
  },
  meetingRune: {
    id: 'meeting-rune',
    name: '회의의 룬 조각',
    description: '원탁 회의에서 떨어진 파편',
    rarity: 2,
    icon: '💠',
    quantity: 1,
    source: '회의·미팅을 버텨내면 드랍',
    flavorText: '끝나지 않을 것 같은 원탁 회의에서 떨어진 정신력의 파편.',
    category: 'memory',
    colorRole: 'will',
  },
  gimbapScroll: {
    id: 'gimbap-scroll',
    name: '김밥의 회복 두루마리',
    description: '든든한 한 끼의 기록',
    rarity: 2,
    icon: '📜',
    quantity: 1,
    source: '끼니를 제대로 챙기면 드랍',
    flavorText: '한 줄의 온기로 모험가의 기력을 되살리는 두루마리.',
    category: 'consumable',
    colorRole: 'recovery',
  },
  strengthEmber: {
    id: 'strength-ember',
    name: '근력의 불씨',
    description: '단련장에서 피어난 불씨',
    rarity: 2,
    icon: '🔥',
    quantity: 1,
    source: '몸을 움직인 날 드랍',
    flavorText: '오늘의 땀 한 방울이 내일의 화톳불이 되는 불씨.',
    category: 'equipment',
    colorRole: 'health',
  },
  coffeeGrail: {
    id: 'coffee-grail',
    name: '커피의 성배',
    description: '카페에서 발견한 성유물',
    rarity: 3,
    icon: '☕',
    quantity: 1,
    source: '카페·커피와 함께한 시간에 드랍',
    flavorText: '흐릿한 아침의 마나를 깨우는 따뜻한 성배.',
    category: 'consumable',
    colorRole: 'gold',
  },
  moonBlanket: {
    id: 'moon-blanket',
    name: '달빛 담요',
    description: '달잠의 숲에서 짜인 담요',
    rarity: 3,
    icon: '🌙',
    quantity: 1,
    source: '충분히 쉬어준 날 드랍',
    flavorText: '달잠의 숲 밤바람을 닮은, 세상에서 가장 포근한 담요.',
    category: 'equipment',
    colorRole: 'fatigue',
  },
  friendshipShard: {
    id: 'friendship-shard',
    name: '우정의 조각',
    description: '동료와 보낸 시간의 결정',
    rarity: 3,
    icon: '💎',
    quantity: 1,
    source: '친구·동료와 시간을 보내면 드랍',
    flavorText: '함께 웃던 시간의 온도가 그대로 깃든 조각.',
    category: 'memory',
    colorRole: 'social',
  },
  victoryFlag: {
    id: 'victory-flag',
    name: '작은 승리의 깃발',
    description: '조용한 성취의 증표',
    rarity: 2,
    icon: '🚩',
    quantity: 1,
    source: '해야 할 일을 해낸 날 드랍',
    flavorText: '아무도 모르게 이겨낸 하루에 꽂는 깃발.',
    category: 'memory',
    colorRole: 'health',
  },
  wisdomQuill: {
    id: 'wisdom-quill',
    name: '지혜의 깃펜',
    description: '배움의 시간이 남긴 깃펜',
    rarity: 2,
    icon: '🪶',
    quantity: 1,
    source: '공부·독서의 시간에 드랍',
    flavorText: '한 줄을 읽을 때마다 은은히 빛나는 깃펜.',
    category: 'equipment',
    colorRole: 'mind',
  },
  tidyCharm: {
    id: 'tidy-charm',
    name: '정돈의 부적',
    description: '깨끗해진 공간의 마법',
    rarity: 1,
    icon: '🧹',
    quantity: 1,
    source: '청소·정리를 마치면 드랍',
    flavorText: '먼지를 걷어낸 자리에 좋은 기운이 깃들게 하는 부적.',
    category: 'consumable',
    colorRole: 'recovery',
  },
} as const satisfies Record<string, LootItem>;

export type LootKey = keyof typeof LOOT_LIBRARY;

/**
 * key(`wetCloak`)나 id(`wet-cloak`) → 카탈로그 key. 카탈로그 밖이면 null.
 * AI가 지어낸 key를 걸러내는 문지기다 — 카탈로그 밖 id는 저장 때 외래키에 걸린다.
 */
export function findLootKey(keyOrId: string): LootKey | null {
  if (Object.hasOwn(LOOT_LIBRARY, keyOrId)) return keyOrId as LootKey;
  const entry = Object.entries(LOOT_LIBRARY).find(([, item]) => item.id === keyOrId);
  return entry ? (entry[0] as LootKey) : null;
}

/** 라이브러리에서 복사본을 꺼낸다 (상태 변이 방지). */
export function makeLoot(key: LootKey, quantity = 1): LootItem {
  return { ...LOOT_LIBRARY[key], quantity };
}
