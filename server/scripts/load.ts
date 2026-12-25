/**
 * 동시 접속 부하 측정 — 이 기기 안에서만 돈다. 과금 없음, 운영에 닿지 않는다.
 *   npm run load -- --users 200 --seconds 60 --ai fake|mock [--backup] [--migrate] [--history 200] [--latency 1500-4000]
 *
 * 주소를 받는 옵션은 일부러 없다: 서버를 스스로 띄우고(127.0.0.1의 빈 포트, 임시 폴더의 새 DB) 그 서버만 부른다.
 * --ai fake는 이 스크립트 안의 가짜 OpenAI가 정한 지연 뒤에 답한다. server/.env와 셸의 키는 서버에 넘기지 않는다.
 * --backup은 운영 백업과 같은 명령(sqlite3 .backup)을, --migrate는 채울 것이 있는 배포처럼 migrate.js를 도는 중에 세 번 부른다.
 */
import Database from 'better-sqlite3';
import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs, promisify } from 'node:util';

import { AI_CONSENT, shiftIsoDate, STARTER_RECORD_TAG, todayIso } from '../../packages/shared/src/index.js';
import { issueToken } from '../src/auth.js';
import { createDb, runMigrations, type DB } from '../src/db/index.js';
import { adventures, entries, users } from '../src/db/schema.js';
import { createStarterData, ensureCatalog } from '../src/game/starter.js';
import { recordTutorialMark } from '../src/game/tutorial.js';

const text = (value: string) => ({ type: 'string', default: value }) as const;
const flag = { type: 'boolean', default: false } as const;
const { values: opt } = parseArgs({
  options: { users: text('50'), seconds: text('60'), ai: text('fake'), history: text('200'), latency: text('1500-4000'), backup: flag, migrate: flag },
});
const [USERS, SECONDS, HISTORY, LATENCY_MIN, LATENCY_MAX] = [opt.users, opt.seconds, opt.history, ...opt.latency.split('-')].map(Number);
if (![USERS, SECONDS, HISTORY, LATENCY_MIN, LATENCY_MAX].every(Number.isFinite) || !['fake', 'mock'].includes(opt.ai)) {
  throw new Error('--users --seconds --history는 숫자, --latency는 1500-4000 모양, --ai는 fake나 mock');
}

const LOOPBACK = '127.0.0.1';
const SERVER_DIR = path.resolve(import.meta.dirname, '..');
const JWT_SECRET = crypto.randomBytes(24).toString('hex');
/** 지난 기록이 쌓인 계정의 몫 — 프로필 계산(연속 기록·숙련도)은 기록 수만큼 무거워진다 */
const VETERAN_SHARE = 0.2;
/** 앱의 요청 시간 초과 (src/api/client.ts) — 이보다 늦으면 사용자에게는 실패다 */
const [REQUEST_TIMEOUT_MS, SETTLE_TIMEOUT_MS] = [8000, 35_000];
/** 기록 상한은 1분 고정 창에 8건 — 8초 간격이면 창이 어디서 잘려도 넘지 않는다 */
const RECORD_GAP_MS = 8000;
const LINES = ['아침에 한강에서 5km 뛰었다', '회의만 네 개 하고 지쳐서 퇴근했다', '친구랑 저녁 먹고 산책했어요', '집에서 푹 쉬었다', '통기타 연습 30분 했다', '책을 읽다가 일찍 잤다', '아무것도 하기 싫은 하루였다'];

const run = promisify(execFile);
const between = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
const think = () => sleep(between(1000, 4000));

// ── 치우기 — 정상 끝·오류·Ctrl-C 모두 exit를 지난다 ─────────────

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-load-'));
const dbPath = path.join(tmp, 'load.sqlite');
const logPath = path.join(tmp, 'server.log');
const children = new AbortController(); // 자식 프로세스는 모두 이 신호에 걸어 둔다
process.on('exit', () => {
  children.abort();
  fs.rmSync(tmp, { recursive: true, force: true });
});
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => process.exit(130));

// ── 가짜 OpenAI (Responses API) ────────────────────────────────

const STORY = {
  structure: { want: '버스를 타고 싶었다', effort: '힘껏 뛰었다', outcome: '아슬아슬하게 탔다' },
  scene: '떠나는 주전자 기차에 뛰어오름',
  title: '뚜껑 닫히기 직전',
  narrative: ['주전자 기차에 올라서자 등 뒤로 뚜껑이 닫혔어요.', '휘파람이 들리자마자 이끼 정류장까지 뛰어온 참이었어요.'],
  subtitle: '놓칠까 봐 있는 힘껏 달린 날이에요.',
  titleSlot: 'workout',
  shareCardText: '주전자 기차 뚜껑이 닫히기 직전에 올라탔어요.',
  loot: ['workout'],
  heroTheme: 'dawn',
};

/** 능력치 답: 칸마다 단계 숫자, 종류는 done. 글자 하나가 토큰 하나인 logprobs(확신 1)를 붙인다 */
function statsAnswer(keys: string[]) {
  const fixed: Record<string, string | number> = { kind: 'done', health: 3 };
  const json = JSON.stringify(Object.fromEntries(keys.map((key) => [key, fixed[key] ?? pick([0, 0, 1, 2, 3])])));
  return { text: json, logprobs: [...json].map((token) => ({ token, logprob: 0, top_logprobs: [{ token, logprob: 0 }] })) };
}

const fakeOpenAi = http.createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const { model, text: ask } = JSON.parse(raw) as { model: string; text: { format: { name: string; schema: { properties: object } } } };
  await sleep(between(LATENCY_MIN, LATENCY_MAX));
  const answer = ask.format.name === 'haru_stats' ? statsAnswer(Object.keys(ask.format.schema.properties)) : { text: JSON.stringify(STORY) };
  const output = [{ type: 'message', content: [{ type: 'output_text', ...answer }] }];
  res.end(JSON.stringify({ status: 'completed', model, output, usage: { input_tokens: 2500, output_tokens: 300 } }));
});

async function listen(server: http.Server): Promise<number> {
  await once(server.listen(0, LOOPBACK), 'listening');
  return (server.address() as AddressInfo).port;
}
const aiPort = await listen(fakeOpenAi);
const placeholder = http.createServer(); // 빈 포트 번호만 얻고 닫는다
const serverPort = await listen(placeholder);
await once(placeholder.close(), 'close');

// ── 가상 사용자 ─────────────────────────────────────────────────

type Kind = 'read' | 'write' | 'ai' | 'probe';
interface Sample { route: string; kind: Kind; ms: number; status: number | string; veteran: boolean; at: number }
interface User { index: number; veteran: boolean; token: string; lastRecordAt: number }
interface CallOptions { body?: object; id?: string; timeoutMs?: number }
const samples: Sample[] = [];
/** 앱이 저장 성공 응답을 받은 기록 → 그 응답이 말한 별가루. 끝나고 DB와 맞춰 본다 */
const saved = new Map<string, number>();

/** 서버에 한 번 보내고 잰다. 실패하면 null. 답을 못 받으면 status에 까닭(ECONNRESET·TimeoutError …)을 남긴다 */
async function call<T>(user: User, kind: Kind, route: string, { body, id = '', timeoutMs = REQUEST_TIMEOUT_MS }: CallOptions = {}): Promise<T | null> {
  const [method, template] = route.split(' ');
  const started = performance.now();
  let status: number | string;
  let reply: T | null = null;
  try {
    const res = await fetch(`http://${LOOPBACK}:${serverPort}${template.replace(':id', id)}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        'cf-connecting-ip': `10.9.${user.index >> 8}.${user.index & 255}`, // 운영의 터널처럼 사람마다 다른 IP
        ...(user.token ? { Authorization: `Bearer ${user.token}` } : {}),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = await res.text();
    status = res.status;
    if (res.ok) reply = JSON.parse(json) as T;
  } catch (error) {
    const { name, cause } = error as Error & { cause?: { code?: string } };
    status = cause?.code ?? name;
  }
  samples.push({ route: route.split('?')[0], kind, ms: performance.now() - started, status, veteran: user.veteran, at: Date.now() });
  return reply;
}

const today = todayIso();
const PLANS = `GET /me/plans?from=${shiftIsoDate(today, -7)}&to=${shiftIsoDate(today, 14)}`;
const TABS = [PLANS, 'GET /me/quests', 'GET /character', 'GET /feed', 'GET /adventures', 'GET /me'];

/** 한 줄 쓰기 → 먼저 온 결과 → 능력치·번역이 올 때까지 긴 기다림 → 저장(가끔 공유). 앱의 기록 흐름 그대로 */
async function writeRecord(user: User) {
  type Made = { adventure: { id: string; pending?: string[] } };
  await sleep(Math.max(0, user.lastRecordAt + RECORD_GAP_MS - Date.now()));
  user.lastRecordAt = Date.now();
  const body = { id: crypto.randomUUID(), rawText: pick(LINES), date: today, localMin: 600, early: true };
  let made = await call<Made>(user, 'ai', 'POST /adventures/generate', { body, timeoutMs: SETTLE_TIMEOUT_MS });
  if (!made) return;
  const settle = { id: made.adventure.id, timeoutMs: SETTLE_TIMEOUT_MS };
  while (made?.adventure.pending?.length) {
    const wait: string = `GET /adventures/:id/wait?pending=${made.adventure.pending.join(',')}&timeoutMs=20000`;
    made = await call<Made>(user, 'ai', wait, settle);
  }
  const route = `POST /adventures/:id/${Math.random() < 0.15 ? 'share' : 'save'}`;
  const done = await call<{ profileDelta: { currencyGained: number } | null }>(user, 'write', route, settle);
  if (done) saved.set(settle.id, done.profileDelta?.currencyGained ?? 0);
}

/** 화면 하나 열기. 광장이면 가끔 남의 카드에 응원을 보낸다 */
async function open(user: User, route: string) {
  const reply = await call<{ posts?: { id: string; isMine: boolean }[] }>(user, 'read', route);
  const post = route === 'GET /feed' && Math.random() < 0.3 ? reply?.posts?.find((p) => !p.isMine) : undefined;
  if (post) await call(user, 'write', 'POST /feed/:id/reactions', { id: post.id, body: { type: 'cheer' } });
}

async function virtualUser(user: User, until: number) {
  await sleep(between(0, Math.min(10_000, SECONDS * 150))); // 한꺼번에 몰려들지 않고 차례로 앱을 연다
  const isNew = !user.token;
  if (isNew) user.token = (await call<{ token: string }>(user, 'write', 'POST /auth/anonymous', { body: { deviceName: 'load', ageBand: 'adult' } }))?.token ?? '';
  if (!user.token) return;
  // 동의한 사람의 기록만 OpenAI로 간다 — 빼면 가짜 OpenAI를 한 번도 부르지 않고 잰다
  if (opt.ai === 'fake') await call(user, 'write', 'PUT /me/ai-consent', { body: { scope: 'record', granted: true, version: AI_CONSENT.record.version } });
  await open(user, 'GET /me');
  await Promise.all(['GET /adventures', 'GET /feed', 'GET /entries'].map((route) => open(user, route)));
  await Promise.all([PLANS, 'GET /me/quests'].map((route) => open(user, route)));
  for (let round = 0; Date.now() < until; round++) {
    await think();
    await writeRecord(user);
    if (isNew && round === 0) for (const step of ['result', 'plan']) await call(user, 'write', 'POST /me/tutorial', { body: { step } });
    for (let i = 0; i < 2; i++) await think().then(() => open(user, pick(TABS)));
  }
}

// ── DB 준비 — 지난 기록이 쌓인 계정. 숙련도 칸은 비워 두어 서버가 시작하며 채운다 ──

async function seedVeteran(db: DB): Promise<string> {
  const [userId, now] = [crypto.randomUUID(), new Date().toISOString()];
  db.insert(users).values({ id: userId, displayName: '모험가', ageBand: 'adult', createdAt: now, updatedAt: now }).run();
  await createStarterData(db, userId);
  for (const step of ['record', 'result', 'plan'] as const) recordTutorialMark(db, userId, { step });
  const story = {
    title: STORY.title, titleSlot: 'workout', titleBadge: '', shareCardText: STORY.shareCardText, isSaved: true,
    narrativeJson: JSON.stringify(STORY.narrative), statDeltasJson: '[{"key":"health","delta":2,"tone":"gain"}]', lootJson: '[{"id":"workout","quantity":1}]',
  };
  db.transaction((tx) => {
    for (let i = 0; i < HISTORY; i++) {
      const [entryId, date] = [crypto.randomUUID(), shiftIsoDate(today, -Math.floor(i / 2) - 1)];
      const common = { userId, date, createdAt: `${date}T0${i % 10}:00:00.000Z`, updatedAt: now };
      tx.insert(entries).values({ ...common, id: entryId, rawText: pick(LINES) }).run();
      tx.insert(adventures).values({ ...common, ...story, id: crypto.randomUUID(), entryId }).run();
    }
  });
  return issueToken(db, JWT_SECRET, userId);
}

const seed = createDb(`file:${dbPath}`);
runMigrations(seed.db);
await ensureCatalog(seed.db);
const veterans = Math.round(USERS * VETERAN_SHARE);
const crowd: User[] = [];
for (let index = 0; index < USERS; index++) {
  crowd.push({ index, veteran: index < veterans, token: index < veterans ? await seedVeteran(seed.db) : '', lastRecordAt: 0 });
}
seed.sqlite.close();

// ── 진짜 서버를 다른 프로세스로 ───────────────────────────────────

await run('npm', ['run', 'bundle'], { cwd: SERVER_DIR });
const env = {
  PATH: process.env.PATH, TZ: process.env.TZ, NODE_ENV: 'production' as const, JWT_SECRET, TRUST_PROXY: 'true',
  DOTENV_CONFIG_PATH: path.join(tmp, 'no.env'), // server/.env(실제 키가 있을 수 있다)를 읽지 않게
  HOST: LOOPBACK, PORT: String(serverPort), DATABASE_URL: `file:${dbPath}`,
  PLAZA_PHOTO_DIR: path.join(tmp, 'photos'), AVATAR_DIR: path.join(tmp, 'avatars'), AVATAR_SELFIE: 'off', JEV_PROVIDER: 'off',
  ...(opt.ai === 'mock'
    ? { LLM_PROVIDER: 'mock', STAT_DECIDER: 'keyword' }
    : { LLM_PROVIDER: 'openai', OPENAI_API_KEY: 'fake', OPENAI_BASE_URL: `http://${LOOPBACK}:${aiPort}`, OPENAI_DAILY_BUDGET_USD: '1000000', OPENAI_DAILY_RECORDS_PER_USER: '1000000' }),
};
const log = fs.openSync(logPath, 'w');
const startedAt = Date.now();
const server = spawn('node', ['dist/index.js'], { cwd: SERVER_DIR, env, stdio: ['ignore', log, log], signal: children.signal, killSignal: 'SIGKILL' });
server.on('error', () => {}); // 치울 때의 AbortError
let stopping = false;
server.on('exit', (code) => {
  if (stopping) return;
  console.error(`서버가 도중에 끝났어요 (코드 ${code})\n${fs.readFileSync(logPath, 'utf8').slice(-2000)}`);
  process.exit(1);
});
while (!(await fetch(`http://${LOOPBACK}:${serverPort}/health`).then((r) => r.ok, () => false))) await sleep(50);
console.log(`부하: ${USERS}명(지난 기록 ${HISTORY}건 계정 ${veterans}명) · ${SECONDS}초 · AI ${opt.ai}${opt.ai === 'fake' ? ` ${opt.latency}ms` : ''} · 서버 켜지는 데 ${Date.now() - startedAt}ms`);

// ── 달리기 ──────────────────────────────────────────────────────

/** ps의 rss(KB)와 쓴 CPU 시간([[일-]시:]분:초) */
async function usage() {
  const { stdout } = await run('ps', ['-o', 'rss=,time=', '-p', String(server.pid)]);
  const [rss, time] = stdout.trim().split(/\s+/);
  const cpu = time.replace('-', ':').split(':').reverse().reduce((sum, part, i) => sum + Number(part) * [1, 60, 3600, 86_400][i], 0);
  return { rssMb: Number(rss) / 1024, cpu };
}

const loadBefore = os.loadavg();
const clientLag = monitorEventLoopDelay({ resolution: 10 });
clientLag.enable();
const atBegin = await usage();
const begin = Date.now();
const until = begin + SECONDS * 1000;
let [running, peakRssMb] = [true, atBegin.rssMb];

/** 0.1초마다 /health — DB를 안 쓰는 가장 싼 요청이라 이벤트 루프가 막힌 시간이 그대로 보인다 */
async function probe() {
  const user: User = { index: 60_000, veteran: false, token: '', lastRecordAt: 0 };
  while (running) await Promise.all([call(user, 'probe', 'GET /health', { timeoutMs: SETTLE_TIMEOUT_MS }), sleep(100)]);
}
async function watchMemory() {
  for (; running; await sleep(1000)) peakRssMb = Math.max(peakRssMb, (await usage()).rssMb);
}

async function backup(copy: string) {
  await run('sqlite3', [dbPath, `.backup '${copy}'`], { signal: children.signal });
  const { stdout } = await run('sqlite3', [copy, 'PRAGMA integrity_check;'], { signal: children.signal });
  if (stdout.trim() !== 'ok') throw new Error(`무결성 검사 ${stdout.trim()}`);
  return `${(fs.statSync(copy).size / 1e6).toFixed(1)}MB, 무결성 ok`;
}
/** 지난 기록의 숙련도 칸을 비우고 migrate.js를 부른다 — 한 트랜잭션으로 다시 채우는 동안 쓰기 잠금을 쥔다 */
async function migrate() {
  const other = new Database(dbPath);
  const { changes } = other.prepare('update adventures set skill_gains_json = null where created_at < ?').run(today);
  other.close();
  await run('node', ['dist/migrate.js'], { cwd: SERVER_DIR, env, signal: children.signal });
  return `기록 ${changes}건 다시 채움`;
}
/** 도는 중에 다른 프로세스가 같은 DB를 만진 결과 */
const checks: [line: string, ok: boolean][] = [];
async function disturb() {
  for (let i = 1; i <= 3; i++) {
    await sleep(begin + SECONDS * 250 * i - Date.now());
    for (const [on, name, job] of [[opt.backup, '백업', () => backup(path.join(tmp, `backup-${i}.sqlite`))], [opt.migrate, '마이그레이션', migrate]] as const) {
      if (!on) continue;
      const started = performance.now();
      const [result, ok] = await job().then((r) => [r, true] as const, (e: unknown) => [/SQLITE_\w+/.exec(String(e))?.[0] ?? String(e).slice(0, 300), false] as const);
      checks.push([`${name} ${Math.round(performance.now() - started)}ms, ${result}`, ok]);
    }
  }
}

const helpers = Promise.all([probe(), watchMemory()]);
await Promise.all([disturb(), ...crowd.map((user) => virtualUser(user, until))]);
const [atEnd, elapsed] = [await usage(), (Date.now() - begin) / 1000];
running = false;
await helpers;
stopping = true;
server.kill('SIGTERM');
await once(server, 'exit');

// ── 결과표 ──────────────────────────────────────────────────────

const row = (cells: string[]) => console.log(cells.map((c, i) => (i === 0 ? c.padEnd(28) : c.padStart(7))).join(' '));
function quantiles(list: Sample[], ...points: number[]) {
  const sorted = list.map((s) => s.ms).sort((a, b) => a - b);
  return points.map((q) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))]?.toFixed(1) ?? '-');
}
const TITLES: Record<Kind, string> = { read: '읽기', write: '쓰기', ai: 'AI를 기다리는 요청', probe: '이벤트 루프 (0.1초마다)' };
for (const [kind, title] of Object.entries(TITLES)) {
  row([`\n${title}`, 'count', 'p50', 'p95', 'p99', 'max', 'p95*', ' status']);
  const inKind = samples.filter((s) => s.kind === kind);
  for (const route of [...new Set(inKind.map((s) => s.route))].sort()) {
    const list = inKind.filter((s) => s.route === route);
    const statuses = [...new Set(list.map((s) => s.status))].map((status) => `${status}×${list.filter((s) => s.status === status).length}`);
    row([route, String(list.length), ...quantiles(list, 0.5, 0.95, 0.99, 1), ...quantiles(list.filter((s) => s.veteran), 0.95), ` ${statuses.join(' ')}`]);
  }
}
console.log(`(ms, p95*는 지난 기록 ${HISTORY}건 계정만)\n`);

const count = (match: (s: Sample) => boolean) => samples.filter(match).length;
const errors = {
  '답 없음': count((s) => typeof s.status === 'string'),
  '5xx': count((s) => Number(s.status) >= 500),
  '429 상한': count((s) => s.status === 429),
  '그 밖의 4xx': count((s) => Number(s.status) >= 400 && Number(s.status) < 500 && s.status !== 429),
  'SQLITE_BUSY 로그': fs.readFileSync(logPath, 'utf8').match(/SQLITE_BUSY|database is locked/g)?.length ?? 0,
};
const cpu = ((atEnd.cpu - atBegin.cpu) / elapsed) * 100;
const load = (avg: number[]) => avg.map((n) => n.toFixed(1)).join(' ');
console.log(`오류: ${Object.entries(errors).map(([name, n]) => `${name} ${n}`).join(' · ')}`);
console.log(`처리: ${(count((s) => s.kind !== 'probe' && s.at <= until) / SECONDS).toFixed(1)} 요청/초 · 서버 CPU ${cpu.toFixed(0)}%(코어 하나 기준) · RSS 처음 ${atBegin.rssMb.toFixed(0)}MB 최고 ${peakRssMb.toFixed(0)}MB`);
console.log(`이 기기: 부하 평균 ${load(loadBefore)} → ${load(os.loadavg())} (코어 ${os.cpus().length}) · 부하기 이벤트 루프 지연 p99 ${(clientLag.percentile(99) / 1e6).toFixed(1)}ms`);

// ── 기록이 하나도 사라지지 않았는지 — 서버를 끈 뒤 DB를 따로 열어 본다 ──

const after = new Database(dbPath, { readonly: true });
const mine = `from adventures a join entries e on e.id = a.entry_id
  where a.created_at >= '${new Date(startedAt).toISOString()}' and e.activity_tags_json not like '%${STARTER_RECORD_TAG}%'`;
const value = (query: string) => after.prepare(query).pluck().get();
const inDb = new Set(after.prepare(`select a.id ${mine} and a.is_saved = 1`).pluck().all());
const lost = [...saved.keys()].filter((id) => !inDb.has(id)).length;
const seenStardust = [...saved.values()].reduce((a, b) => a + b, 0);
const stardust = value('select sum(stardust) from profiles');
const unfinished = value(`select count(*) ${mine} and (a.stats_pending or a.story_pending)`);
const integrity = value('pragma integrity_check');
const orphans = after.prepare('pragma foreign_key_check').all().length;
const by = (column: string) => value(`select group_concat(k || ' ' || n, ', ') from (select ifnull(${column}, '없음') k, count(*) n ${mine} group by k)`);
console.log(`DB: ${(fs.statSync(dbPath).size / 1e6).toFixed(1)}MB · 이야기 ${by('a.generated_by')} · 능력치 ${by("json_extract(a.stat_decision_json, '$.decidedBy')")}\n`);
checks.push(
  [`저장: 앱이 본 성공 ${saved.size}건, DB ${inDb.size}건, DB에 없는 것 ${lost}건`, saved.size === inDb.size && lost === 0],
  [`별가루: 앱이 본 합 ${seenStardust}, DB 합 ${stardust}`, stardust === seenStardust],
  [`번역·능력치를 채우다 만 기록 ${unfinished}건`, unfinished === 0],
  [`integrity_check ${integrity}`, integrity === 'ok'],
  [`foreign_key_check ${orphans}건`, orphans === 0],
);
for (const [line, ok] of checks) console.log(`${ok ? 'OK  ' : '실패'} ${line}`);
after.close();
process.exit(checks.some(([, ok]) => !ok) || Object.values(errors).some((n) => n > 0) ? 1 : 0);
