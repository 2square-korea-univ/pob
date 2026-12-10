import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { entries, profiles, themeEntitlements } from '../src/db/schema.js';
import { ensureCatalog } from '../src/game/starter.js';
import { backfillTutorial, isFirstTutorialRecord } from '../src/game/tutorial.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import {
  applyTutorialMark,
  EMPTY_TUTORIAL,
  FIRST_RECORD_LOOT_SLOT,
  getThemeText,
  isTutorialComplete,
  isTutorialStepOpen,
  mergeTutorial,
  parsePendingTutorialMarks,
  parseTutorial,
  pendingTutorialMarksFor,
  queueTutorialMark,
  STARTER_RECORD_TAG,
  themedLoot,
  TUTORIAL_LEVEL_XP,
  TUTORIAL_STEPS,
  tutorialForClients,
  tutorialNextStep,
  withFirstRecordLoot,
  type TutorialState,
} from '../../packages/shared/src/index.js';
import { levelXpOf } from '../src/game/rewards.js';

/**
 * 튜토리얼 "윤슬과 첫 하루" — 공용 규칙(packages/shared/src/tutorial.ts), POST /me/tutorial, 기존 계정 채우기.
 * mock 프로바이더만 쓴다 (과금 없음).
 */

const T = (n: number) => `2026-12-07T10:00:0${n}.000Z`;

function allSteps(): TutorialState {
  return TUTORIAL_STEPS.reduce((s, step, i) => applyTutorialMark(s, { step }, T(i)), EMPTY_TUTORIAL);
}

describe('튜토리얼 규칙 (공용)', () => {
  it('세 단계(한 줄 → 줍기 → 계획)를 다 적은 순간에만 completedAt이 생긴다', () => {
    expect(TUTORIAL_STEPS).toEqual(['record', 'result', 'plan']);
    let state = EMPTY_TUTORIAL;
    for (const [i, step] of TUTORIAL_STEPS.entries()) {
      expect(isTutorialComplete(state)).toBe(false);
      state = applyTutorialMark(state, { step }, T(i));
    }
    expect(state.completedAt).toBe(T(2));
  });

  it('첫 하루 경험치는 Lv 1 칸 크기 — Lv 1이면 꼭 한 레벨 오른다', () => {
    expect(TUTORIAL_LEVEL_XP).toBe(levelXpOf(1));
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
    const server = TUTORIAL_STEPS.slice(0, 2).reduce((s, step, i) => applyTutorialMark(s, { step }, T(i)), EMPTY_TUTORIAL);
    const device = applyTutorialMark(applyTutorialMark(EMPTY_TUTORIAL, { step: 'plan' }, T(7)), { step: 'record' }, T(8));
    const merged = mergeTutorial(server, device);
    expect(merged).toEqual(mergeTutorial(device, server));
    expect(merged.steps.record).toBe(T(0));
    expect(merged.steps.plan).toBe(T(7));
    expect(merged.completedAt).toBe(T(7)); // 마지막이 채워진 때
  });

  it('저장된 값을 읽을 때 모르는 단계·이상한 시각은 버리고, 다 안 찬 completedAt은 지운다', () => {
    expect(parseTutorial({})).toEqual(EMPTY_TUTORIAL);
    expect(parseTutorial(null)).toEqual(EMPTY_TUTORIAL);
    expect(
      parseTutorial({ steps: { record: T(1), dance: T(2), plan: 3 }, completedAt: T(4), unlockSeenAt: T(5) }),
    ).toEqual({ steps: { record: T(1) }, completedAt: null, unlockSeenAt: null });
  });

  it('여섯 단계였던 때 하던 진행은 옛 세 단계를 버리고 읽는다 — 앞 셋을 다 했으면 그때 끝낸 것', () => {
    const old = { steps: { record: T(1), result: T(2), plaza: T(3), plan: T(4) }, completedAt: null, unlockSeenAt: null };
    expect(parseTutorial(old)).toEqual({ steps: { record: T(1), result: T(2), plan: T(4) }, completedAt: T(4), unlockSeenAt: null });
    const half = { steps: { record: T(1), journal: T(2), shelf: T(3) }, completedAt: null, unlockSeenAt: null };
    expect(parseTutorial(half)).toEqual({ steps: { record: T(1) }, completedAt: null, unlockSeenAt: null });
  });

  it('안내는 한 줄 → 줍기 → 계획, 차례인 하나만 열린다. 차례 전에 해 둔 단계는 건너뛴다', () => {
    const open = (s: TutorialState) => TUTORIAL_STEPS.filter((step) => isTutorialStepOpen(s, step));
    expect(open(EMPTY_TUTORIAL)).toEqual(['record']);
    const recorded = applyTutorialMark(EMPTY_TUTORIAL, { step: 'record' }, T(1));
    expect(open(recorded)).toEqual(['result']);
    const picked = applyTutorialMark(recorded, { step: 'result' }, T(2));
    expect(open(picked)).toEqual(['plan']);
    expect(open(applyTutorialMark(picked, { step: 'plan' }, T(3)))).toEqual([]);
    // 계획 탭에서 계획을 먼저 넣어 두었으면 한 줄 → 줍기만 남는다
    const planned = applyTutorialMark(EMPTY_TUTORIAL, { step: 'plan' }, T(1));
    expect(tutorialNextStep(planned)).toBe('record');
    expect(tutorialNextStep(applyTutorialMark(applyTutorialMark(planned, { step: 'record' }, T(2)), { step: 'result' }, T(3)))).toBeNull();
  });

  it('API로 내보낼 때 다 끝냈으면 옛 세 단계도 싣는다 — 여섯 단계를 세는 옛 앱이 다시 띄우지 않게', () => {
    expect(tutorialForClients(EMPTY_TUTORIAL)).toBe(EMPTY_TUTORIAL);
    const done = allSteps();
    const sent = tutorialForClients(done) as { steps: Record<string, string> };
    expect(Object.keys(sent.steps).sort()).toEqual(['journal', 'plan', 'plaza', 'record', 'result', 'shelf']);
    expect(sent.steps.plaza).toBe(done.completedAt);
    // 지금 앱은 읽을 때 옛 단계를 버린다
    expect(parseTutorial(sent)).toEqual(done);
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

  it('셋째 단계에서 완료되고, 그때 무료 테마가 권리 표에 들어가고 첫 하루 경험치로 Lv 2가 된다. 여러 번 보내도 같다', async () => {
    const { db, app } = makeApp();
    await ensureCatalog(db);
    const { headers, userId } = await newAccount(app);
    const post = (body: unknown) => app.request('/me/tutorial', { method: 'POST', headers, body: JSON.stringify(body) });
    const levelOf = async () => {
      const { profile } = (await (await app.request('/me', { headers })).json()) as any;
      return { level: profile.level, xp: profile.xp };
    };

    for (const step of TUTORIAL_STEPS.slice(0, 2)) {
      const res = await post({ step });
      expect(res.status).toBe(200);
    }
    expect(db.select().from(themeEntitlements).all()).toEqual([]);
    expect(await levelOf()).toEqual({ level: 1, xp: 0 });

    const last = (await (await post({ step: 'plan' })).json()) as any;
    expect(last.tutorial.completedAt).toBe(last.tutorial.steps.plan);
    expect(await levelOf()).toEqual({ level: 2, xp: 0 });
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

    const again = (await (await post({ step: 'plan' })).json()) as any;
    expect(again.tutorial).toEqual(last.tutorial);
    expect(grants()).toHaveLength(2);
    expect(await levelOf()).toEqual({ level: 2, xp: 0 }); // 경험치는 다 찬 순간 한 번뿐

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

    expect(backfillTutorial(db, T(0))).toEqual({ completed: 1, fresh: 1, caughtUp: 0 });
    const tutorialOf = async ({ headers }: { headers: Record<string, string> }) =>
      ((await (await app.request('/me', { headers })).json()) as any).profile.tutorial as TutorialState;

    const done = parseTutorial(await tutorialOf(veteran));
    expect(Object.keys(done.steps)).toEqual([...TUTORIAL_STEPS]);
    expect(done.completedAt).toBe(T(0));
    expect(done.unlockSeenAt).toBeNull(); // 다음 실행 때 옷장 연출을 한 번 본다
    expect(
      db.select().from(themeEntitlements).where(eq(themeEntitlements.userId, veteran.userId)).all(),
    ).toHaveLength(2);
    expect(await tutorialOf(onlyExamples)).toEqual(EMPTY_TUTORIAL);
    expect(await tutorialOf(fresh)).toEqual(EMPTY_TUTORIAL);

    expect(backfillTutorial(db, T(1))).toEqual({ completed: 0, fresh: 0, caughtUp: 0 });
  });

  it('여섯 단계였던 때 앞 셋을 다 한 계정은 그때 끝낸 것으로 적고 무료 테마를 연다 — 경험치는 넣지 않는다', async () => {
    const { db, app } = makeApp();
    await ensureCatalog(db);
    const midway = await newAccount(app);
    const notYet = await newAccount(app);
    const oldState = (steps: Record<string, string>) => JSON.stringify({ steps, completedAt: null, unlockSeenAt: null });
    db.update(profiles)
      .set({ tutorialJson: oldState({ record: T(1), result: T(2), plan: T(3), plaza: T(4) }) })
      .where(eq(profiles.userId, midway.userId))
      .run();
    db.update(profiles)
      .set({ tutorialJson: oldState({ record: T(1), shelf: T(2) }) })
      .where(eq(profiles.userId, notYet.userId))
      .run();

    expect(backfillTutorial(db, T(9))).toEqual({ completed: 0, fresh: 0, caughtUp: 1 });
    const me = async ({ headers }: { headers: Record<string, string> }) =>
      ((await (await app.request('/me', { headers })).json()) as any).profile;
    const done = await me(midway);
    expect(done.tutorial.completedAt).toBe(T(3));
    expect(done.tutorial.unlockSeenAt).toBeNull(); // 다음 실행 때 옷장 연출
    expect(done.level).toBe(1);
    expect(db.select().from(themeEntitlements).where(eq(themeEntitlements.userId, midway.userId)).all()).toHaveLength(2);
    expect((await me(notYet)).tutorial.completedAt).toBeNull();

    expect(backfillTutorial(db, T(10))).toEqual({ completed: 0, fresh: 0, caughtUp: 0 });
  });
});

describe('앱이 못 보낸 표시는 계정별로 (공용)', () => {
  it('계정을 적기 전 모양(표시만 있는 배열)은 계정을 모르는 표시로 읽고, 모르는 표시는 버린다', () => {
    expect(parsePendingTutorialMarks([{ step: 'plan' }, { unlockSeen: true }, { step: 'dance' }])).toEqual([
      { account: null, mark: { step: 'plan' } },
      { account: null, mark: { unlockSeen: true } },
    ]);
    expect(
      parsePendingTutorialMarks([
        { account: 'a', mark: { step: 'result' } },
        { account: '', mark: { step: 'record' } },
        { account: 'a', mark: { step: 'dance' } },
        { account: 'a', mark: { step: 'shelf' } }, // 여섯 단계였던 때 쌓인 표시 — 이제는 단계가 아니라 버린다
      ]),
    ).toEqual([
      { account: 'a', mark: { step: 'result' } },
      { account: null, mark: { step: 'record' } },
    ]);
    expect(parsePendingTutorialMarks({ step: 'plan' })).toEqual([]);
  });

  it('같은 계정의 같은 표시는 한 번만 쌓고, 다른 계정이 한 같은 표시는 따로 쌓는다', () => {
    let queue = queueTutorialMark([], 'a', { step: 'plan' });
    queue = queueTutorialMark(queue, 'a', { step: 'plan' });
    queue = queueTutorialMark(queue, 'b', { step: 'plan' });
    expect(queue).toEqual([
      { account: 'a', mark: { step: 'plan' } },
      { account: 'b', mark: { step: 'plan' } },
    ]);
  });

  it('로그아웃하고 다른 계정으로 들어와도 앞 계정이 한 일은 보내지 않고, 앞 계정이 돌아오면 보낸다', () => {
    // a로 한 줄·줍기를 하고(서버에 닿지 못함), 로그아웃한 채 계획을 넣고(계정 없음), b로 들어와 옷장 연출을 봤다
    let queue = queueTutorialMark([], 'a', { step: 'record' });
    queue = queueTutorialMark(queue, 'a', { step: 'result' });
    queue = queueTutorialMark(queue, null, { step: 'plan' });
    queue = queueTutorialMark(queue, 'b', { unlockSeen: true });
    expect(pendingTutorialMarksFor(queue, 'b').map((p) => p.mark)).toEqual([{ step: 'plan' }, { unlockSeen: true }]);
    expect(pendingTutorialMarksFor(queue, 'a').map((p) => p.mark)).toEqual([
      { step: 'record' },
      { step: 'result' },
      { step: 'plan' },
    ]);
    // 계정이 아직 없을 때는 계정이 생기기 전에 한 것만 화면에 보인다
    expect(pendingTutorialMarksFor(queue, null).map((p) => p.mark)).toEqual([{ step: 'plan' }]);
  });
});

describe('튜토리얼 첫 기록 전리품', () => {
  const theme = getThemeText('normal');

  it('빈손이면 노말 작은 승리의 깃발 하나, 떨어진 게 있으면 그대로', () => {
    expect(FIRST_RECORD_LOOT_SLOT).toBe('done');
    expect(withFirstRecordLoot([], theme)).toEqual([themedLoot('done', 1, theme)]);
    expect(withFirstRecordLoot([], theme)[0].name).toBe('작은 승리의 깃발');
    const workout = [themedLoot('workout', 1, theme)];
    expect(withFirstRecordLoot(workout, theme)).toBe(workout);
  });

  it('첫 기록은 record를 아직 안 한 사람의 내 한 줄뿐 — 예시 기록·끝낸 사람·채우기 전 옛 계정은 아니다', () => {
    const fresh = JSON.stringify(EMPTY_TUTORIAL);
    const recorded = JSON.stringify(applyTutorialMark(EMPTY_TUTORIAL, { step: 'record' }, T(1)));
    expect(isFirstTutorialRecord(fresh, [])).toBe(true);
    expect(isFirstTutorialRecord(fresh, [STARTER_RECORD_TAG])).toBe(false);
    expect(isFirstTutorialRecord(recorded, [])).toBe(false);
    expect(isFirstTutorialRecord(JSON.stringify(allSteps()), [])).toBe(false);
    expect(isFirstTutorialRecord('{}', [])).toBe(false);
    expect(isFirstTutorialRecord(undefined, [])).toBe(false);
  });

  const UNMATCHED = '오늘은 그냥 그랬다';
  const generate = (app: ReturnType<typeof makeApp>['app'], headers: Record<string, string>, body: object) =>
    app.request('/adventures/generate', {
      method: 'POST',
      headers,
      body: JSON.stringify({ date: '2026-12-07', ...body }),
    });
  const lootIds = (adventure: { loot: { id: string }[] }) => adventure.loot.map((l) => l.id);

  it('활동이 안 맞는 첫 한 줄에도 하나 떨어지고, 저장하면 가방에 들어간다. 둘째 한 줄은 키워드 엔진 그대로', async () => {
    const { db, app } = makeApp();
    await ensureCatalog(db);
    const { headers } = await newAccount(app);

    const first = (await (await generate(app, headers, { rawText: UNMATCHED })).json()) as any;
    expect(lootIds(first.adventure)).toEqual(['done']);
    // 별가루도 늘 함께 — 발밑에 둘이 떨어져 줍는다
    expect(first.adventure.currencyGained).toBeGreaterThan(0);
    expect(first.inventoryDelta).toEqual([{ itemId: 'done', name: '작은 승리의 깃발', quantityAdded: 1 }]);
    const saved = await app.request(`/adventures/${first.adventure.id}/save`, { method: 'POST', headers });
    expect(saved.status).toBe(200);
    const bag = (await (await app.request('/inventory', { headers })).json()) as any;
    expect(bag.items.map((i: { id: string; quantity: number }) => [i.id, i.quantity])).toEqual([['done', 1]]);

    const second = (await (await generate(app, headers, { rawText: UNMATCHED })).json()) as any;
    expect(second.adventure.loot).toEqual([]);
  });

  it('먼저 응답하고 이야기를 뒤에 채우는 길(early)에서도, 이야기가 덮어써도 남는다', async () => {
    const { db, app } = makeApp();
    await ensureCatalog(db);
    const { headers } = await newAccount(app);

    const res = (await (await generate(app, headers, { rawText: UNMATCHED, early: true })).json()) as any;
    expect(lootIds(res.adventure)).toEqual(['done']);
    const waited = (await (
      await app.request(`/adventures/${res.adventure.id}/wait?pending=story,stats&timeoutMs=2000`, { headers })
    ).json()) as any;
    expect(waited.adventure.pending ?? []).toEqual([]);
    expect(lootIds(waited.adventure)).toEqual(['done']);
  });

  it('활동이 맞는 첫 한 줄은 그 전리품만 — 깃발을 더 얹지 않는다', async () => {
    const { db, app } = makeApp();
    await ensureCatalog(db);
    const { headers } = await newAccount(app);
    const res = (await (await generate(app, headers, { rawText: '퇴근하고 헬스장 갔어요' })).json()) as any;
    expect(lootIds(res.adventure)).toEqual(['workout']);
  });

  it('예시 기록으로 다시 만든 결과에는 보장하지 않는다', async () => {
    const { db, app } = makeApp();
    await ensureCatalog(db);
    const { headers, userId } = await newAccount(app);
    const starter = db.select().from(entries).where(eq(entries.userId, userId)).all()[0];
    // 예시 기록의 글을 활동이 안 맞는 한 줄로 바꿔 둔다 — 그래도 첫 기록 보장은 없다
    db.update(entries).set({ rawText: UNMATCHED }).where(eq(entries.id, starter.id)).run();
    const res = (await (await generate(app, headers, { entryId: starter.id })).json()) as any;
    expect(res.adventure.loot).toEqual([]);
  });
});
