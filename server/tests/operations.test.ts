import { sql } from 'drizzle-orm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { todayIso } from '../../packages/shared/src/index.js';
import { createApp, type AppDeps } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { ensureCatalog } from '../src/game/starter.js';
import { OpenAiBudget } from '../src/llm/budget.js';
import { FallbackProvider } from '../src/llm/index.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import type { AdventureGenerationInput, AdventureGenerationProvider } from '../src/llm/provider.js';
import { Operations, OPS_LIMITS, type OperationsOptions } from '../src/ops/operations.js';
import { errorKind, errorTrace } from '../src/ops/safeLog.js';
import { createSite, loadWebBuild } from '../src/web.js';
import { AGREED, agreeToAi, REAL_RECIPIENTS } from './aiConsentHelper.js';

/** 운영 상태와 로그 (docs/OPERATIONS.md "상태 점검") — 한도를 넘으면 실패로 바뀌고, 원문·닉네임·토큰은 어디에도 나가지 않는다 */

const ADMIN = 'admin-token-for-tests-0123456789';
const NOW = Date.parse('2026-12-25T03:00:00Z');
const MIN = 60_000;
const HOUR = 60 * MIN;
const iso = (ms: number) => new Date(ms).toISOString();

const dirs: string[] = [];
const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-ops-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

async function freshDb() {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  return db;
}

const healthyHost = (at = NOW) => ({
  live: { commit: 'a'.repeat(40), since: iso(at - 24 * HOUR) },
  lastAttempt: { at: iso(at - 24 * HOUR), commit: 'a'.repeat(40), result: 'succeeded', failedStep: null as string | null },
  lastBackup: { at: iso(at - 8 * HOUR) } as { at: string } | null,
  lastCheck: { at: iso(at - 2 * MIN), ok: true },
});

async function setup(options: Partial<OperationsOptions> & { host?: unknown } = {}) {
  const db = options.db ?? (await freshDb());
  const dir = tempDir();
  const clock = { ms: NOW };
  const lines: string[] = [];
  const statusFile = path.join(dir, 'status.json');
  const writeHost = (host: unknown) => fs.writeFileSync(statusFile, JSON.stringify(host));
  writeHost(options.host ?? healthyHost());
  const incidentFile = path.join(dir, 'ops-incidents.jsonl');
  const ops = new Operations({
    db,
    dataDir: dir,
    deployStatusFile: statusFile,
    incidentFile,
    clock: () => clock.ms,
    freeBytes: () => 100 * 2 ** 30,
    log: (line) => lines.push(line),
    ...options,
  });
  return { db, dir, clock, lines, ops, writeHost, incidentFile, statusFile };
}

describe('한도를 넘으면 상태가 실패로 바뀌고 기록이 남는다', () => {
  it('아무 일도 없으면 정상이고 아무것도 남기지 않는다', async () => {
    const { ops, lines, incidentFile } = await setup();
    for (let i = 0; i < 100; i++) ops.request(200);
    expect(ops.check()).toMatchObject({ ok: true, issues: [] });
    expect(lines).toEqual([]);
    expect(fs.existsSync(incidentFile)).toBe(false);
  });

  it('5xx: 10분에 3건 이상이면서 5% 이상일 때만 — 창이 지나면 회복한다', async () => {
    const { ops, clock, lines } = await setup();
    for (let i = 0; i < 100; i++) ops.request(200);
    for (let i = 0; i < 5; i++) ops.request(500);
    expect(ops.check().issues, '105건 중 5건은 5%가 안 된다').toEqual([]);
    ops.fault(); // 응답 뒤 이어서 하는 일의 실패도 센다
    expect(ops.check()).toMatchObject({ ok: false, issues: ['server_errors'], http: { requests: 106, errors: 6 } });
    clock.ms += OPS_LIMITS.windowMin * MIN;
    expect(ops.check()).toMatchObject({ ok: true, http: { requests: 0, errors: 0 } });
    expect(lines).toEqual(['[ops] 상태 실패: server_errors', '[ops] 상태 회복']);
  });

  it('사람이 적을 때: 4건 중 3건이 5xx여도 걸리고, 2건은 걸리지 않는다', async () => {
    const { ops } = await setup();
    ops.request(200);
    ops.request(502);
    ops.request(500);
    expect(ops.check().ok).toBe(true);
    ops.request(500);
    expect(ops.check().issues).toEqual(['server_errors']);
  });

  it('AI: 잔액 소진·키 거절은 한 번에, 시간 초과는 내리 세 번이면 — 성공하면 풀린다', async () => {
    const { ops } = await setup();
    ops.aiCall('openai_story', 'quota');
    expect(ops.check().issues).toEqual(['ai_openai_story']);
    ops.aiCall('openai_story', null);
    expect(ops.check().ok).toBe(true);
    ops.aiCall('jev_stats', 'timeout');
    ops.aiCall('jev_stats', 'timeout');
    expect(ops.check().ok).toBe(true);
    ops.aiCall('jev_stats', 'http');
    expect(ops.check()).toMatchObject({
      issues: ['ai_jev_stats'],
      ai: { jev_stats: { hour: { calls: 3, failures: { timeout: 2, http: 1 } }, last: { failure: 'http' } } },
    });
  });

  it('AI: 띄엄띄엄 실패해도 한 시간에 다섯 번이면서 넷에 하나면 걸리고, 한 시간 뒤에는 풀린다', async () => {
    const { ops, clock } = await setup();
    for (let i = 0; i < 5; i++) for (const failure of ['timeout', null, null]) ops.aiCall('openai_story', failure);
    expect(ops.check().issues).toEqual(['ai_openai_story']);
    clock.ms += HOUR;
    ops.aiCall('openai_story', null);
    // 5xx·AI와 상관없는 배포 상태 파일은 새로 쓰인 것으로 친다
    expect(ops.check().issues.filter((i) => i.startsWith('ai_'))).toEqual([]);
  });

  it('AI: 쓴 사람의 글·사진 때문인 거절은 몇 번이든 걸리지 않고, 하루 지난 실패는 남지 않는다', async () => {
    const { ops, clock } = await setup();
    const ai = () => ops.check().issues.filter((i) => i.startsWith('ai_'));
    for (let i = 0; i < 20; i++) for (const kind of ['refused', 'rejected']) ops.aiCall('openai_story', kind);
    expect(ai()).toEqual([]);
    expect(ops.check().ai.openai_story.hour.failures).toEqual({ refused: 20, rejected: 20 });
    ops.aiCall('openai_image', 'quota');
    ops.aiCall('openai_image', 'refused'); // 거절이 잔액 소진을 가리지도 않는다
    expect(ai()).toEqual(['ai_openai_image']);
    clock.ms += 25 * HOUR;
    expect(ai()).toEqual([]);
  });

  it('비용: 오늘 쓴 돈이 하루 한도에 닿으면 실패, 한국 시간 자정에 풀린다. 이번 달 합도 보여 준다', async () => {
    const db = await freshDb();
    const clock = { ms: NOW };
    const budget = new OpenAiBudget(db, { recordsPerUser: 30, dailyMicroUsd: 5_000_000 }, () => clock.ms, () => {});
    const { ops } = await setup({ db, budget, clock: () => clock.ms, deployStatusFile: undefined });
    budget.spend(4_999_999);
    expect(ops.check()).toMatchObject({ ok: true, cost: { day: '2026-12-25', todayUsd: 4.999999, limitUsd: 5 } });
    budget.spend(1);
    expect(ops.check()).toMatchObject({ ok: false, issues: ['budget'] });
    clock.ms = Date.parse('2026-12-25T15:00:00Z');
    budget.spend(1_000_000);
    expect(ops.check()).toMatchObject({ ok: true, cost: { day: '2026-12-26', todayUsd: 1, monthUsd: 6 } });
  });

  it('비용: 한도를 0으로 두어 OpenAI를 쓰지 않는 것은 실패가 아니다', async () => {
    const db = await freshDb();
    const budget = new OpenAiBudget(db, { recordsPerUser: 30, dailyMicroUsd: 0 }, () => NOW, () => {});
    const { ops } = await setup({ db, budget });
    expect(ops.check()).toMatchObject({ ok: true, cost: { limitUsd: 0 } });
  });

  it('디스크·DB: 여유가 5GiB 아래이거나 잴 수 없으면, DB가 답하지 않으면', async () => {
    let free = 5 * 2 ** 30;
    const { ops } = await setup({
      freeBytes: () => {
        if (free < 0) throw new Error('statfs');
        return free;
      },
    });
    expect(ops.check().ok).toBe(true);
    free -= 1;
    expect(ops.check().issues).toEqual(['disk']);
    free = -1;
    expect(ops.check().issues).toEqual(['disk']);

    const { db, sqlite } = createDb(':memory:');
    runMigrations(db);
    const broken = await setup({ db });
    sqlite.close();
    expect(broken.ops.check().issues).toEqual(['database']);
    expect(broken.ops.detail()).toMatchObject({ issues: ['database'], records24h: null });
  });

  const hosts: [string, (h: ReturnType<typeof healthyHost>) => unknown, string[]][] = [
    ['백업이 30시간 넘게 없음', (h) => ({ ...h, lastBackup: { at: iso(NOW - 31 * HOUR) } }), ['backup']],
    ['백업이 한 번도 없음', (h) => ({ ...h, lastBackup: null }), ['backup']],
    ['마지막 배포 실패', (h) => ({ ...h, lastAttempt: { ...h.lastAttempt, result: 'failed', failedStep: 'build' } }), ['deploy']],
    ['되돌린 배포', (h) => ({ ...h, lastAttempt: { ...h.lastAttempt, result: 'rolled-back', failedStep: 'health' } }), ['deploy']],
    ['배포 확인이 멈춤', (h) => ({ ...h, lastCheck: { at: iso(NOW - 2 * HOUR), ok: true } }), ['deploy_check']],
    ['저장소를 못 받음', (h) => ({ ...h, lastCheck: { ...h.lastCheck, ok: false } }), ['deploy_check']],
    ['상태 파일이 깨짐', () => 'oops', ['deploy_status']],
  ];
  for (const [name, change, issues] of hosts) {
    it(`배포 상태 파일: ${name} → ${issues.join()}`, async () => {
      const { ops, writeHost } = await setup();
      writeHost(change(healthyHost()));
      expect(ops.check().issues).toEqual(issues);
    });
  }

  it('사건 파일: 바뀔 때만 한 줄, 서버를 다시 켜도 남고, 못 써도 상태 점검은 이어진다', async () => {
    const first = await setup();
    first.writeHost({ ...healthyHost(), lastBackup: null });
    first.ops.check();
    first.ops.check();
    first.writeHost(healthyHost());
    first.ops.check();
    const again = new Operations({ db: first.db, incidentFile: first.incidentFile, clock: () => NOW });
    expect(again.detail().incidents).toEqual([
      { at: iso(NOW), ok: true, issues: [] },
      { at: iso(NOW), ok: false, issues: ['backup'] },
    ]);

    // 다시 켜도 이어지는 문제는 새로 적지 않고, 꺼진 사이 풀린 것은 회복으로 적는다. 죽은 것도 남는다
    first.writeHost({ ...healthyHost(), lastBackup: null });
    const reopen = () => new Operations({ db: first.db, deployStatusFile: first.statusFile, incidentFile: first.incidentFile, clock: () => NOW, log: () => {} });
    const history = () => reopen().detail().incidents.map((i) => i.issues.join() || 'ok').reverse();
    reopen().check();
    expect(history()).toEqual(['backup', 'ok', 'backup']);
    first.writeHost(healthyHost());
    expect(history()).toEqual(['backup', 'ok', 'backup', 'ok']);
    reopen().crashed();
    expect(history()).toEqual(['backup', 'ok', 'backup', 'ok', 'crash', 'ok']);

    const full = await setup({ incidentFile: '/no/such/dir/incidents.jsonl', freeBytes: () => 0 });
    expect(full.ops.check().issues).toEqual(['disk']);
    expect(full.lines).toEqual(['[ops] 상태 실패: disk', '[ops] 사건 파일을 쓰지 못함: Error ENOENT']);
  });
});

describe('GET /status와 GET /admin/status', () => {
  async function app(over: Partial<AppDeps> = {}) {
    const s = await setup();
    const api = createApp({
      db: s.db,
      jwtSecret: 'test-secret-1234',
      corsOrigin: '*',
      provider: new MockAdventureProvider(),
      quiet: true,
      rateLimits: false,
      adminToken: ADMIN,
      ops: s.ops,
      ...over,
    });
    return { ...s, api };
  }

  it('공개 상태는 되는지와 시각만. 실패면 503이고 까닭은 말하지 않는다. /health는 그대로 200', async () => {
    const { api, ops } = await app();
    const ok = await api.request('/status');
    expect([ok.status, await ok.json()]).toEqual([200, { ok: true, checkedAt: iso(NOW) }]);
    ops.aiCall('openai_story', 'quota');
    const bad = await api.request('/status');
    expect([bad.status, await bad.json()]).toEqual([503, { ok: false, checkedAt: iso(NOW) }]);
    expect((await api.request('/health')).status).toBe(200);
  });

  it('셀카를 닫아 두면(503) 여러 번 눌러도 서버 오류로 세지 않고, 못 쓰는 그림은 이미지 실패로 센다', async () => {
    const photo = fs.readFileSync(new URL('./fixtures/plaza-48x32.jpg', import.meta.url)).toString('base64');
    const tap = async (over: Partial<AppDeps>) => {
      const s = await app({ avatarDir: tempDir(), ...over });
      const { token, user } = (await (await s.api.request('/auth/anonymous', { method: 'POST' })).json()) as { token: string; user: { id: string } };
      agreeToAi(s.db, user.id, 'selfie');
      const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
      const send = () => s.api.request('/me/avatar/selfie', { method: 'POST', headers, body: JSON.stringify({ data: photo }) });
      return { ...s, send };
    };
    const closed = await tap({ avatarGenerator: null });
    for (let i = 0; i < 5; i++) expect((await closed.send()).status).toBe(503);
    expect(closed.ops.check()).toMatchObject({ ok: true, http: { requests: 6, errors: 0 } });

    const image = async () => ({ png: Buffer.from('그림이 아니다'), model: 'fake', costMicro: 64_000, latencyMs: 1 });
    const useless = await tap({ avatarGenerator: { recipients: REAL_RECIPIENTS.openai, available: () => true, generateSheet: image, generateCoat: image } });
    expect((await useless.send()).status).toBe(202);
    await useless.ops.drain(5_000); // 서버를 끌 때처럼 그리던 일을 기다린다
    expect(useless.ops.check().ai.openai_image.hour).toEqual({ calls: 1, failures: { invalid: 1 } });
  });

  it('자세한 상태는 운영자 토큰이 있어야 하고, 토큰이 없는 서버에는 경로가 없다', async () => {
    const { api } = await app();
    const auth = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });
    expect((await api.request('/admin/status')).status).toBe(401);
    expect((await api.request('/admin/status', auth(`${ADMIN.slice(0, -1)}x`))).status).toBe(401);
    expect((await api.request('/admin/status', auth(ADMIN))).status).toBe(200);
    const { api: closed } = await app({ adminToken: undefined });
    expect((await closed.request('/admin/status', auth(ADMIN))).status).toBe(404);
  });

  it('운영 주소에서는 터널을 거친 요청이면 토큰이 맞아도 404', async () => {
    const { api, dir } = await app();
    fs.writeFileSync(path.join(dir, 'index.html'), '<html></html>');
    const site = createSite(api, loadWebBuild(dir));
    const headers = { Authorization: `Bearer ${ADMIN}` };
    expect((await site.request('/api/admin/status', { headers })).status).toBe(200);
    expect((await site.request('/api/admin/status', { headers: { ...headers, 'cf-connecting-ip': '1.2.3.4' } })).status).toBe(404);
    expect((await site.request('/api/status', { headers: { 'cf-connecting-ip': '1.2.3.4' } })).status).toBe(200);
  });
});

// ── 새어 나가지 않는지 ──────────────────────────────────────

const RAW = '카나리아원문 회사에서 울었다';
const NICK = '카나리아닉네임';
const CODE = 'canaryInviteCode42';
const KEY = 'sk-canary-key-value';

/** 원문·닉네임·키를 오류 message와 이름에 담아 던지는 프로바이더 (클라이언트·라이브러리가 그럴 수 있다) */
class LeakyProvider implements AdventureGenerationProvider {
  readonly name = 'openai' as const;
  readonly storyOnly = true;
  readonly recipients = REAL_RECIPIENTS.openai;
  async generate(input: AdventureGenerationInput): Promise<never> {
    const error = new Error(`bad header ${KEY}\n    at ${input.profile.displayName} ${input.rawText}`, {
      cause: Object.assign(new TypeError(input.rawText), { code: `E ${input.rawText}` }),
    });
    error.name = input.rawText;
    throw error;
  }
}

describe('기록 원문·닉네임·토큰은 로그와 상태에 나가지 않는다', () => {
  it('오류의 종류와 코드 위치만 남긴다', () => {
    const cause = Object.assign(new Error(`UNIQUE failed: ${RAW}`), { name: 'SqliteError', code: 'SQLITE_BUSY' });
    const error = Object.assign(new Error(`Failed query\nparams: ${RAW}\n    at ${NICK}`, { cause }), { name: 'DrizzleQueryError' });
    expect(errorKind(error)).toBe('DrizzleQueryError < SqliteError SQLITE_BUSY');
    expect(errorKind('문자열을 던졌다')).toBe('unknown');
    const trace = errorTrace(error);
    expect(trace).toContain('operations.test.ts');
    expect(trace).not.toMatch(new RegExp(`${RAW}|${NICK}`));
  });

  it('가입부터 기록·초대·DB 오류까지 한 바퀴 돌려도 로그·상태·사건 파일에 없다', async () => {
    const out: string[] = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
        out.push(args.map((a) => (a instanceof Error ? `${a.stack} ${JSON.stringify(a)}` : String(a))).join(' '));
      });
    }
    const s = await setup({ log: undefined });
    const api = createApp({
      db: s.db,
      jwtSecret: 'test-secret-1234',
      corsOrigin: '*',
      provider: new FallbackProvider(new LeakyProvider(), new MockAdventureProvider()),
      statDecider: {
        recipients: REAL_RECIPIENTS.openai,
        decide: async (input) => {
          throw new Error(`${KEY} ${input.rawText}`);
        },
      },
      rateLimits: false,
      adminToken: ADMIN,
      features: { social: true },
      ops: s.ops,
    });
    const call = async (method: string, url: string, token?: string, body?: unknown) =>
      api.request(url, {
        method,
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

    const { token, user } = (await (await call('POST', '/auth/anonymous')).json()) as { token: string; user: { id: string } };
    agreeToAi(s.db, user.id);
    await call('PUT', '/me/profile', token, { displayName: NICK });
    for (const early of [false, true]) {
      const made = await call('POST', '/adventures/generate', token, { rawText: RAW, date: todayIso(), early, consent: AGREED });
      expect(made.status).toBe(201);
      const { adventure } = (await made.json()) as { adventure: { id: string } };
      expect((await call('POST', `/adventures/${adventure.id}/save`, token)).status).toBe(200);
      await call('GET', `/adventures/${adventure.id}?q=${encodeURIComponent(RAW)}`, token);
    }
    await call('GET', `/invites/${CODE}`, token);
    await call('POST', `/invites/${CODE}/accept`, token);
    await call('GET', `/${encodeURIComponent(NICK)}`, `${token}x`);

    // DB가 거절하면 drizzle 오류의 message에 SQL 값이 그대로 들어간다
    s.db.run(sql.raw(`create trigger no_entry before insert on entries begin select raise(abort, '${RAW}'); end`));
    s.db.run(sql.raw(`create trigger no_name before update on users begin select raise(abort, '${NICK}'); end`));
    for (let i = 0; i < 3; i++) {
      expect((await call('POST', '/adventures/generate', token, { rawText: RAW, date: todayIso(), consent: AGREED })).status).toBe(500);
    }
    expect((await call('PUT', '/me/profile', token, { displayName: NICK })).status).toBe(500);

    const detail = await (await call('GET', '/admin/status', ADMIN)).text();
    const seen = [out.join('\n'), detail, await (await call('GET', '/status')).text(), fs.readFileSync(s.incidentFile, 'utf8')].join('\n');
    // 로그가 비어서 통과한 것이 아님을 먼저 본다
    expect(seen).toContain('POST /adventures/generate 201');
    expect(seen).toContain('GET /invites/:code');
    expect(seen).toMatch(/\[llm\] openai 프로바이더 실패 → mock 폴백: Error < TypeError/);
    expect(seen).toContain('SQLITE_CONSTRAINT_TRIGGER');
    expect(JSON.parse(detail)).toMatchObject({ ok: false, issues: ['server_errors'], records24h: { story: { mock: 2 } } });
    for (const secret of [RAW, '카나리아', encodeURIComponent('카나리아'), CODE, KEY, token, token.split('.')[2], ADMIN, user.id]) {
      expect(seen, secret).not.toContain(secret);
    }
  });
});
