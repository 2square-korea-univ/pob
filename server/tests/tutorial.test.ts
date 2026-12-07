import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { entries, profiles, themeEntitlements } from '../src/db/schema.js';
import { ensureCatalog } from '../src/game/starter.js';
import { backfillTutorial } from '../src/game/tutorial.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import {
  applyTutorialMark,
  EMPTY_TUTORIAL,
  isTutorialComplete,
  isTutorialStepOpen,
  mergeTutorial,
  parseTutorial,
  STARTER_RECORD_TAG,
  TUTORIAL_STEPS,
  type TutorialState,
} from '../../packages/shared/src/index.js';

/**
 * 튜토리얼 "윤슬과 첫 하루" — 공용 규칙(packages/shared/src/tutorial.ts), POST /me/tutorial, 기존 계정 채우기.
 * mock 프로바이더만 쓴다 (과금 없음).
 */

const T = (n: number) => `2026-12-07T10:00:0${n}.000Z`;

function allSteps(): TutorialState {
  return TUTORIAL_STEPS.reduce((s, step, i) => applyTutorialMark(s, { step }, T(i)), EMPTY_TUTORIAL);
}

describe('튜토리얼 규칙 (공용)', () => {
  it('여섯 단계를 다 적은 순간에만 completedAt이 생긴다', () => {
    let state = EMPTY_TUTORIAL;
    for (const [i, step] of TUTORIAL_STEPS.entries()) {
      expect(isTutorialComplete(state)).toBe(false);
      state = applyTutorialMark(state, { step }, T(i));
    }
    expect(state.completedAt).toBe(T(5));
  });

  it('같은 단계를 다시 적어도 처음 시각 그대로다', () => {
    const once = applyTutorialMark(EMPTY_TUTORIAL, { step: 'plan' }, T(1));
    expect(applyTutorialMark(once, { step: 'plan' }, T(2))).toBe(once);
  });

  it('옷장 연출을 봤다는 표시는 다 끝낸 뒤에만 남는다', () => {
    expect(applyTutorialMark(EMPTY_TUTORIAL, { unlockSeen: true }, T(1))).toBe(EMPTY_TUTORIAL);
    const seen = applyTutorialMark(allSteps(), { unlockSeen: true }, T(9));
    expect(seen.unlockSeenAt).toBe(T(9));
    expect(applyTutorialMark(seen, { unlockSeen: true }, T(8)).unlockSeenAt).toBe(T(9));
  });

  it('서버 값과 기기 값을 합치면 단계마다 먼저 적힌 시각이고, 순서를 바꿔도 같다', () => {
    const server = TUTORIAL_STEPS.slice(0, 5).reduce((s, step, i) => applyTutorialMark(s, { step }, T(i)), EMPTY_TUTORIAL);
    const device = applyTutorialMark(applyTutorialMark(EMPTY_TUTORIAL, { step: 'shelf' }, T(7)), { step: 'record' }, T(8));
    const merged = mergeTutorial(server, device);
    expect(merged).toEqual(mergeTutorial(device, server));
    expect(merged.steps.record).toBe(T(0));
    expect(merged.steps.shelf).toBe(T(7));
    expect(merged.completedAt).toBe(T(7)); // 여섯째가 채워진 때
  });

  it('저장된 값을 읽을 때 모르는 단계·이상한 시각은 버리고, 다 안 찬 completedAt은 지운다', () => {
    expect(parseTutorial({})).toEqual(EMPTY_TUTORIAL);
    expect(parseTutorial(null)).toEqual(EMPTY_TUTORIAL);
    expect(
      parseTutorial({ steps: { record: T(1), dance: T(2), plan: 3 }, completedAt: T(4), unlockSeenAt: T(5) }),
    ).toEqual({ steps: { record: T(1) }, completedAt: null, unlockSeenAt: null });
  });

  it('안내는 한 줄 → 줍기 → 나머지 넷 차례로 열린다', () => {
    const open = (s: TutorialState) => TUTORIAL_STEPS.filter((step) => isTutorialStepOpen(s, step));
    expect(open(EMPTY_TUTORIAL)).toEqual(['record']);
    const recorded = applyTutorialMark(EMPTY_TUTORIAL, { step: 'record' }, T(1));
    expect(open(recorded)).toEqual(['result']);
    const picked = applyTutorialMark(recorded, { step: 'result' }, T(2));
    expect(open(picked)).toEqual(['plan', 'plaza', 'journal', 'shelf']);
    // 차례가 오기 전에 해 둔 단계는 안내하지 않는다
    const early = applyTutorialMark(picked, { step: 'plaza' }, T(3));
    expect(open(early)).toEqual(['plan', 'journal', 'shelf']);
  });
});

function makeApp() {
  const { db } = createDb(':memory:');
  runMigrations(db);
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

async function newAccount(app: ReturnType<typeof makeApp>['app']) {
  const res = await app.request('/auth/anonymous', {
    method: 'POST',
    body: '{}',
    headers: { 'Content-Type': 'application/json' },
  });
  const body = (await res.json()) as any;
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${body.token}` };
  return { headers, userId: body.profile.id as string, profile: body.profile };
}

describe('POST /me/tutorial', () => {
  it('새 계정은 처음부터 — 한 줄을 보내면 서버가 record를 적는다', async () => {
    const { db, app } = makeApp();
    await ensureCatalog(db);
    const { headers, profile } = await newAccount(app);
    expect(profile.tutorial).toEqual(EMPTY_TUTORIAL);

    const gen = await app.request('/adventures/generate', {
      method: 'POST',
      headers,
      body: JSON.stringify({ rawText: '퇴근하고 한강 걸었어요', date: '2026-12-07', early: true }),
    });
    expect(gen.status).toBe(201);
    const me = (await (await app.request('/me', { headers })).json()) as any;
    expect(Object.keys(me.profile.tutorial.steps)).toEqual(['record']);
  });

  it('예시 기록으로 다시 만든 결과는 record로 세지 않는다', async () => {
    const { db, app } = makeApp();
    await ensureCatalog(db);
    const { headers, userId } = await newAccount(app);
    const starter = db.select().from(entries).where(eq(entries.userId, userId)).all()[0];
    expect(JSON.parse(starter.activityTagsJson)).toContain(STARTER_RECORD_TAG);
    const gen = await app.request('/adventures/generate', {
      method: 'POST',
      headers,
      body: JSON.stringify({ entryId: starter.id, date: starter.date }),
    });
    expect(gen.status).toBe(201);
    const me = (await (await app.request('/me', { headers })).json()) as any;
    expect(me.profile.tutorial.steps).toEqual({});
  });

  it('여섯째 단계에서 완료되고, 그때 무료 테마가 권리 표에 들어간다. 여러 번 보내도 같다', async () => {
    const { db, app } = makeApp();
    await ensureCatalog(db);
    const { headers, userId } = await newAccount(app);
    const post = (body: unknown) => app.request('/me/tutorial', { method: 'POST', headers, body: JSON.stringify(body) });

    for (const step of TUTORIAL_STEPS.slice(0, 5)) {
      const res = await post({ step });
      expect(res.status).toBe(200);
    }
    expect(db.select().from(themeEntitlements).all()).toEqual([]);

    const last = (await (await post({ step: 'shelf' })).json()) as any;
    expect(last.tutorial.completedAt).toBe(last.tutorial.steps.shelf);
    const grants = () =>
      db
        .select({ themeId: themeEntitlements.themeId, source: themeEntitlements.source })
        .from(themeEntitlements)
        .where(eq(themeEntitlements.userId, userId))
        .all();
    expect(grants()).toEqual([
      { themeId: 'hunter', source: 'tutorial' },
      { themeId: 'murim', source: 'tutorial' },
    ]);

    const again = (await (await post({ step: 'shelf' })).json()) as any;
    expect(again.tutorial).toEqual(last.tutorial);
    expect(grants()).toHaveLength(2);

    const seen = (await (await post({ unlockSeen: true })).json()) as any;
    expect(seen.tutorial.unlockSeenAt).toEqual(expect.any(String));
    const me = (await (await app.request('/me', { headers })).json()) as any;
    expect(me.profile.tutorial).toEqual(seen.tutorial);
  });

  it('모르는 단계는 400, 토큰이 없으면 401', async () => {
    const { db, app } = makeApp();
    await ensureCatalog(db);
    const { headers } = await newAccount(app);
    const bad = await app.request('/me/tutorial', { method: 'POST', headers, body: JSON.stringify({ step: 'dance' }) });
    expect(bad.status).toBe(400);
    const anon = await app.request('/me/tutorial', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ step: 'plan' }),
    });
    expect(anon.status).toBe(401);
  });
});

describe('튜토리얼이 생기기 전 계정 채우기 (backfillTutorial)', () => {
  it('내 기록이 있으면 다 끝낸 것으로, 예시 기록만 있으면 처음부터. 새 계정은 건드리지 않고, 두 번째는 할 일이 없다', async () => {
    const { db, app } = makeApp();
    await ensureCatalog(db);
    const veteran = await newAccount(app);
    await app.request('/adventures/generate', {
      method: 'POST',
      headers: veteran.headers,
      body: JSON.stringify({ rawText: '회의 두 개 하고 일찍 잤어요', date: '2026-12-06' }),
    });
    const onlyExamples = await newAccount(app);
    const fresh = await newAccount(app);
    // 앞의 둘을 튜토리얼이 생기기 전 계정으로 되돌린다 (열 기본값)
    for (const { userId } of [veteran, onlyExamples]) {
      db.update(profiles).set({ tutorialJson: '{}' }).where(eq(profiles.userId, userId)).run();
    }

    expect(backfillTutorial(db, T(0))).toEqual({ completed: 1, fresh: 1 });
    const tutorialOf = async ({ headers }: { headers: Record<string, string> }) =>
      ((await (await app.request('/me', { headers })).json()) as any).profile.tutorial as TutorialState;

    const done = await tutorialOf(veteran);
    expect(Object.keys(done.steps)).toEqual([...TUTORIAL_STEPS]);
    expect(done.completedAt).toBe(T(0));
    expect(done.unlockSeenAt).toBeNull(); // 다음 실행 때 옷장 연출을 한 번 본다
    expect(
      db.select().from(themeEntitlements).where(eq(themeEntitlements.userId, veteran.userId)).all(),
    ).toHaveLength(2);
    expect(await tutorialOf(onlyExamples)).toEqual(EMPTY_TUTORIAL);
    expect(await tutorialOf(fresh)).toEqual(EMPTY_TUTORIAL);

    expect(backfillTutorial(db, T(1))).toEqual({ completed: 0, fresh: 0 });
  });
});
