import { sign } from 'hono/jwt';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../src/app.js';
import { ROTATION_GRACE_MS } from '../src/auth.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { users } from '../src/db/schema.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { acceptFreshStart, askFreshStart, FRESH_START_COPY, listenFreshStart } from '../../src/api/freshStart.js';
import { ApiError, createSession, type Send, type StoredSession } from '../../src/api/session.js';

/**
 * 토큰이 끝나도 계정을 잃지 않는다 — 익명 토큰은 30일에 끝나고, 앱은 같은 계정으로 다시 받는다(POST /auth/refresh).
 * 시계(Date)만 당겨서 한 달 뒤를 돌려 본다. 인메모리 SQLite + mock 프로바이더, 과금 없음.
 */

const SECRET = 'test-secret-1234';
const DAY = 24 * 60 * 60 * 1000;
const START = new Date('2026-12-09T09:00:00+09:00').getTime();

async function makeApp() {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const app = createApp({ db, jwtSecret: SECRET, corsOrigin: '*', provider: new MockAdventureProvider(), quiet: true, rateLimits: false });
  return { db, app };
}

type App = Awaited<ReturnType<typeof makeApp>>['app'];

async function call(app: App, path: string, token?: string, init: { method?: string; body?: unknown } = {}) {
  const res = await app.request(path, {
    method: init.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as any };
}

const refresh = (app: App, token: string) => call(app, '/auth/refresh', token, { method: 'POST' });

async function signUp(app: App) {
  const { body } = await call(app, '/auth/anonymous', undefined, { method: 'POST', body: {} });
  return { token: body.token as string, userId: body.profile.id as string };
}

/** 기록 하나를 쓰고 나만 보기로 저장한다 */
async function writeRecord(app: App, token: string, rawText: string) {
  const made = await call(app, '/adventures/generate', token, { method: 'POST', body: { rawText } });
  expect(made.status).toBe(201);
  const saved = await call(app, `/adventures/${made.body.adventure.id}/save`, token, { method: 'POST' });
  expect(saved.status).toBe(200);
  return made.body.adventure.id as string;
}

/** 앱의 보내기 — fetch 대신 서버 앱에 바로 */
function sendTo(app: App, log: string[] = []): Send {
  return async (path, init) => {
    log.push(path);
    const { status, body } = await call(app, path, init.token ?? undefined, init);
    if (status >= 400) throw new ApiError(body.error?.code ?? 'http_error', body.error?.message ?? '', status);
    return body;
  };
}

/** 기기 저장소 흉내 — 앱을 껐다 켜도(새 createSession) 남는다. archived는 거절된 옛 세션을 남긴 다른 자리 */
function memoryStore(initial: StoredSession | null = null) {
  let value = initial;
  const archived: StoredSession[] = [];
  return {
    store: {
      load: async () => value,
      save: async (next: StoredSession) => {
        value = next;
      },
      clear: async () => {
        value = null;
      },
      archive: async (old: StoredSession) => {
        archived.unshift(old);
      },
    },
    peek: () => value,
    archived,
  };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('POST /auth/refresh', () => {
  it('같은 계정의 새 토큰을 주고, 자리를 넘긴 옛 토큰은 1분 뒤부터 받지 않는다', async () => {
    const { app } = await makeApp();
    const { token, userId } = await signUp(app);
    vi.setSystemTime(START + 2 * DAY);

    const renewed = await refresh(app, token);
    expect(renewed.status).toBe(200);
    expect(renewed.body.userId).toBe(userId);
    expect(renewed.body.token).not.toBe(token);
    expect((await call(app, '/me', renewed.body.token)).body.profile.id).toBe(userId);

    // 갱신과 겹쳐 이미 날아간 요청은 받는다
    expect((await call(app, '/me', token)).status).toBe(200);
    vi.setSystemTime(START + 2 * DAY + ROTATION_GRACE_MS + 1000);
    const late = await call(app, '/me', token);
    expect(late.status).toBe(401);
    expect(late.body.error.code).toBe('token_rotated');
  });

  it('31일 뒤 끝난 토큰도 마지막 토큰이면 같은 계정으로 다시 받고, 기록·경험치가 그대로다', async () => {
    const { app, db } = await makeApp();
    const { token, userId } = await signUp(app);
    const adventureId = await writeRecord(app, token, '퇴근하고 한강 5km 달렸다');
    const before = (await call(app, '/me', token)).body.profile;

    vi.setSystemTime(START + 31 * DAY);
    const expired = await call(app, '/me', token);
    expect(expired.status).toBe(401);
    expect(expired.body.error.code).toBe('token_expired');

    const renewed = await refresh(app, token);
    expect(renewed.status).toBe(200);
    expect(renewed.body.userId).toBe(userId);
    const after = (await call(app, '/me', renewed.body.token)).body.profile;
    expect(after.id).toBe(userId);
    expect(after.xp).toBe(before.xp);
    expect(after.level).toBe(before.level);
    const list = (await call(app, '/adventures', renewed.body.token)).body.adventures as { id: string }[];
    expect(list.map((a) => a.id)).toContain(adventureId);
    expect(db.select().from(users).all()).toHaveLength(1);
  });

  it('1년 동안 열지 않은 끝난 토큰도 마지막 토큰이면 같은 계정이다 — 기한을 두지 않는다(계정 연결이 생길 때까지)', async () => {
    const { app, db } = await makeApp();
    const { token, userId } = await signUp(app);
    const adventureId = await writeRecord(app, token, '퇴근하고 한강 5km 달렸다');

    vi.setSystemTime(START + 366 * DAY);
    expect((await call(app, '/me', token)).body.error.code).toBe('token_expired');
    const renewed = await refresh(app, token);
    expect(renewed.status).toBe(200);
    expect(renewed.body.userId).toBe(userId);
    const list = (await call(app, '/adventures', renewed.body.token)).body.adventures as { id: string }[];
    expect(list.map((a) => a.id)).toContain(adventureId);
    expect(db.select().from(users).all()).toHaveLength(1);
  });

  it('1년 된 토큰이라도 자리를 넘긴 옛 토큰이면 받지 않는다 — 오래된 것이 아니라 서명·세션 해시·자리 넘기기가 막는다', async () => {
    const { app } = await makeApp();
    const { token } = await signUp(app);
    const renewed = await refresh(app, token);
    expect((await call(app, '/me', renewed.body.token)).status).toBe(200);
    vi.setSystemTime(START + 366 * DAY);
    expect((await refresh(app, token)).body.error.code).toBe('token_replaced');
    // 이어 쓰는 쪽의 마지막 토큰은 1년 뒤에도 같은 계정
    expect((await refresh(app, renewed.body.token)).status).toBe(200);
  });

  it('갱신 응답을 받지 못했으면(다음 토큰을 한 번도 안 씀) 같은 옛 토큰으로 다시 받고, 받지 못한 토큰은 거둔다', async () => {
    const { app } = await makeApp();
    const { token, userId } = await signUp(app);
    const lost = await refresh(app, token);
    expect(lost.status).toBe(200);

    vi.setSystemTime(START + 3 * DAY);
    const again = await refresh(app, token);
    expect(again.status).toBe(200);
    expect(again.body.userId).toBe(userId);
    expect((await call(app, '/me', again.body.token)).status).toBe(200);
    const revoked = await call(app, '/me', lost.body.token);
    expect(revoked.status).toBe(401);
    expect(revoked.body.error.code).toBe('invalid_token');
  });

  it('다음 토큰이 이미 쓰였으면 옛 토큰으로는 다시 받지 못한다 — 새어 나간 옛 토큰으로 계정을 가져가지 못하게', async () => {
    const { app } = await makeApp();
    const { token } = await signUp(app);
    const renewed = await refresh(app, token);
    expect((await call(app, '/me', renewed.body.token)).status).toBe(200);

    const stolen = await refresh(app, token);
    expect(stolen.status).toBe(401);
    expect(stolen.body.error.code).toBe('token_replaced');
    // 이어 쓰는 기기는 그대로
    expect((await call(app, '/me', renewed.body.token)).status).toBe(200);
  });

  it('겹친 갱신 두 번 — 마지막 토큰 하나만 산다', async () => {
    const { app, db } = await makeApp();
    const { token } = await signUp(app);
    const [a, b] = await Promise.all([refresh(app, token), refresh(app, token)]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const alive = await Promise.all([call(app, '/me', a.body.token), call(app, '/me', b.body.token)]);
    expect(alive.map((r) => r.status).sort()).toEqual([200, 401]);
    expect(db.select().from(users).all()).toHaveLength(1);
  });

  it('서버 시계가 뒤로 가도(받은 때가 미래인 토큰) 같은 계정이다 — API도 갱신도 막히지 않는다', async () => {
    const { app } = await makeApp();
    vi.setSystemTime(START + 2 * 60 * 60 * 1000);
    const { token, userId } = await signUp(app);
    vi.setSystemTime(START); // 시계를 두 시간 되돌림
    expect((await call(app, '/me', token)).body.profile?.id).toBe(userId);
    const renewed = await refresh(app, token);
    expect(renewed.status).toBe(200);
    expect(renewed.body.userId).toBe(userId);
  });

  it('다른 비밀값으로 서명한 토큰, 세션에 없는 토큰, 토큰 없음은 401이다', async () => {
    const { app } = await makeApp();
    const { userId } = await signUp(app);
    const now = Math.floor(Date.now() / 1000);
    const forged = await sign({ sub: userId, sid: crypto.randomUUID(), iat: now, exp: now + 60 }, 'other-secret');
    expect((await refresh(app, forged)).body.error.code).toBe('invalid_token');
    const unknownSession = await sign({ sub: userId, sid: crypto.randomUUID(), iat: now, exp: now + 60 }, SECRET);
    expect((await refresh(app, unknownSession)).status).toBe(401);
    expect((await call(app, '/me', unknownSession)).status).toBe(401);
    expect((await call(app, '/auth/refresh', undefined, { method: 'POST' })).body.error.code).toBe('unauthorized');
  });
});

describe('앱 세션 (src/api/session.ts) — 한 달 뒤에 다시 열어도 같은 계정', () => {
  it('설치 → 기록 → 31일 동안 안 열다가 다시 열면 같은 계정과 기록이다. 새 계정을 만들지 않는다', async () => {
    const { app, db } = await makeApp();
    const device = memoryStore();
    const first = createSession({ store: device.store, send: sendTo(app) });
    const profile = await first.ensure('iPhone');
    const adventureId = await writeRecord(app, (await first.token())!, '야근하고 편의점 김밥으로 저녁');

    vi.setSystemTime(START + 31 * DAY);
    const log: string[] = [];
    const reopened = createSession({ store: device.store, send: sendTo(app, log) });
    const again = await reopened.ensure('iPhone');
    expect(again.id).toBe(profile.id);
    expect(log).not.toContain('/auth/anonymous');
    expect(device.peek()?.account).toBe(profile.id);
    const list = await reopened.call<{ adventures: { id: string }[] }>('/adventures');
    expect(list.adventures.map((a) => a.id)).toContain(adventureId);
    expect(db.select().from(users).all()).toHaveLength(1);
  });

  it('1년 만에 다시 열어도 같은 계정이다 — 새 계정도, 안내도 없다', async () => {
    const { app, db } = await makeApp();
    const device = memoryStore();
    const profile = await createSession({ store: device.store, send: sendTo(app) }).ensure('iPhone');

    vi.setSystemTime(START + 366 * DAY);
    const log: string[] = [];
    const notices: string[] = [];
    const again = await createSession({
      store: device.store,
      send: sendTo(app, log),
      confirmFreshStart: async () => {
        notices.push('안내');
      },
    }).ensure('iPhone');
    expect(again.id).toBe(profile.id);
    expect(log).toEqual(['/auth/refresh', '/me']);
    expect(notices).toEqual([]);
    expect(device.archived).toEqual([]);
    expect(db.select().from(users).all()).toHaveLength(1);
  });

  it('하루 넘게 묵은 토큰은 열 때 미리 새로 받는다', async () => {
    const { app } = await makeApp();
    const device = memoryStore();
    await createSession({ store: device.store, send: sendTo(app) }).ensure();
    const firstToken = device.peek()!.token;

    vi.setSystemTime(START + 2 * DAY);
    const log: string[] = [];
    await createSession({ store: device.store, send: sendTo(app, log) }).ensure();
    expect(log[0]).toBe('/auth/refresh');
    expect(device.peek()!.token).not.toBe(firstToken);
  });

  it('켜 둔 채로 토큰이 끝나도 다음 요청이 401을 받으면 같은 계정으로 다시 받아 한 번 더 보낸다', async () => {
    const { app } = await makeApp();
    const device = memoryStore();
    const session = createSession({ store: device.store, send: sendTo(app) });
    const profile = await session.ensure();

    vi.setSystemTime(START + 40 * DAY);
    const me = await session.call<{ profile: { id: string } }>('/me');
    expect(me.profile.id).toBe(profile.id);
  });

  it('서버에 닿지 않으면 끝난 토큰도 그대로 두고 던진다 — 오프라인으로 이어 가고, 다시 닿으면 같은 계정', async () => {
    const { app } = await makeApp();
    const device = memoryStore();
    const profile = await createSession({ store: device.store, send: sendTo(app) }).ensure();
    const kept = device.peek();

    vi.setSystemTime(START + 31 * DAY);
    const offline: Send = async () => {
      throw new TypeError('Network request failed');
    };
    await expect(createSession({ store: device.store, send: offline }).ensure()).rejects.toThrow('Network request failed');
    expect(device.peek()).toEqual(kept);

    const back = await createSession({ store: device.store, send: sendTo(app) }).ensure();
    expect(back.id).toBe(profile.id);
  });

  it('서버 시계가 뒤로 가도 앱을 다시 열면 같은 계정이다', async () => {
    const { app } = await makeApp();
    const device = memoryStore();
    vi.setSystemTime(START + 31 * DAY);
    const profile = await createSession({ store: device.store, send: sendTo(app) }).ensure();
    vi.setSystemTime(START);
    const log: string[] = [];
    const again = await createSession({ store: device.store, send: sendTo(app, log) }).ensure();
    expect(again.id).toBe(profile.id);
    expect(log).not.toContain('/auth/anonymous');
  });

  it('서버가 그 토큰을 다시 받지 않을 때만(다른 서버·지운 계정) 새 익명 계정을 만든다', async () => {
    const old = await makeApp();
    const device = memoryStore();
    const before = await createSession({ store: device.store, send: sendTo(old.app) }).ensure();

    const fresh = await makeApp(); // 데이터가 없는 서버 — 이 토큰의 세션이 없다
    const kept = device.peek()!;
    const log: string[] = [];
    const notices: string[] = [];
    const after = await createSession({
      store: device.store,
      send: sendTo(fresh.app, log),
      confirmFreshStart: async () => {
        notices.push('안내');
      },
    }).ensure();
    expect(log).toEqual(['/me', '/auth/refresh', '/auth/anonymous']);
    expect(after.id).not.toBe(before.id);
    expect(device.peek()?.account).toBe(after.id);
    // 다른 기기가 이어 쓰는 계정이 아니라(invalid_token) 안내는 없다. 옛 토큰은 그래도 남긴다
    expect(notices).toEqual([]);
    expect(device.archived).toEqual([kept]);
  });
});

/** 기다리는 약속 — 안내가 떠 있는 동안을 흉내 낸다 */
function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('백업으로 옮긴 기기 — 자리를 넘긴 토큰이면 알리고, 옛 토큰을 남기고, 새로 시작', () => {
  it('원래 기기가 그새 토큰을 바꿨으면(이틀 뒤) 옮긴 기기는 안내를 띄우고 "새로 시작"을 누른 뒤에야 새 계정을 만든다', async () => {
    const { app, db } = await makeApp();
    const phone = memoryStore();
    const original = await createSession({ store: phone.store, send: sendTo(app) }).ensure('iPhone');
    const adventureId = await writeRecord(app, phone.peek()!.token, '퇴근하고 12시간 푹 잤다');

    // 백업: 키체인 값이 그대로 새 기기로 간다
    const backup = { ...phone.peek()! };
    const restored = memoryStore(backup);

    // 이틀 뒤 원래 기기가 열면서 토큰을 미리 새로 받고 쓴다 → 백업 속 토큰은 자리를 넘긴 토큰
    vi.setSystemTime(START + 2 * DAY);
    expect((await createSession({ store: phone.store, send: sendTo(app) }).ensure('iPhone')).id).toBe(original.id);

    // 옮긴 기기를 처음 연다
    vi.setSystemTime(START + 3 * DAY);
    const order: string[] = [];
    const notice = deferred();
    const opening = createSession({
      store: restored.store,
      send: sendTo(app, order),
      confirmFreshStart: () => {
        order.push('안내');
        return notice.promise;
      },
    }).ensure('iPad');

    // 안내가 떠 있는 동안: 새 계정은 아직 없고, 옛 토큰은 다른 자리에 남았다
    await vi.waitFor(() => expect(order).toContain('안내'));
    expect(order).toEqual(['/auth/refresh', '안내']);
    expect(db.select().from(users).all()).toHaveLength(1);
    expect(restored.archived).toEqual([backup]);

    notice.resolve();
    const fresh = await opening;
    expect(order).toEqual(['/auth/refresh', '안내', '/auth/anonymous']);
    expect(fresh.id).not.toBe(original.id);
    expect(restored.peek()?.account).toBe(fresh.id);
    expect(restored.archived[0]).toEqual({ token: backup.token, account: original.id });

    // 전 계정은 서버에 그대로 — 원래 기기는 같은 계정과 기록으로 이어 간다
    const back = createSession({ store: phone.store, send: sendTo(app) });
    expect((await back.ensure('iPhone')).id).toBe(original.id);
    const list = await back.call<{ adventures: { id: string }[] }>('/adventures');
    expect(list.adventures.map((a) => a.id)).toContain(adventureId);
  });

  it('하루가 안 된 토큰이라도 원래 기기가 바꿔 쓴 지 1분이 지났으면 같은 길이다 (/me 401 → 갱신 거절 → 안내)', async () => {
    const { app } = await makeApp();
    const phone = memoryStore();
    const session = createSession({ store: phone.store, send: sendTo(app) });
    const original = await session.ensure('iPhone');
    const backup = { ...phone.peek()! };

    await session.renew(); // 원래 기기가 토큰을 바꾸고
    await session.call('/me'); // 새 토큰을 쓴다
    vi.setSystemTime(START + 2 * 60 * 1000);

    const order: string[] = [];
    const restored = memoryStore(backup);
    const fresh = await createSession({
      store: restored.store,
      send: sendTo(app, order),
      confirmFreshStart: async () => {
        order.push('안내');
      },
    }).ensure('iPad');
    expect(order).toEqual(['/me', '/auth/refresh', '안내', '/auth/anonymous']);
    expect(fresh.id).not.toBe(original.id);
    expect(restored.archived).toEqual([backup]);
  });

  it('옛 토큰을 남기지 못하면(키체인 오류) 새 계정을 만들지 않고 토큰을 그대로 둔다 — 다음에 다시', async () => {
    const { app, db } = await makeApp();
    const phone = memoryStore();
    await createSession({ store: phone.store, send: sendTo(app) }).ensure();
    const backup = { ...phone.peek()! };
    vi.setSystemTime(START + 2 * DAY);
    await createSession({ store: phone.store, send: sendTo(app) }).ensure();

    const restored = memoryStore(backup);
    const broken = { ...restored.store, archive: async () => Promise.reject(new Error('keychain')) };
    const log: string[] = [];
    await expect(createSession({ store: broken, send: sendTo(app, log), confirmFreshStart: async () => undefined }).ensure()).rejects.toThrow('keychain');
    expect(log).not.toContain('/auth/anonymous');
    expect(restored.peek()).toEqual(backup);
    expect(db.select().from(users).all()).toHaveLength(1);
  });

  it('안내 다리: 화면이 붙기 전에 물어도 붙는 대로 띄우고, "새로 시작"을 눌러야 풀린다', async () => {
    let settled = false;
    const asked = askFreshStart().then(() => {
      settled = true;
    });
    const seen: boolean[] = [];
    const stop = listenFreshStart((open) => seen.push(open));
    expect(seen).toEqual([true]);
    await Promise.resolve();
    expect(settled).toBe(false);
    acceptFreshStart();
    await asked;
    expect(settled).toBe(true);
    expect(seen).toEqual([true, false]);
    stop();
  });

  it('안내 문구는 짧고 풀어쓰기("~있어요")가 없다. 전 기록이 서버에 남고 계정 연결로 되찾는다고 말한다', () => {
    const all = [FRESH_START_COPY.title, ...FRESH_START_COPY.lines, FRESH_START_COPY.button];
    for (const line of all) {
      expect(line).not.toMatch(/있어요|해 봐요|수 있/);
      expect(line.length).toBeLessThanOrEqual(36);
    }
    expect(FRESH_START_COPY.lines.join(' ')).toMatch(/서버에 그대로 남/);
    expect(FRESH_START_COPY.lines.join(' ')).toMatch(/계정 연결/);
  });
});

describe('계정 지우기 뒤 (DELETE /me → session.signOut)', () => {
  it('세션을 지우면 옛 토큰을 남기지 않고, 다음에 열면 바로 새 익명 계정이다', async () => {
    const { app } = await makeApp();
    const device = memoryStore();
    const session = createSession({ store: device.store, send: sendTo(app) });
    const before = await session.ensure('iPhone');
    expect(await session.call('/me', { method: 'DELETE' })).toEqual({ deleted: true });
    await session.signOut();
    expect(device.peek()).toBeNull();
    // 지운 뒤 남은 요청은 새 계정을 만들지 않고 실패한다 — 새 계정은 앱을 새로 올릴 때(ensure)만
    await expect(session.call('/me')).rejects.toMatchObject({ status: 401 });

    const log: string[] = [];
    const after = await createSession({ store: device.store, send: sendTo(app, log) }).ensure('iPhone');
    expect(after.id).not.toBe(before.id);
    expect(log).toEqual(['/auth/anonymous']);
    expect(device.archived).toEqual([]);
  });
});
