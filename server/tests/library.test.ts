import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { adventures } from '../src/db/schema.js';
import { ensureCatalog } from '../src/game/starter.js';
import { FallbackProvider, libraryThenMock } from '../src/llm/index.js';
import {
  hasCountWord,
  keywordIn,
  loadTranslationLibrary,
  numbersIn,
  TranslationLibrary,
} from '../src/llm/library/library.js';
import { conceptsOf, expandSlang } from '../src/llm/library/concepts.js';
import { LibraryAdventureProvider, LibraryMissError } from '../src/llm/library/provider.js';
import type { LibraryEntry } from '../src/llm/library/types.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { OpenAiResponsesClient } from '../src/llm/openai/client.js';
import { OpenAiAdventureProvider } from '../src/llm/openai/translator.js';
import { generateAdventure, type AdventureGenerationInput } from '../src/llm/provider.js';
import { DisabledStatDecider } from '../src/llm/jev/decider.js';
import { AGREED, agreeToAi, SEND_OK } from './aiConsentHelper.js';

/**
 * 번역 묶음(미리 만든 판타지 번역) 고르기와 넘김 경로. 네트워크 없음, 과금 없음.
 */

function entry(seedId: string, v: number, over: Partial<LibraryEntry> & Pick<LibraryEntry, 'seed' | 'keywords' | 'activities'>): LibraryEntry {
  return {
    id: `normal-${seedId}-v0${v}`,
    theme: 'normal',
    seedId,
    category: '테스트',
    title: `${seedId} 제목 ${v}`,
    narrative: [`${seedId}의 첫 장면 ${v}이에요.`, `${seedId}의 둘째 장면이에요.`],
    subtitle: `${seedId}의 현실 한 줄이에요.`,
    shareCardText: `${seedId} 공유 문장 ${v}`,
    heroTheme: 'dawn',
    ref: { titleBadge: '참고 칭호' },
    model: 'gpt-6.2-sol-test',
    generatedOn: '2026-12-07',
    ...over,
  };
}

const BUS = { seed: '버스 놓침 ㅠㅠ', keywords: ['버스', '놓침'], activities: ['commute'] };
const RUN = { seed: '퇴근하고 5km 뛰었다', keywords: ['퇴근', '뛰었'], activities: ['commute', 'workout'] };
const RAIN = { seed: '비 맞음', keywords: ['비'], activities: ['rain'] };
const NIGHT = { seed: '야근', keywords: ['야근'], activities: ['work'] };

const ENTRIES: LibraryEntry[] = [
  entry('s1', 1, { ...BUS, title: '구름 마차가 먼저 갔다' }),
  entry('s1', 2, { ...BUS, title: '뒷모습만 본 마차' }),
  entry('s1', 3, { ...BUS, title: '꼬리만 남은 정류장' }),
  entry('s2', 1, {
    ...RUN,
    title: '강변을 달린 저녁',
    narrative: ['일터 문을 나서자마자 다섯 리그를 내달렸어요.', '숨이 차도 끝까지 발을 굴렀어요.'],
  }),
  entry('s2', 2, {
    ...RUN,
    title: '다섯 리그의 발자국',
    narrative: ['노을이 질 때 강둑을 따라 달렸어요.', '발자국이 물가까지 이어졌어요.'],
  }),
  entry('s3', 1, { ...RAIN, title: '빗방울 행진' }),
  entry('s4', 1, { ...NIGHT, title: '등불 아래 마지막 장' }),
];

const fixed = (n: number) => () => n;

function input(rawText: string, extra: Partial<AdventureGenerationInput> = {}): AdventureGenerationInput {
  return {
    rawText,
    moodTags: [],
    activityTags: [],
    date: '2026-12-07',
    locale: 'ko-KR',
    profile: { displayName: '모험가', level: 3, className: '탐험가', streakDays: 2 },
    theme: 'normal',
    stillOverseas: SEND_OK,
    ...extra,
  };
}

function writeLibrary(entries: LibraryEntry[], gzip = false): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'haru-library-'));
  mkdirSync(path.join(dir, 'normal'));
  const jsonl = entries.map((e) => JSON.stringify(e)).join('\n') + '\n';
  if (gzip) writeFileSync(path.join(dir, 'normal', 'library.jsonl.gz'), gzipSync(jsonl));
  else writeFileSync(path.join(dir, 'normal', 'library.jsonl'), jsonl);
  return dir;
}

describe('번역 묶음 고르기', () => {
  const library = new TranslationLibrary(ENTRIES);

  it('핵심 낱말·활동이 가장 가까운 씨앗의 변주를 고르고, 통째로 맞으면 번역을 다 쓴다', () => {
    const pick = library.pick({ rawText: '아침에 버스 놓쳤다' }, fixed(0));
    expect(pick?.entry.seedId).toBe('s1');
    expect(pick?.mode).toBe('full');
    expect(pick?.narrative).toEqual(pick?.entry.narrative);
  });

  it('활용이 달라도 핵심 낱말로 잡는다', () => {
    expect(keywordIn('버스 놓쳤다', '놓침')).toBe(true);
    expect(keywordIn('출근했다', '출근길')).toBe(true);
    expect(keywordIn('회사 감', '회의')).toBe(false);
    expect(keywordIn('그림 그렸다', '그림')).toBe(true);
    expect(keywordIn('탈락함. 그래도 재밌었다', '그림')).toBe(false);
    expect(keywordIn('밥 먹고 그리고 잤다', '그림')).toBe(false);
  });

  it('이 사용자가 최근에 받은 변주는 피한다', () => {
    const recentTitles = ['구름 마차가 먼저 갔다', '꼬리만 남은 정류장'];
    for (const r of [0, 0.5, 0.99]) {
      expect(library.pick({ rawText: '버스 놓침', recentTitles }, fixed(r))?.entry.title).toBe('뒷모습만 본 마차');
    }
  });

  it('변주를 다 최근에 받았으면 가장 오래전에 받은 것을 준다', () => {
    const recentTitles = ['뒷모습만 본 마차', '구름 마차가 먼저 갔다', '꼬리만 남은 정류장'];
    expect(library.pick({ rawText: '버스 놓침', recentTitles }, fixed(0))?.entry.title).toBe('꼬리만 남은 정류장');
  });

  it('숫자가 다르면 제목과 숫자 없는 서사 한 문장만 쓴다 (brief)', () => {
    const pick = library.pick({ rawText: '퇴근하고 10km 뛰었다' }, fixed(0));
    expect(pick?.entry.seedId).toBe('s2');
    expect(pick?.mode).toBe('brief');
    // 제목에 수량이 있는 변주(다섯 리그의 발자국)는 쓰지 않는다
    expect(pick?.entry.title).toBe('강변을 달린 저녁');
    expect(pick?.narrative).toEqual(['숨이 차도 끝까지 발을 굴렀어요.']);
  });

  it('숫자가 같으면 통째로 쓴다', () => {
    expect(library.pick({ rawText: '퇴근하고 5km 뛰었음' }, fixed(0))?.mode).toBe('full');
  });

  it('맞는 씨앗이 없거나 활동이 서로 다르면 고르지 않는다', () => {
    expect(library.pick({ rawText: '고양이 사진 정리함' })).toBeNull();
    // "비"는 "비빔밥"에도 있지만, 기록은 식사이고 씨앗은 비 오는 날이라 다른 일이다
    expect(library.pick({ rawText: '비빔밥 먹었다' })).toBeNull();
  });

  it('숫자·수량 표현을 찾는다', () => {
    expect([...numbersIn('커피 세 잔, 3시간 공부')].sort()).toEqual([3]);
    expect([...numbersIn('플랭크 2번 하고 5km')].sort()).toEqual([2, 5]);
    expect(hasCountWord('다섯 리그를 달렸어요')).toBe(true);
    expect(hasCountWord('사흘째 등불을 켰어요')).toBe(true);
    expect(hasCountWord('한참 동안 바람을 맞았어요')).toBe(false);
    // 단위 목록에 없는 단위도 — 3km 씨앗의 "세 굽이"가 5km 기록의 제목으로 가지 않게 (2026-12-09 점검)
    expect(hasCountWord('납 장화로 세 굽이')).toBe(true);
    expect(hasCountWord('스무 모래눈금만큼 눈을 붙였어요')).toBe(true);
    expect(hasCountWord('세상이 조용했어요')).toBe(false);
  });

  it('jsonl과 gzip 파일을 읽고, 없으면 null', () => {
    expect(loadTranslationLibrary(writeLibrary(ENTRIES), 'normal')?.size).toBe(ENTRIES.length);
    expect(loadTranslationLibrary(writeLibrary(ENTRIES, true), 'normal')?.seedCount).toBe(4);
    expect(loadTranslationLibrary(writeLibrary(ENTRIES), 'hunter')).toBeNull();
  });
});

describe('중심 활동으로 고르기', () => {
  const MIXED: LibraryEntry[] = [
    entry('m1', 1, { seed: '퇴근', keywords: ['퇴근'], activities: ['commute'], title: '공방 문을 잠갔다' }),
    entry('m2', 1, { seed: '러닝함', keywords: ['러닝'], activities: ['workout'], title: '섬 한 바퀴' }),
    entry('m3', 1, { seed: '뿌듯함', keywords: ['뿌듯'], activities: [], title: '고개 너머 휘파람' }),
    entry('m4', 1, { seed: '근력 운동', keywords: ['근력', '운동'], activities: ['workout'], title: '돌추를 들었다' }),
    entry('m5', 1, { seed: '하루 종일 비가 와서 러닝 취소.', keywords: ['비', '러닝', '취소'], activities: ['rain', 'workout'], title: '오늘은 쉬는 날' }),
    entry('m6', 1, { seed: '멍 때림', keywords: ['멍'], activities: [], title: '멍한 오후' }),
  ];
  const lib = new TranslationLibrary(MIXED);

  it('몸을 쓴 일이 배경보다 중심이다 — 달리기 기록은 "퇴근"이 아니라 "러닝함"으로', () => {
    expect(conceptsOf('퇴근하고 한강에서 5km 뛰었다')).toEqual(['run', 'commute']);
    const pick = lib.pick({ rawText: '퇴근하고 한강에서 5km 뛰었다. 숨차서 죽는 줄 알았는데 끝까지 완주' }, fixed(0));
    expect(pick?.entry.seed).toBe('러닝함');
    expect(pick?.mode).toBe('full');
  });

  it('줄임말을 풀어서 중심 활동을 찾는다 — "오운완 하체"는 "뿌듯함"이 아니라 근력 운동', () => {
    expect(expandSlang('오운완 하체 조지고')).toContain('운동했다');
    const pick = lib.pick({ rawText: '오운완 하체 조지고 단백질 쉐이크까지 ㄹㅇ 뿌듯' }, fixed(0));
    expect(pick?.entry.seed).toBe('근력 운동');
  });

  it('하지 않은 일은 활동으로 치지 않는다', () => {
    expect(conceptsOf('하루 종일 비가 와서 러닝 취소.')).toEqual(['weather']);
    expect(conceptsOf('비 때문에 못 뛰었다')).not.toContain('run');
    expect(conceptsOf('버스 타려고 뛰었다')).toEqual(['commute']);
    expect(conceptsOf('고양이 사진 정리함')).toEqual(['clean']);
  });

  it('중심 활동이 있는 씨앗이 없으면 배경 씨앗으로 가지 않고 mock', () => {
    expect(lib.pick({ rawText: '퇴근하고 수영 다녀옴' }, fixed(0))).toBeNull();
  });

  it('활동을 못 찾은 긴 기록은 한 낱말짜리 씨앗으로 고르지 않는다', () => {
    expect(conceptsOf('오늘은 그냥 멍 때림')).toEqual([]);
    expect(lib.pick({ rawText: '오늘은 그냥 멍 때림' }, fixed(0))?.entry.seed).toBe('멍 때림');
    expect(lib.pick({ rawText: '회사 사람들 얘기 듣다가 나도 모르게 멍 때리다 하루가 끝났네' }, fixed(0))).toBeNull();
  });
});

describe('번역 묶음 프로바이더', () => {
  const library = new TranslationLibrary(ENTRIES);
  const provider = new LibraryAdventureProvider({ libraryFor: () => library, random: fixed(0) });

  it('이야기는 묶음, 경험치·별가루·능력치·전리품·칭호는 키워드 엔진 값', async () => {
    const mock = await new MockAdventureProvider().generate(input('야근'));
    const out = await provider.generate(input('야근'));
    expect(out.title).toBe('등불 아래 마지막 장');
    expect(out.subtitle).toBe('s4의 현실 한 줄이에요.');
    expect(out).toMatchObject({
      xpGained: mock.xpGained,
      currencyGained: mock.currencyGained,
      statDeltas: mock.statDeltas,
      loot: mock.loot,
      titleSlot: mock.titleSlot,
    });
    // 묶음의 자유 칭호(ref.titleBadge)는 칸 체계에 들어오지 않는다
    expect(out).not.toHaveProperty('titleBadge');
    expect(JSON.stringify(out)).not.toContain('참고 칭호');
  });

  it('사용자 테마의 묶음에서만 고르고, 그 묶음이 없거나 맞는 게 없으면 던진다 (노말 이야기로 넘기지 않는다)', async () => {
    const hunterEntries = [entry('h1', 1, { ...NIGHT, theme: 'hunter', id: 'hunter-h1-v01', title: '야간 던전 연장 근무' })];
    const libraries: Record<string, TranslationLibrary> = {
      normal: library,
      hunter: new TranslationLibrary(hunterEntries),
    };
    const seen: string[] = [];
    const themed = new LibraryAdventureProvider({
      libraryFor: (theme) => {
        seen.push(theme);
        return libraries[theme] ?? null;
      },
      random: fixed(0),
    });
    // hunter 사용자 + hunter 묶음에 맞는 씨앗 → hunter 이야기
    expect((await themed.generate({ ...input('야근'), theme: 'hunter' })).title).toBe('야간 던전 연장 근무');
    // hunter 묶음에 맞는 게 없음 → 노말 묶음에는 맞는 게 있어도 던진다 (FallbackProvider가 그 테마의 키워드 엔진으로)
    seen.length = 0;
    await expect(themed.generate({ ...input('버스 놓침'), theme: 'hunter' })).rejects.toBeInstanceOf(LibraryMissError);
    expect(seen).toEqual(['hunter']);
    // murim 묶음이 없음 → 던진다
    await expect(themed.generate({ ...input('야근'), theme: 'murim' })).rejects.toBeInstanceOf(LibraryMissError);
    // 노말 사용자는 노말 묶음만
    seen.length = 0;
    await themed.generate(input('야근'));
    expect(seen).toEqual(['normal']);
  });

  it('묶음에 맞는 게 없는 상태창 기록은 노말 이야기가 아니라 상태창 문장표의 키워드 엔진 이야기가 된다', async () => {
    const chain = new FallbackProvider(
      new LibraryAdventureProvider({ libraryFor: (theme) => (theme === 'normal' ? library : null), random: fixed(0) }),
      new MockAdventureProvider(),
    );
    const hunterInput = { ...input('야근'), theme: 'hunter' as const };
    const made = await generateAdventure(chain, hunterInput);
    expect(made.generatedBy).toBe('mock');
    expect(made.output).toEqual(await new MockAdventureProvider().generate(hunterInput));
    // 같은 기록이 노말이면 노말 묶음에서 온다
    expect((await generateAdventure(chain, input('야근'))).generatedBy).toBe('library');
  });

  it('brief면 부제는 키워드 엔진 것, 공유 문장은 제목과 그 한 문장', async () => {
    const out = await provider.generate(input('퇴근하고 10km 뛰었다'));
    const mock = await new MockAdventureProvider().generate(input('퇴근하고 10km 뛰었다'));
    expect(out.subtitle).toBe(mock.subtitle);
    expect(out.shareCardText).toBe('강변을 달린 저녁 — 숨이 차도 끝까지 발을 굴렀어요.');
  });

  it('맞는 씨앗이 없으면 던지고, FallbackProvider가 mock으로 넘긴다', async () => {
    await expect(provider.generate(input('고양이 사진 정리함'))).rejects.toBeInstanceOf(LibraryMissError);
    const safe = new FallbackProvider(provider, new MockAdventureProvider());
    expect((await generateAdventure(safe, input('고양이 사진 정리함'))).generatedBy).toBe('mock');
    expect((await generateAdventure(safe, input('야근'))).generatedBy).toBe('library');
  });

  it('묶음 파일이 없으면 mock', async () => {
    const empty = mkdtempSync(path.join(tmpdir(), 'haru-library-empty-'));
    const chain = libraryThenMock(empty);
    expect((await generateAdventure(chain, input('야근'))).generatedBy).toBe('mock');
  });
});

// ── OpenAI가 안 될 때 → 묶음 ──────────────────────────────────

function quotaClient() {
  let calls = 0;
  const fetchImpl = (async () => {
    calls++;
    return new Response(JSON.stringify({ error: { message: 'quota', type: 'insufficient_quota', code: 'insufficient_quota' } }), {
      status: 429,
    });
  }) as unknown as typeof fetch;
  return { client: new OpenAiResponsesClient({ apiKey: 'sk-test', fetchImpl, log: () => {} }), calls: () => calls };
}

async function generateMany(provider: FallbackProvider, ...rawTexts: string[]) {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider,
    statDecider: new DisabledStatDecider(),
    quiet: true,
    rateLimits: false,
  });
  const auth = await app.request('/auth/anonymous', { method: 'POST' });
  const { token, user } = (await auth.json()) as { token: string; user: { id: string } };
  agreeToAi(db, user.id);
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
  const bodies: { adventure: { id: string; title: string }; generatedBy: string }[] = [];
  for (const rawText of rawTexts) {
    const res = await app.request('/adventures/generate', {
      method: 'POST',
      headers,
      body: JSON.stringify({ rawText, date: '2026-12-07', consent: AGREED }),
    });
    expect(res.status).toBe(201);
    bodies.push((await res.json()) as (typeof bodies)[number]);
  }
  return { bodies, rows: db.select().from(adventures).all() };
}

describe('OpenAI 크레딧이 끝나면(429) 번역 묶음', () => {
  it('기록 생성은 201, 이야기는 묶음에서 오고 generatedBy는 library', async () => {
    const quota = quotaClient();
    const provider = new FallbackProvider(
      new OpenAiAdventureProvider({ client: quota.client, model: 'gpt-6.2-sol', log: () => {} }),
      libraryThenMock(writeLibrary(ENTRIES)),
    );
    const { bodies, rows } = await generateMany(provider, '버스 놓쳤어', '고양이 사진 정리함');
    expect(bodies[0].generatedBy).toBe('library');
    expect(['구름 마차가 먼저 갔다', '뒷모습만 본 마차', '꼬리만 남은 정류장']).toContain(bodies[0].adventure.title);
    // 맞는 씨앗이 없으면 지금처럼 mock
    expect(bodies[1].generatedBy).toBe('mock');
    const ids = bodies.map((b) => b.adventure.id);
    expect(rows.filter((r) => ids.includes(r.id)).map((r) => r.generatedBy).sort()).toEqual(['library', 'mock']);
    // 크레딧이 끝난 뒤에는 쉬는 동안 OpenAI를 다시 부르지 않는다
    expect(quota.calls()).toBe(1);
  });

  it('같은 기록을 세 번 넣으면 세 번 다 다른 번역', async () => {
    const quota = quotaClient();
    const provider = new FallbackProvider(
      new OpenAiAdventureProvider({ client: quota.client, model: 'gpt-6.2-sol', log: () => {} }),
      libraryThenMock(writeLibrary(ENTRIES)),
    );
    const { bodies } = await generateMany(provider, '버스 놓침', '버스 놓침', '버스 놓침');
    expect(bodies.every((b) => b.generatedBy === 'library')).toBe(true);
    expect(new Set(bodies.map((b) => b.adventure.title)).size).toBe(3);
  });
});
