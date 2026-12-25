import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';

import {
  AI_CONSENT,
  AI_CONSENT_LATER,
  applyPlanOps,
  movedPlan,
  parsePendingPlanOps,
  queuePlanOp,
  type AiConsentScope,
  type AiConsentState,
  type AiConsentView,
  type Plan,
  type PlanPatch,
} from '../../packages/shared/src/index.js';
import { createSend } from '../../src/api/http.js';
import {
  AI_CONSENT_UI,
  afterSelfieAgree,
  afterSettingsAgree,
  askThen,
  noticeBlocks,
  parseAnswers,
  saveFailure,
  selfieGate,
  settingsTap,
  WEB_GESTURE_MS,
  type ConsentChoice,
  type ConsentNote,
  type SaveResult,
} from '../../src/state/aiConsentFlow.js';
import { ANSWERS_KEY, createConsentKeeper, refusalUnsaved, type KnownConsent } from '../../src/state/aiConsentKeeper.js';
import { newRecordId, parsePendingRecordJobs, queueRecordJob } from '../../src/state/recordQueue.js';
import { createAiConsent } from '../src/ai/consent.js';
import { registerAiConsentRoutes } from '../src/ai/routes.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { aiConsents, users } from '../src/db/schema.js';

/**
 * 앱이 외부 AI로 보내기 전에 묻는 차례 (src/state/aiConsentFlow.ts)와 그 화면 (src/components/ai).
 * 막는 것은 서버다 (aiConsent.test.ts). 여기는 누른 것만 답이 되는지, 카메라보다 먼저 묻는지, 글이 한곳에서 오는지를 본다.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '../../src');
const read = (rel: string) => readFileSync(path.join(SRC, rel), 'utf8');

const state = (over: Partial<AiConsentState> = {}): AiConsentState => ({
  granted: false,
  ask: true,
  canTurnOn: true,
  answer: null,
  answerId: null,
  decidedAt: null,
  ...over,
});
const AGREED = { granted: true, ask: false, answer: 'agree' } as const;
const REFUSED = { ask: false, answer: 'refuse' } as const;
const view = (record: Partial<AiConsentState> = {}, selfie: Partial<AiConsentState> = {}): AiConsentView => ({
  record: state(record),
  selfie: state(selfie),
});

/** 시트에서 차례로 누를 것과 저장 결과를 정해 두고 돌린다 */
async function ask({
  of = view(),
  taps = [],
  saves = [],
  closeWhileSaving = false,
}: {
  of?: AiConsentView | null;
  taps?: ConsentChoice[];
  saves?: SaveResult[];
  closeWhileSaving?: boolean;
}) {
  const shown: (ConsentNote | null)[] = [];
  const saved: boolean[] = [];
  let leave = () => {};
  const left = new Promise<void>((resolve) => (leave = resolve));
  const answer = await askThen({
    view: of,
    scope: 'record',
    left,
    choose: async (note) => {
      shown.push(note);
      const tap = taps[shown.length - 1];
      if (!tap) throw new Error('더 물었다');
      return tap;
    },
    agree: async () => {
      saved.push(true);
      if (closeWhileSaving) {
        leave();
        return new Promise<never>(() => {}); // 서버가 끝내 답하지 않는다
      }
      return saves[saved.length - 1] ?? 'saved';
    },
    refuse: () => void saved.push(false),
  });
  return { answer, shown, saved };
}

describe('기록을 보내기 전에', () => {
  it('상태를 모르거나 물을 것이 없으면 시트 없이 보낸다', async () => {
    const quiet = { answer: 'go', shown: [], saved: [] };
    expect(await ask({ of: null })).toEqual(quiet);
    expect(await ask({ of: view(AGREED) })).toEqual(quiet);
    expect(await ask({ of: view({ ask: false, canTurnOn: false }) })).toEqual(quiet);
    expect(await ask({ of: view(AGREED, { ask: true }) })).toEqual(quiet); // 셀카를 아직 답하지 않은 것은 상관없다
  });

  it('거절한 사람에게는 다시 묻지 않는다', async () => {
    expect(await ask({ of: view(REFUSED) })).toEqual({ answer: 'go', shown: [], saved: [] });
  });

  it('동의는 저장한 뒤에 보내고, 거절은 저장을 시키고 바로 보낸다', async () => {
    expect(await ask({ taps: ['agree'] })).toEqual({ answer: 'agreed', shown: [null], saved: [true] });
    expect(await ask({ taps: ['refuse'] })).toEqual({ answer: 'go', shown: [null], saved: [false] });
  });

  it('동의는 저장이 끝나기 전에는 보내지 않는다', async () => {
    let finish!: (r: SaveResult) => void;
    let done: string | null = null;
    const asked = askThen({
      view: view(),
      scope: 'record',
      left: new Promise(() => {}),
      choose: async () => 'agree',
      agree: () => new Promise((resolve) => (finish = resolve)),
      refuse: () => {},
    }).then((a) => (done = a));
    await new Promise((r) => setTimeout(r, 5));
    expect(done).toBeNull();
    finish('saved');
    await asked;
    expect(done).toBe('agreed');
  });

  it('답하지 않고 닫으면 아무것도 저장하지 않고 보내지도 않는다', async () => {
    expect(await ask({ taps: ['close'] })).toEqual({ answer: 'cancel', shown: [null], saved: [] });
  });

  it('저장이 서버에 닿지 못했거나 켤 수 없는 계정이어도 기록은 보낸다', async () => {
    for (const result of ['failed', 'unavailable'] as const) {
      expect((await ask({ taps: ['agree'], saves: [result] })).answer).toBe('go'); // 동의했다고 하지 않는다
    }
  });

  it.each(['outdated', 'changed'] as const)('글이나 답이 바뀌었으면(%s) 알리고 다시 고르게 한다. 그때 닫아도 답이 아니다', async (why) => {
    expect(await ask({ taps: ['agree', 'agree'], saves: [why, 'saved'] })).toEqual({ answer: 'agreed', shown: [null, why], saved: [true, true] });
    expect(await ask({ taps: ['agree', 'close'], saves: [why] })).toEqual({ answer: 'cancel', shown: [null, why], saved: [true] });
  });

  it('저장을 기다리는 사이 시트를 닫으면 답을 기다리지 않고 그만둔다', async () => {
    expect((await ask({ taps: ['agree'], closeWhileSaving: true })).answer).toBe('cancel');
  });
});

describe('서버와 앱이 같은 말을 한다', () => {
  function connect({ canTurnOn = true } = {}) {
    const { db } = createDb(':memory:');
    runMigrations(db);
    db.insert(users).values({ id: 'u1', displayName: '모험가', createdAt: '2026-12-25', updatedAt: '2026-12-25' }).run();
    const consent = createAiConsent({ db, clock: Date.now, recipients: { record: ['openai'], selfie: [] }, ageAllowsOverseas: () => canTurnOn });
    const app = new Hono<{ Variables: { userId: string } }>();
    app.use('*', async (c, next) => {
      c.set('userId', 'u1');
      await next();
    });
    registerAiConsentRoutes(app, { consent, onGranted: () => {} });
    const send = createSend({ baseUrl: '', timeoutMs: 1000, fetch: async (url, init) => app.request(url, init) });
    const put = (body: unknown) =>
      send('/me/ai-consent', { method: 'PUT', body }).then(
        () => 'saved' as const,
        (error: unknown) => saveFailure(error),
      );
    return { put, rows: () => db.select().from(aiConsents).all() };
  }

  it('지금 글이면 저장되고, 옛 글이면 다시 묻고, 켤 수 없는 계정이면 그렇게 안다', async () => {
    const t = connect();
    const agree = { scope: 'record', granted: true, version: AI_CONSENT.record.version, after: null };
    expect(await t.put({ ...agree, version: 'record-2020-01-01' })).toBe('outdated');
    expect(await t.put({ ...agree, after: newRecordId() })).toBe('changed');
    expect(t.rows()).toHaveLength(0);
    expect(await t.put(agree)).toBe('saved');
    expect(await connect({ canTurnOn: false }).put(agree)).toBe('unavailable');
  });

  it('닿지 못한 것과 서버 문제는 저장하지 못한 것으로 본다', async () => {
    const send = createSend({ baseUrl: '', timeoutMs: 50, fetch: () => Promise.reject(new TypeError('Failed to fetch')) });
    expect(await send('/me/ai-consent', { method: 'PUT' }).then(() => 'saved', saveFailure)).toBe('failed');
    const broken = createSend({ baseUrl: '', timeoutMs: 50, fetch: async () => new Response('', { status: 502 }) });
    expect(await broken('/me/ai-consent', { method: 'PUT' }).then(() => 'saved', saveFailure)).toBe('failed');
  });
});

describe('셀카는 카메라를 열기 전에', () => {
  const open = { selfieOpen: true, selfieAsk: false };
  const askable = { selfieOpen: false, selfieAsk: true };
  const shut = { selfieOpen: false, selfieAsk: false };

  it('동의한 사람만 바로 카메라로 간다', () => {
    expect(selfieGate(open, state({ granted: true, ask: false }))).toBe('camera');
    expect(selfieGate(askable, state())).toBe('ask');
    expect(selfieGate(shut, state({ canTurnOn: false }))).toBe('closed');
    expect(selfieGate(null, state())).toBe('offline');
  });

  it('동의 상태를 받지 못했으면 서버가 열려 있다고 해도 카메라를 열지 않는다', () => {
    expect(selfieGate(open, null)).toBe('offline');
    expect(codeOf('components/avatar/SelfieFlow.tsx')).toContain('selfieGate(doors, known?.selfie ?? null)');
  });

  it('거절한 뒤 다시 찍기를 누르면 다시 묻는다', () => {
    expect(selfieGate(askable, state({ ask: false, decidedAt: '2026-12-25T00:00:00.000Z' }))).toBe('ask');
  });

  it('두 상태가 어긋나면 카메라를 열지 않고 묻는다', () => {
    expect(selfieGate(open, state({ ask: false }))).toBe('ask'); // 설정에서 막 껐다
    expect(selfieGate(askable, state({ granted: true, ask: false }))).toBe('ask');
    expect(selfieGate(open, state({ ask: false, canTurnOn: false }))).toBe('closed');
  });

  const agreed = { saved: 'saved', doors: open, waitedMs: 0 } as const;

  it('동의가 저장된 뒤에만 카메라가 열린다', () => {
    expect(afterSelfieAgree(agreed)).toEqual({ go: 'camera' });
    expect(afterSelfieAgree({ ...agreed, saved: 'failed', doors: null })).toEqual({ go: 'again', note: 'failed' });
    expect(afterSelfieAgree({ ...agreed, saved: 'outdated', doors: null })).toEqual({ go: 'again', note: 'outdated' });
    expect(afterSelfieAgree({ ...agreed, saved: 'changed', doors: null })).toEqual({ go: 'again', note: 'changed' });
    expect(afterSelfieAgree({ ...agreed, saved: 'unavailable', doors: null })).toEqual({ go: 'picker', why: 'closed' });
    expect(afterSelfieAgree({ ...agreed, doors: shut })).toEqual({ go: 'picker', why: 'closed' });
  });

  it('거절은 저장을 기다리지 않고 색 고르기로 간다', () => {
    expect(codeOf('components/avatar/SelfieFlow.tsx')).toMatch(
      /if \(!granted\) \{\s*void refuse\('selfie'\);\s*setPhase\(\{ name: 'picker', why: 'skip' \}\);\s*return;\s*\}/,
    );
  });

  it('웹에서 저장이 오래 걸렸으면 찍기 단추로 돌아간다 (손짓이 오래되면 브라우저가 카메라를 열지 않는다)', () => {
    expect(afterSelfieAgree({ ...agreed, waitedMs: WEB_GESTURE_MS })).toEqual({ go: 'camera' });
    expect(afterSelfieAgree({ ...agreed, waitedMs: WEB_GESTURE_MS + 1 })).toEqual({ go: 'shutter' });
  });

  it('SelfieFlow: takeSelfie는 shoot 안에서만, shoot는 camera일 때만 부른다', () => {
    const code = codeOf('components/avatar/SelfieFlow.tsx');
    expect(code.match(/takeSelfie\(/g)).toHaveLength(1);
    expect(code.match(/\bshoot\(\)/g)).toHaveLength(2);
    expect(code).toMatch(/if \(gate === 'camera'\) \{\s*if \(cameraStillOpens\(waited\(\)\)\) await shoot\(\);/);
    expect(code).toMatch(/if \(next\.go === 'camera'\) await shoot\(\);/);
    // 서버를 기다리는 사이 닫았으면 뒤늦게 카메라가 열리지 않는다 (누른 뒤 기다리는 두 자리)
    expect(code.match(/press\.current !== mine\) return;/g)).toHaveLength(2);
  });
});

/** 진짜 동의 서버 하나와, 기기와 그 사이의 망. 요청을 붙잡았다가 늦게 닿게 하거나 답만 잃게 할 수 있다 */
function openWorld() {
  const { db } = createDb(':memory:');
  runMigrations(db);
  const at = '2026-12-25T00:00:00.000Z';
  for (const id of ['me', 'other']) db.insert(users).values({ id, displayName: id, createdAt: at, updatedAt: at }).run();
  const consent = createAiConsent({ db, clock: Date.now, recipients: { record: ['openai'], selfie: ['openai'] }, ageAllowsOverseas: () => true });
  const app = new Hono<{ Variables: { userId: string } }>();
  app.use('*', async (c, next) => {
    c.set('userId', c.req.header('Authorization')!.replace('Bearer ', ''));
    await next();
  });
  registerAiConsentRoutes(app, { consent, onGranted: () => {} });
  const answersOf = (user: string) => db.select().from(aiConsents).where(eq(aiConsents.userId, user)).orderBy(asc(aiConsents.id)).all().map((r): [AiConsentScope, boolean] => [r.scope as AiConsentScope, r.granted]);
  /** 다른 기기가 지금 답을 보고 누른다 */
  const elsewhere = (scope: AiConsentScope, granted: boolean, user = 'me') =>
    expect(consent.decide(user, { scope, granted, version: AI_CONSENT[scope].version, after: consent.viewOf(user)[scope].answerId }).ok).toBe(true);
  /** 이 동의를 실은 글이 지금 외부로 나가는지 */
  const goesOut = (written: string | null, user = 'me') => consent.covers(user, written);

  const net = {
    up: true,
    gets: 0,
    /** 다음 PUT 하나의 운명. late: 앱에는 시간 초과로 보이고 요청은 떠돈다, replyLost: 저장됐는데 답만 잃는다, broken: 서버 문제 */
    nextPut: null as 'late' | 'replyLost' | 'broken' | null,
    /** 떠도는 요청들. 부르면 이제 서버에 닿는다 */
    late: [] as (() => Promise<number>)[],
    /** 다음 PUT이 닿기 전에 기다린다 */
    hold: null as Promise<void> | null,
  };
  const timeout = () => new DOMException('시간 초과', 'TimeoutError');
  const reach = async (url: string, init: RequestInit): Promise<Response> => {
    if (!net.up) throw new TypeError('Failed to fetch');
    const deliver = async () => app.request(url, init);
    if (init.method !== 'PUT') {
      net.gets += 1;
      return deliver();
    }
    const [fate, hold] = [net.nextPut, net.hold];
    net.nextPut = null;
    net.hold = null;
    await hold;
    if (!net.up) throw new TypeError('Failed to fetch');
    if (fate === 'broken') return new Response('', { status: 502 });
    if (fate === 'late') net.late.push(async () => (await deliver()).status);
    if (fate === 'replyLost') await deliver();
    if (fate) throw timeout();
    return deliver();
  };
  const send = createSend({ baseUrl: '', timeoutMs: 5000, fetch: (url, init) => reach(url, init as RequestInit) });

  /** 기기 하나. 앱을 다시 켜면(open) 저장소만 남는다 */
  function phone(token = 'me') {
    const disk = new Map<string, string>();
    const here = { token, shown: null as KnownConsent | null, later: [] as (() => void)[] };
    const open = () =>
      createConsentKeeper({
        api: {
          get: () => send('/me/ai-consent', { token: here.token }) as Promise<{ consent: AiConsentView }>,
          // aiConsentApi.decide와 같은 본문 (aiReportApp.test.ts가 진짜를 본다)
          decide: (answer) =>
            send('/me/ai-consent', { method: 'PUT', token: here.token, body: { ...answer, version: AI_CONSENT[answer.scope].version } }) as Promise<{ consent: AiConsentView }>,
        },
        storage: { getItem: async (key) => disk.get(key) ?? null, setItem: async (key, value) => void disk.set(key, value) },
        storedAccount: async () => here.token,
        onKnown: (known) => (here.shown = known),
        later: (run) => here.later.push(run),
      });
    /** 켜서 서버에 붙는다 */
    const online = async () => {
      const keeper = open();
      await keeper.setAccount(here.token, false);
      return keeper;
    };
    const kept = () => parseAnswers(disk.get(ANSWERS_KEY) ?? null).map(({ account, scope, granted, saved }) => ({ account, scope, granted, saved }));
    return { disk, here, open, online, kept };
  }
  return { db, consent, net, answersOf, elsewhere, goesOut, phone };
}
const settle = () => new Promise((r) => setTimeout(r, 5));
type Keeper = ReturnType<typeof createConsentKeeper>;

/** 지금 한 줄을 보내면 그 글에 실리는 것 (state/AiConsent.tsx askBefore와 같은 차례). 'asks'면 시트가 떠서 닫았다 */
async function sending(keeper: Keeper, tap: ConsentChoice = 'close') {
  const { account, view: now } = await keeper.beforeSending();
  let asked = false;
  const answer = await askThen({
    view: now,
    scope: 'record',
    choose: async () => {
      asked = true;
      return tap;
    },
    agree: () => keeper.agree('record'),
    refuse: () => void keeper.refuse('record', account),
    left: new Promise(() => {}),
  });
  if (answer === 'cancel') return asked ? 'asks' : 'cancel';
  return { consent: keeper.consentOf(account), asked, agreedHere: answer === 'agreed' };
}
/** 묻지 않고, 동의 없이 쓴 글로 보낸다 */
const HOME = { consent: null, asked: false, agreedHere: false };

describe('늦게 닿은 동의는 거절을 덮지 않는다 (aiConsentKeeper와 진짜 서버)', () => {
  it.each(['record', 'selfie'] as const)('%s: 시간 초과로 끊긴 동의 뒤에 거절하면, 동의가 언제 닿아도 거절이다', async (scope) => {
    for (const when of ['거절이 저장된 뒤', '거절도 끊긴 뒤 다시 저장하기 전']) {
      const w = openWorld();
      const p = w.phone();
      const keeper = await p.online();
      w.net.nextPut = 'late';
      expect(await keeper.agree(scope)).toBe('failed');
      if (when === '거절이 저장된 뒤') {
        expect(await keeper.refuse(scope)).toBe('saved');
        expect(await w.net.late[0]!()).toBe(409);
      } else {
        w.net.nextPut = 'late';
        expect(await keeper.refuse(scope)).toBe('failed');
        // 서버는 거절을 아직 모른다 — 늦은 동의를 받지만, 이 기기는 거절로 보고 곧 저장한다
        expect(await w.net.late[0]!()).toBe(200);
        expect(p.here.shown).toMatchObject({ unsaved: [scope], view: { [scope]: { granted: false, answer: 'refuse' } } });
        expect(keeper.consentOf('me')).toBeNull();
        p.here.later.splice(0).forEach((run) => run());
        await settle();
        expect(await w.net.late[1]!()).toBe(200); // 끊겼던 거절도 이제 닿는다. 같은 답이라 늘지 않는다
      }
      expect(w.answersOf('me').at(-1), when).toEqual([scope, false]);
      expect(w.answersOf('me').filter(([, granted]) => !granted), when).toHaveLength(1);
      expect((await keeper.refresh())?.[scope]).toMatchObject({ granted: false, answer: 'refuse' });
      expect(p.here.shown?.unsaved).toEqual([]);
    }
  });

  it('앱을 껐다 켠 뒤에 닿아도 같다. 끊긴 거절은 다시 켰을 때 저장한다', async () => {
    const w = openWorld();
    const p = w.phone();
    const keeper = await p.online();
    w.net.nextPut = 'late';
    await keeper.agree('record');
    w.net.up = false;
    expect(await keeper.refuse('record')).toBe('failed');
    expect(p.kept()).toEqual([{ account: 'me', scope: 'record', granted: false, saved: false }]);

    w.net.up = true;
    const reopened = await p.online();
    await settle();
    expect(w.answersOf('me')).toEqual([['record', false]]);
    expect(p.kept()).toEqual([{ account: 'me', scope: 'record', granted: false, saved: true }]);
    expect(await w.net.late[0]!()).toBe(409);
    expect(await sending(reopened)).toEqual(HOME);
    expect(w.answersOf('me')).toEqual([['record', false]]);
  });

  it('다른 기기에서 거절한 것을 모르고 누르면 그렇다고 알리고 다시 고르게 한다. 다시 누른 동의는 받는다', async () => {
    const w = openWorld();
    const keeper = await w.phone().online();
    w.elsewhere('record', false);
    expect(await keeper.agree('record')).toBe('changed');
    expect(w.answersOf('me')).toEqual([['record', false]]);
    expect(await keeper.agree('record')).toBe('saved');
    expect(w.answersOf('me')).toEqual([['record', false], ['record', true]]);
    expect(w.goesOut(keeper.consentOf('me'))).toBe(true);
  });

  it('누르고 나서 닿기 전에 다른 기기의 거절을 알게 돼도, 그 거절을 보고 누른 것이 되지 않는다', async () => {
    const w = openWorld();
    const keeper = await w.phone().online();
    let release!: () => void;
    w.net.hold = new Promise((r) => (release = r));
    const first = keeper.refuse('selfie'); // 앞에 붙잡힌 것이 있어 기다린다
    const agreed = keeper.agree('record');
    w.elsewhere('record', false);
    await keeper.refresh();
    release();
    await first;
    expect(await agreed).toBe('changed');
    expect(w.consent.viewOf('me').record.answer).toBe('refuse');
  });

  it('저장됐는데 답만 잃은 동의는, 다시 누르거나 다시 받으면 그 동의 그대로다', async () => {
    const w = openWorld();
    const keeper = await w.phone().online();
    w.net.nextPut = 'replyLost';
    expect(await keeper.agree('record')).toBe('failed');
    expect(await keeper.agree('record')).toBe('saved');
    expect(w.answersOf('me')).toEqual([['record', true]]);
    expect(w.goesOut(keeper.consentOf('me'))).toBe(true);
  });

  it('거절한 뒤 다시 동의하면 동의가 마지막이다. 끊겼던 거절이 그 뒤에 닿아도 꺼지지 않는다', async () => {
    const w = openWorld();
    const p = w.phone();
    const keeper = await p.online();
    w.net.nextPut = 'late';
    await keeper.refuse('record');
    expect(await keeper.agree('record')).toBe('saved'); // 거절을 먼저 저장하고 동의한다
    expect(w.answersOf('me')).toEqual([['record', false], ['record', true]]);
    expect(await w.net.late[0]!()).toBe(200);
    expect(w.answersOf('me')).toEqual([['record', false], ['record', true]]);
    expect(w.goesOut(keeper.consentOf('me'))).toBe(true);
    expect(p.kept()).toEqual([{ account: 'me', scope: 'record', granted: true, saved: true }]);
  });

  it('앞의 거절을 저장하지 못하면 동의도 보내지 않는다', async () => {
    const w = openWorld();
    const keeper = await w.phone().online();
    w.net.nextPut = 'broken';
    await keeper.refuse('record');
    w.net.nextPut = 'broken';
    expect(await keeper.agree('record')).toBe('failed');
    expect(w.answersOf('me')).toEqual([]);
  });

  it('동의를 저장하는 사이 거절하면 거절이 마지막 답이다. 아직 떠나지 않은 동의는 보내지도 않는다', async () => {
    for (const started of [true, false]) {
      const w = openWorld();
      const keeper = await w.phone().online();
      let release!: () => void;
      w.net.hold = new Promise((r) => (release = r));
      const before = started ? null : keeper.refuse('selfie');
      const agreed = keeper.agree('record');
      await settle();
      const refused = keeper.refuse('record');
      expect(keeper.consentOf('me')).toBeNull(); // 저장이 끝나기 전에도 거절이다
      release();
      await before;
      expect(await Promise.all([agreed, refused])).toEqual([started ? 'saved' : 'failed', 'saved']);
      const record = w.answersOf('me').filter(([scope]) => scope === 'record').map(([, granted]) => granted);
      expect(record).toEqual(started ? [true, false] : [false]);
      expect(await sending(keeper)).toEqual(HOME);
    }
  });

  it('두 기기가 엇갈려 답해도 마지막에 누른 거절이 이긴다', async () => {
    const w = openWorld();
    const [a, b] = [await w.phone().online(), await w.phone().online()];
    w.net.nextPut = 'late';
    await a.agree('record');
    expect(await b.agree('record')).toBe('saved');
    expect(await b.refuse('record')).toBe('saved');
    expect(await w.net.late[0]!()).toBe(409);
    expect((await a.refresh())?.record.answer).toBe('refuse');
    expect(w.goesOut(a.consentOf('me'))).toBe(false);
  });
});

describe('거절과 끄기는 누른 순간부터, 오프라인에서도 지켜진다', () => {
  it('동의하던 사람이 끄다가 끊겨도 이 기기에서는 꺼짐이고, 될 때까지 다시 저장한다', async () => {
    const w = openWorld();
    const p = w.phone();
    const keeper = await p.online();
    await keeper.agree('record');
    w.net.nextPut = 'broken';
    expect(await keeper.refuse('record')).toBe('failed');
    expect(p.here.shown).toMatchObject({ unsaved: ['record'], view: { record: { granted: false, ask: false, answer: 'refuse' } } });
    expect(await refusalUnsaved({ getItem: async (key) => p.disk.get(key) ?? null }, 'me')).toBe(true);

    w.net.nextPut = 'broken';
    p.here.later.splice(0).forEach((run) => run());
    await settle();
    expect(w.answersOf('me')).toEqual([['record', true]]);
    expect(p.here.later).toHaveLength(1); // 또 안 됐으면 또 해 본다
    p.here.later.splice(0).forEach((run) => run());
    await settle();
    expect(w.answersOf('me')).toEqual([['record', true], ['record', false]]);
    expect(p.here.shown?.unsaved).toEqual([]);
    expect(p.here.later).toEqual([]);
  });

  it('끊겨 있는 동안에는 되풀이하지 않고, 다시 붙으면 저장한다', async () => {
    const w = openWorld();
    const p = w.phone();
    const keeper = await p.online();
    w.net.up = false;
    await keeper.refuse('record');
    await keeper.setAccount(null, false);
    p.here.later.splice(0).forEach((run) => run());
    await settle();
    expect(p.here.later).toEqual([]);
    w.net.up = true;
    await keeper.setAccount('me', false);
    await settle();
    expect(w.answersOf('me')).toEqual([['record', false]]);
  });

  it('끊긴 채 설정에서 끌 수 있다. 그 전에 쌓은 글은 다시 붙어도 나가지 않는다', async () => {
    const w = openWorld();
    const p = w.phone();
    expect(await (await p.online()).agree('record')).toBe('saved');

    const offline = p.open(); // 끊긴 채 앱을 새로 켰다
    await offline.setAccount(null, false);
    const written = offline.consentOf('me');
    expect(w.goesOut(written)).toBe(true);
    const before = await offline.onDevice();
    expect([settingsTap(before!.view.record), settingsTap(before!.view.selfie)]).toEqual(['turnOff', 'none']); // 켤 수는 없다
    expect(before!.unsaved).toEqual([]);

    expect(await offline.refuse('record')).toBe('failed');
    const after = await offline.onDevice();
    expect(after!.view.record).toMatchObject({ answer: 'refuse', granted: false });
    expect(settingsTap(after!.view.record)).toBe('none');
    expect(after!.unsaved).toEqual(['record']);
    expect(offline.consentOf('me')).toBeNull();
    expect(await refusalUnsaved({ getItem: async (key) => p.disk.get(key) ?? null }, 'me')).toBe(true); // 대기열이 이것을 본다

    await offline.setAccount('me', false);
    await settle();
    expect(w.answersOf('me')).toEqual([['record', true], ['record', false]]);
    expect(w.goesOut(written)).toBe(false);
  });

  it('끊긴 채 설정을 열어도 이 기기에 적힌 답이 없으면 스위치를 보이지 않는다', async () => {
    const w = openWorld();
    const p = w.phone('other');
    expect(await (await p.online()).agree('record')).toBe('saved');
    p.here.token = 'me'; // 다른 계정으로 바꾼 기기
    const offline = p.open();
    await offline.setAccount(null, false);
    expect(await offline.onDevice()).toBeNull();
  });

  it('묻는 사이 끊겨 계정이 비었어도 거절은 기기에 적힌 계정의 것으로 남는다', async () => {
    const w = openWorld();
    const p = w.phone();
    const keeper = await p.online();
    w.net.up = false;
    await keeper.setAccount(null, false);
    expect(await keeper.refuse('selfie')).toBe('failed');
    await settle();
    expect(p.kept()).toEqual([{ account: 'me', scope: 'selfie', granted: false, saved: false }]);
  });

  it('저장하지 못한 거절은 다른 기기에서 켠 동의도 이긴다', async () => {
    const w = openWorld();
    const keeper = await w.phone().online();
    w.net.up = false;
    await keeper.refuse('record');
    w.elsewhere('record', true);
    w.net.up = true;
    expect(await sending(keeper)).toEqual(HOME);
    await settle();
    expect(w.answersOf('me')).toEqual([['record', true], ['record', false]]);
  });

  it('저장된 줄 모르던 거절은 저장된 것이다 — 그 뒤에 다른 기기에서 켠 것을 다시 끄지 않는다', async () => {
    const w = openWorld();
    const p = w.phone();
    const keeper = await p.online();
    w.net.nextPut = 'replyLost';
    expect(await keeper.refuse('record')).toBe('failed');
    w.elsewhere('record', true);
    await keeper.refresh();
    await settle();
    expect(w.answersOf('me')).toEqual([['record', false], ['record', true]]);
    const sent = await sending(keeper);
    expect(sent).toMatchObject({ asked: false });
    expect(w.goesOut((sent as { consent: string }).consent)).toBe(true);
  });

  it('다른 계정의 답은 내 것이 아니고, 내가 답해도 지워지지 않는다', async () => {
    const w = openWorld();
    const p = w.phone();
    const theirs = { account: 'other', scope: 'record', granted: false, saved: false } as const;
    p.disk.set(ANSWERS_KEY, JSON.stringify([{ ...theirs, id: newRecordId() }]));
    const keeper = await p.online();
    await settle();
    expect(w.answersOf('other')).toEqual([]);
    expect(await keeper.agree('record')).toBe('saved');
    await settle();
    expect(p.kept()).toEqual([theirs, { account: 'me', scope: 'record', granted: true, saved: true }]);
    p.here.token = 'other';
    const next = await p.online();
    expect(await sending(next)).toEqual(HOME);
    await settle();
    expect(w.answersOf('other')).toEqual([['record', false]]);
  });

  it('기록과 셀카는 따로다', async () => {
    const w = openWorld();
    const keeper = await w.phone().online();
    await keeper.agree('record');
    w.net.up = false;
    await keeper.refuse('selfie');
    expect(w.goesOut(keeper.consentOf('me'))).toBe(true);
    await keeper.refuse('record');
    w.net.up = true;
    expect(await keeper.agree('selfie')).toBe('saved');
    expect(await sending(keeper)).toEqual(HOME);
  });

  it('계정이 바뀌면 앞 계정에서 누른 답을 새 계정에 저장하지 않는다', async () => {
    const w = openWorld();
    const p = w.phone();
    const keeper = await p.online();
    const tapped = keeper.agree('record');
    void keeper.setAccount('other', false);
    expect(await tapped).toBe('failed');
    expect([...w.answersOf('me'), ...w.answersOf('other')]).toEqual([]);
  });

  it('상태를 받지 못하는 사이에도 앞서 받은 것을 보이고, "다시 불러오기"는 서버에 다시 닿아 본 뒤 받는다', async () => {
    const w = openWorld();
    const p = w.phone();
    const keeper = p.open();
    await keeper.setAccount(null, false);
    expect(await keeper.reload(async () => false)).toBeNull();
    expect(w.net.gets).toBe(0);
    const got = await keeper.reload(async () => {
      setTimeout(() => void keeper.setAccount('me', false), 5);
      return true;
    });
    expect(got?.record.ask).toBe(true);
    expect(codeOf('components/ai/AiSettingsSheet.tsx')).toContain('setUnloaded((await reload()) === null);');
    expect(codeOf('state/AiConsent.tsx')).toContain('keeper.reload(reconnect)');
  });

  it('저장이 오래 걸려도 그사이 받은 상태를 보인다 — 설정이 도는 표시에 머물지 않게', async () => {
    const w = openWorld();
    w.elsewhere('selfie', true);
    const me = w.phone();
    me.disk.set(ANSWERS_KEY, JSON.stringify([{ account: 'me', scope: 'record', id: 'r1', granted: false, saved: false }]));
    let saved = () => {};
    w.net.hold = new Promise<void>((go) => (saved = go));
    const opening = me.online();
    await settle();
    expect(me.here.shown?.view).toMatchObject({ record: { answer: 'refuse' }, selfie: { granted: true } });
    saved();
    await opening;
  });

  it('거절과 끄기는 모두 기억하는 길로 간다', () => {
    const settings = codeOf('components/ai/AiSettingsSheet.tsx');
    expect(settings.match(/\brefuse\([^)]*\)/g)).toEqual(['refuse(scope)']);
    expect(settings).toMatch(/const turnOff = async \(scope: AiConsentScope\) => \{\s*setBusy\(true\);\s*await refuse\(scope\);\s*if \(!view\) setDevice\(await onDevice\(\)\);/);
    expect(settings.match(/turnOff\(scope\)/g)).toHaveLength(2);
    expect(codeOf('state/AiConsent.tsx')).toContain('refuse: () => void keeper.refuse(scope, asker)');
  });

  it('계정은 토큰의 것을 쓴다 — 서버에서 받기 전의 견본 프로필을 계정으로 보지 않는다', () => {
    const code = codeOf('state/AiConsent.tsx');
    expect(code).toContain("const account = mode === 'online' ? owner : null;");
    expect(code).toContain("const connecting = mode === 'connecting' || (mode === 'online' && owner === null);");
    expect(code).not.toContain('profile');
  });
});

describe('쓰는 글에는 그때의 동의가 실린다', () => {
  it('답한 적 없는 사람에게는 묻고, 동의하면 그 동의가, 거절하면 아무것도 실리지 않는다', async () => {
    const w = openWorld();
    const keeper = await w.phone().online();
    expect(await sending(keeper)).toBe('asks');
    expect(await sending(keeper, 'refuse')).toEqual({ consent: null, asked: true, agreedHere: false });
    await settle();
    expect(await sending(keeper, 'agree')).toEqual(HOME); // 거절한 사람에게 다시 묻지 않는다
    expect(await keeper.agree('record')).toBe('saved');
    const sent = await sending(keeper);
    expect(w.goesOut((sent as { consent: string }).consent)).toBe(true);

    const fresh = openWorld();
    const first = await sending(await fresh.phone().online(), 'agree');
    expect(first).toMatchObject({ asked: true, agreedHere: true });
    expect(fresh.goesOut((first as { consent: string }).consent)).toBe(true);
  });

  it('동의를 저장하지 못했으면 실리지 않는다 — 그 동의가 늦게 닿아도 이 글은 나가지 않는다', async () => {
    const w = openWorld();
    const keeper = await w.phone().online();
    w.net.nextPut = 'late';
    const sent = await sending(keeper, 'agree');
    expect(sent).toEqual({ consent: null, asked: true, agreedHere: false });
    expect(await w.net.late[0]!()).toBe(200);
    expect(w.goesOut(null)).toBe(false);
    // 다시 받아 켜진 것을 안 다음 글부터다
    await keeper.refresh();
    expect(w.goesOut(((await sending(keeper)) as { consent: string }).consent)).toBe(true);
  });

  it('오프라인에서 쓴 글: 답한 적 없으면 비어 있고, 동의해 두었으면 앱을 껐다 켜도 그 동의가 실린다', async () => {
    const w = openWorld();
    const p = w.phone();
    const unanswered = p.open();
    await unanswered.setAccount(null, false);
    expect(await sending(unanswered)).toEqual(HOME); // 닿지 못할 때는 묻지도 않는다

    const keeper = await p.online();
    await keeper.agree('record');
    await settle();
    w.net.up = false;
    const offline = p.open();
    await offline.setAccount(null, false);
    const written = ((await sending(offline)) as { consent: string }).consent;
    expect(w.goesOut(written)).toBe(true);

    // 닿기 전에 다른 기기에서 거뒀다. 다시 켜도 이 글은 나가지 않는다
    w.elsewhere('record', false);
    expect(w.goesOut(written)).toBe(false);
    w.elsewhere('record', true);
    expect(w.goesOut(written)).toBe(false);
  });

  it('거절해 둔 사람은 오프라인으로 새로 켜도 거절이다', async () => {
    const w = openWorld();
    const p = w.phone();
    await (await p.online()).refuse('record');
    await settle();
    w.net.up = false;
    const offline = p.open();
    await offline.setAccount(null, false);
    expect(await sending(offline)).toEqual(HOME);
  });

  const recordJob = {
    entryId: 'e1',
    rawText: '스쿼시 치고 왔다',
    moodTags: [],
    date: '2026-12-25',
    createdAt: '2026-12-25T00:00:00.000Z',
    action: 'save',
    adventure: { id: 'adv-e1', date: '2026-12-25' },
  };
  const again = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

  it('앱을 껐다 켜도 기기에 쌓인 기록과 계획에 남아 있다. 글자가 아닌 값은 동의가 아니다', () => {
    const jobs = ['c1', undefined, true].map((consent) => ({ account: 'a', job: { ...recordJob, consent } }));
    expect(parsePendingRecordJobs(JSON.stringify(jobs)).map((p) => p.job.consent)).toEqual(['c1', undefined, undefined]);
    const checks = ['c1', undefined, true].map((consent) => ({ account: 'a', op: { kind: 'check', id: 'p1', result: 'kept', consent, agreedHere: consent } }));
    expect(parsePendingPlanOps(again(checks)).map((p) => p.op)).toEqual([
      { kind: 'check', id: 'p1', result: 'kept', consent: 'c1' },
      { kind: 'check', id: 'p1', result: 'kept' },
      { kind: 'check', id: 'p1', result: 'kept', agreedHere: true },
    ]);
    const plan = { id: 'p1', date: '2026-12-25', startMin: 600, endMin: 660, part: null, act: 'other', title: '스쿼시' };
    const creates = ['c1', null, 3].map((consent) => ({ account: 'a', op: { kind: 'create', plan: { ...plan, consent } } }));
    expect(applyPlanOps([], [parsePendingPlanOps(again(creates))[0]!.op], '')[0]!.consent).toBe('c1');
    expect(parsePendingPlanOps(again(creates)).map((p) => (p.op.kind === 'create' ? p.op.plan.consent : 'x'))).toEqual(['c1', undefined, undefined]);
  });

  it('공유로 올려도 쓸 때의 동의 그대로다', () => {
    const [saved] = parsePendingRecordJobs(JSON.stringify([{ account: 'a', job: { ...recordJob, consent: 'c1' } }]));
    expect(queueRecordJob([saved!], 'a', { ...saved!.job, action: 'share' })[0]!.job).toMatchObject({ action: 'share', consent: 'c1' });
  });

  it('쌓인 계획: 이름을 고치면 그때의 동의고, 시각만 고치거나 같은 이름이면 처음 것 그대로다', () => {
    const draft = { id: 'p1', date: '2026-12-25', startMin: 600, endMin: 660, part: null, act: 'other', title: '스쿼시' } as const;
    const after = (consent: string | null, ...patches: PlanPatch[]) => {
      const made = queuePlanOp([], 'me', { kind: 'create', plan: { ...draft, consent } });
      const queue = patches.reduce((q, patch) => queuePlanOp(q, 'me', { kind: 'update', id: 'p1', patch }), made);
      expect(queue).toHaveLength(1);
      return applyPlanOps([], queue.map((p) => p.op), '')[0]!.consent;
    };
    expect(after(null, { startMin: 700, endMin: 760 })).toBeNull();
    expect(after(null, { title: '스쿼시', consent: 'now' })).toBeNull();
    expect(after(null, { title: '걷기', consent: 'now' })).toBe('now');
    expect(after('then', { title: '걷기', consent: null })).toBeNull();

    // 서버에 이미 있는 계획을 거듭 고친 것도 합치면서 뒤의 이름을 따른다
    const updates = (...patches: PlanPatch[]) =>
      patches.reduce<ReturnType<typeof queuePlanOp>>((q, patch) => queuePlanOp(q, 'me', { kind: 'update', id: 'p1', patch }), []).map((p) => (p.op.kind === 'update' ? p.op.patch : null));
    expect(updates({ title: '걷기', consent: 'then' }, { title: '수영', consent: null })).toEqual([{ title: '수영', consent: null }]);
    expect(updates({ title: '걷기', consent: null }, { title: '걷기', consent: 'now' })).toEqual([{ title: '걷기', consent: null }]);
    expect(updates({ title: '걷기', consent: 'then' }, { startMin: 1, endMin: 60 })).toEqual([{ title: '걷기', consent: 'then', startMin: 1, endMin: 60 }]);
  });

  it('내일로 옮긴 계획은 이름을 쓸 때의 동의를 그대로 잇는다', () => {
    const plan = (over: Partial<Plan>): Plan => ({
      id: 'p1', date: '2026-12-25', startMin: 1140, endMin: 1200, part: null, act: 'other', title: '스쿼시', status: 'skipped',
      entryId: null, questId: null, checkedAt: null, createdAt: '2026-12-25T00:00:00.000Z', updatedAt: '2026-12-25T00:00:00.000Z', ...over,
    });
    // Plans.add는 지금 동의를 먼저 깔고 넣을 것을 얹는다 — 옮긴 계획의 것이 이긴다
    for (const consent of ['then', null, undefined]) expect({ consent: 'now', ...movedPlan(plan({ consent }), '2026-12-26') }.consent).toBe(consent);
    expect(codeOf('state/Plans.tsx')).toContain('const plan: NewPlan = { consent: consentOf(accountRef.current), ...input, id: newPlanId() };');
    expect(codeOf('components/plan/model.ts')).toContain('target: movedPlan(skipped, base.tomorrow),');
  });

  it('저장하지 못한 거절이 있으면 그 전에 쌓인 글도 동의 없이 간다 — 거절보다 먼저 닿으면 앞선 동의로 나가므로', async () => {
    const holding = (kept: object[]) => ({ getItem: async () => JSON.stringify(kept) });
    const mine = { account: 'me', scope: 'record', id: 'r1', granted: false, saved: false };
    expect(await refusalUnsaved(holding([mine]), 'me')).toBe(true);
    expect(await refusalUnsaved(holding([{ ...mine, saved: true }]), 'me')).toBe(false); // 서버가 안다
    expect(await refusalUnsaved(holding([{ ...mine, scope: 'selfie' }]), 'me')).toBe(false);
    expect(await refusalUnsaved(holding([mine]), 'other')).toBe(false);
    expect(await refusalUnsaved({ getItem: async () => Promise.reject(new Error('못 읽음')) }, 'me')).toBe(false);
    expect(codeOf('state/AppState.tsx')).toContain('consent: (await refusalUnsaved(AsyncStorage, owner)) ? null : (job.consent ?? null),');
    expect(codeOf('state/Plans.tsx')).toContain('const consent = (await refusalUnsaved(AsyncStorage, owner)) ? null : (op.consent ?? null);');
  });

  it('바로 보낼 때도, 쌓았다가 보낼 때도 서버에 싣는다', () => {
    const app = codeOf('state/AppState.tsx');
    expect(app.match(/api\.generateAdventure\(/g)).toHaveLength(2);
    expect(app).toMatch(/api\.generateAdventure\(\{[^}]*\bconsent,\s*\}\)/);
    expect(app).toContain('const consent = options?.consent ?? null;');
    expect(app).toMatch(/const job: RecordJob = \{[^;]*\.\.\.\(consent \? \{ consent \} : \{\}\),/);
    const plans = codeOf('state/Plans.tsx');
    expect(plans.match(/api\.checkPlan\([^;]*;/g)).toEqual([
      'api.checkPlan(op.id, { result: op.result, text: op.text, autoSave: true, consent, agreedHere: op.agreedHere });',
      'api.checkPlan(id, { result, text, early: true, consent, agreedHere });',
    ]);
    expect(plans).toMatch(/kind: 'check', id, result, [^;]*\.\.\.\(consent \? \{ consent \} : \{\}\), \.\.\.\(agreedHere \? \{ agreedHere \} : \{\}\) \}\);/);
    expect(plans).toContain('patch: patch.title === undefined ? patch : { ...patch, consent: consentOf(accountRef.current) }');
    expect(codeOf('state/AiConsent.tsx')).toContain("return answer === 'cancel' ? null : { consent: keeper.consentOf(asker), agreedHere: answer === 'agreed' };");
  });
});

describe('설정 "AI로 보내기"', () => {
  it('끄기는 되묻지 않고, 켜기는 묻고, 켤 수 없으면 아무 일도 없다', () => {
    expect(settingsTap(state(AGREED))).toBe('turnOff');
    expect(settingsTap(state())).toBe('ask');
    expect(settingsTap(state(REFUSED))).toBe('ask');
    expect(settingsTap(state({ ask: false, canTurnOn: false }))).toBe('none');
    expect(settingsTap(state({ ...REFUSED, canTurnOn: false }))).toBe('none');
  });

  it('서버가 외부 AI를 쉬는 동안에도 남아 있는 동의는 거둘 수 있다 — 다시 열리면 켜지므로', () => {
    expect(settingsTap(state({ ask: false, canTurnOn: false, answer: 'agree' }))).toBe('turnOff');
    expect(codeOf('components/ai/AiSettingsSheet.tsx')).toMatch(/const paused = isPaused\(state\);\s*const on = state\.granted \|\| paused;/);
  });

  it('켜기를 저장하지 못했으면 묻던 자리에서 알리고, 나머지는 스위치로 돌아간다', () => {
    expect(afterSettingsAgree('saved')).toBe('list');
    expect(afterSettingsAgree('unavailable')).toBe('list');
    expect(afterSettingsAgree('failed')).toBe('failed');
    expect(afterSettingsAgree('outdated')).toBe('outdated');
    expect(afterSettingsAgree('changed')).toBe('changed');
  });

  it('스위치는 받은 상태를 보인다', () => {
    expect(codeOf('components/ai/AiSettingsSheet.tsx')).toMatch(/aria-checked=\{on\}/);
  });

  it('동의 글이 부르는 이름과 줄 이름이 같다', () => {
    expect(AI_CONSENT_LATER).toContain(`"${AI_CONSENT_UI.settings.title}"`);
    expect(codeOf('app/(tabs)/character.tsx')).toMatch(/<LegalLinks>\s*<AiSettingsLink \/>/);
  });
});

describe('누른 것이 그 답으로 이어진다', () => {
  const notice = codeOf('components/ai/ConsentNotice.tsx');
  const sheet = codeOf('components/ai/ConsentSheet.tsx');

  it('동의 단추만 동의, 거절 단추는 거절, 닫기·바깥·뒤로·화면 옮김은 답이 아니다', () => {
    expect(notice).toMatch(/label=\{labels\.agree\}[^\n]*onPress=\{\(\) => onAnswer\(true\)\}/);
    expect(notice).toMatch(/label=\{labels\.refuse\}[^\n]*onPress=\{\(\) => onAnswer\(false\)\}/);
    expect(notice.match(/onAnswer\(/g)).toHaveLength(2);
    expect(sheet).toContain("onAnswer={(granted) => choose(granted ? 'agree' : 'refuse')}");
    expect(sheet).toMatch(/const close = useCallback\(\(\) => \{\s*reset\(\);\s*choose\('close'\);/);
    expect(sheet).toContain('useCloseOnLeave(question !== null, close);');
    expect(sheet).toContain('onClose={close} onBack={reading.pages.length > 0 ? reading.back : close}');
    expect(sheet.match(/choose\(/g)).toHaveLength(2);
  });

  it('설정에서 끄기는 거두기, 켜기는 묻는 글의 답으로만', () => {
    const settings = codeOf('components/ai/AiSettingsSheet.tsx');
    expect(settings.match(/\bagree\([^)]*\)/g)).toEqual(['agree(scope)']);
    expect(settings).toMatch(/if \(!granted\) \{\s*setAsking\(null\);\s*await turnOff\(scope\);\s*return;/);
    expect(settings).toContain('const shown = view ?? device?.view;');
    expect(settings).toContain('const pending = view ? unsaved : (device?.unsaved ?? []);');
    expect(settings).toContain("note={!busy && pending.length > 0 ? 'unsaved' : !view && unloaded ? 'unloaded' : null}");
    expect(settings).toContain('onAnswer={(granted) => void answer(asking, granted)}');
  });

  it('처리방침은 묻던 자리에서 열린다 — 다른 화면으로 가지 않는다', () => {
    for (const file of ['components/ai/ConsentNotice.tsx', 'components/ai/ConsentSheet.tsx', 'components/ai/AiSettingsSheet.tsx', 'components/avatar/SelfieFlow.tsx']) {
      expect(codeOf(file), file).not.toMatch(/router\.|useRouter|'\/legal\//);
    }
    expect(notice).toContain("reading.open('privacy')");
  });
});

/** 주석을 뺀 코드 */
function codeOf(rel: string): string {
  return read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\s\/\/ .*$/gm, '');
}

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sources(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

describe('화면 글은 한곳에서', () => {
  const SCREENS = ['ConsentNotice', 'ConsentSheet', 'PolicyReader', 'MoreScroll', 'AiSettingsSheet', 'AiSettingsLink'].map((n) => `components/ai/${n}.tsx`);

  it('묻는 화면의 코드에는 한글이 없다 — 모두 AI_CONSENT와 AI_CONSENT_UI에서', () => {
    for (const file of SCREENS) expect(codeOf(file).match(/[가-힣]+/g), file).toBeNull();
    expect(codeOf('components/ai/ConsentNotice.tsx')).toContain('AI_CONSENT[scope]');
  });

  it('동의 글을 앱 코드 어디에도 다시 쓰지 않는다', () => {
    const lines = Object.values(AI_CONSENT).flatMap((n) => [n.title, n.without, n.agree, n.refuse, ...n.rows.flatMap((r) => [r.what, r.why, ...(r.then ? [r.then] : [])])]);
    const copies = [...lines, AI_CONSENT_LATER].filter((l) => l.length > 6);
    expect(copies.length).toBeGreaterThan(8);
    for (const file of sources(SRC)) {
      const text = readFileSync(file, 'utf8');
      for (const line of copies) expect(text.includes(line), `${path.relative(SRC, file)}: ${line}`).toBe(false);
    }
  });

  it('두 단추는 크기도 모양도 같다', () => {
    const buttons = codeOf('components/ai/ConsentNotice.tsx').match(/<FButton [^\n]*\/>/g) ?? [];
    expect(buttons).toHaveLength(2);
    const shape = (b: string) => b.replace(/labels\.\w+/, '').replace(' icon={waiting}', '').replace(/onAnswer\(\w+\)/, '');
    expect(new Set(buttons.map(shape)).size).toBe(1);
  });

  it('받는 곳이 같은 줄은 한 묶음으로, 빠지는 줄 없이', () => {
    expect(noticeBlocks(AI_CONSENT.record.rows).map((b) => b.items.length)).toEqual([1, 1]);
    expect(noticeBlocks(AI_CONSENT.selfie.rows).map((b) => b.items.length)).toEqual([2]);
    for (const notice of Object.values(AI_CONSENT)) {
      expect(noticeBlocks(notice.rows).flatMap((b) => b.items)).toEqual(notice.rows);
    }
  });

  it('짧은 말투 — 풀어쓰기와 재촉이 없다', () => {
    const text = JSON.stringify(AI_CONSENT_UI);
    expect(text).not.toMatch(/있어요|꼭|추천|더 좋|아쉽/);
  });
});

describe('묻는 자리', () => {
  it('한 줄 보내기: 묻고 나서 만들고, 닫으면 false라 입력 줄에 글이 남는다', () => {
    const code = codeOf('components/today/useSendRecord.ts');
    expect(code).toMatch(/const sending = await askBefore\('record'\);\s*if \(!sending\) return false;\s*const result = await generateAdventure\([^;]*consent: sending\.consent \}\);/);
    expect(codeOf('components/today/SayLine.tsx')).toMatch(/if \(await onSend\(line\)\) setText\(''\);/);
  });

  it('계획 묻기: 못 했어는 묻지 않고, 묻기 전에는 못 보낸 것도 보내지 않는다. 닫으면 카드가 그대로다', () => {
    const check = codeOf('state/Plans.tsx').split('const check = useCallback(')[1];
    const asks = check.indexOf("const sending = result === 'skipped' ? { consent: null, agreedHere: false } : await askBefore('record');\n      if (!sending) return { kind: 'cancelled' };");
    expect(asks).toBeGreaterThan(0);
    for (const send of ['queueIt()', 'await flush()', 'api.checkPlan(']) expect(check.indexOf(send)).toBeGreaterThan(asks);
    const answer = codeOf('app/(tabs)/plan.tsx');
    expect(answer.indexOf("if (outcome.kind === 'cancelled') return;")).toBeGreaterThan(0);
    expect(answer.indexOf("if (outcome.kind === 'cancelled') return;")).toBeLessThan(answer.indexOf('setAltOpen(false);'));
  });

  it('대기열은 묻지 않는다', () => {
    expect(codeOf('state/AppState.tsx')).not.toMatch(/askBefore|useAiConsent/);
    expect(codeOf('state/Plans.tsx').match(/askBefore\(/g)).toHaveLength(1);
  });

  it('상태는 계획보다 바깥에, 시트는 테마 안에 한 장', () => {
    const layout = codeOf('app/_layout.tsx');
    expect(layout.indexOf('<AiConsentProvider>')).toBeLessThan(layout.indexOf('<PlansProvider>'));
    expect(layout.indexOf('<AiConsentProvider>')).toBeGreaterThan(layout.indexOf('<AppStateProvider'));
    expect(layout).toMatch(/<\/AppColumn>\s*<ConsentSheet \/>/);
  });
});
