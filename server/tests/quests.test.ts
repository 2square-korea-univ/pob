import { describe, expect, it } from 'vitest';

import {
  HOBBIES,
  QUEST_BONUS,
  QUEST_KINDS,
  QUEST_PLAN,
  QUEST_SIGNALS,
  QUEST_SLOT_DEFS,
  QUEST_SLOTS,
  fillQuestText,
  questHint,
  questPlannedLabel,
  questReason,
  questSignalsOf,
  recordXpOf,
  shiftIsoDate,
  THEME_TEXTS,
  type Quest,
  type QuestBoard,
  type QuestKind,
  type QuestSignal,
  type QuestSlot,
  type ThemeId,
  type ThemeText,
  TUTORIAL_STEPS,
} from '../../packages/shared/src/index.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { kindCandidates, pickQuests, type PickInput, type QuestHistoryRecord } from '../src/game/quests.js';
import { ensureCatalog } from '../src/game/starter.js';
import { bannedWordsIn } from '../src/llm/bannedWords.js';
import type { StatDecider, StatDecision } from '../src/llm/jev/index.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { AGREED, agreeToAi, REAL_RECIPIENTS } from './aiConsentHelper.js';

/**
 * 퀘스트 (docs/GAME_SYSTEM.md 19절) — 신호, 판 고르기, API(판·다른 걸로·숨기기), 기록으로 달성, 저장 때 보너스.
 * mock 프로바이더와 가짜 결정기만 쓴다 (과금 없음).
 */

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const DAY = '2026-12-08';

describe('신호 (공용)', () => {
  const signals = (rawText: string, statDeltas?: { key: 'recovery' | 'health' | 'social'; delta: number }[]) =>
    questSignalsOf({ rawText, statDeltas });

  it('키워드 엔진 활동과 모습 분류를 신호로 옮긴다 (산책은 엔진 밖 낱말이라 모습 분류가 잡는다)', () => {
    expect(signals('친구랑 공원 산책했다')).toEqual(['move', 'friend']);
    expect(signals('낮잠 잤다')).toEqual(['rest']);
    expect(signals('카페에서 책 읽었다')).toEqual(['cafe', 'study']);
    expect(signals('회의만 세 개')).toEqual(['work']);
  });

  it('가족·짝과 함께 한 일도 "누군가와 함께"로 본다', () => {
    expect(signals('엄마랑 저녁 먹었다')).toEqual(['meal', 'friend']);
  });

  it('능력치 결정이 +3 이상이면 그 신호로 본다 (키워드 밖의 쉼)', () => {
    expect(signals('멍하니 창밖을 봤다')).toEqual([]);
    expect(signals('멍하니 창밖을 봤다', [{ key: 'recovery', delta: 3 }])).toEqual(['rest']);
    expect(signals('멍하니 창밖을 봤다', [{ key: 'recovery', delta: 2 }])).toEqual([]);
  });
});

describe('판 고르기 (pickQuests)', () => {
  const day = (n: number) => shiftIsoDate(DAY, -n);
  const history = (...days: [number, QuestSignal[]][]): QuestHistoryRecord[] =>
    days.map(([n, s]) => ({ date: day(n), signals: s }));
  const pick = (over: Partial<PickInput>) =>
    pickQuests({ today: DAY, history: [], occupied: [], open: 3, cooling: new Set(), seed: 'u:1', ...over });
  const kinds = (picks: { slot: (typeof QUEST_SLOTS)[number] }[]) => picks.map((p) => QUEST_SLOT_DEFS[p.slot].kind);

  it('기록이 적은 사람(14일에 기록한 날 3일 미만)은 첫걸음·돌보기·첫걸음', () => {
    const picks = pick({});
    expect(kinds(picks)).toEqual(['easy', 'easy', 'care']);
    expect(picks.map((p) => p.slot)).toEqual(expect.arrayContaining(['one-line', 'two-days']));
  });

  it('요즘 달리는 사람: 이어 가기는 움직이기 한 번 더, 넓히기는 함께 움직이기, 돌보기는 같은 신호로 겹치지 않는다', () => {
    const picks = pick({ history: history([0, ['move']], [2, ['move']], [4, ['move', 'meal']], [9, ['study']]) });
    expect(picks).toContainEqual({ slot: 'again-move', basis: 'move' });
    expect(picks).toContainEqual({ slot: 'move-together', basis: 'move' });
    expect(kinds(picks)).toEqual(['continue', 'care', 'widen']);
    // 달리기 한 번으로 둘이 함께 끝나는 '가볍게 걷기'는 이어 가기와 같은 판에 두지 않는다
    expect(picks.map((p) => p.slot)).not.toContain('short-walk');
  });

  it('업무 기록이 몰렸으면(7일에 2일 이상, 기록한 날의 절반 넘음) 돌보기는 푹 쉬기를 먼저', () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      const picks = pick({ seed, history: history([0, ['work']], [1, ['work']], [2, ['work', 'study']], [3, ['study']]) });
      expect(picks.find((p) => QUEST_SLOT_DEFS[p.slot].kind === 'care')?.slot).toBe('rest-well');
    }
  });

  it('최근에 숨기거나 바꾼 칸은 다른 후보가 있으면 다시 주지 않는다', () => {
    const picks = pick({ cooling: new Set(['one-line'] as const) });
    expect(picks.map((p) => p.slot)).not.toContain('one-line');
    expect(picks).toHaveLength(3);
  });

  it('결은 겹치지 않는다 — 산책 하루만 있어도 첫걸음·돌보기·이어 가기', () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const picks = pick({ seed, history: history([0, ['move']]) });
      expect(new Set(kinds(picks)).size).toBe(3);
      expect(kinds(picks)).toContain('continue');
    }
  });

  it('상태창 예시(돌보기 셋): 첫걸음 둘이 쉬는 중(어제 달성·기간 지남)이어도 결을 섞는다', () => {
    for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const picks = pick({ seed, history: history([1, ['move']]), rested: new Set<QuestSlot>(['one-line', 'two-days']) });
      expect(new Set(kinds(picks)).size).toBe(3);
      // 쉬는 칸은 결을 섞는 데 필요한 하나만 다시 준다
      expect(picks.filter((p) => p.slot === 'one-line' || p.slot === 'two-days')).toHaveLength(1);
    }
  });

  it('겹쳐도 되는 때 ①: 기록이 하나도 없으면 결이 첫걸음·돌보기 둘뿐이라 첫걸음이 겹친다', () => {
    expect(kinds(pick({}))).toEqual(['easy', 'easy', 'care']);
  });

  it('겹쳐도 되는 때 ②: 사용자가 물린 칸(숨김·바꿈)으로는 결을 섞지 않는다', () => {
    const picks = pick({ cooling: new Set<QuestSlot>(['one-line', 'two-days']) });
    expect(kinds(picks)).toEqual(['care', 'care', 'care']);
  });

  it('결이 겹치는 판은 이어 가기·넓히기 바탕이 될 기록이 없을 때뿐이다 (무작위 300판)', () => {
    let state = 7;
    const rand = (n: number) => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state % n;
    };
    const SIGNALS: QuestSignal[] = ['move', 'rest', 'meal', 'cafe', 'friend', 'study', 'tidy', 'work'];
    let overlapped = 0;
    for (let i = 0; i < 300; i++) {
      const records = Array.from({ length: rand(6) }, (): [number, QuestSignal[]] => [
        rand(30),
        Array.from({ length: 1 + rand(2) }, () => SIGNALS[rand(SIGNALS.length)]),
      ]);
      const rested = new Set<QuestSlot>(QUEST_SLOTS.filter(() => rand(4) === 0));
      const input: PickInput = { today: DAY, history: history(...records), occupied: [], open: 3, cooling: new Set(), rested, seed: `s${i}` };
      const picks = pickQuests(input);
      expect(picks).toHaveLength(3);
      const picked = kinds(picks);
      if (new Set(picked).size === 3) continue;
      overlapped += 1;
      // 겹쳤다면 판에 없는 결은 후보가 아예 없다 (첫걸음·돌보기는 늘 있으니 이어 가기·넓히기)
      const missing = (['continue', 'widen', 'care', 'easy'] as QuestKind[]).filter((k) => !picked.includes(k));
      for (const k of missing) expect(kindCandidates(k, input)).toEqual([]);
      expect(missing.every((k) => k === 'continue' || k === 'widen')).toBe(true);
    }
    expect(overlapped).toBeGreaterThan(0); // 기록이 없는 판도 섞여 있다 — 시험이 빈 말이 아니게
  });

  it('판에 있는 결은 빼고 빈 자리만 채운다', () => {
    const picks = pick({
      history: history([0, ['move']], [2, ['move']], [5, ['move']]),
      occupied: [{ slot: 'again-move', kind: 'continue' }],
      open: 2,
    });
    expect(kinds(picks)).toEqual(['care', 'widen']);
  });
});

describe('테마 글 (퀘스트)', () => {
  const packs = Object.entries(THEME_TEXTS) as [ThemeId, ThemeText][];
  /** 풀어쓰는 안내 말투 — 퀘스트 화면은 세계 안의 짧은 말로 쓴다 (2026-12-08 오너 의견 "~있어요는 AI/토스식 풀어쓰기") */
  const CHATTY = /있어요|해 봐요|봐요|바뀌어요|끝나요|돼요|예요|이에요|에요|주세요|세요|해요/;
  const ORDERS = /하라|해라|하세요|해야|꼭 |반드시|할 것/;
  const PUNISH = /실패|놓쳤|못 했|벌칙|마감 기한|패널티|디버프|탈락/;
  /** 화면에 보이는 퀘스트 말 전부 (칸 이름·짧은 이름·한 줄은 따로 본다) */
  const screenWords = (theme: ThemeText) => {
    const q = theme.quests;
    return [
      q.word, q.board, q.done, q.intro, q.paper, q.reward, q.swap, q.hide, q.hidden, q.undo, q.swapUsed, q.stale, q.empty,
      q.hint.show, q.hint.hide, q.now.title, q.now.meta, fillQuestText(q.now.doneMeta, { n: 2 }), questPlannedLabel(theme, '목 19시'),
      ...Object.values(q.reasons), ...Object.values(q.basis),
    ];
  };

  it.each(packs)('%s: 칸마다 이름 12자·짧은 이름 3자·한 줄 32자 이하, 금지어·벌주는 말·풀어쓰기 없음', (_id, theme) => {
    for (const slot of QUEST_SLOTS) {
      const { name, short, line } = theme.quests.slots[slot];
      expect(name.length, `${slot} 이름`).toBeLessThanOrEqual(12);
      // 이번 주 저녁 칸 아래 (칸 폭 43pt, 12pt 글자 셋)
      expect(short.length, `${slot} 짧은 이름 ${short}`).toBeLessThanOrEqual(3);
      expect(short.trim(), `${slot} 짧은 이름`).not.toBe('');
      expect(line.length, `${slot} 한 줄`).toBeLessThanOrEqual(32);
      for (const text of [name, short, line]) {
        expect(bannedWordsIn(text), text).toEqual([]);
        expect(text, text).not.toMatch(PUNISH);
        expect(text, text).not.toMatch(ORDERS);
        expect(text, text).not.toMatch(CHATTY);
      }
    }
  });

  it.each(packs)('%s: 시트·도장·단추·꼬리표 말은 짧고, 금지어·벌주는 말·시키는 말·풀어쓰기가 없다', (_id, theme) => {
    for (const text of screenWords(theme)) {
      expect(text.trim(), JSON.stringify(text)).not.toBe('');
      expect(bannedWordsIn(text), text).toEqual([]);
      expect(text, text).not.toMatch(PUNISH);
      expect(text, text).not.toMatch(ORDERS);
      expect(text, text).not.toMatch(CHATTY);
    }
    const q = theme.quests;
    expect(q.intro.length, q.intro).toBeLessThanOrEqual(32);
    for (const text of [q.swap, q.hide, q.reward, q.hint.show, q.hint.hide]) expect(text.length, text).toBeLessThanOrEqual(10);
    expect(q.hidden.length, q.hidden).toBeLessThanOrEqual(8);
    expect(q.undo.length, q.undo).toBeLessThanOrEqual(6);
    expect(q.planned).toContain('{when}');
    expect(q.now.doneMeta).toContain('{n}');
    expect(q.hint.show).not.toBe(q.hint.hide);
  });

  it.each(packs)('%s: 까닭 꼬리표는 결마다 이 테마 말로 채워지고 18자 이하다 (빈 자리 없음, 가장 긴 취미 이름·Lv 99까지)', (_id, theme) => {
    for (const kind of QUEST_KINDS) {
      for (const basis of [null, ...QUEST_SIGNALS]) {
        for (const basisSkill of [null, ...HOBBIES.map((h) => h.id)]) {
          for (const level of [undefined, 3, 99]) {
            const reason = questReason({ kind, basis, basisSkill }, theme, level);
            expect(reason, `${kind}/${basis}/${basisSkill}/${level}`).not.toMatch(/[{}]/);
            expect(reason.length, reason).toBeLessThanOrEqual(18);
          }
        }
      }
    }
  });

  it.each(packs)('%s: 행동 설명은 기본으로 접혀 있고, 누르면 그 칸의 한 줄이 펼쳐지고, 다시 누르면 접힌다', (_id, theme) => {
    for (const slot of QUEST_SLOTS) {
      const folded = questHint(slot, theme, false);
      expect(folded).toEqual({ expanded: false, label: theme.quests.hint.show, line: null });
      const open = questHint(slot, theme, !folded.expanded);
      expect(open).toEqual({ expanded: true, label: theme.quests.hint.hide, line: theme.quests.slots[slot].line });
      expect(questHint(slot, theme, !open.expanded)).toEqual(folded);
    }
  });

  it('접힌 카드에도 보이는 까닭 꼬리표에는 행동 설명·계획 이름이 들어가지 않는다', () => {
    const actions = [
      ...packs.flatMap(([, theme]) => QUEST_SLOTS.map((slot) => theme.quests.slots[slot].line)),
      ...Object.values(QUEST_PLAN).map((plan) => plan!.title),
    ];
    const reasons = packs.flatMap(([, theme]) =>
      QUEST_KINDS.flatMap((kind) =>
        [null, ...QUEST_SIGNALS].flatMap((basis) =>
          [null, ...HOBBIES.map((h) => h.id)].flatMap((basisSkill) => [
            questReason({ kind, basis, basisSkill }, theme),
            questReason({ kind, basis, basisSkill }, theme, 3),
          ]),
        ),
      ),
    );
    for (const reason of new Set(reasons)) {
      for (const action of actions) expect(reason, `${reason} ⊃ ${action}`).not.toContain(action);
      expect(reason, reason).not.toMatch(/먹어요|걸어요|움직여요|쉬어 가요|만나요|정리해요|남겨 주세요|해 봐요/);
    }
  });

  it('까닭 꼬리표는 지친 까닭을 짚지 않고, 테마마다 그 세계 말이다', () => {
    for (const [, theme] of packs) expect(questReason({ kind: 'care', basis: null }, theme)).not.toMatch(/일|업무|야근|지쳤/);
    const [normal, hunter, murim] = (['normal', 'hunter', 'murim'] as const).map((id) => THEME_TEXTS[id]!);
    expect(questReason({ kind: 'continue', basis: 'move' }, normal)).toBe('단련 이어서');
    expect(questReason({ kind: 'continue', basis: 'move' }, hunter)).toBe('단련 연속');
    expect(questReason({ kind: 'continue', basis: 'move' }, murim)).toBe('외공 이어 닦기');
    expect(questReason({ kind: 'widen', basis: 'move', basisSkill: 'running' }, normal, 2)).toBe('러닝 Lv 2에서');
    expect(questPlannedLabel(normal, '목 19시')).toBe('목 19시 출발');
    expect(questPlannedLabel(hunter, '오늘 22시')).toBe('오늘 22시 예약');
    expect(questPlannedLabel(murim, '목 19시')).toBe('목 19시 수련');
    expect(fillQuestText('오늘 {n}건 완수 {x}', { n: 2 })).toBe('오늘 2건 완수 {x}');
  });
});

// ── API ─────────────────────────────────────────────────────

/** 능력치 결정을 풀어 줄 때까지 붙잡는 가짜 결정기 */
function gatedDecider(statDeltas: StatDecision['statDeltas']) {
  let release = () => {};
  const gate = new Promise<void>((r) => (release = r));
  const decider: StatDecider = {
    recipients: REAL_RECIPIENTS.openai,
    async decide() {
      await gate;
      return { statDeltas, record: { decidedBy: 'openai' } } as StatDecision;
    },
  };
  return { decider, release: () => release() };
}

async function setup(statDecider?: StatDecider) {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  let today = DAY;
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    statDecider,
    quiet: true,
    rateLimits: false,
    today: () => today,
  });
  const auth = await app.request('/auth/anonymous', { method: 'POST' });
  const { token, user } = (await auth.json()) as { token: string; user: { id: string } };
  agreeToAi(db, user.id);
  const call = async (path: string, init: RequestInit = {}): Promise<{ status: number; body: Json }> => {
    const res = await app.request(path, {
      ...init,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
    });
    return { status: res.status, body: await res.json() };
  };
  const post = (path: string, body?: unknown) =>
    call(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
  const record = async (rawText: string, early = false) => {
    const res = await post('/adventures/generate', { rawText, date: today, early, consent: AGREED });
    expect(res.status).toBe(201);
    return res.body;
  };
  const finishTutorial = async () => {
    for (const step of TUTORIAL_STEPS) expect((await post('/me/tutorial', { step })).status).toBe(200);
  };
  const board = async (): Promise<QuestBoard> => {
    const res = await call('/me/quests');
    expect(res.status).toBe(200);
    return res.body;
  };
  return {
    call,
    post,
    record,
    finishTutorial,
    board,
    setDay: (d: string) => (today = d),
  };
}

const slots = (quests: Quest[]) => quests.map((q) => q.slot);

describe('퀘스트 API', () => {
  it('튜토리얼 전에는 빈 판이고, 그동안 쓴 기록은 퀘스트를 움직이지 않는다', async () => {
    const t = await setup();
    expect(await t.board()).toEqual({ quests: [], swapAvailable: false, locked: 'tutorial', today: DAY });
    const res = await t.record('그냥 하루를 보냈다');
    expect(res.adventure.quests).toBeUndefined();
    expect((await t.post('/me/quests/nope/swap')).status).toBe(403);
  });

  it('튜토리얼을 마치면 판이 셋으로 차고, 다시 불러도 같은 판이다', async () => {
    const t = await setup();
    await t.finishTutorial();
    const first = await t.board();
    expect(first.locked).toBeNull();
    expect(first.quests).toHaveLength(3);
    // 내 기록이 없는 사람 → 첫걸음 둘 + 돌보기
    expect(first.quests.map((q) => q.kind)).toEqual(['easy', 'easy', 'care']);
    for (const q of first.quests) {
      expect(q).toMatchObject({ status: 'active', themeId: 'normal', progress: 0, bonus: QUEST_BONUS, issuedOn: DAY });
      expect(q.endsOn).toBe(shiftIsoDate(DAY, 6));
    }
    expect((await t.board()).quests.map((q) => q.id)).toEqual(first.quests.map((q) => q.id));
  });

  it('맞는 기록이 오면 저절로 달성하고, 하루에 한 번까지 세고, 보너스는 저장할 때 경험치·별가루로만 들어간다', async () => {
    const t = await setup();
    await t.finishTutorial();
    const before = (await t.call('/me')).body.profile;
    await t.board();

    const res = await t.record('그냥 하루를 보냈다');
    const touches = res.adventure.quests as Json[];
    expect(touches.find((q) => q.slot === 'one-line')).toMatchObject({ completed: true, progress: 1, bonus: QUEST_BONUS });
    expect(touches.find((q) => q.slot === 'two-days')).toMatchObject({ completed: false, progress: 1, target: 2, bonus: { xp: 0, stardust: 0 } });

    const saved = await t.post(`/adventures/${res.adventure.id}/save`);
    expect(saved.body.profileDelta.questBonus).toEqual(QUEST_BONUS);
    expect(saved.body.profileDelta.xpGained).toBe(res.adventure.xpGained + QUEST_BONUS.xp);
    const after = (await t.call('/me')).body.profile;
    expect(after.xp).toBe(before.xp + res.adventure.xpGained + QUEST_BONUS.xp);
    expect(after.stardust).toBe(before.stardust + res.adventure.currencyGained + QUEST_BONUS.stardust);
    // 능력치는 그 기록의 증감만큼만 (퀘스트는 능력치를 올리지 않는다)
    const statOf = (p: Json, key: string) => p.stats.find((s: Json) => s.key === key).value;
    for (const s of before.stats as Json[]) {
      const delta = (res.adventure.statDeltas as Json[]).find((d) => d.key === s.key)?.delta ?? 0;
      expect(statOf(after, s.key)).toBe(s.value + (s.key === 'fatigue' ? 0 : delta));
    }

    // 같은 날 한 줄 더: 이틀 한 줄씩은 더 세지 않는다
    const again = await t.record('오늘도 그냥 보냈다');
    expect((again.adventure.quests ?? []).some((q: Json) => q.slot === 'two-days')).toBe(false);

    // 오늘은 달성한 것이 "달성"으로 남는다
    const today = await t.board();
    expect(today.quests.find((q) => q.slot === 'one-line')?.status).toBe('completed');

    // 다음 날: 달성한 자리는 새 것으로, 이틀 한 줄씩은 이어서 달성
    t.setDay(shiftIsoDate(DAY, 1));
    const next = await t.board();
    expect(slots(next.quests)).not.toContain('one-line');
    expect(next.quests).toHaveLength(3);
    const day2 = await t.record('또 하루');
    expect((day2.adventure.quests as Json[]).find((q) => q.slot === 'two-days')).toMatchObject({ completed: true, progress: 2 });
  });

  it('다른 걸로: 하루에 한 번, 같은 결의 다른 퀘스트가 바로 온다', async () => {
    const t = await setup();
    await t.finishTutorial();
    const { quests } = await t.board();
    const care = quests.find((q) => q.kind === 'care')!;

    const swapped = await t.post(`/me/quests/${care.id}/swap`);
    expect(swapped.status).toBe(200);
    const board = swapped.body as QuestBoard;
    expect(board.swapAvailable).toBe(false);
    expect(board.quests).toHaveLength(3);
    expect(board.quests.map((q) => q.id)).not.toContain(care.id);
    const fresh = board.quests.find((q) => q.kind === 'care')!;
    expect(fresh.slot).not.toBe(care.slot);

    const twice = await t.post(`/me/quests/${fresh.id}/swap`);
    expect(twice.status).toBe(409);
    expect(twice.body.error.code).toBe('swap_used');

    t.setDay(shiftIsoDate(DAY, 1));
    expect((await t.board()).swapAvailable).toBe(true);
  });

  it('숨기기: 그 자리는 오늘 비워 두고 내일 다른 것으로 채운다', async () => {
    const t = await setup();
    await t.finishTutorial();
    const { quests } = await t.board();
    const hidden = quests[0];
    const res = await t.post(`/me/quests/${hidden.id}/hide`);
    expect(res.status).toBe(200);
    expect(res.body.quests).toHaveLength(2);
    expect((await t.board()).quests).toHaveLength(2);
    expect((await t.post(`/me/quests/${hidden.id}/hide`)).status).toBe(409);

    t.setDay(shiftIsoDate(DAY, 1));
    const next = await t.board();
    expect(next.quests).toHaveLength(3);
    expect(slots(next.quests)).not.toContain(hidden.slot);
  });

  it('숨기기 되돌리기: 오늘 숨긴 것은 그대로 돌아오고, 숨긴 흔적(물린 칸·빈 자리)이 남지 않는다', async () => {
    const t = await setup();
    await t.finishTutorial();
    const before = await t.board();
    const hidden = before.quests[1];
    expect((await t.post(`/me/quests/${hidden.id}/hide`)).body.quests).toHaveLength(2);

    const undone = await t.post(`/me/quests/${hidden.id}/unhide`);
    expect(undone.status).toBe(200);
    expect(undone.body).toEqual(before);
    expect(await t.board()).toEqual(before);

    // 두 번은 안 되고, 진행 중인 것·없는 것도 안 된다
    const again = await t.post(`/me/quests/${hidden.id}/unhide`);
    expect([again.status, again.body.error.code]).toEqual([409, 'quest_not_hidden']);
    expect((await t.post(`/me/quests/nope/unhide`)).status).toBe(404);

    // 되돌린 뒤 다시 숨기고 되돌려도 된다 (숨기기는 언제든, 바꾸기 하루 한 번은 그대로)
    expect((await t.post(`/me/quests/${hidden.id}/hide`)).status).toBe(200);
    expect((await t.post(`/me/quests/${hidden.id}/unhide`)).status).toBe(200);
    expect((await t.board()).swapAvailable).toBe(true);

    // 다음 날에도 그 퀘스트는 판에 있다 (물린 칸으로 바뀌지 않음)
    t.setDay(shiftIsoDate(DAY, 1));
    expect((await t.board()).quests.map((q) => q.id)).toContain(hidden.id);
  });

  it('숨기기 되돌리기는 숨긴 그날만 — 다음 날에는 빈 자리가 이미 새 것으로 찼다', async () => {
    const t = await setup();
    await t.finishTutorial();
    const { quests } = await t.board();
    const hidden = quests[0];
    await t.post(`/me/quests/${hidden.id}/hide`);
    t.setDay(shiftIsoDate(DAY, 1));
    const next = await t.board();
    const late = await t.post(`/me/quests/${hidden.id}/unhide`);
    expect([late.status, late.body.error.code]).toEqual([409, 'quest_not_hidden']);
    expect(await t.board()).toEqual(next);
  });

  it('기간(7일)이 지나면 조용히 새 것으로 바뀐다 — 실패라는 말 없이', async () => {
    const t = await setup();
    await t.finishTutorial();
    const first = await t.board();
    t.setDay(shiftIsoDate(DAY, 6));
    expect((await t.board()).quests.map((q) => q.id)).toEqual(first.quests.map((q) => q.id));
    t.setDay(shiftIsoDate(DAY, 7));
    const later = await t.board();
    expect(later.quests).toHaveLength(3);
    for (const q of later.quests) expect(first.quests.map((f) => f.id)).not.toContain(q.id);
    expect(JSON.stringify(later)).not.toMatch(/실패|놓쳤|expired/);
  });

  it('퀘스트는 받은 때의 테마로 남고, 갈아입은 뒤 새로 받는 것은 새 테마다', async () => {
    const t = await setup();
    await t.finishTutorial();
    const first = await t.board();
    expect((await t.call('/me/theme', { method: 'PUT', body: JSON.stringify({ themeId: 'hunter' }) })).status).toBe(200);
    const after = await t.post(`/me/quests/${first.quests[2].id}/swap`);
    const kept = after.body.quests.filter((q: Quest) => first.quests.some((f) => f.id === q.id));
    expect(kept.every((q: Quest) => q.themeId === 'normal')).toBe(true);
    expect(after.body.quests.find((q: Quest) => !first.quests.some((f) => f.id === q.id))?.themeId).toBe('hunter');
  });

  it('원문은 판에도 광장에도 나가지 않는다', async () => {
    const t = await setup();
    await t.finishTutorial();
    await t.board();
    const secret = '서울시 비밀동 친구랑 산책';
    const res = await t.record(secret);
    await t.post(`/adventures/${res.adventure.id}/share`);
    expect(JSON.stringify(await t.board())).not.toContain('비밀동');
    expect(JSON.stringify((await t.call('/feed')).body)).not.toContain('비밀동');
    expect(JSON.stringify(res.adventure.quests)).not.toContain('비밀동');
  });

  it('업무가 몰린 사람의 돌보기는 푹 쉬기다 — 튜토리얼 전에 쓴 기록도 판을 고르는 재료', async () => {
    const gated = gatedDecider([{ key: 'recovery', delta: 4, tone: 'positive' }]);
    const t = await setup(gated.decider);
    t.setDay(shiftIsoDate(DAY, -2));
    const w1 = await t.record('야근했다', true);
    t.setDay(shiftIsoDate(DAY, -1));
    const w2 = await t.record('오늘도 야근', true);
    gated.release();
    await t.call(`/adventures/${w1.adventure.id}/wait?pending=stats&timeoutMs=1000`);
    await t.call(`/adventures/${w2.adventure.id}/wait?pending=stats&timeoutMs=1000`);
    t.setDay(DAY);
    await t.finishTutorial();
    const { quests } = await t.board();
    expect(slots(quests)).toContain('rest-well');
  });

  it('early: 처음 응답에는 키워드로 맞춘 것만, 능력치가 오면 더해진다 (거두지 않는다)', async () => {
    const gated = gatedDecider([{ key: 'recovery', delta: 4, tone: 'positive' }]);
    const t = await setup(gated.decider);
    t.setDay(shiftIsoDate(DAY, -2));
    // 결정기를 붙잡아 둔 동안이라 early로 (지난 기록은 받기 전 날짜라 나중에 능력치가 와도 퀘스트를 세지 않는다)
    await t.record('야근했다', true);
    t.setDay(shiftIsoDate(DAY, -1));
    await t.record('오늘도 야근', true);
    t.setDay(DAY);
    await t.finishTutorial();
    expect(slots((await t.board()).quests)).toContain('rest-well');

    const res = await t.record('멍하니 창밖을 봤다', true);
    expect(res.adventure.pending).toContain('stats');
    const firstTouches = (res.adventure.quests ?? []) as Json[];
    expect(firstTouches.some((q) => q.slot === 'rest-well')).toBe(false);
    expect(firstTouches.find((q) => q.slot === 'one-line')?.completed).toBe(true);

    gated.release();
    const waited = await t.call(`/adventures/${res.adventure.id}/wait?pending=stats&timeoutMs=2000`);
    const touches = waited.body.adventure.quests as Json[];
    expect(touches.find((q) => q.slot === 'rest-well')).toMatchObject({ completed: true });
    expect(touches.find((q) => q.slot === 'one-line')?.completed).toBe(true);

    const saved = await t.post(`/adventures/${res.adventure.id}/save`);
    expect(saved.body.profileDelta.questBonus).toEqual({ xp: QUEST_BONUS.xp * 2, stardust: QUEST_BONUS.stardust * 2 });
  });

  it('이 기록으로 얻은 경험치(recordXpOf)는 퀘스트 보수까지 — 캐릭터 "오늘 기록으로"·일지 합이 프로필이 오른 만큼과 같다', async () => {
    const t = await setup();
    await t.finishTutorial();
    await t.board();
    const before = (await t.call('/me')).body.profile.xp as number;
    const first = await t.record('퇴근하고 한강 5km 뛰었다'); // 첫걸음(한 줄 남기기)을 달성한다
    const second = await t.record('저녁에 통기타 연습 30분');
    await t.post(`/adventures/${first.adventure.id}/save`);
    await t.post(`/adventures/${second.adventure.id}/save`);
    const after = (await t.call('/me')).body.profile.xp as number;

    const ids = [first.adventure.id, second.adventure.id];
    const saved = ((await t.call('/adventures')).body.adventures as { id: string; xpGained: number; quests?: never[] }[]).filter(
      (a) => ids.includes(a.id),
    );
    expect(saved).toHaveLength(2);
    const bonus = saved.reduce((sum, a) => sum + recordXpOf(a) - a.xpGained, 0);
    expect(bonus).toBeGreaterThan(0); // 퀘스트 보수가 실제로 붙은 경우를 본다
    expect(saved.reduce((sum, a) => sum + recordXpOf(a), 0)).toBe(after - before);
    // 예전처럼 기록 경험치만 더하면 보수만큼 모자랐다 (점검: 캐릭터 +145, 프로필은 +165)
    expect(saved.reduce((sum, a) => sum + a.xpGained, 0)).toBe(after - before - bonus);
  });
});
