import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { adventures } from '../src/db/schema.js';
import { ensureCatalog } from '../src/game/starter.js';
import { FallbackProvider } from '../src/llm/index.js';
import type { StatDecider } from '../src/llm/jev/decider.js';
import { loadTranslationLibrary } from '../src/llm/library/library.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { OpenAiResponsesClient } from '../src/llm/openai/client.js';
import { OpenAiStatDecider } from '../src/llm/openai/statDecider.js';
import { OpenAiAdventureProvider } from '../src/llm/openai/translator.js';
import {
  classifyRecord,
  computeHeroMoodChange,
  extractActivities,
  generateAdventureFromEntry,
  getThemeText,
  hobbiesInText,
  isUndoneRecord,
  recordIntent,
  RECORD_XP_RULES,
  recordXpFor,
  entryKindByRules,
  streakBonusXp,
  THEME_IDS,
  withFirstRecordLoot,
  type DailyEntry,
} from '../../packages/shared/src/index.js';
import { AGREED, agreeToAi } from './aiConsentHelper.js';
import { lootSlotsOf } from './helpers/loot.js';

/**
 * 한 일이 없는 기록 — 하기 싫은 마음·해야 할 일·안 한 일 (packages/shared/src/undone.ts, docs/GAME_SYSTEM.md 23절).
 * 2026-12-10 오너 점검: "일 해야 되는데 너무 귀찮다"가 칭호 "마감의 용을 상대한 자", 모습 활기로 나왔다.
 * 키워드 엔진과 OpenAI 번역 경로가 같은 판단을 내는지 본다. OpenAI 응답은 전부 가짜다 (과금 없음).
 */

/** 한 일이 없는 기록 */
const UNDONE = ['일 해야 되는데 너무 귀찮다', '하기 싫다', '운동 가야 하는데 귀찮아', '공부해야 되는데 졸려', '마감인데 손도 안 댐'];

/** 한 일이 있는 기록 (하기 싫은 마음이 섞여도) → 잡혀야 하는 활동 */
const DONE: [string, string[]][] = [
  ['마감 끝냈다', ['work']],
  ['일 3시간 함', ['work']],
  ['마감 끝냈는데 운동은 귀찮아서 안 감', ['work']],
  ['일 3시간 하고 운동은 귀찮아서 안 감', ['work']],
  ['귀찮았지만 운동했다', ['workout']],
  ['운동 가기 싫었는데 갔다', ['workout']],
  ['일 3시간 했는데 너무 귀찮았다', ['work']],
];

const DAY = '2026-12-10';

function entry(rawText: string): DailyEntry {
  return {
    id: 'e1',
    date: DAY,
    rawText,
    moodTags: [],
    activityTags: [],
    attachments: [],
    visibility: 'private',
    createdAt: `${DAY}T06:12:00.000Z`,
  };
}

// ── 판단 (공용) ──────────────────────────────────────────────

describe('한 일이 없는 기록 — 판단', () => {
  it('하기 싫은 마음·해야 할 일·안 한 일만 쓴 기록은 활동을 잡지 않는다', () => {
    for (const text of UNDONE) {
      expect(recordIntent(text).reluctant, text).toBe(true);
      expect(isUndoneRecord(text), text).toBe(true);
      expect(extractActivities(text, []), text).toEqual([]);
    }
  });

  it('한 일이 있으면 그 일만 잡는다 — 안 한 일 마디는 지운다', () => {
    for (const [text, ids] of DONE) {
      expect(isUndoneRecord(text), text).toBe(false);
      expect(
        extractActivities(text, []).map((h) => h.id),
        text,
      ).toEqual(ids);
    }
  });

  it('끝에 붙인 다짐·바람·못 한 일은 하기 싫은 마음이 아니다', () => {
    expect(recordIntent('기출 한 회 풀고 채점했음. 모르는 부분부터 다시 봐야겠다.').reluctant).toBe(false);
    expect(recordIntent('기타 연습 하고 싶다').reluctant).toBe(false);
    expect(recordIntent('회의 취소돼서 쉼').reluctant).toBe(false);
    expect(isUndoneRecord('주말에 수세미 3개 뜸. 엄마한테 하나 줘야지.')).toBe(false);
    // 바람은 한 일이 아니다 — 취미·활동으로 세지 않는다
    expect(hobbiesInText('기타 연습 하고 싶다')).toEqual([]);
  });

  it('지운 마디의 취미는 세지 않고, 하기 싫었지만 한 취미는 센다', () => {
    expect(hobbiesInText('기타 쳐야 하는데 귀찮아')).toEqual([]);
    expect(hobbiesInText('귀찮았지만 기타 쳤다')).toEqual(['guitar']);
    expect(hobbiesInText('러닝 가야 하는데 비 와서 귀찮아')).toEqual([]);
    expect(hobbiesInText('김밥 직접 말았다')).toEqual(['cooking']);
  });

  it('미뤘던 일을 한 기록은 한 일이다', () => {
    expect(extractActivities('주말마다 미뤘던 방 청소. 2시간 걸렸지만 바닥이 보여서 좋다.', []).map((h) => h.id)).toEqual(['clean']);
    expect(isUndoneRecord('미루던 치과에 갔다')).toBe(false);
  });
});

// ── 키워드 엔진 ──────────────────────────────────────────────

describe('한 일이 없는 기록 — 키워드 엔진', () => {
  const theme = getThemeText('normal');

  it('칭호 없음, 해낸 일 전리품 없음, 경험치는 RECORD_XP_RULES.undone 한곳', () => {
    for (const text of UNDONE) {
      const r = generateAdventureFromEntry(entry(text), { streakDays: 0 }, theme);
      expect(r.titleSlot, text).toBeNull();
      expect(r.titleBadge, text).toBe('');
      expect(r.loot, text).toEqual([]);
      expect(r.xpGained, text).toBe(RECORD_XP_RULES.undone);
      expect(r.narrative[0], text).toBe(theme.engine.undoneDay);
      expect(r.subtitle, text).not.toContain('걸어냈');
      // 연속 기록 보너스는 따로 더한다
      expect(generateAdventureFromEntry(entry(text), { streakDays: 7 }, theme).xpGained).toBe(
        RECORD_XP_RULES.undone + streakBonusXp(7),
      );
    }
  });

  it('한 일이 없는 기록은 +10 (2026-12-10 오너 답), 섞인 기록은 한 일 몫 + 10', () => {
    expect(RECORD_XP_RULES.undone).toBe(10);
    for (const kind of ['plan', 'reluctant', 'thought'] as const) expect(recordXpFor(kind, 2)).toBe(10);
    expect(recordXpFor('done', 1)).toBe(RECORD_XP_RULES.base + RECORD_XP_RULES.perActivity);
    expect(recordXpFor('mixed', 1)).toBe(RECORD_XP_RULES.base + RECORD_XP_RULES.perActivity + 10);
  });

  it('한 일이 있는 기록은 그 일의 칭호를 받는다', () => {
    for (const [text, ids] of DONE) {
      const r = generateAdventureFromEntry(entry(text), { streakDays: 0 }, theme);
      expect(r.titleSlot, text).toBe(ids[0] === 'workout' ? 'workout' : 'work');
      // 하기 싫은 마디가 섞인 기록은 한 일 몫 + 나머지 몫
      expect(r.xpGained, text).toBe(recordXpFor(entryKindByRules(text, []), 1));
    }
  });

  it('모든 테마에 머뭇거린 하루 줄이 있고 풀어쓰기를 하지 않는다', () => {
    for (const id of THEME_IDS) {
      const line = getThemeText(id).engine.undoneDay;
      expect(line.length, id).toBeGreaterThan(10);
      expect(line, id).not.toMatch(/있어요|해 봐요|걸어냈|해냈/);
    }
  });

  it('튜토리얼 첫 기록의 전리품은 해낸 일 깃발 대신 쉼', () => {
    expect(withFirstRecordLoot([], theme).map((l) => l.id)).toEqual(['rest']);
  });
});

// ── 모습 ─────────────────────────────────────────────────────

describe('한 일이 없는 기록 — 윤슬 모습', () => {
  const change = (rawText: string) =>
    computeHeroMoodChange({ records: [], today: DAY, now: new Date(`${DAY}T15:12:00`) }, { id: 'e1', date: DAY, rawText, tags: [] });

  it('새 계정의 첫 기록이 하기 싫은 마음이면 푹 쉬는 중 → 지쳐 있음 (활기가 아니다)', () => {
    for (const text of UNDONE) {
      const { from, to } = change(text);
      expect(from.mood, text).toBe('rest');
      expect(to.mood, text).toBe('tired');
      expect(to.rule, text).toBe('reluctant');
    }
  });

  it('하기 싫었지만 한 기록은 지쳐 있음이 아니다', () => {
    for (const [text] of DONE) {
      expect(change(text).to.rule, text).not.toBe('reluctant');
    }
  });

  it('누워만 있었던 기록도 하기 싫은 마음이면 지쳐 있음 — 쉼 칭호·전리품은 그대로 받는다', () => {
    const text = '청소해야 하는데 귀찮아서 누워만 있음';
    expect(change(text).to.rule).toBe('reluctant');
    expect(classifyRecord({ id: 'e1', date: DAY, rawText: text }).kinds).toEqual(['rest']);
    expect(generateAdventureFromEntry(entry(text), { streakDays: 0 }, getThemeText('normal')).titleSlot).toBe('rest');
  });
});

// ── 번역 묶음 ─────────────────────────────────────────────────

describe('한 일이 없는 기록 — 번역 묶음', () => {
  const HERE = path.dirname(fileURLToPath(import.meta.url));
  const library = loadTranslationLibrary(path.resolve(HERE, '../translations'), 'normal')!;

  it('하기 싫은 기록에는 한 일이 없는 씨앗만, 한 일이 있는 기록에는 그 밖의 씨앗만', () => {
    for (const text of UNDONE) {
      for (let i = 0; i < 5; i += 1) {
        const pick = library.pick({ rawText: text }, () => i / 5);
        if (pick) expect(isUndoneRecord(pick.entry.seed), `${text} → ${pick.entry.seed}`).toBe(true);
      }
    }
    for (const [text] of DONE) {
      for (let i = 0; i < 5; i += 1) {
        const pick = library.pick({ rawText: text }, () => i / 5);
        if (pick) expect(isUndoneRecord(pick.entry.seed), `${text} → ${pick.entry.seed}`).toBe(false);
      }
    }
    // 섞인 기록은 안 한 일(운동) 씨앗으로 가지 않는다
    const mixed = library.pick({ rawText: '마감 끝냈는데 운동은 귀찮아서 안 감' }, () => 0);
    if (mixed) expect(extractActivities(mixed.entry.seed, []).map((h) => h.id)).not.toContain('workout');
  });
});

// ── API: 키워드 엔진과 OpenAI 경로가 같은 판단 ─────────────────────

/** 번역은 "일을 끝낸 이야기"(칭호 업무, 해낸 일 깃발)를 고르고, 능력치 요청이 오면 받아 적는 가짜 OpenAI */
function fakeOpenAi() {
  const calls: string[] = [];
  const story = {
    structure: { want: '일을 하려 했다', effort: '마감과 싸웠다', outcome: '끝냈다' },
    scene: '마감의 용과 맞섬',
    title: '별 수리는 구름 뒤에',
    narrative: ['일어나려다 구름 침대에 다시 앉았어요.', '별 수리 연장은 아직 상자 안이에요.'],
    subtitle: '오늘은 쉬어 가는 날이에요.',
    titleSlot: 'work',
    shareCardText: '별 수리는 구름 뒤에.',
    loot: ['done', 'rest'],
    heroTheme: 'sunset',
  };
  const impl = (async (_url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as { text: { format: { name: string } } };
    const name = body.text.format.name;
    calls.push(name);
    if (name === 'haru_stats') {
      // 실패로 답해 키워드 엔진 값·원문 규칙의 기록 종류로 넘긴다
      return new Response(JSON.stringify({ error: { message: 'nope', type: 'error', code: null } }), { status: 500 });
    }
    const out = { status: 'completed', model: 'gpt-6.2-sol', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(story) }] }] };
    return new Response(JSON.stringify(out), { status: 200 });
  }) as unknown as typeof fetch;
  const client = new OpenAiResponsesClient({ apiKey: 'sk-test', fetchImpl: impl, log: () => {} });
  return {
    calls,
    provider: new FallbackProvider(new OpenAiAdventureProvider({ client, model: 'gpt-6.2-sol', log: () => {} }), new MockAdventureProvider()),
    decider: new OpenAiStatDecider({ client, model: 'gpt-6.1-terra', log: () => {} }) as StatDecider,
  };
}

async function generateOnce(
  provider: ConstructorParameters<typeof FallbackProvider>[0] | MockAdventureProvider,
  decider: StatDecider | undefined,
  rawText: string,
  early = false,
) {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const app = createApp({ db, jwtSecret: 'test-secret-1234', corsOrigin: '*', provider, statDecider: decider, quiet: true, rateLimits: false });
  const auth = await app.request('/auth/anonymous', { method: 'POST' });
  const { token, user } = (await auth.json()) as { token: string; user: { id: string } };
  agreeToAi(db, user.id);
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  const res = await app.request('/adventures/generate', { method: 'POST', headers, body: JSON.stringify({ rawText, date: DAY, early, consent: AGREED }) });
  expect(res.status).toBe(201);
  const body = (await res.json()) as any;
  let adventure = body.adventure;
  if (adventure.pending) {
    adventure = ((await (await app.request(`/adventures/${adventure.id}/wait?pending=stats,story&timeoutMs=2000`, { headers })).json()) as any)
      .adventure;
  }
  const row = db.select().from(adventures).all().find((r) => r.id === adventure.id)!;
  const save = (await (await app.request(`/adventures/${adventure.id}/save`, { method: 'POST', headers })).json()) as any;
  return { body, adventure, stored: JSON.parse(row.statDecisionJson ?? 'null'), save };
}

/** 두 경로가 같아야 하는 칸 (제목·서사는 번역이라 다르다) */
const judged = (a: any) => ({
  titleSlot: a.titleSlot,
  titleBadge: a.titleBadge,
  loot: lootSlotsOf(a.loot),
  statDeltas: a.statDeltas.map((s: { key: string; delta: number }) => `${s.key}+${s.delta}`),
  xpGained: a.xpGained,
  currencyGained: a.currencyGained,
});

describe('POST /adventures/generate — 한 일이 없는 기록', () => {
  it('키워드 엔진과 OpenAI 번역 경로가 같은 칭호·전리품·능력치·경험치를 낸다 (결정기는 기록 종류 때문에 한 번 부른다)', async () => {
    for (const text of UNDONE) {
      const keyword = await generateOnce(new MockAdventureProvider(), undefined, text);
      const fake = fakeOpenAi();
      const openai = await generateOnce(fake.provider, fake.decider, text);
      expect(openai.body.generatedBy, text).toBe('openai');
      expect(openai.adventure.title, text).toBe('별 수리는 구름 뒤에');
      expect(judged(openai.adventure), text).toEqual(judged(keyword.adventure));
      // 새 계정 첫 기록이라 전리품이 꼭 하나 — 해낸 일 깃발이 아니라 쉼
      expect(judged(keyword.adventure), text).toMatchObject({ titleSlot: null, titleBadge: '', loot: ['rest'], xpGained: RECORD_XP_RULES.undone });
      expect(fake.calls.filter((c) => c === 'haru_stats'), text).toHaveLength(1);
      // 결정기가 못 답해서 원문 규칙이 종류를 정했다
      expect(openai.stored, text).toMatchObject({ decidedBy: 'fallback', entryKind: { value: 'reluctant', by: 'rules' } });
      // 저장해도 새 칭호가 생기지 않는다
      expect(openai.save.newTitle ?? null, text).toBeNull();
    }
  });

  it('early 경로(경험치 먼저, 이야기는 뒤이어)도 같다', async () => {
    const text = UNDONE[0];
    const keyword = await generateOnce(new MockAdventureProvider(), undefined, text, true);
    const fake = fakeOpenAi();
    const openai = await generateOnce(fake.provider, fake.decider, text, true);
    expect(openai.adventure.title).toBe('별 수리는 구름 뒤에');
    expect(judged(openai.adventure)).toEqual(judged(keyword.adventure));
    expect(judged(openai.adventure)).toMatchObject({ titleSlot: null, loot: ['rest'] });
    expect(fake.calls.filter((c) => c === 'haru_stats')).toHaveLength(1);
  });

  it('한 일이 있는 기록은 번역이 고른 칭호를 그대로 쓰고 능력치 결정기도 부른다', async () => {
    const fake = fakeOpenAi();
    const openai = await generateOnce(fake.provider, fake.decider, '마감 끝냈다');
    expect(openai.adventure.titleSlot).toBe('work');
    expect(openai.adventure.titleBadge).toBe(getThemeText('normal').titles.work);
    expect(fake.calls).toContain('haru_stats');
  });
});
