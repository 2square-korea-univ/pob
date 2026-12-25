import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

import {
  dayPieceAt,
  entryKindByRules,
  generateAdventureFromEntry,
  getThemeText,
  isUndoneKind,
  LOOT_IDS,
  LOOT_ROLL_RULES,
  LOOT_SLOTS,
  lootDice,
  type LootId,
  lootIdsOf,
  lootKindOf,
  type LootMoment,
  lootRarity,
  type LootSlot,
  lootSlotOf,
  NORMAL_THEME,
  recoversFromTired,
  rollLoot,
  skillGainsFor,
  type SkillRecord,
  THEME_IDS,
  themedLoot,
  toLootId,
} from '../../packages/shared/src/index.js';

/** 전리품 굴림 (docs/GAME_SYSTEM.md 5절) — 빈손 막기, 다시 써도 같은 그림, 별 분포, ★3 신호 */

const HERE = path.dirname(fileURLToPath(import.meta.url));

const loot = (...slots: LootSlot[]) => slots.map((slot) => themedLoot(slot, 1, NORMAL_THEME));

function moment(over: Partial<LootMoment> = {}): LootMoment {
  return {
    userId: 'user-1',
    date: '2026-12-25',
    minute: 21 * 60,
    kind: 'done',
    theme: NORMAL_THEME,
    history: [],
    ...over,
  };
}

const ids = (items: { id: string }[]) => items.map((l) => l.id);

/** 신호 없이 굴린 별을 많이 세어 본다 */
function starShare(slot: LootSlot, rolls = 6000): Record<number, number> {
  const count: Record<number, number> = {};
  for (let i = 0; i < rolls; i++) {
    const [item] = rollLoot(loot(slot), moment({ userId: `user-${i}` }));
    count[item.rarity] = (count[item.rarity] ?? 0) + 1 / rolls;
  }
  return count;
}

describe('이름표', () => {
  it('칸 15개, 변형 51개 — 칸 id가 그 칸의 첫 ★1이다', () => {
    expect(LOOT_SLOTS).toHaveLength(15);
    expect(LOOT_IDS).toHaveLength(51);
    expect(new Set(LOOT_IDS).size).toBe(51);
    for (const slot of LOOT_SLOTS) {
      expect(lootIdsOf(slot)[0]).toBe(slot);
      expect(lootRarity(slot), slot).toBe(1);
      for (const id of lootIdsOf(slot)) {
        expect(lootSlotOf(id)).toBe(slot);
        if (id !== slot) expect(id.startsWith(`${slot}.`), id).toBe(true);
      }
    }
  });

  it('저장된 id는 변형·칸·칸이 생기기 전 id 모두 읽는다', () => {
    expect(toLootId('meal.soup')).toBe('meal.soup');
    expect(toLootId('meal')).toBe('meal');
    expect(toLootId('gimbap-scroll')).toBe('meal');
    expect(toLootId('meal.unknown')).toBeNull();
    expect(toLootId('rainbowUmbrella')).toBeNull();
  });
});

describe('빈손 막기', () => {
  it('한 일이 있는 기록이 빈손이면 하루 조각 하나 — ★1은 쓴 때로 고른다', () => {
    expect([4 * 60 + 59, 5 * 60, 9 * 60 + 59, 10 * 60, 16 * 60 + 59, 17 * 60, 23 * 60 + 59, 0].map(dayPieceAt)).toEqual([
      'day.night', 'day', 'day', 'day.noon', 'day.noon', 'day.night', 'day.night', 'day.night',
    ]);
    for (const kind of ['done', 'mixed'] as const) {
      const items = rollLoot([], moment({ kind }));
      expect(items).toHaveLength(1);
      expect(lootSlotOf(items[0].id as LootId)).toBe('day');
    }
  });

  it('한 일이 없는 기록은 채우지 않고, 떨어진 것(날씨·힘든 하루)은 그대로 둔다', () => {
    for (const kind of ['plan', 'reluctant', 'thought'] as const) {
      expect(rollLoot([], moment({ kind }))).toEqual([]);
      expect(rollLoot(loot('rain'), moment({ kind })).map((l) => lootSlotOf(l.id as LootId))).toEqual(['rain']);
    }
  });

  it('숙련도만 자란 기록은 하루 조각 대신 그 취미의 칸', () => {
    const skillGains = [{ hobbyId: 'guitar' as const, xp: 30, totalXp: 300 }];
    expect(rollLoot([], moment({ skillGains })).map((l) => lootSlotOf(l.id as LootId))).toEqual(['make']);
  });

  it.each(THEME_IDS)('씨앗 기록 1,141개 중 한 일이 있는 기록은 빈손이 없다: %s', (themeId) => {
    const theme = getThemeText(themeId);
    const seeds = seedRecords();
    expect(seeds).toHaveLength(1141);
    const empty: string[] = [];
    let done = 0;
    for (const [i, rawText] of seeds.entries()) {
      const date = '2026-12-25';
      const entry = {
        id: `seed-${i}`, date, rawText, moodTags: [], activityTags: [], attachments: [],
        visibility: 'private' as const, createdAt: `${date}T12:00:00Z`,
      };
      const kind = lootKindOf(rawText);
      const items = rollLoot(generateAdventureFromEntry(entry, { streakDays: 0 }, theme).loot, moment({ userId: `u${i}`, theme, kind }));
      expect(items.length, rawText).toBeLessThanOrEqual(LOOT_ROLL_RULES.maxItems);
      for (const item of items) expect(item.name, item.id).toBe(theme.loot[item.id as LootId].name);
      if (isUndoneKind(entryKindByRules(rawText))) continue;
      done += 1;
      if (items.length === 0) empty.push(rawText);
    }
    expect(empty).toEqual([]);
    expect(done).toBeGreaterThan(1000);
  });
});

/** 번역 묶음의 씨앗 원문 (겹치지 않게) — 저장소에 있는 시험 글이고 사용자 기록이 아니다 */
function seedRecords(): string[] {
  const file = path.resolve(HERE, '../translations/normal/library.jsonl');
  const text = existsSync(file) ? readFileSync(file, 'utf8') : gunzipSync(readFileSync(`${file}.gz`)).toString('utf8');
  const seeds = new Map<string, string>();
  for (const line of text.split('\n')) {
    if (!line) continue;
    const row = JSON.parse(line) as { seedId: string; seed: string };
    seeds.set(row.seedId, row.seed);
  }
  return [...seeds.values()];
}

describe('다시 써도 같은 그림', () => {
  it('같은 사람·날짜·칸이면 글·종류·쓴 때가 달라도 같은 변형이다', () => {
    for (const slot of LOOT_SLOTS.filter((s) => s !== 'day')) {
      const first = ids(rollLoot(loot(slot), moment()));
      expect(ids(rollLoot(loot(slot), moment({ minute: 9 * 60, kind: 'mixed' })))).toEqual(first);
      // 다른 칸과 함께 와도, 이미 굴린 것을 다시 굴려도 같다
      expect(ids(rollLoot(loot(slot, slot === 'meal' ? 'cafe' : 'meal'), moment()))[0]).toBe(first[0]);
      expect(ids(rollLoot(rollLoot(loot(slot), moment()), moment()))).toEqual(first);
    }
  });

  it('그날 그 칸의 몇 번째인지, 날짜, 사람이 바뀌면 다시 굴린다', () => {
    const seen = (over: (i: number) => Partial<LootMoment>) =>
      new Set(Array.from({ length: 40 }, (_, i) => ids(rollLoot(loot('meal'), moment(over(i))))[0])).size;
    const drop = { date: '2026-12-25', loot: [{ id: 'meal' }] };
    expect(seen((i) => ({ history: Array.from({ length: i }, () => drop) }))).toBeGreaterThan(2);
    expect(seen((i) => ({ date: `2026-11-${String((i % 30) + 1).padStart(2, '0')}` }))).toBeGreaterThan(2);
    expect(seen((i) => ({ userId: `u${i}` }))).toBeGreaterThan(2);
  });

  it('그날 둘 중 첫째를 지우고 다시 쓰면 첫째 번호로 돌아온다 — 남은 것을 본떠 또 뽑거나 다시 굴릴 수 없다', () => {
    for (let i = 0; i < 40; i++) {
      const at = (...history: LootMoment['history']) => rollLoot(loot('meal'), moment({ userId: `u${i}`, history }));
      const day = (items: ReturnType<typeof at>) => ({ date: '2026-12-25', loot: items });
      const first = at();
      const second = at(day(first));
      const third = at(day(first), day(second));
      expect([first[0].turn, second[0].turn, third[0].turn]).toEqual([0, 1, 2]);
      expect(at(day(second), day(third))).toEqual(first);
      expect(at(day(first), day(third))).toEqual(second);
      // 번호가 생기기 전 기록은 앞 번호부터 쓴 것으로 센다
      expect(at({ date: '2026-12-25', loot: [{ id: 'meal' }] })).toEqual(second);
    }
  });

  it('수량은 그대로 두고 겹친 칸은 하나만', () => {
    const items = rollLoot([themedLoot('meal', 2, NORMAL_THEME), ...loot('meal.soup' as LootSlot)], moment());
    expect(items).toHaveLength(1);
    expect(items[0].quantity).toBe(2);
  });
});

describe('별 나누기', () => {
  it('★1 65 · ★2 25 · ★3 8을 그 칸에 있는 별끼리 다시 나눈다', () => {
    const { weights } = LOOT_ROLL_RULES;
    for (const slot of ['meal', 'rain', 'workout', 'day'] as const) {
      const stars = [...new Set(lootIdsOf(slot).map(lootRarity))];
      const total = stars.reduce((sum, star) => sum + weights[star], 0);
      const share = starShare(slot);
      expect(Object.keys(share).map(Number).sort(), slot).toEqual([...stars].sort());
      for (const star of stars) expect(Math.abs(share[star] - weights[star] / total), `${slot} ★${star}`).toBeLessThan(0.025);
    }
  });

  it('같은 별 안에서는 고르게 나온다 (끝 글자만 다른 씨앗도 뭉치지 않는다)', () => {
    const count = new Map<string, number>();
    for (let i = 0; i < 6000; i++) {
      const [item] = rollLoot(loot('meal'), moment({ userId: `user-${i}` }));
      if (item.rarity === 1) count.set(item.id, (count.get(item.id) ?? 0) + 1);
    }
    const total = [...count.values()].reduce((a, b) => a + b, 0);
    expect(count.size).toBe(3);
    for (const [id, n] of count) expect(Math.abs(n / total - 1 / 3), id).toBeLessThan(0.03);

    const dice = Array.from({ length: 1000 }, (_, i) => lootDice(`same|2026-12-25|meal|${i}|star`));
    for (let bin = 0; bin < 10; bin++) {
      const share = dice.filter((d) => Math.floor(d * 10) === bin).length / dice.length;
      expect(Math.abs(share - 0.1), `칸 ${bin}`).toBeLessThan(0.04);
    }
  });
});

describe('★3 신호', () => {
  const past = (date: string, ...ids: string[]) => ({ date, loot: ids.map((id) => ({ id })) });
  /** 신호가 없을 때 ★1이 나오는 사람 — 신호가 있어야만 별이 바뀌는지 본다 */
  const plainUser = (slot: LootSlot) =>
    Array.from({ length: 50 }, (_, i) => `plain-${i}`).find(
      (userId) => rollLoot(loot(slot), moment({ userId }))[0].rarity === 1,
    )!;

  it('그 칸이 14일 만에 다시 나오면 ★3 — 첫 드랍·13일·오늘 이미 나온 칸은 아니다', () => {
    const userId = plainUser('meal');
    const star = (...history: LootMoment['history']) => rollLoot(loot('meal'), moment({ userId, history }))[0].rarity;
    const yesterday = past('2026-12-24', 'cafe');
    expect(star()).toBe(1);
    expect(star(past('2026-12-11', 'meal.box'), yesterday)).toBe(3);
    expect(star(past('2026-12-11', 'gimbap-scroll'), yesterday)).toBe(3);
    expect(star(past('2026-12-12', 'meal'), yesterday)).toBe(1);
    const again = rollLoot(loot('meal'), moment({ userId, history: [past('2026-12-11', 'meal'), yesterday, past('2026-12-25', 'meal.feast')] }));
    const withoutOld = rollLoot(loot('meal'), moment({ userId, history: [past('2026-12-24', 'meal'), past('2026-12-25', 'meal.feast')] }));
    expect(ids(again)).toEqual(ids(withoutOld));
    // 첫째를 지우고 다시 쓰면 첫째 번호이므로, 둘째가 남아 있어도 신호가 그대로다
    const second = { date: '2026-12-25', loot: [{ id: 'meal' as const, turn: 1 }] };
    expect(star(past('2026-12-11', 'meal'), yesterday, second)).toBe(3);
  });

  it('취미의 첫 기록과 숙련도 레벨 업이면 그 취미의 칸이 ★3 (★3이 없는 칸은 ★2)', () => {
    const saved: SkillRecord[] = [];
    const user = plainUser('make');
    const play = (n: number) => {
      const date = `2026-12-${String(n).padStart(2, '0')}`;
      const skillGains = skillGainsFor({ rawText: '기타 연습했다', date }, saved);
      saved.push({ date, skillGains });
      return rollLoot(loot('make'), moment({ userId: user, date: '2026-12-25', skillGains }))[0].id;
    };
    // 첫 기록 → 35, 둘째 → 70(Lv 2), 셋째 → 105 (그대로 Lv 2)
    expect([play(1), play(2), play(3)]).toEqual(['make.frame', 'make.frame', 'make']);

    const run = skillGainsFor({ rawText: '러닝 했다', date: '2026-12-25' }, []);
    expect(ids(rollLoot(loot('workout'), moment({ skillGains: run })))).toEqual(['workout.feather']);
  });

  it('사흘을 꼬박 쉬고 돌아온 날에는 다시 켠 등불이 맨 앞에 — 그날 한 번만', () => {
    const history = [past('2026-12-21', 'meal')];
    expect(ids(rollLoot(loot('meal'), moment({ history })))[0]).toBe('day.return');
    expect(ids(rollLoot(loot('meal'), moment({ history })))).toHaveLength(2);
    expect(ids(rollLoot(loot('meal'), moment({ history: [past('2026-12-22', 'meal')] })))).not.toContain('day.return');
    expect(ids(rollLoot(loot('meal'), moment({ history: [...history, past('2026-12-25', 'day.return')] })))).toHaveLength(1);
    // 첫 기록은 돌아온 날이 아니다
    expect(ids(rollLoot(loot('meal'), moment()))).toHaveLength(1);
  });

  it('돌아온 날의 등불은 쉬고 온 한 번에 하나 — 어제 일을 뒤이어 적어도 또 나오지 않는다', () => {
    const history = [past('2026-12-18', 'meal'), past('2026-12-25', 'day.return', 'meal')];
    expect(ids(rollLoot(loot('cafe'), moment({ date: '2026-12-24', history })))).not.toContain('day.return');
    // 한 번 받은 뒤 다시 며칠 쉬면 또 나온다
    expect(ids(rollLoot(loot('cafe'), moment({ date: '2026-12-29', history })))[0]).toBe('day.return');
  });

  it('개운한 회복의 물약은 이레에 하나', () => {
    const potion = (...history: LootMoment['history']) =>
      ids(rollLoot(loot('meal'), moment({ recovered: true, history }))).includes('rest.potion');
    const yesterday = past('2026-12-24', 'cafe');
    expect(potion(yesterday)).toBe(true);
    expect(potion(past('2026-12-19', 'rest.potion'), yesterday)).toBe(false);
    expect(potion(past('2026-12-18', 'rest.potion'), yesterday)).toBe(true);
    // 지난 날짜로 뒤이어 적어도 이레에 하나
    expect(potion(yesterday, past('2026-12-27', 'rest.potion'))).toBe(false);
  });

  it('"귀찮다" 한 줄로 지쳐 보인 것은 지친 날이 아니다 — 야근이 쌓였다가 자면 개운한 회복', () => {
    const at = (hour: number) => `2026-12-25T${hour}:00:00`;
    const record = (id: string, rawText: string, hour: number) => ({ id, rawText, date: '2026-12-25', createdAt: at(hour) });
    const slept = record('z', '푹 잤다', 22);
    const now = new Date(at(22));
    expect(recoversFromTired([record('a', '운동하기 귀찮다', 20)], slept, now)).toBe(false);
    const overtime = [record('a', '야근했다', 19), record('b', '또 야근', 20)];
    expect(recoversFromTired(overtime, slept, now)).toBe(true);
    expect(recoversFromTired([...overtime, record('c', '운동하기 귀찮다', 21)], slept, now)).toBe(true);
  });

  it('계획을 지킨 기록·개운해진 기록은 그 칸이 없어도 ★3이 붙고, 있으면 그 칸이 바뀐다 (넷까지)', () => {
    expect(ids(rollLoot(loot('meal'), moment({ planKept: true })))[0]).toBe('done.seal');
    expect(ids(rollLoot(loot('done'), moment({ planKept: true })))).toEqual(['done.seal']);
    expect(ids(rollLoot(loot('rest', 'meal'), moment({ recovered: true })))[0]).toBe('rest.potion');
    expect(rollLoot(loot('rest', 'meal'), moment({ recovered: true }))).toHaveLength(2);
    const all = rollLoot(
      loot('meal', 'cafe', 'friend', 'study'),
      moment({ planKept: true, recovered: true, history: [past('2026-12-10', 'tidy')] }),
    );
    expect(ids(all).slice(0, 3)).toEqual(['day.return', 'done.seal', 'rest.potion']);
    expect(all).toHaveLength(4);
  });

  it('한 일이 없는 기록에는 순간의 ★3을 더하지 않는다', () => {
    const history = [past('2026-12-10', 'meal')];
    expect(rollLoot([], moment({ kind: 'plan', history, planKept: true, recovered: true }))).toEqual([]);
  });
});
