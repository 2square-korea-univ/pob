import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import {
  hobbiesInText,
  hobbiesOfRecord,
  questReason,
  SKILL_RULES,
  skillBook,
  skillGainsFor,
  skillGainView,
  skillLevelOf,
  skillXpOf,
  THEME_TEXTS,
  TUTORIAL_STEPS,
  type QuestBoard,
  type Skill,
  type SkillGain,
  type SkillRecord,
} from '../../packages/shared/src/index.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { adventures } from '../src/db/schema.js';
import { pickQuests } from '../src/game/quests.js';
import { backfillSkills } from '../src/game/skills.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';

/**
 * 숙련도 (docs/GAME_SYSTEM.md 21절) — 기록 한 줄에서 사전으로 취미를 찾고, 저장한 기록에서 레벨을 센다.
 * mock 프로바이더만 쓴다 (과금 없음).
 */

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const DAY = '2026-12-08';

describe('취미 찾기 — 사전과 규칙', () => {
  it('비슷한 말을 한 이름으로 묶는다', () => {
    for (const line of ['한강 러닝', '퇴근하고 한강에서 5km 뛰었다', '아침 조깅', '하프 마라톤 완주', '런닝 30분']) {
      expect(hobbiesInText(line), line).toEqual(['running']);
    }
    expect(hobbiesInText('저녁에 통기타 연습')).toEqual(['guitar']);
    expect(hobbiesInText('기타 30분 쳤다')).toEqual(['guitar']);
    expect(hobbiesInText('영어 회화 스터디 다녀옴')).toEqual(['english']);
    expect(hobbiesInText('토익 단어 외움')).toEqual(['english']);
    expect(hobbiesInText('책 한 권 다 읽었다')).toEqual(['reading']);
    expect(hobbiesInText('북한산 등산')).toEqual(['walking']);
    expect(hobbiesInText('오운완 하체 운동')).toEqual(['fitness']);
    expect(hobbiesInText('필테 다녀옴')).toEqual(['yoga']);
    expect(hobbiesInText('퇴근하고 코딩 공부 1시간')).toEqual(['coding']);
    expect(hobbiesInText('김치찌개 해 먹었다')).toEqual(['cooking']);
    expect(hobbiesInText('처음으로 된장찌개 끓여 봤다')).toEqual(['cooking']);
    expect(hobbiesInText('김치찌개 처음 끓여 봤는데 짰다')).toEqual(['cooking']);
    expect(hobbiesInText('카레 혼자 만들었다')).toEqual(['cooking']);
    expect(hobbiesInText('미역국 끓였다')).toEqual(['cooking']);
    expect(hobbiesInText('김밥 직접 말았다')).toEqual(['cooking']);
  });

  it('취미가 아닌 일상은 숙련도를 만들지 않는다 — 출근·야근·잠·식사·청소', () => {
    for (const line of ['출근함', '야근 9시까지', '12시간 잤다', '점심 김밥 먹었다', '라면 끓여 먹었다', '국밥 먹었다', '방 청소했다', '회의 세 개', '하루 종일 코딩', '영어 회의 준비']) {
      expect(hobbiesInText(line), line).toEqual([]);
    }
  });

  it('다른 뜻·하지 않은 일은 빼고 ("버스 타려고 뛰었다", "러닝 취소", "기타 등등")', () => {
    for (const line of [
      '버스 타려고 뛰었다',
      '지각할까 봐 출근길에 뛰었다',
      '러닝 취소',
      '비 와서 못 뛰었다',
      '러닝 하고 싶다',
      '내일은 러닝',
      '장보기, 빨래 기타 등등',
      '걸어서 출근했다',
      '중국 요리 먹었다',
    ]) {
      expect(hobbiesInText(line), line).toEqual([]);
    }
    // km는 다른 탈것·걷기와 함께면 러닝 거리가 아니다
    expect(hobbiesInText('한강 따라 3km 걸었다')).toEqual(['walking']);
    expect(hobbiesInText('자전거 20km')).toEqual(['cycling']);
  });

  it('원문에 나온 차례로 두 개까지, 계획대로 한 기록은 계획 활동으로, 예시 기록은 없다', () => {
    expect(hobbiesInText('수영 끝나고 요가, 그다음 독서')).toEqual(['swimming', 'yoga', 'reading']);
    expect(hobbiesOfRecord('수영 끝나고 요가, 그다음 독서')).toEqual(['swimming', 'yoga']);
    expect(hobbiesOfRecord('저녁 30분', ['plan', 'plan:guitar'])).toEqual(['guitar']);
    expect(hobbiesOfRecord('한강 러닝', ['starter'])).toEqual([]);
  });
});

describe('숙련 경험치와 레벨', () => {
  it('길이·잰 것·애쓴 말로 조금씩 다르다', () => {
    expect(skillXpOf('러닝')).toBe(SKILL_RULES.base);
    expect(skillXpOf('러닝 5km')).toBe(SKILL_RULES.base + SKILL_RULES.measure);
    expect(skillXpOf('통기타 연습')).toBe(SKILL_RULES.base + SKILL_RULES.effort);
    expect(skillXpOf('퇴근하고 한강에서 처음으로 10km를 끝까지 뛰었다. 다리가 후들거렸지만 뿌듯')).toBe(
      SKILL_RULES.base + SKILL_RULES.measure + SKILL_RULES.effort + SKILL_RULES.long,
    );
  });

  it('같은 날 같은 취미를 여러 번 써도 과하게 오르지 않는다 (1 → 0.5 → 0.2)', () => {
    const saved: SkillRecord[] = [];
    const xps: number[] = [];
    for (let i = 0; i < 4; i++) {
      const [gain] = skillGainsFor({ rawText: '러닝', date: DAY }, saved);
      xps.push(gain.xp);
      saved.push({ date: DAY, skillGains: [gain] });
    }
    expect(xps).toEqual([30, 15, 6, 6]);
    // 다른 날은 다시 온전히
    expect(skillGainsFor({ rawText: '러닝', date: '2026-12-09' }, saved)[0].xp).toBe(30);
    // 다른 취미는 따로 센다
    expect(skillGainsFor({ rawText: '통기타', date: DAY }, saved)[0].xp).toBe(30);
    // 합은 이 기록까지
    expect(skillGainsFor({ rawText: '러닝', date: '2026-12-09' }, saved)[0].totalXp).toBe(30 + 15 + 6 + 6 + 30);
  });

  it('곡선: 처음엔 빨리, 뒤로 갈수록 천천히 — 한 레벨에 드는 기록 수가 늘어난다', () => {
    expect(skillLevelOf(0)).toEqual({ level: 1, levelXp: 0, nextLevelXp: 60 });
    expect(skillLevelOf(59).level).toBe(1);
    expect(skillLevelOf(60)).toEqual({ level: 2, levelXp: 0, nextLevelXp: 90 });
    const recordsToReach = (level: number) => {
      let xp = 0;
      let n = 0;
      while (skillLevelOf(xp).level < level) {
        xp += 40; // "한강 5km 뛰었다"
        n += 1;
      }
      return n;
    };
    expect(recordsToReach(2)).toBe(2);
    const steps = [2, 3, 4, 5, 6, 8, 10, 15].map(recordsToReach);
    for (let i = 1; i < steps.length; i++) expect(steps[i]).toBeGreaterThan(steps[i - 1]);
    expect(recordsToReach(10) - recordsToReach(9)).toBeGreaterThan(recordsToReach(3) - recordsToReach(2));
  });

  it('기록 결과의 줄: 처음 자란 취미, 레벨 업', () => {
    expect(skillGainView({ hobbyId: 'running', xp: 40, totalXp: 40 })).toMatchObject({ name: '러닝', level: 1, isNew: true, leveledUp: false, stat: 'health' });
    expect(skillGainView({ hobbyId: 'running', xp: 40, totalXp: 80 })).toMatchObject({ level: 2, isNew: false, leveledUp: true, levelXp: 20 });
  });

  it('숙련도 표: 많이 자란 순, 이번 주에 자라지 않았으면 쉬는 중(weekXp 0), 레벨은 깎이지 않는다', () => {
    const g = (hobbyId: SkillGain['hobbyId'], xp: number): SkillGain => ({ hobbyId, xp, totalXp: 0 });
    const saved: SkillRecord[] = [
      { date: '2026-11-01', skillGains: [g('cooking', 200)] },
      { date: '2026-12-07', skillGains: [g('running', 40)] },
      { date: DAY, skillGains: [g('running', 40)] },
    ];
    const book = skillBook(saved, DAY);
    expect(book.map((s) => s.hobbyId)).toEqual(['cooking', 'running']);
    expect(book[0]).toMatchObject({ xp: 200, weekXp: 0, level: 3, lastOn: '2026-11-01' } satisfies Partial<Skill>);
    expect(book[1]).toMatchObject({ xp: 80, weekXp: 80, todayXp: 40, leveledUpToday: true, level: 2 });
    // 한 달 뒤에도 같은 레벨
    expect(skillBook(saved, '2027-01-30').map((s) => s.level)).toEqual([3, 2]);
    expect(skillBook([], DAY)).toEqual([]);
  });
});

async function setup() {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
    today: () => DAY,
  });
  const signIn = async () => {
    const auth = await app.request('/auth/anonymous', { method: 'POST' });
    const { token } = (await auth.json()) as { token: string };
    const call = async (path: string, init: RequestInit = {}): Promise<{ status: number; body: Json }> => {
      const res = await app.request(path, {
        ...init,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
      });
      return { status: res.status, body: await res.json() };
    };
    const post = (path: string, body?: unknown) =>
      call(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
    /** 한 줄 → 기록 결과 (저장은 save) */
    const write = async (rawText: string, date = DAY, early = false) => {
      const res = await post('/adventures/generate', { rawText, date, early });
      expect(res.status).toBe(201);
      return res.body.adventure as Json;
    };
    const save = async (id: string) => expect((await post(`/adventures/${id}/save`)).status).toBe(200);
    const skills = async (): Promise<Skill[]> => (await call('/me')).body.profile.skills;
    return { call, post, write, save, skills };
  };
  return { db, signIn };
}

describe('숙련도 API', () => {
  it('새 계정은 숙련도가 비어 있다 — 예시 기록은 기르지 않는다', async () => {
    const { signIn } = await setup();
    const me = await signIn();
    expect(await me.skills()).toEqual([]);
    const list = (await me.call('/adventures')).body.adventures as Json[];
    expect(list.length).toBeGreaterThan(0);
    for (const a of list) expect(a.skillGains).toEqual([]);
  });

  it('러닝 기록 → 결과에 숙련도 +, 저장하면 표에, 두 번째 기록에 레벨 업', async () => {
    const { signIn } = await setup();
    const me = await signIn();
    const first = await me.write('한강 5km 뛰었다', '2026-12-07');
    expect(first.skillGains).toEqual([{ hobbyId: 'running', xp: 40, totalXp: 40 }]);
    // 저장하기 전에는 세지 않는다 (보상은 저장할 때)
    expect(await me.skills()).toEqual([]);
    await me.save(first.id);
    expect(await me.skills()).toMatchObject([{ hobbyId: 'running', name: '러닝', xp: 40, level: 1, weekXp: 40, todayXp: 0 }]);

    const second = await me.write('러닝 5km');
    expect(second.skillGains).toEqual([{ hobbyId: 'running', xp: 40, totalXp: 80 }]);
    expect(skillGainView(second.skillGains[0])).toMatchObject({ level: 2, leveledUp: true });
    await me.save(second.id);
    expect((await me.skills())[0]).toMatchObject({ level: 2, leveledUpToday: true, todayXp: 40 });

    // 다시 열어도 그때의 값 그대로
    expect((await me.call(`/adventures/${first.id}`)).body.adventure.skillGains).toEqual(first.skillGains);
  });

  it('early 생성도 첫 응답에 숙련도를 싣는다 (사전이라 기다리지 않는다)', async () => {
    const { signIn } = await setup();
    const me = await signIn();
    const adv = await me.write('저녁에 통기타 연습 30분', DAY, true);
    expect(adv.skillGains).toEqual([{ hobbyId: 'guitar', xp: 45, totalXp: 45 }]);
  });

  it('같은 날 같은 취미는 줄어들고, 일상 기록은 능력치만 오른다', async () => {
    const { signIn } = await setup();
    const me = await signIn();
    const xps: number[] = [];
    for (let i = 0; i < 3; i++) {
      const adv = await me.write('러닝');
      xps.push(adv.skillGains[0].xp);
      await me.save(adv.id);
    }
    expect(xps).toEqual([30, 15, 6]);
    const work = await me.write('야근하고 늦게 퇴근');
    expect(work.skillGains).toEqual([]);
    expect(work.statDeltas.length).toBeGreaterThan(0);
    await me.save(work.id);
    expect((await me.skills()).map((s) => s.xp)).toEqual([51]);
  });

  it('숙련도에는 원문이 없다 — 취미 id와 숫자만', async () => {
    const { db, signIn } = await setup();
    const me = await signIn();
    const adv = await me.write('망원동 김민수랑 한강 러닝 5km');
    const row = db.select().from(adventures).where(eq(adventures.id, adv.id)).get()!;
    expect(row.skillGainsJson).toBe(JSON.stringify([{ hobbyId: 'running', xp: 40, totalXp: 40 }]));
    await me.save(adv.id);
    expect(JSON.stringify(await me.skills())).not.toMatch(/망원|김민수|한강/);
  });

  it('광장 추천은 숙련도 차례 (많이 자란 취미부터)', async () => {
    const { signIn } = await setup();
    const me = await signIn();
    for (const [line, date] of [['통기타 연습', '2026-12-06'], ['러닝 5km', '2026-12-07'], ['러닝 5km', DAY]] as const) {
      await me.save((await me.write(line, date)).id);
    }
    expect((await me.call('/plaza/me')).body.me.recordHobbies).toEqual(['running', 'guitar']);
  });
});

describe('넓히기 퀘스트는 숙련도에서', () => {
  it('고르기: 레벨 높은 취미의 신호로 넓히기를 잇고, 그 취미를 남긴다', () => {
    const history = ['2026-12-05', '2026-12-06', '2026-12-07'].map((date) => ({ date, signals: ['move', 'study'] as const }));
    const picks = pickQuests({
      today: DAY,
      history,
      occupied: [],
      open: 3,
      cooling: new Set(),
      seed: 'u:2026-12-08',
      skills: [
        { hobbyId: 'reading', signal: 'study', level: 2, days: 3 },
        { hobbyId: 'running', signal: 'move', level: 4, days: 3 },
      ],
    });
    const widen = picks.find((p) => p.slot === 'move-together' || p.slot === 'learn-together' || p.slot === 'cafe-reading');
    expect(widen).toMatchObject({ slot: 'move-together', basis: 'move', skill: 'running' });
    // 숙련도가 없으면 예전처럼 기록 신호에서 (취미 없이)
    const plain = pickQuests({ today: DAY, history, occupied: [], open: 3, cooling: new Set(), seed: 'u:2026-12-08' });
    expect(plain.every((p) => !('skill' in p))).toBe(true);
  });

  it('API: 러닝을 사흘 남기면 넓히기 퀘스트의 까닭이 "러닝 Lv n에서"', async () => {
    const { signIn } = await setup();
    const me = await signIn();
    for (const step of TUTORIAL_STEPS) expect((await me.post('/me/tutorial', { step })).status).toBe(200);
    for (const date of ['2026-12-05', '2026-12-06', '2026-12-07']) await me.save((await me.write('한강 5km 뛰었다', date)).id);
    const board = (await me.call('/me/quests')).body as QuestBoard;
    const widen = board.quests.find((q) => q.kind === 'widen');
    expect(widen).toMatchObject({ basis: 'move', basisSkill: 'running' });
    const level = (await me.skills()).find((s) => s.hobbyId === 'running')!.level;
    expect(questReason(widen!, THEME_TEXTS.normal!, level)).toBe(`러닝 Lv ${level}에서`);
    expect(questReason(widen!, THEME_TEXTS.normal!)).toBe('러닝에서 한 걸음');
  });
});

describe('옛 기록 채우기 (마이그레이션)', () => {
  it('숙련도가 생기기 전 기록을 저장한 차례대로 채우고, 여러 번 돌려도 같다', async () => {
    const { db, signIn } = await setup();
    const me = await signIn();
    const ids: string[] = [];
    for (const [line, date] of [['러닝 5km', '2026-12-06'], ['러닝 5km', '2026-12-06'], ['통기타 연습', '2026-12-07'], ['출근', DAY]] as const) {
      const adv = await me.write(line, date);
      await me.save(adv.id);
      ids.push(adv.id);
    }
    const unsaved = await me.write('러닝', DAY);
    const before = Object.fromEntries(
      db.select({ id: adventures.id, json: adventures.skillGainsJson }).from(adventures).all().map((r) => [r.id, r.json]),
    );
    // 숙련도가 생기기 전 서버의 기록처럼 비운다
    db.update(adventures).set({ skillGainsJson: null }).run();
    expect(await me.skills()).toEqual([]);

    const first = backfillSkills(db);
    expect(first.adventures).toBe(Object.keys(before).length);
    const after = Object.fromEntries(
      db.select({ id: adventures.id, json: adventures.skillGainsJson }).from(adventures).all().map((r) => [r.id, r.json]),
    );
    // 지금 만드는 기록과 같은 규칙 — 같은 값으로 돌아온다 (예시 기록은 빈 배열)
    expect(after).toEqual(before);
    expect(JSON.parse(after[unsaved.id]!)).toEqual([{ hobbyId: 'running', xp: 30, totalXp: 40 + 20 + 30 }]);
    expect((await me.skills()).map((s) => [s.hobbyId, s.xp])).toEqual([['running', 60], ['guitar', 35]]);

    expect(backfillSkills(db)).toEqual({ adventures: 0, users: 0 });
    expect(Object.fromEntries(db.select({ id: adventures.id, json: adventures.skillGainsJson }).from(adventures).all().map((r) => [r.id, r.json]))).toEqual(after);
  });
});
