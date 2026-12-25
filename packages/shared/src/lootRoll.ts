import { isUndoneRecord } from './adventureEngine';
import { parseIsoDateLocal } from './date';
import type { FatigueClock } from './fatigue';
import { computeHeroMoodChange, type HeroRecord } from './heroMood';
import { hobbyOf } from './hobbies';
import { sceneTimeAt } from './scene';
import { type SkillGain, skillGainView } from './skills';
import { themedLoot } from './themes';
import { type LootId, lootIdsOf, lootRarity, type LootSlot, lootSlotOf, toLootId } from './themes/slots';
import type { ThemeText } from './themes/types';
import type { LootItem, Rarity } from './types';
import { type EntryKind, isUndoneKind } from './undone';

/**
 * 전리품 굴림 (docs/GAME_SYSTEM.md 5절) — 칸(LootSlot)을 변형(LootId) 하나로 정하는 마지막 단계.
 *
 * AI·번역 묶음·키워드 엔진은 칸까지만 고른다. 빈손 막기·희귀도·★3 신호는 모두 여기 한곳이고,
 * 서버와 앱(오프라인)이 같은 함수를 부른다. 별은 기록에서만 정해진다 — 노력·광고·응원은 별을 바꾸지 않는다.
 *
 * 주사위 씨앗은 "사용자 + 날짜 + 칸 + 번호"다. 번호는 그날 그 칸에서 비어 있는 가장 작은 수이고 전리품과 함께 저장한다(LootItem.turn).
 * 글을 고치거나 지우고 다시 써도, 늦게 온 이야기로 다시 만들어도 같은 그림이라 다시 굴리기가 안 된다.
 */

/** 숫자는 여기서만 고친다. 확률은 화면에 적지 않는다 */
export const LOOT_ROLL_RULES = {
  /** 별마다의 몫. 그 칸에 없는 별은 빼고 있는 별끼리 다시 나눈다 */
  weights: { 1: 65, 2: 25, 3: 8, 4: 2 } as Readonly<Record<Rarity, number>>,
  /** ★3 신호: 그 칸이 이만큼 만에 다시 나오면 (첫 드랍은 신호가 아니다) */
  slotAwayDays: 14,
  /** ★3 신호: 앞 기록과 날짜가 이만큼 벌어졌으면 돌아온 날 — 4면 사흘을 꼬박 쉬었다 */
  returnGapDays: 4,
  /** 개운한 회복의 ★3은 이만큼 지나야 다시 나온다 — 야근하고 자는 날마다 나오면 드문 순간이 아니다 */
  recoveredGapDays: 7,
  /** 기록 한 건의 전리품 수 */
  maxItems: 4,
} as const;

/** 순간이 정하는 ★3 — 그 칸이 없던 기록에도 하나 떨어진다 */
export const MOMENT_LOOT = {
  /** 며칠 쉬다 돌아온 날 */
  returned: 'day.return',
  /** 계획을 지킨 날 (계획 완수 보너스를 받은 기록) */
  planKept: 'done.seal',
  /** 지쳐 있다가 개운해진 날 */
  recovered: 'rest.potion',
} as const satisfies Record<string, LootId>;

/** 이 사용자의 다른 기록 하나가 떨어뜨린 것 (예시 기록과 지금 기록은 빼고 넘긴다) */
export interface LootRecord {
  date: string;
  /** 저장된 전리품 — 변형·칸·칸이 생기기 전 id 모두 된다. 번호가 생기기 전 기록은 turn이 없다 */
  loot: readonly Pick<LootItem, 'id' | 'turn'>[];
}

export interface LootMoment {
  userId: string;
  /** 기록 날짜 (yyyy-mm-dd) */
  date: string;
  /** 쓴 때 (그날 0시부터 분) — 하루 조각의 아침·낮·밤 */
  minute: number;
  kind: EntryKind;
  theme: ThemeText;
  history: readonly LootRecord[];
  /** 이 기록이 기른 숙련도 */
  skillGains?: readonly SkillGain[];
  planKept?: boolean;
  recovered?: boolean;
}

// ── 주사위 ────────────────────────────────────────────────────

/** 씨앗 글 → 0~1 (같은 글은 늘 같은 값) */
export function lootDice(seed: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // FNV-1a만 쓰면 끝 글자만 다른 씨앗(날짜·몇 번째)의 값이 서로 붙어 나온다 — murmur3 마무리로 한 번 더 섞는다
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** 그 칸에 있는 별 중 하나 */
function rollRarity(slot: LootSlot, dice: number): Rarity {
  const stars = [...new Set(lootIdsOf(slot).map(lootRarity))];
  const total = stars.reduce((sum, star) => sum + LOOT_ROLL_RULES.weights[star], 0);
  let left = dice * total;
  for (const star of stars) {
    left -= LOOT_ROLL_RULES.weights[star];
    if (left < 0) return star;
  }
  return stars[0];
}

/** 신호를 받은 칸의 별 — ★3, 그 칸에 ★3이 없으면 그 아래에서 가장 높은 별. ★4는 굴림으로만 나온다 */
function signalRarity(slot: LootSlot): Rarity {
  return Math.max(...lootIdsOf(slot).map(lootRarity).filter((star) => star <= 3)) as Rarity;
}

/** 하루 조각 ★1 — 굴리지 않고 쓴 때로 (장면의 때와 같은 시각 구분, 저녁은 밤 조각) */
export function dayPieceAt(minute: number): LootId {
  const time = sceneTimeAt(minute / 60);
  return time === 'morning' ? 'day' : time === 'day' ? 'day.noon' : 'day.night';
}

function pickVariant(slot: LootSlot, rarity: Rarity, dice: number, minute: number): LootId {
  if (slot === 'day' && rarity === 1) return dayPieceAt(minute);
  const ids = lootIdsOf(slot).filter((id) => lootRarity(id) === rarity);
  return ids[Math.floor(dice * ids.length)];
}

// ── 지난 기록 ──────────────────────────────────────────────────

function daysBetween(from: string, to: string): number {
  return Math.round((parseIsoDateLocal(to).getTime() - parseIsoDateLocal(from).getTime()) / 86_400_000);
}

const inSlot = (record: LootRecord, slot: LootSlot) =>
  record.loot.filter(({ id }) => {
    const loot = toLootId(id);
    return loot !== null && lootSlotOf(loot) === slot;
  });

const hasSlot = (record: LootRecord, slot: LootSlot) => inSlot(record, slot).length > 0;

const hasLoot = (record: LootRecord, id: LootId) => record.loot.some((l) => l.id === id);

/** 그날 그 칸에서 비어 있는 가장 작은 번호 — 지운 기록의 번호가 비므로 다시 쓰면 같은 번호로 돌아온다 */
function freeTurn(sameDay: readonly LootRecord[], slot: LootSlot): number {
  const drops = sameDay.flatMap((r) => inSlot(r, slot));
  const used = new Set(drops.flatMap((l) => l.turn ?? []));
  const next = () => {
    let turn = 0;
    while (used.has(turn)) turn += 1;
    return turn;
  };
  // 번호 없이 저장된 것은 빈 번호를 앞에서부터 하나씩 쓴 것으로 본다
  for (const drop of drops) if (drop.turn === undefined) used.add(next());
  return next();
}

function lastDate(records: readonly LootRecord[]): string | null {
  return records.reduce<string | null>((max, r) => (max === null || r.date > max ? r.date : max), null);
}

/**
 * 이 기록으로 지쳐 있음 → 개운한 회복이 됐는지 — 화면의 모습 바뀜과 같은 함수로, 한 일이 있는 기록만 놓고 본다.
 * "귀찮다" 한 줄은 빼고 세므로 그것만으로 지쳐 보인 날은 아니고, 야근이 쌓인 뒤 한 줄 더 적은 날은 맞다
 */
export function recoversFromTired(records: readonly HeroRecord[], record: HeroRecord, now?: FatigueClock): boolean {
  const deeds = records.filter((r) => !isUndoneRecord(r.rawText ?? '', r.tags, r.kind));
  const { from, to } = computeHeroMoodChange({ records: deeds, today: record.date, now }, record);
  return from.mood === 'tired' && from.rule !== 'reluctant' && to.mood === 'recover';
}

// ── 굴림 ──────────────────────────────────────────────────────

/**
 * 칸으로 온 전리품 → 떨어지는 변형들.
 *  1. 한 일이 있는 기록이 빈손이면 이 기록이 기른 취미의 칸, 그것도 없으면 하루 조각 (한 일이 없는 기록은 채우지 않는다)
 *  2. 순간(MOMENT_LOOT)이 있으면 그 ★3을 맨 앞에 — 같은 날 이미 나온 것은 또 주지 않는다.
 *     돌아온 날은 쉬고 온 한 번에 하나(어제 일을 뒤이어 적어도), 개운한 회복은 recoveredGapDays에 하나
 *  3. 나머지 칸은 신호가 있으면 ★3, 없으면 굴린다
 * 이미 변형으로 온 것도 칸으로 되돌려 다시 정하므로 두 번 불러도 같다.
 */
export function rollLoot(items: readonly LootItem[], moment: LootMoment): LootItem[] {
  const { date, theme, history, skillGains = [] } = moment;
  const sameDay = history.filter((r) => r.date === date);
  const before = history.filter((r) => r.date < date);
  const undone = isUndoneKind(moment.kind);

  const quantities = new Map<LootSlot, number>();
  for (const item of items) {
    const id = toLootId(item.id);
    if (id && !quantities.has(lootSlotOf(id))) quantities.set(lootSlotOf(id), item.quantity);
  }
  if (quantities.size === 0 && !undone) {
    const hobbySlots = skillGains.map((g) => hobbyOf(g.hobbyId).loot);
    for (const slot of hobbySlots.length > 0 ? hobbySlots : (['day'] as const)) quantities.set(slot, 1);
  }

  const lastBefore = lastDate(before);
  const returned =
    lastBefore !== null &&
    daysBetween(lastBefore, date) >= LOOT_ROLL_RULES.returnGapDays &&
    !history.some((r) => r.date > lastBefore && hasLoot(r, MOMENT_LOOT.returned));
  const recovered =
    moment.recovered &&
    !history.some(
      (r) => hasLoot(r, MOMENT_LOOT.recovered) && Math.abs(daysBetween(r.date, date)) < LOOT_ROLL_RULES.recoveredGapDays,
    );
  const moments: readonly LootId[] = undone
    ? []
    : [
        ...(returned ? [MOMENT_LOOT.returned] : []),
        ...(moment.planKept ? [MOMENT_LOOT.planKept] : []),
        ...(recovered ? [MOMENT_LOOT.recovered] : []),
      ].filter((id) => !sameDay.some((r) => hasLoot(r, id)));

  const grown = new Set(
    skillGains
      .map(skillGainView)
      .filter((g) => g.isNew || g.leveledUp)
      .map((g) => hobbyOf(g.hobbyId).loot),
  );
  const roll = (slot: LootSlot): LootId => {
    const seed = `${moment.userId}|${date}|${slot}|${freeTurn(sameDay, slot)}`;
    const lastDrop = lastDate(before.filter((r) => hasSlot(r, slot)));
    const away =
      lastDrop !== null &&
      freeTurn(sameDay, slot) === 0 &&
      daysBetween(lastDrop, date) >= LOOT_ROLL_RULES.slotAwayDays;
    const rarity = away || grown.has(slot) ? signalRarity(slot) : rollRarity(slot, lootDice(`${seed}|star`));
    return pickVariant(slot, rarity, lootDice(`${seed}|art`), moment.minute);
  };

  const momentSlots = moments.map(lootSlotOf);
  const ids = [...moments, ...[...quantities.keys()].filter((slot) => !momentSlots.includes(slot)).map(roll)];
  return ids.slice(0, LOOT_ROLL_RULES.maxItems).map((id) => {
    const slot = lootSlotOf(id);
    return { ...themedLoot(id, quantities.get(slot) ?? 1, theme), turn: freeTurn(sameDay, slot) };
  });
}
