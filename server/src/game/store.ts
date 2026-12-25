import type {
  AdventureResult,
  QuestTouch,
  LootItem,
  Stat,
  StatDelta,
  StatKey,
  ThemeText,
  TitleKey,
} from '../../../packages/shared/src/index.js';
import {
  isLootId,
  isQuestSlot,
  isTitleSlot,
  legacyLootSlot,
  legacyStatKey,
  legacyTitleSlot,
  themedLoot,
  toLootId,
} from '../../../packages/shared/src/index.js';

/**
 * 저장은 키로, 이름은 그릴 때 테마에서 — DB의 JSON 열과 shared 타입 사이를 오간다.
 * 칸이 생기기 전 행(이름이 박힌 옛 모양)도 여기서 읽는다. 옛 모양을 고쳐 쓰는 일은 db/themeBackfill.ts가 한다.
 */

// ── 전리품 ──────────────────────────────────────────────────

/** adventures.loot_json에 넣는 모양 */
export interface StoredLoot {
  id: string;
  quantity: number;
  turn?: number;
}

export function lootToJson(loot: readonly LootItem[]): string {
  return JSON.stringify(loot.map((l): StoredLoot => ({ id: l.id, quantity: l.quantity, turn: l.turn })));
}

/**
 * loot_json → 그 기록 테마의 LootItem. 옛 행은 옛 id(wet-cloak)의 LootItem 전체라 LEGACY_LOOT_ID로 찾는다.
 * 못 찾는 항목(칸이 생기기 전 AI가 지어낸 전리품)은 저장된 이름 그대로 둔다 — 아이콘 없이 이름만 보인다.
 */
export function lootFromJson(json: string, theme: ThemeText): LootItem[] {
  const items = JSON.parse(json) as (Partial<LootItem> & { id: string })[];
  return items.map((item) => {
    const id = toLootId(item.id);
    const quantity = typeof item.quantity === 'number' ? item.quantity : 1;
    if (!id) return item as LootItem;
    return { ...themedLoot(id, quantity, theme), ...(item.turn === undefined ? {} : { turn: item.turn }) };
  });
}

// ── 능력치 ──────────────────────────────────────────────────

type StoredStatDelta = Omit<StatDelta, 'label'>;

export function statDeltasToJson(deltas: readonly StatDelta[]): string {
  return JSON.stringify(deltas.map(({ key, delta, tone }): StoredStatDelta => ({ key, delta, tone })));
}

/** stat_deltas_json → 그 기록 테마의 이름표를 붙인 StatDelta (옛 행의 label은 무시) */
export function statDeltasFromJson(json: string, theme: ThemeText): StatDelta[] {
  const deltas = JSON.parse(json) as StoredStatDelta[];
  return deltas.map(({ key, delta, tone }) => ({ key, label: theme.stats[key], delta, tone }));
}

export type StoredStat = Omit<Stat, 'label'>;

export function statsToJson(stats: readonly (Stat | StoredStat)[]): string {
  return JSON.stringify(
    stats.map(({ key, value, icon, colorRole }): StoredStat => ({ key, value, icon, colorRole })),
  );
}

/** stats_json → 프로필 테마의 이름표를 붙인 Stat */
export function statsFromJson(json: string, theme: ThemeText): Stat[] {
  const stats = JSON.parse(json) as StoredStat[];
  return stats.map((s) => ({ ...s, label: theme.stats[s.key] }));
}

// ── 칭호 ────────────────────────────────────────────────────

/** 옛 칭호 문장 목록 → TitleKey 목록 (노말 문구면 칸, 아니면 문장 그대로). 순서·겹침 그대로 */
export function titleKeysFromLegacy(titles: readonly string[]): TitleKey[] {
  const keys: TitleKey[] = [];
  for (const text of titles) {
    const key = legacyTitleSlot(text) ?? text;
    if (!keys.includes(key)) keys.push(key);
  }
  return keys;
}

/** profiles 행의 모은 칭호. 아직 옮기지 않은 옛 행(title_keys_json null)은 titles_json에서 바로 읽는다 */
export function profileTitleKeys(row: { titleKeysJson: string | null; titlesJson: string }): TitleKey[] {
  if (row.titleKeysJson !== null) return JSON.parse(row.titleKeysJson) as TitleKey[];
  return titleKeysFromLegacy(JSON.parse(row.titlesJson) as string[]);
}

/** 기록의 칭호: 칸이면 테마 문구, 칸이 없는 옛 기록이면 저장된 문장 */
export function adventureTitle(row: { titleSlot: string | null; titleBadge: string }, theme: ThemeText) {
  const titleSlot = isTitleSlot(row.titleSlot) ? row.titleSlot : null;
  return { titleSlot, titleBadge: titleSlot ? theme.titles[titleSlot] : row.titleBadge };
}

export { titleKeyOf } from '../../../packages/shared/src/index.js';

// ── 광장 카드 태그 ───────────────────────────────────────────

export interface StoredStatTag {
  key: StatKey;
  delta: number;
}
export interface StoredLootTag {
  /** 전리품 변형 id (LootId). 변형이 생기기 전 카드의 칸 id도 그 칸의 첫 변형이라 그대로 읽힌다 */
  slot: string;
}

/** 광장 카드 능력치 태그 — 애쓴 흔적(피로도)은 빼고 앞 둘 */
export function statTagsFor(adventure: Pick<AdventureResult, 'statDeltas'>): StoredStatTag[] {
  return adventure.statDeltas
    .filter((d) => d.tone !== 'effort')
    .slice(0, 2)
    .map((d) => ({ key: d.key, delta: d.delta }));
}

/** 광장 카드 전리품 태그 — 첫 하나 (이름표에 없는 옛 항목은 뺀다) */
export function lootTagsFor(adventure: Pick<AdventureResult, 'loot'>): StoredLootTag[] {
  return adventure.loot
    .filter((l) => isLootId(l.id))
    .slice(0, 1)
    .map((l) => ({ slot: l.id }));
}

/**
 * 옛 카드 태그 {label: '체력 +2'} → {key, delta}. 이미 새 모양이면 그대로, 맞출 수 없는 태그는 null.
 * 데모 NPC 카드의 '인내 +2'처럼 능력치가 아닌 이름은 맞출 수 없다.
 */
export function upgradeStatTag(tag: unknown): StoredStatTag | null {
  const t = tag as Partial<StoredStatTag> & { label?: string };
  if (t.key && typeof t.delta === 'number') return { key: t.key, delta: t.delta };
  const match = /^(.+?) \+(\d+)$/.exec(t.label ?? '');
  const key = match ? legacyStatKey(match[1]) : null;
  return key ? { key, delta: Number(match![2]) } : null;
}

/** 옛 카드 태그 {label: '젖은 망토', icon} → {slot}. 맞출 수 없는 태그는 null */
export function upgradeLootTag(tag: unknown): StoredLootTag | null {
  const t = tag as Partial<StoredLootTag> & { label?: string };
  if (isLootId(t.slot)) return { slot: t.slot };
  const slot = t.label ? legacyLootSlot(t.label) : null;
  return slot ? { slot } : null;
}

// ── 퀘스트 ──────────────────────────────────────────────────

/** adventures.quests_json → 그 기록이 움직인 퀘스트. 칸이 아닌 항목은 버린다 */
export function questTouchesFromJson(json: string): QuestTouch[] {
  try {
    const list = JSON.parse(json) as unknown;
    return Array.isArray(list) ? (list as QuestTouch[]).filter((t) => isQuestSlot(t?.slot)) : [];
  } catch {
    return [];
  }
}
