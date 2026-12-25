import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';

import {
  AI_CONSENT,
  AI_CONSENT_LATER,
  applyPlanOps,
  movedPlan,
  parsePendingPlanOps,
  type AiConsentScope,
  type AiConsentState,
  type AiConsentView,
  type Plan,
} from '../../packages/shared/src/index.js';
import { createSend } from '../../src/api/http.js';
import {
  AI_CONSENT_UI,
  afterSelfieAgree,
  afterSettingsAgree,
  askThen,
  noticeBlocks,
  parseRefusals,
  refusalsAfter,
  saveFailure,
  selfieGate,
  settingsTap,
  WEB_GESTURE_MS,
  type AskAnswer,
  type ConsentChoice,
  type ConsentNote,
  type SaveResult,
} from '../../src/state/aiConsentFlow.js';
import { createConsentKeeper, REFUSED_KEY, refusalUnsaved } from '../../src/state/aiConsentKeeper.js';
import { parsePendingRecordJobs, queueRecordJob } from '../../src/state/recordQueue.js';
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
  refusedBefore = false,
  taps = [],
  saves = [],
  closeWhileSaving = false,
}: {
  of?: AiConsentView | null;
  refusedBefore?: boolean;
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
    refusedBefore,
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
    const quiet = { answer: 'send', shown: [], saved: [] };
    expect(await ask({ of: null })).toEqual(quiet);
    expect(await ask({ of: view(AGREED) })).toEqual(quiet);
    expect(await ask({ of: view({ ask: false, canTurnOn: false }) })).toEqual(quiet);
    expect(await ask({ of: view(AGREED, { ask: true }) })).toEqual(quiet); // 셀카를 아직 답하지 않은 것은 상관없다
  });

  it('거절한 사람은 다시 묻지 않고, 외부로 보내지 말라는 표시를 단다', async () => {
    expect(await ask({ of: view(REFUSED) })).toEqual({ answer: 'home', shown: [], saved: [] });
    // 서버가 외부 AI를 쉬는 동안에도 거절은 거절이다 — 쌓였다가 다시 열린 뒤에 갈 수 있다
    expect(await ask({ of: view({ ...REFUSED, canTurnOn: false }) })).toEqual({ answer: 'home', shown: [], saved: [] });
  });

  it('동의는 저장한 뒤에 보내고, 거절은 저장을 시키고 바로 보낸다. 거절한 글에는 표시가 붙는다', async () => {
    expect(await ask({ taps: ['agree'] })).toEqual({ answer: 'send', shown: [null], saved: [true] });
    expect(await ask({ taps: ['refuse'] })).toEqual({ answer: 'home', shown: [null], saved: [false] });
  });

  it('동의는 저장이 끝나기 전에는 보내지 않는다', async () => {
    let finish!: (r: SaveResult) => void;
    let done: string | null = null;
    const asked = askThen({
      view: view(),
      scope: 'record',
      refusedBefore: false,
      left: new Promise(() => {}),
      choose: async () => 'agree',
      agree: () => new Promise((resolve) => (finish = resolve)),
      refuse: () => {},
    }).then((a) => (done = a));
    await new Promise((r) => setTimeout(r, 5));
    expect(done).toBeNull();
    finish('saved');
    await asked;
    expect(done).toBe('send');
  });

  it('답하지 않고 닫으면 아무것도 저장하지 않고 보내지도 않는다', async () => {
    expect(await ask({ taps: ['close'] })).toEqual({ answer: 'cancel', shown: [null], saved: [] });
  });

  it('저장하지 못한 거절은 서버에 앞선 동의가 남아 있거나 상태를 몰라도 거절이고, 다시 묻지 않는다', async () => {
    for (const of of [view(AGREED), view(), null]) {
      expect(await ask({ of, refusedBefore: true })).toEqual({ answer: 'home', shown: [], saved: [] });
    }
  });

  it('저장이 서버에 닿지 못했거나 켤 수 없는 계정이어도 기록은 보낸다', async () => {
    for (const result of ['failed', 'unavailable'] as const) {
      expect((await ask({ taps: ['agree'], saves: [result] })).answer).toBe('send');
    }
  });

  it('글이 바뀌었으면 알리고 다시 고르게 한다. 그때 닫아도 답이 아니다', async () => {
    expect(await ask({ taps: ['agree', 'agree'], saves: ['outdated', 'saved'] })).toEqual({
      answer: 'send',
      shown: [null, 'outdated'],
      saved: [true, true],
    });
    expect(await ask({ taps: ['agree', 'close'], saves: ['outdated'] })).toEqual({ answer: 'cancel', shown: [null, 'outdated'], saved: [true] });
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
    expect(await t.put({ scope: 'record', granted: true, version: 'record-2020-01-01' })).toBe('outdated');
    expect(t.rows()).toHaveLength(0);
    expect(await t.put({ scope: 'record', granted: true, version: AI_CONSENT.record.version })).toBe('saved');
    expect(await connect({ canTurnOn: false }).put({ scope: 'record', granted: true, version: AI_CONSENT.record.version })).toBe('unavailable');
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

/** 켜고 끌 수 있는 서버 하나와 기기 하나. 앱을 다시 켜면(phone.open) 저장소만 남는다 */
function phoneWithServer(signedIn = 'me') {
  const server = {
    up: true,
    /** 저장한 답들, 온 차례대로 */
    saved: [] as [AiConsentScope, boolean][],
    gets: 0,
    hold: null as Promise<void> | null,
    /** 저장하고 나서 답이 오다가 끊긴다 */
    loseReply: false,
    /** 저장하고 답한 바로 뒤에 끊긴다 */
    downAfterSave: false,
    /** 저장만 안 되고, 그 뒤로는 아무것도 닿지 않는다 */
    failSaves: false,
  };
  const of = (scope: AiConsentScope) => {
    const last = server.saved.filter(([s]) => s === scope).at(-1);
    return last === undefined ? {} : last[1] ? AGREED : REFUSED;
  };
  const consent = () => ({ consent: view(of('record'), of('selfie')) });
  const reach = () => {
    if (!server.up) throw new Error('닿지 못함');
  };
  const disk = new Map<string, string>();
  const phone = { account: signedIn as string | null, shown: null as AiConsentView | null };
  const open = () =>
    createConsentKeeper({
      api: {
        get: async () => {
          reach();
          server.gets += 1;
          return consent();
        },
        decide: async (scope, granted) => {
          if (server.failSaves) server.up = false;
          reach();
          const hold = server.hold;
          server.hold = null;
          await hold;
          server.saved.push([scope, granted]);
          if (server.loseReply) {
            server.up = false;
            reach();
          }
          if (server.downAfterSave) server.up = false;
          return consent();
        },
      },
      storage: { getItem: async (key) => disk.get(key) ?? null, setItem: async (key, value) => void disk.set(key, value) },
      storedAccount: async () => phone.account,
      onKnown: ({ view: now }) => (phone.shown = now),
    });
  const kept = () => parseRefusals(disk.get(REFUSED_KEY) ?? null);
  return { server, disk, phone, open, kept };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

/** 지금 한 줄을 보내면. 'asks'면 시트가 뜬다 */
async function sending(keeper: ReturnType<typeof createConsentKeeper>): Promise<AskAnswer | 'asks'> {
  const { view: now, refusedBefore } = await keeper.beforeSending();
  let asked = false;
  const answer = await askThen({
    view: now,
    scope: 'record',
    refusedBefore,
    choose: async () => {
      asked = true;
      return 'close';
    },
    agree: async () => 'saved',
    refuse: () => {},
    left: new Promise(() => {}),
  });
  return asked ? 'asks' : answer;
}

describe('거절은 누른 순간부터, 오프라인에서도 거절이다 (aiConsentKeeper)', () => {
  it('거절해 둔 사람이 끊긴 뒤에 쓴 글도, 앱을 오프라인으로 새로 켜고 쓴 글도 거절하고 쓴 글이다', async () => {
    const { server, open } = phoneWithServer();
    server.saved.push(['record', false]);
    const keeper = open();
    await keeper.setAccount('me', false);
    expect(await sending(keeper)).toBe('home');

    server.up = false;
    await keeper.setAccount(null, false);
    expect(await keeper.beforeSending()).toEqual({ account: 'me', view: null, refusedBefore: true });
    expect(await sending(keeper)).toBe('home');

    const reopened = open();
    await reopened.setAccount(null, false);
    expect(await sending(reopened)).toBe('home');
  });

  it('저장하지 못한 거절도 기억하고, 다시 닿으면 저장한다', async () => {
    const { server, open, kept } = phoneWithServer();
    const keeper = open();
    await keeper.setAccount('me', false);
    server.up = false;
    expect(await keeper.refuse('record', 'me')).toBe('failed');
    await keeper.setAccount(null, false);
    expect(await sending(keeper)).toBe('home');
    expect(kept()).toEqual([{ account: 'me', scope: 'record', saved: false }]);

    server.up = true;
    const reopened = open();
    await reopened.setAccount('me', false);
    await settle();
    expect(server.saved).toEqual([['record', false]]);
    expect(kept()).toEqual([{ account: 'me', scope: 'record', saved: true }]);
  });

  // 동의가 저장됐는데 답만 오다 끊기면 앱은 "저장하지 못했어요"라고 한다. 그 자리에서 거절을 눌렀는데 그것도 닿지 못한 경우
  it.each(['record', 'selfie'] as const)('저장된 줄 모르는 동의 뒤에 누른 %s 거절이 닿지 못해도, 켜진 것으로 보이거나 쓰이지 않는다', async (scope) => {
    const { server, phone, open } = phoneWithServer();
    const keeper = open();
    await keeper.setAccount('me', false);
    server.loseReply = true;
    expect(await keeper.decide(scope, true)).toBe('failed');
    expect(server.saved).toEqual([[scope, true]]);
    expect(await keeper.refuse(scope)).toBe('failed'); // 설정과 셀카에서는 지금 계정이다

    // 서버는 켜져 있다고 말하는데 저장은 아직 안 된다
    server.up = true;
    server.loseReply = false;
    let release!: () => void;
    server.hold = new Promise((r) => (release = r));
    const seen = await keeper.refresh();
    expect(seen?.[scope]).toMatchObject({ granted: false, ask: false, answer: 'refuse' });
    expect(phone.shown?.[scope].granted).toBe(false);
    if (scope === 'record') expect(await sending(keeper)).toBe('home');
    else expect(selfieGate({ selfieOpen: true, selfieAsk: false }, seen!.selfie)).toBe('ask');

    release();
    await settle();
    expect(server.saved).toEqual([[scope, true], [scope, false]]);
  });

  it('묻는 사이 끊겨 계정이 비었어도 거절은 기기에 적힌 계정의 것으로 남는다', async () => {
    const { server, open, kept } = phoneWithServer();
    const keeper = open();
    await keeper.setAccount('me', false);
    server.up = false;
    await keeper.setAccount(null, false);
    expect(await keeper.refuse('selfie')).toBe('failed');
    await settle();
    expect(kept()).toEqual([{ account: 'me', scope: 'selfie', saved: false }]);
  });

  it('저장하지 못한 거절은 서버에 앞선 동의가 남아 있어도 이긴다', async () => {
    const { server, open } = phoneWithServer();
    const keeper = open();
    await keeper.setAccount('me', false);
    server.up = false;
    await keeper.refuse('record', 'me');
    server.saved.push(['record', true]); // 다른 기기에서 켰다
    server.up = true;
    expect(await sending(keeper)).toBe('home');
    await settle();
    expect(server.saved.at(-1)).toEqual(['record', false]);
  });

  it('저장된 줄 모르던 거절은 서버가 거절이라고 말하면 저장된 것이다 — 나중에 다른 기기에서 켠 것을 다시 끄지 않는다', async () => {
    const { server, open, kept } = phoneWithServer();
    const keeper = open();
    await keeper.setAccount('me', false);
    server.loseReply = true;
    expect(await keeper.refuse('record')).toBe('failed');
    server.loseReply = false;
    await keeper.setAccount(null, false);

    server.up = true;
    expect(refusalsAfter(kept(), 'me', view(REFUSED))).toEqual([{ account: 'me', scope: 'record', saved: true }]);
    await keeper.setAccount('me', false);
    await settle();
    expect(kept()).toEqual([{ account: 'me', scope: 'record', saved: true }]);
    server.saved.push(['record', true]);
    await keeper.refresh();
    expect(await sending(keeper)).toBe('send');
    await settle();
    expect(server.saved.at(-1)).toEqual(['record', true]);
  });

  it('거절이 저장되지 않은 채 다시 동의하면 동의가 마지막 답이다', async () => {
    const { server, open, kept } = phoneWithServer();
    const keeper = open();
    await keeper.setAccount('me', false);
    server.up = false;
    await keeper.refuse('record');
    server.up = true;
    const agreed = keeper.decide('record', true);
    void keeper.refresh(); // 저장하는 사이 앱이 다시 앞으로 왔다 — 옛 거절이 끼어들지 않는다
    expect(await agreed).toBe('saved');
    await settle();
    expect(server.saved).toEqual([['record', true]]);
    expect(kept()).toEqual([]);
    expect(await sending(keeper)).toBe('send');
  });

  it('동의하면 거절을 잊는다. 다른 계정의 거절은 내 것이 아니고, 내가 답해도 지워지지 않는다', async () => {
    const { server, disk, phone, open, kept } = phoneWithServer();
    const others = { account: 'someone', scope: 'record', saved: false } as const;
    disk.set(REFUSED_KEY, JSON.stringify([others]));
    server.saved.push(['record', false]);
    const keeper = open();
    await keeper.setAccount('me', false);
    await settle();
    expect(kept()).toEqual([others, { account: 'me', scope: 'record', saved: true }]);
    expect(await keeper.decide('record', true)).toBe('saved');
    await settle();
    expect(kept()).toEqual([others]);
    expect(server.saved).toEqual([['record', false], ['record', true]]);
    server.up = false;
    await keeper.setAccount(null, false);
    expect(await sending(keeper)).toBe('send');

    phone.account = 'someone';
    const theirs = open();
    await theirs.setAccount(null, false);
    expect(await sending(theirs)).toBe('home');
  });

  it('셀카 거절은 기록 거절이 아니다', async () => {
    const { server, open } = phoneWithServer();
    const keeper = open();
    await keeper.setAccount('me', false);
    server.up = false;
    await keeper.refuse('selfie');
    await keeper.setAccount(null, false);
    expect(await sending(keeper)).toBe('send');
  });

  it('셀카에 동의해도 저장하지 못한 기록 거절은 남는다', async () => {
    const { server, open } = phoneWithServer();
    server.saved.push(['record', true]);
    const keeper = open();
    await keeper.setAccount('me', false);
    server.up = false;
    await keeper.refuse('record', 'me');
    server.up = true;
    expect(await keeper.decide('selfie', true)).toBe('saved');
    expect(await sending(keeper)).toBe('home');
    await settle();
    expect(server.saved).toEqual([['record', true], ['selfie', true], ['record', false]]);
  });

  it('동의를 저장하는 사이 닫고 거절하면 늦은 동의가 아니라 거절이 마지막 답이다', async () => {
    const { server, open, kept } = phoneWithServer();
    const keeper = open();
    await keeper.setAccount('me', false);
    let release!: () => void;
    server.hold = new Promise((r) => (release = r));
    const agreed = keeper.decide('record', true);
    await settle();
    const refused = keeper.refuse('record', 'me');
    expect(await sending(keeper)).toBe('home'); // 저장이 끝나기 전에도 거절이다
    release();
    expect(await Promise.all([agreed, refused])).toEqual(['saved', 'saved']);
    expect(server.saved).toEqual([['record', true], ['record', false]]);
    await settle();
    expect(kept()).toEqual([{ account: 'me', scope: 'record', saved: true }]);
    expect((await keeper.refresh())?.record.answer).toBe('refuse');
  });

  it('앞선 동의가 저장된 뒤 거절이 닿지 못해도 거절은 남는다', async () => {
    const { server, open, kept } = phoneWithServer();
    const keeper = open();
    await keeper.setAccount('me', false);
    let release!: () => void;
    server.hold = new Promise((r) => (release = r));
    server.downAfterSave = true;
    const agreed = keeper.decide('record', true);
    await settle();
    const refused = keeper.refuse('record', 'me');
    release();
    expect(await Promise.all([agreed, refused])).toEqual(['saved', 'failed']);
    await settle();
    expect(server.saved).toEqual([['record', true]]);
    expect(kept()).toEqual([{ account: 'me', scope: 'record', saved: false }]);
    expect(await sending(keeper)).toBe('home');
  });

  it('저장하지 못한 거절을 다시 저장하다 또 실패해도, 그사이 받은 상태는 보인다', async () => {
    const { server, disk, phone, open } = phoneWithServer();
    disk.set(REFUSED_KEY, JSON.stringify([{ account: 'me', scope: 'record', saved: false }]));
    server.up = false;
    const keeper = open();
    await keeper.setAccount('me', false);
    await settle();
    expect(phone.shown).toBeNull();
    server.up = true;
    server.failSaves = true;
    expect((await keeper.refresh())?.record.answer).toBe('refuse');
    expect(phone.shown?.record.answer).toBe('refuse');
  });

  it('묻는 글에서 누른 거절은 어디서든 기억하는 길로 간다', () => {
    expect(codeOf('components/ai/AiSettingsSheet.tsx')).toMatch(/if \(!granted\) \{\s*void refuse\(scope\);/);
    expect(codeOf('state/AiConsent.tsx')).toContain('refuse: () => void keeper.refuse(scope, asker)');
    expect(codeOf('components/avatar/SelfieFlow.tsx')).not.toContain("decide('selfie', false)");
  });

  it('계정은 토큰의 것을 쓴다 — 서버에서 받기 전의 견본 프로필을 계정으로 보지 않는다', () => {
    const code = codeOf('state/AiConsent.tsx');
    expect(code).toContain("const account = mode === 'online' ? owner : null;");
    expect(code).toContain("const connecting = mode === 'connecting' || (mode === 'online' && owner === null);");
    expect(code).not.toContain('profile');
  });

  it('계정이 바뀌면 앞 계정에서 누른 답을 새 계정에 저장하지 않는다', async () => {
    const { server, open } = phoneWithServer();
    const keeper = open();
    await keeper.setAccount('me', false);
    const tapped = keeper.decide('record', true);
    void keeper.setAccount('other', false);
    expect(await tapped).toBe('failed');
    expect(server.saved).toEqual([]);
  });

  it('"다시 불러오기"는 오프라인이면 서버에 다시 닿아 본 뒤 받는다', async () => {
    const { server, open } = phoneWithServer();
    const keeper = open();
    await keeper.setAccount(null, false);
    expect(await keeper.reload(async () => false)).toBeNull();
    expect(server.gets).toBe(0);
    const got = await keeper.reload(async () => {
      setTimeout(() => void keeper.setAccount('me', false), 5);
      return true;
    });
    expect(got?.record.ask).toBe(true);
    expect(codeOf('components/ai/AiSettingsSheet.tsx')).toContain('setUnloaded((await reload()) === null);');
    expect(codeOf('state/AiConsent.tsx')).toContain('keeper.reload(reconnect)');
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
  });

  it('스위치는 받은 상태를 보인다', () => {
    expect(codeOf('components/ai/AiSettingsSheet.tsx')).toMatch(/aria-checked=\{on\}/);
  });

  it('동의 글이 부르는 이름과 줄 이름이 같다', () => {
    expect(AI_CONSENT_LATER).toContain(`"${AI_CONSENT_UI.settings.title}"`);
    expect(codeOf('app/(tabs)/character.tsx')).toMatch(/<LegalLinks>\s*<AiSettingsLink \/>/);
  });
});

describe('거절하고 쓴 글의 표시가 끝까지 따라간다', () => {
  const recordJob = {
    entryId: 'e1',
    rawText: '스쿼시 치고 왔다',
    moodTags: [],
    date: '2026-12-25',
    createdAt: '2026-12-25T00:00:00.000Z',
    action: 'save',
    adventure: { id: 'adv-e1', date: '2026-12-25' },
  };

  it('앱을 껐다 켜도 기기에 쌓인 기록과 계획 답에 남아 있다. 참이 아닌 값은 표시가 아니다', () => {
    const jobs = [true, undefined, 'true'].map((stayHome) => ({ account: 'a', job: { ...recordJob, stayHome } }));
    expect(parsePendingRecordJobs(JSON.stringify(jobs)).map((p) => p.job.stayHome)).toEqual([true, undefined, undefined]);
    const ops = [true, undefined, 'true'].map((stayHome) => ({ account: 'a', op: { kind: 'check', id: 'p1', result: 'kept', stayHome } }));
    expect(parsePendingPlanOps(JSON.parse(JSON.stringify(ops))).map((p) => p.op)).toEqual([
      { kind: 'check', id: 'p1', result: 'kept', stayHome: true },
      { kind: 'check', id: 'p1', result: 'kept' },
      { kind: 'check', id: 'p1', result: 'kept' },
    ]);
  });

  it('거절하고 쓴 글에서 나온 계획을 내일로 옮겨도 표시가 남는다 — 쌓였다가 앱을 껐다 켜도', () => {
    const plan = (over: Partial<Plan>): Plan => ({
      id: 'p1', date: '2026-12-25', startMin: 1140, endMin: 1200, part: null, act: 'other', title: '스쿼시', status: 'skipped',
      entryId: null, questId: null, checkedAt: null, createdAt: '2026-12-25T00:00:00.000Z', updatedAt: '2026-12-25T00:00:00.000Z', ...over,
    });
    for (const stayHome of [true, undefined]) {
      const target = movedPlan(plan({ stayHome }), '2026-12-26');
      expect(target).toMatchObject({ date: '2026-12-26', title: '스쿼시' });
      const queued = JSON.parse(JSON.stringify([{ account: 'me', op: { kind: 'create', plan: { ...target, id: 'p2' } } }]));
      const [op] = parsePendingPlanOps(queued);
      expect(applyPlanOps([], [op!.op], '2026-12-25T00:00:00.000Z')[0]!.stayHome).toBe(stayHome);
    }
    expect(codeOf('components/plan/model.ts')).toContain('target: movedPlan(skipped, base.tomorrow),');
  });

  it('공유로 올려도 표시는 남는다', () => {
    const [saved] = parsePendingRecordJobs(JSON.stringify([{ account: 'a', job: { ...recordJob, stayHome: true } }]));
    expect(queueRecordJob([saved!], 'a', { ...saved!.job, action: 'share' })[0]!.job).toMatchObject({ action: 'share', stayHome: true });
  });

  it('저장하지 못한 거절이 있으면 그 전에 쌓인 글도 표시를 달고 간다 — 거절보다 먼저 닿으면 앞선 동의로 나가므로', async () => {
    const holding = (kept: object[]) => ({ getItem: async () => JSON.stringify(kept) });
    const mine = { account: 'me', scope: 'record', saved: false };
    expect(await refusalUnsaved(holding([mine]), 'me')).toBe(true);
    expect(await refusalUnsaved(holding([{ ...mine, saved: true }]), 'me')).toBe(false); // 서버가 안다
    expect(await refusalUnsaved(holding([{ ...mine, scope: 'selfie' }]), 'me')).toBe(false);
    expect(await refusalUnsaved(holding([mine]), 'other')).toBe(false);
    expect(await refusalUnsaved({ getItem: async () => Promise.reject(new Error('못 읽음')) }, 'me')).toBe(false);
    expect(codeOf('state/AppState.tsx')).toContain('stayHome: job.stayHome === true || (await refusalUnsaved(AsyncStorage, owner)),');
    expect(codeOf('state/Plans.tsx')).toContain('const stayHome = op.stayHome === true || (await refusalUnsaved(AsyncStorage, owner));');
  });

  it('새 앱은 계획을 넣을 때 표시가 없으면 없다고 말한다', () => {
    expect(codeOf('api/client.ts')).toContain('body: { ...plan, stayHome: plan.stayHome === true }');
  });

  it('바로 보낼 때도, 쌓았다가 보낼 때도 서버에 말한다', () => {
    const app = codeOf('state/AppState.tsx');
    expect(app.match(/api\.generateAdventure\(/g)).toHaveLength(2);
    expect(app).toMatch(/api\.generateAdventure\(\{[^}]*\bstayHome,\s*\}\)/);
    expect(app).toMatch(/api\.generateAdventure\(\{[^}]*stayHome: job\.stayHome === true \|\| [^}]*\}\)/);
    expect(app).toMatch(/const job: RecordJob = \{[^;]*\.\.\.\(stayHome \? \{ stayHome \} : \{\}\),/);
    const plans = codeOf('state/Plans.tsx');
    expect(plans.match(/api\.checkPlan\([^;]*;/g)).toEqual([
      'api.checkPlan(op.id, { result: op.result, text: op.text, autoSave: true, stayHome });',
      'api.checkPlan(id, { result, text, early: true, stayHome });',
    ]);
    expect(plans).toMatch(/kind: 'check', id, result, [^;]*\.\.\.\(stayHome \? \{ stayHome \} : \{\}\) \}\);/);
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
    expect(settings.match(/decide\([^)]*\)/g)).toEqual(['decide(scope, false)', 'decide(scope, true)']);
    expect(settings.match(/refuse\([^)]*\)/g)).toEqual(['refuse(scope)']);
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
    expect(code).toMatch(/const answer = await askBefore\('record'\);\s*if \(answer === 'cancel'\) return false;\s*const result = await generateAdventure\([^;]*stayHome: answer === 'home' \}\);/);
    expect(codeOf('components/today/SayLine.tsx')).toMatch(/if \(await onSend\(line\)\) setText\(''\);/);
  });

  it('계획 묻기: 못 했어는 묻지 않고, 묻기 전에는 못 보낸 것도 보내지 않는다. 닫으면 카드가 그대로다', () => {
    const check = codeOf('state/Plans.tsx').split('const check = useCallback(')[1];
    const asks = check.indexOf("const answer = result === 'skipped' ? 'send' : await askBefore('record');\n      if (answer === 'cancel') return { kind: 'cancelled' };\n      const stayHome = answer === 'home';");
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
