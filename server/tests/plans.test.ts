import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { adventures, entries } from '../src/db/schema.js';
import { entryToHeroRecord } from '../src/game/fatigue.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import {
  applyPlanOps,
  classifyRecord,
  extractActivities,
  FATIGUE_RULES,
  fatigueEffect,
  generateAdventureFromEntry,
  isPlanEnded,
  isRestRecovery,
  parsePendingPlanOps,
  pendingPlanOpsFor,
  PLAN_ACT_KEYS,
  planActsOfText,
  planHeroRecord,
  planKeptRecord,
  planRecordLine,
  planRecordTags,
  plansToAsk,
  planStatDeltas,
  queuePlanOp,
  topStatGain,
  type NewPlan,
  type PendingPlanOp,
  type Plan,
  type PlanActKey,
  type PlanPatch,
} from '../../packages/shared/src/index.js';

/**
 * 계획 API (docs/API_SPEC.md "계획") — 저장·고치기·지우기·묻기 답. mock 프로바이더만 쓴다 (과금 없음).
 * 묻기 답은 보통 기록 흐름을 타고, 같은 답을 다시 보내도(오프라인 대기열) 기록·보상은 한 번이다.
 */

const DAY = '2026-12-08';

/** 짧은 이름 계획과 같은 뜻으로 쓴 기록 — "잠" 계획을 그대로 했어로 남긴 기록은 "잤다"와 같은 결과여야 한다 */
const SHORT_NAMES: { act: PlanActKey; titles: string[]; written: string }[] = [
  { act: 'sleep', titles: ['잠', '자기', '수면'], written: '잤다' },
  { act: 'rest', titles: ['쉬기', '쉼', '쉬는 날'], written: '쉬었다' },
  { act: 'work', titles: ['일', '근무', '작업'], written: '일했다' },
];

/** 키워드 엔진이 쓴 기록에 주는 결과 (서버 mock 프로바이더·계획 미리보기와 같은 함수) */
function engineResult(rawText: string, activityTags: string[] = []) {
  return generateAdventureFromEntry(
    { id: 'e', date: DAY, rawText, moodTags: [], activityTags, attachments: [], visibility: 'private', createdAt: '' },
    { streakDays: 0 },
  );
}

async function makeApp() {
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
  });
  return { db, app };
}

type App = Awaited<ReturnType<typeof makeApp>>['app'];

async function newAccount(app: App) {
  const res = await app.request('/auth/anonymous', {
    method: 'POST',
    body: '{}',
    headers: { 'Content-Type': 'application/json' },
  });
  const body = (await res.json()) as any;
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${body.token}` };
  return { headers, userId: body.profile.id as string };
}

function call(app: App, headers: Record<string, string>, method: string, path: string, body?: unknown) {
  return app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

async function addPlan(app: App, headers: Record<string, string>, body: Record<string, unknown> = {}) {
  const res = await call(app, headers, 'POST', '/me/plans', {
    date: DAY,
    startMin: 21 * 60,
    endMin: 21 * 60 + 30,
    act: 'guitar',
    title: '기타 연습',
    ...body,
  });
  return { res, plan: ((await res.json()) as any).plan as Plan };
}

async function me(app: App, headers: Record<string, string>) {
  return ((await (await call(app, headers, 'GET', '/me')).json()) as any).profile;
}

describe('계획 규칙 (공용)', () => {
  it('그대로 했어 한 줄은 계획 제목 + 길이, 숫자가 있거나 칸 계획이면 제목 그대로', () => {
    expect(planRecordLine({ title: '기타 연습', startMin: 1260, endMin: 1290, part: null })).toBe('기타 연습 30분');
    expect(planRecordLine({ title: '러닝 5km', startMin: 1200, endMin: 1250, part: null })).toBe('러닝 5km');
    expect(planRecordLine({ title: '러닝', startMin: 1140, endMin: 1260, part: 'evening' })).toBe('러닝');
    expect(planRecordLine({ title: '영어 공부', startMin: 600, endMin: 690, part: null })).toBe('영어 공부 1시간 30분');
  });

  it('원문에서 계획 활동을 찾는다 (잠깐·기타 등등 같은 말에 걸리지 않게)', () => {
    expect(planActsOfText('한강에서 5km 뛰었다')).toContain('run');
    expect(planActsOfText('헬스장 다녀옴')).toContain('run');
    expect(planActsOfText('통기타 연습 30분')).toEqual(['guitar']);
    expect(planActsOfText('잠깐 기타 등등 정리')).not.toContain('guitar');
    expect(planActsOfText('잠깐 쉬었다')).not.toContain('sleep');
    expect(planActsOfText('메모', ['plan', 'plan:cook'])).toEqual(['cook']);
  });

  it('잠·쉼·일 계획 칩: 짧은 이름 기록도 엔진·모습·피로도가 쓴 기록(잤다·쉬었다·일했다)처럼 본다', () => {
    for (const { act, titles, written } of SHORT_NAMES) {
      const tags = planRecordTags(act, 'kept');
      const real = { id: 'w', date: DAY, rawText: written, tags: [] };
      for (const title of titles) {
        const record = { id: 'p', date: DAY, rawText: title, tags };
        // 힘든 하루('tired' 칩)까지 잡히지 않는다 — 활동은 하나
        expect(extractActivities(title, tags).map((h) => h.id), title).toEqual(extractActivities(written, []).map((h) => h.id));
        expect(classifyRecord(record).kinds, title).toEqual(classifyRecord(real).kinds);
        expect(fatigueEffect(record), title).toEqual(fatigueEffect(real));
        expect(isRestRecovery(record), title).toBe(isRestRecovery(real));
      }
    }
    expect(fatigueEffect({ id: 'p', date: DAY, rawText: '잠', tags: planRecordTags('sleep', 'kept') }).relief).toBe(FATIGUE_RULES.relief.sleep);
    expect(fatigueEffect({ id: 'p', date: DAY, rawText: '일', tags: planRecordTags('work', 'kept') }).load).toBe(FATIGUE_RULES.load.work);
    // 바꿔서 했어는 칩이 없다 — 쓴 한 줄이 정한다
    expect(planRecordTags('sleep', 'changed')).toEqual(['plan']);
  });

  it('끝 시각이 지난 계획만, 어제·오늘 것만, 먼저 끝난 것부터 묻는다', () => {
    const base = { part: null, act: 'run', title: 't', entryId: null, questId: null, checkedAt: null, createdAt: '', updatedAt: '' } as const;
    const list: Plan[] = [
      { ...base, id: 'a', date: DAY, startMin: 1260, endMin: 1290, status: 'planned' },
      { ...base, id: 'b', date: DAY, startMin: 1140, endMin: 1200, status: 'planned' },
      { ...base, id: 'c', date: DAY, startMin: 1320, endMin: 1380, status: 'planned' }, // 아직
      { ...base, id: 'd', date: '2026-12-07', startMin: 1140, endMin: 1260, status: 'planned' },
      { ...base, id: 'e', date: '2026-12-06', startMin: 1140, endMin: 1260, status: 'planned' }, // 그제 — 조르지 않는다
      { ...base, id: 'f', date: DAY, startMin: 600, endMin: 660, status: 'skipped' },
    ];
    expect(plansToAsk(list, DAY, '2026-12-07', 21 * 60 + 40).map((p) => p.id)).toEqual(['d', 'b', 'a']);
    expect(isPlanEnded(list[0], DAY, 21 * 60 + 30)).toBe(true);
    expect(isPlanEnded(list[0], DAY, 21 * 60 + 29)).toBe(false);
  });
});

describe('계획 저장·고치기·지우기', () => {
  it('저장하면 그 주 목록에 나오고, 튜토리얼 "계획 한 칸 채우기"가 적힌다', async () => {
    const { app } = await makeApp();
    const { headers } = await newAccount(app);
    const { res, plan } = await addPlan(app, headers);
    expect(res.status).toBe(201);
    expect(plan).toMatchObject({ date: DAY, startMin: 1260, endMin: 1290, act: 'guitar', status: 'planned', entryId: null, questId: null });

    const list = (await (await call(app, headers, 'GET', `/me/plans?from=2026-12-07&to=2026-12-13`)).json()) as any;
    expect(list.plans.map((p: Plan) => p.id)).toEqual([plan.id]);
    expect(Object.keys((await me(app, headers)).tutorial.steps)).toContain('plan');
  });

  it('저녁 칸만 고르면 기본 시각(19–21시)으로 저장된다', async () => {
    const { app } = await makeApp();
    const { headers } = await newAccount(app);
    const { plan } = await addPlan(app, headers, { startMin: undefined, endMin: undefined, part: 'evening', act: 'run', title: '러닝' });
    expect(plan).toMatchObject({ part: 'evening', startMin: 19 * 60, endMin: 21 * 60 });
  });

  it('앱이 정한 id로 다시 보내면 한 칸만 생긴다 (오프라인 대기열)', async () => {
    const { app } = await makeApp();
    const { headers } = await newAccount(app);
    const id = '6f1c7a52-3d2b-4c4e-9a51-0f3b8f1e2d11';
    const first = await addPlan(app, headers, { id });
    const again = await addPlan(app, headers, { id, title: '다른 제목' });
    expect(first.res.status).toBe(201);
    expect(again.res.status).toBe(200);
    expect(again.plan.title).toBe('기타 연습');
    const list = (await (await call(app, headers, 'GET', `/me/plans?from=${DAY}&to=${DAY}`)).json()) as any;
    expect(list.plans).toHaveLength(1);

    const other = await newAccount(app);
    const taken = await addPlan(app, other.headers, { id });
    expect(taken.res.status).toBe(409);
  });

  it('시각·날짜 범위를 검사한다', async () => {
    const { app } = await makeApp();
    const { headers } = await newAccount(app);
    expect((await addPlan(app, headers, { startMin: 1290, endMin: 1260 })).res.status).toBe(400);
    expect((await addPlan(app, headers, { startMin: 1430, endMin: 1445 })).res.status).toBe(400);
    expect((await addPlan(app, headers, { act: 'dance' })).res.status).toBe(400);
    expect((await addPlan(app, headers, { title: '  ' })).res.status).toBe(400);
    expect((await call(app, headers, 'GET', '/me/plans?from=2026-12-08&to=2026-12-01')).status).toBe(400);
    expect((await call(app, headers, 'GET', '/me/plans?from=2026-01-01&to=2026-12-31')).status).toBe(400);
  });

  it('고치기·지우기, 남의 계획은 없는 것처럼 (404)', async () => {
    const { app } = await makeApp();
    const { headers } = await newAccount(app);
    const { plan } = await addPlan(app, headers);
    const patched = await call(app, headers, 'PATCH', `/me/plans/${plan.id}`, { act: 'run', title: '러닝', startMin: 1200, endMin: 1260 });
    expect(((await patched.json()) as any).plan).toMatchObject({ act: 'run', title: '러닝', startMin: 1200, endMin: 1260 });
    expect((await call(app, headers, 'PATCH', `/me/plans/${plan.id}`, { endMin: 1200 })).status).toBe(400);

    const other = await newAccount(app);
    expect((await call(app, other.headers, 'PATCH', `/me/plans/${plan.id}`, { title: 'x' })).status).toBe(404);
    expect((await call(app, other.headers, 'DELETE', `/me/plans/${plan.id}`)).status).toBe(404);
    expect((await call(app, other.headers, 'POST', `/me/plans/${plan.id}/check`, { result: 'skipped' })).status).toBe(404);
    const theirs = (await (await call(app, other.headers, 'GET', `/me/plans?from=${DAY}&to=${DAY}`)).json()) as any;
    expect(theirs.plans).toEqual([]);

    expect((await call(app, headers, 'DELETE', `/me/plans/${plan.id}`)).status).toBe(200);
    expect((await call(app, headers, 'DELETE', `/me/plans/${plan.id}`)).status).toBe(404);
  });
});

describe('끝난 계획 묻기 (POST /me/plans/:id/check)', () => {
  it('그대로 했어 → 계획 제목으로 기록 한 줄이 생기고 보통 흐름(결과 → 저장 때 보상)을 탄다', async () => {
    const { db, app } = await makeApp();
    const { headers, userId } = await newAccount(app);
    const { plan } = await addPlan(app, headers);
    const before = await me(app, headers);

    const res = await call(app, headers, 'POST', `/me/plans/${plan.id}/check`, { result: 'kept', early: true });
    expect(res.status).toBe(201);
    const body = (await res.json()) as any;
    expect(body.plan).toMatchObject({ status: 'kept' });
    expect(body.plan.entryId).toBe(body.generated.adventure.entryId);
    const entry = db.select().from(entries).where(eq(entries.id, body.plan.entryId)).get()!;
    expect(entry).toMatchObject({ userId, date: DAY, rawText: '기타 연습 30분' });
    expect(JSON.parse(entry.activityTagsJson)).toEqual(['plan', 'plan:guitar']);

    // 결과만 나왔다 — 보상은 저장할 때 한 번
    expect((await me(app, headers)).xp).toBe(before.xp);
    const saved = (await (await call(app, headers, 'POST', `/adventures/${body.generated.adventure.id}/save`)).json()) as any;
    expect(saved.profileDelta.xpGained).toBeGreaterThan(0);
    expect((await me(app, headers)).xp).toBe(before.xp + saved.profileDelta.xpGained);
  });

  it('계획 미리보기 능력치(planStatDeltas)는 그대로 했어로 남긴 기록의 능력치와 같다 — 활동 12개 × 시각·저녁 칸', async () => {
    const { app } = await makeApp();
    const names: Record<PlanActKey, string> = {
      run: '러닝', walk: '걷기', stretch: '스트레칭', guitar: '통기타', cook: '요리', meal: '식사',
      study: '공부', work: '일', meet: '모임', rest: '쉬는 날', sleep: '잠', other: '그 밖',
    };
    for (const act of PLAN_ACT_KEYS) {
      for (const shape of [{ startMin: 1260, endMin: 1290, part: null }, { part: 'evening' as const }]) {
        const { headers } = await newAccount(app);
        const { plan } = await addPlan(app, headers, { act, title: names[act], ...shape });
        const body = (await (await call(app, headers, 'POST', `/me/plans/${plan.id}/check`, { result: 'kept', early: true })).json()) as any;
        const real = (body.generated.adventure.statDeltas as { key: string; delta: number }[]).map(({ key, delta }) => ({ key, delta }));
        expect(planStatDeltas(plan), `${act} ${plan.part ?? '시각'}`).toEqual(real);
      }
    }
  });

  it('모습·피로도 미리보기 기록(planHeroRecord)은 그대로 했어로 남긴 기록과 같다 — 활동 12개 × 시각·저녁 칸', async () => {
    const { db, app } = await makeApp();
    const names: Record<PlanActKey, string> = {
      run: '러닝', walk: '걷기', stretch: '스트레칭', guitar: '통기타', cook: '요리', meal: '식사',
      study: '공부', work: '일', meet: '모임', rest: '쉬는 날', sleep: '잠', other: '그 밖',
    };
    for (const act of PLAN_ACT_KEYS) {
      for (const shape of [{ startMin: 1260, endMin: 1290, part: null }, { part: 'evening' as const }]) {
        const label = `${act} ${shape.part ?? '시각'}`;
        const { headers } = await newAccount(app);
        const { plan } = await addPlan(app, headers, { act, title: names[act], ...shape });
        const body = (await (await call(app, headers, 'POST', `/me/plans/${plan.id}/check`, { result: 'kept', early: true })).json()) as any;
        // 서버가 피로도·모습을 셀 때 쓰는 꼴 그대로 (GET /me의 profile.fatigue)
        const real = entryToHeroRecord(db.select().from(entries).where(eq(entries.id, body.plan.entryId)).get()!);
        // 계획 탭(src/components/plan/model.ts)이 오늘 남은 계획·이번 주 저녁에 쓰는 함수
        const preview = planHeroRecord(plan, real.id, real.createdAt!);
        expect(preview, label).toEqual(real);
        expect(fatigueEffect(preview), label).toEqual(fatigueEffect(real));
        expect(classifyRecord(preview), label).toEqual(classifyRecord(real));
      }
    }
  });

  it('저녁 "일" 계획 미리보기는 업무 +14 — 야근 +38로 치지 않는다 (실제 "일" 기록과 같다)', () => {
    const evening = { date: DAY, part: 'evening' as const, startMin: 1140, endMin: 1260 };
    const work = planHeroRecord({ ...evening, act: 'work', title: '일' }, 'w', `${DAY}T10:00:00.000Z`);
    expect(fatigueEffect(work).load).toBe(FATIGUE_RULES.load.work);
    expect(fatigueEffect(work).load).not.toBe(FATIGUE_RULES.load.overtime);
    expect(classifyRecord(work).kinds).toEqual(['work']);
    // 요리도 실제 "요리" 기록처럼 — 식사·든든으로 치지 않는다 (예전 가짜 문장 "직접 요리해서 든든하게 먹기")
    const cook = planHeroRecord({ ...evening, act: 'cook', title: '요리' }, 'c', `${DAY}T10:00:00.000Z`);
    expect(classifyRecord(cook)).toEqual({ kinds: [], hearty: false });
    // 능력치 미리보기와 같은 한 줄·태그
    expect({ rawText: work.rawText, activityTags: work.tags }).toEqual(planKeptRecord({ ...evening, act: 'work', title: '일' }));
  });

  it('통기타 계획: 미리보기가 기록처럼 감성 +1 (예전 어림값 +2가 아니다)', () => {
    const guitar = { act: 'guitar' as const, title: '통기타', part: 'evening' as const, startMin: 1140, endMin: 1260 };
    expect(topStatGain(planStatDeltas(guitar))).toEqual({ key: 'emotion', delta: 1 });
    // 같으면 능력치 표준 순서, 피로도는 고르지 않는다
    expect(topStatGain([{ key: 'fatigue', delta: 3 }, { key: 'recovery', delta: 1 }, { key: 'emotion', delta: 1 }])).toEqual({ key: 'recovery', delta: 1 });
    expect(topStatGain([{ key: 'fatigue', delta: 2 }])).toBeUndefined();
  });

  it('"잠"·"일" 같은 짧은 이름 계획: 그대로 했어 기록이 쓴 기록과 같은 능력치·첫 문장·전리품 칸이고, 미리보기도 같다', async () => {
    const { app } = await makeApp();
    const plain = engineResult('그 밖');
    for (const { act, titles, written } of SHORT_NAMES) {
      const real = engineResult(written);
      for (const title of titles) {
        for (const shape of [{ startMin: 1260, endMin: 1350, part: null }, { part: 'evening' as const }]) {
          const label = `${title} ${shape.part ?? '시각'}`;
          const { headers } = await newAccount(app);
          const { plan } = await addPlan(app, headers, { act, title, ...shape });
          const body = (await (await call(app, headers, 'POST', `/me/plans/${plan.id}/check`, { result: 'kept', early: true })).json()) as any;
          const adventure = body.generated.adventure;
          const deltas = (adventure.statDeltas as { key: string; delta: number }[]).map(({ key, delta }) => ({ key, delta }));
          expect(deltas, label).toEqual(real.statDeltas.map(({ key, delta }) => ({ key, delta })));
          expect(deltas, `${label} — 기본 능력치가 아니다`).not.toEqual(plain.statDeltas.map(({ key, delta }) => ({ key, delta })));
          expect(planStatDeltas(plan), `${label} 미리보기`).toEqual(deltas);
          expect(adventure.narrative[0], label).toBe(real.narrative[0]);
          expect(adventure.titleSlot, label).toBe(real.titleSlot);
        }
      }
    }
  });

  it('같은 날 같은 활동 기록이 이미 있으면 새로 만들지 않고 이어 붙인다 — 보상은 그 기록의 한 번뿐', async () => {
    const { db, app } = await makeApp();
    const { headers, userId } = await newAccount(app);
    const gen = (await (
      await call(app, headers, 'POST', '/adventures/generate', { rawText: '퇴근하고 한강에서 5km 뛰었다', date: DAY })
    ).json()) as any;
    await call(app, headers, 'POST', `/adventures/${gen.adventure.id}/save`);
    const xp = (await me(app, headers)).xp;
    const entriesBefore = db.select().from(entries).where(eq(entries.userId, userId)).all().length;

    const { plan } = await addPlan(app, headers, { act: 'run', title: '한강 러닝', startMin: 1200, endMin: 1250 });
    const res = await call(app, headers, 'POST', `/me/plans/${plan.id}/check`, { result: 'kept', autoSave: true });
    const body = (await res.json()) as any;
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ linked: true, plan: { status: 'kept', entryId: gen.adventure.entryId } });
    expect(body.generated).toBeUndefined();
    expect(db.select().from(entries).where(eq(entries.userId, userId)).all()).toHaveLength(entriesBefore);
    expect((await me(app, headers)).xp).toBe(xp);
  });

  it('예시 기록·다른 날 기록에는 잇지 않는다', async () => {
    const { db, app } = await makeApp();
    const { headers } = await newAccount(app);
    // 다른 날 기록. 예시 기록은 실제 오늘에서 2~4일 전이라(starter.ts) 그 날과 겹치지 않게 지난 날로 둔다 —
    // 겹치면 아래 "예시 기록이 있는 날의 계획"이 이 기록에 이어진다 (12월 10일 새벽에 실패했다)
    await call(app, headers, 'POST', '/adventures/generate', { rawText: '한강 러닝 했다', date: '2026-12-01' });
    const { plan } = await addPlan(app, headers, { act: 'run', title: '러닝' });
    const body = (await (await call(app, headers, 'POST', `/me/plans/${plan.id}/check`, { result: 'kept' })).json()) as any;
    expect(body.linked).toBeUndefined();
    expect(body.generated.adventure.date).toBe(DAY);

    // 예시 기록 "…저녁엔 헬스장 갔어요"가 있는 날의 러닝 계획 — 예시 기록만 있는 새 계정으로 본다.
    // 예시 기록 날이 DAY와 같은 날(실제 오늘이 12월 10일)이면 위에서 만든 러닝 기록에 이어져 버린다
    const fresh = await newAccount(app);
    const gym = db
      .select()
      .from(entries)
      .where(eq(entries.userId, fresh.userId))
      .all()
      .find((e) => e.rawText.includes('헬스장'))!;
    expect(JSON.parse(gym.activityTagsJson)).toContain('starter');
    const onStarterDay = await addPlan(app, fresh.headers, { date: gym.date, act: 'run', title: '러닝' });
    const checked = (await (await call(app, fresh.headers, 'POST', `/me/plans/${onStarterDay.plan.id}/check`, { result: 'kept' })).json()) as any;
    expect(checked.linked).toBeUndefined();
    expect(checked.plan.entryId).not.toBe(gym.id);
  });

  it('바꿔서 했어 → 쓴 한 줄로 기록, 한 줄이 없으면 400', async () => {
    const { db, app } = await makeApp();
    const { headers } = await newAccount(app);
    const { plan } = await addPlan(app, headers);
    expect((await call(app, headers, 'POST', `/me/plans/${plan.id}/check`, { result: 'changed' })).status).toBe(400);
    const res = await call(app, headers, 'POST', `/me/plans/${plan.id}/check`, { result: 'changed', text: '소파에서 푹 쉬었다' });
    const body = (await res.json()) as any;
    expect(body.plan.status).toBe('changed');
    const entry = db.select().from(entries).where(eq(entries.id, body.plan.entryId)).get()!;
    expect(entry.rawText).toBe('소파에서 푹 쉬었다');
    expect(JSON.parse(entry.activityTagsJson)).toEqual(['plan']);
  });

  it('못 했어 → 기록·보상·깎기 없이 상태만, 되돌릴 수 있다 (기록으로 남긴 계획은 되돌리지 않는다)', async () => {
    const { db, app } = await makeApp();
    const { headers, userId } = await newAccount(app);
    const { plan } = await addPlan(app, headers);
    const before = await me(app, headers);
    const entriesBefore = db.select().from(entries).where(eq(entries.userId, userId)).all().length;

    const res = await call(app, headers, 'POST', `/me/plans/${plan.id}/check`, { result: 'skipped' });
    expect(res.status).toBe(200);
    expect(((await res.json()) as any).plan).toMatchObject({ status: 'skipped', entryId: null });
    expect(db.select().from(entries).where(eq(entries.userId, userId)).all()).toHaveLength(entriesBefore);
    const after = await me(app, headers);
    expect([after.xp, after.stardust, after.stats]).toEqual([before.xp, before.stardust, before.stats]);

    const undo = await call(app, headers, 'PATCH', `/me/plans/${plan.id}`, { status: 'planned' });
    expect(((await undo.json()) as any).plan).toMatchObject({ status: 'planned', checkedAt: null });

    await call(app, headers, 'POST', `/me/plans/${plan.id}/check`, { result: 'kept' });
    expect((await call(app, headers, 'PATCH', `/me/plans/${plan.id}`, { status: 'planned' })).status).toBe(409);
  });

  it('같은 답을 다시 보내도(대기열·두 번 누름) 기록과 보상은 한 번', async () => {
    const { db, app } = await makeApp();
    const { headers, userId } = await newAccount(app);
    const { plan } = await addPlan(app, headers);
    const xp = (await me(app, headers)).xp;

    const [a, b] = await Promise.all([
      call(app, headers, 'POST', `/me/plans/${plan.id}/check`, { result: 'kept', autoSave: true }),
      call(app, headers, 'POST', `/me/plans/${plan.id}/check`, { result: 'kept', autoSave: true }),
    ]);
    const bodies = [(await a.json()) as any, (await b.json()) as any];
    expect(bodies.filter((x) => x.alreadyChecked)).toHaveLength(1);
    const made = bodies.find((x) => !x.alreadyChecked);
    expect(made.saved.profileDelta.xpGained).toBeGreaterThan(0);

    const again = (await (await call(app, headers, 'POST', `/me/plans/${plan.id}/check`, { result: 'kept', autoSave: true })).json()) as any;
    expect(again).toMatchObject({ alreadyChecked: true, plan: { status: 'kept' } });

    const planEntries = db
      .select()
      .from(entries)
      .where(eq(entries.userId, userId))
      .all()
      .filter((e) => JSON.parse(e.activityTagsJson).includes('plan'));
    expect(planEntries).toHaveLength(1);
    expect(db.select().from(adventures).where(eq(adventures.entryId, planEntries[0].id)).all()).toHaveLength(1);
    expect((await me(app, headers)).xp).toBe(xp + made.saved.profileDelta.xpGained);
  });

  it('계획을 지워도 그 계획으로 남긴 기록은 남는다', async () => {
    const { db, app } = await makeApp();
    const { headers } = await newAccount(app);
    const { plan } = await addPlan(app, headers);
    const body = (await (await call(app, headers, 'POST', `/me/plans/${plan.id}/check`, { result: 'kept' })).json()) as any;
    expect((await call(app, headers, 'DELETE', `/me/plans/${plan.id}`)).status).toBe(200);
    expect(db.select().from(entries).where(eq(entries.id, body.plan.entryId)).get()).toBeTruthy();
  });
});

describe('다시 보내기 대기열 (공용)', () => {
  const draft: NewPlan = { id: 'p1', date: DAY, startMin: 1260, endMin: 1290, part: null, act: 'guitar', title: '기타 연습' };

  it('아직 못 보낸 새 계획은 고친 것을 합치고, 지우면 서버에 아무것도 보내지 않는다', () => {
    let q = queuePlanOp([], 'u1', { kind: 'create', plan: draft });
    q = queuePlanOp(q, 'u1', { kind: 'update', id: 'p1', patch: { title: '통기타' } });
    expect(q).toEqual([{ account: 'u1', op: { kind: 'create', plan: { ...draft, title: '통기타' } } }]);
    expect(queuePlanOp(q, 'u1', { kind: 'delete', id: 'p1' })).toEqual([]);
  });

  it('거절하고 쓴 글에서 나온 새 계획은 시각을 고쳐도 표시가 남고, 이름을 바꾸면 떼고 보낸다', () => {
    const stayHomeAfter = (patch: PlanPatch) => {
      const q = queuePlanOp([], 'u1', { kind: 'create', plan: { ...draft, stayHome: true } });
      const [{ op }] = queuePlanOp(q, 'u1', { kind: 'update', id: 'p1', patch }) as [PendingPlanOp];
      return op.kind === 'create' && op.plan.stayHome;
    };
    expect(stayHomeAfter({ startMin: 600, endMin: 660 })).toBe(true);
    expect(stayHomeAfter({ title: draft.title })).toBe(true);
    expect(stayHomeAfter({ act: 'walk', title: '걷기' })).toBeUndefined();
  });

  it('답한 새 계획은 지워도 답과 지우기를 차례로 보낸다 (기록은 남는다)', () => {
    let q = queuePlanOp([], 'u1', { kind: 'create', plan: draft });
    q = queuePlanOp(q, 'u1', { kind: 'check', id: 'p1', result: 'kept' });
    q = queuePlanOp(q, 'u1', { kind: 'delete', id: 'p1' });
    expect(q.map((p) => p.op.kind)).toEqual(['create', 'check', 'delete']);
  });

  it('계정별로 — 다른 계정 것은 보내지 않고, 계정이 생기기 전 것은 처음 닿는 계정이 받는다', () => {
    let q = queuePlanOp([], null, { kind: 'create', plan: draft });
    q = queuePlanOp(q, 'u2', { kind: 'delete', id: 'other' });
    q = queuePlanOp(q, 'u1', { kind: 'check', id: 'p1', result: 'skipped' });
    expect(pendingPlanOpsFor(q, 'u1').map((p) => p.op.kind)).toEqual(['create', 'check']);
    expect(pendingPlanOpsFor(q, 'u2').map((p) => p.op.kind)).toEqual(['create', 'delete']);
  });

  it('서버 목록에 못 보낸 것을 얹는다 — 새 칸, 답, 되돌리기, 지우기', () => {
    const at = '2026-12-08T12:00:00.000Z';
    const server: Plan[] = [
      { ...draft, id: 's1', status: 'skipped', entryId: null, questId: null, checkedAt: at, createdAt: at, updatedAt: at },
      { ...draft, id: 's2', startMin: 600, endMin: 660, status: 'planned', entryId: null, questId: null, checkedAt: null, createdAt: at, updatedAt: at },
    ];
    const list = applyPlanOps(
      server,
      [
        { kind: 'create', plan: { ...draft, startMin: 420, endMin: 480 } },
        { kind: 'update', id: 's1', patch: { status: 'planned' } },
        { kind: 'check', id: 's2', result: 'kept' },
      ],
      at,
    );
    expect(list.map((p) => [p.id, p.status])).toEqual([
      ['p1', 'planned'],
      ['s2', 'kept'],
      ['s1', 'planned'],
    ]);
    expect(applyPlanOps(list, [{ kind: 'delete', id: 's2' }], at).map((p) => p.id)).toEqual(['p1', 's1']);
  });

  it('기기에 적힌 대기열을 읽을 때 모르는 것은 버린다', () => {
    const stored = JSON.parse(
      JSON.stringify([
        { account: 'u1', op: { kind: 'create', plan: draft } },
        { account: '', op: { kind: 'check', id: 'p1', result: 'kept' } },
        { account: 'u1', op: { kind: 'check', id: 'p1', result: 'maybe' } },
        { account: 'u1', op: { kind: 'dance', id: 'p1' } },
        'garbage',
      ]),
    );
    expect(parsePendingPlanOps(stored)).toEqual([
      { account: 'u1', op: { kind: 'create', plan: draft } },
      { account: null, op: { kind: 'check', id: 'p1', result: 'kept' } },
    ]);
    expect(parsePendingPlanOps(null)).toEqual([]);
  });
});
