import Database from 'better-sqlite3';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { shiftIsoDate, todayIso } from '../../packages/shared/src/index.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { CLEAN_GAP_MS, cleanResidue, ResidueCleaner } from '../src/db/residue.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { Operations } from '../src/ops/operations.js';
import { afterTerms } from './helpers/terms.js';

/**
 * 지운 계정의 글자가 DB 파일·WAL·새 백업에 남지 않는지 (server/src/db/residue.ts).
 * 줄이 없어졌는지가 아니라 파일의 바이트를 본다. 찾는 글자는 지우기 전에 그 사람 줄에서 모은다 —
 * 표나 칸이 늘어도 이 시험이 따라간다.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
type Sqlite = Database.Database;

const SERVER_DIR = path.resolve(import.meta.dirname, '..');
const PNG = fs.readFileSync(path.join(SERVER_DIR, 'tests/fixtures/plaza-16x16.png'));
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-residue-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const tablesOf = (sqlite: Sqlite) =>
  (sqlite.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%'").all() as { name: string }[]).map((t) => t.name);
const rowsOf = (sqlite: Sqlite, table: string) => sqlite.prepare(`select * from "${table}"`).all() as Record<string, unknown>[];
/** 모든 표의 모든 줄 — 비우기가 자료를 바꾸지 않았는지 견준다 */
const contents = (sqlite: Sqlite) => Object.fromEntries(tablesOf(sqlite).map((t) => [t, rowsOf(sqlite, t)]));

/** 이 사람 id가 든 줄의 번호(UUID)와 시험이 심은 표식 가운데, 다른 줄에는 없는 것 */
function traces(sqlite: Sqlite, userId: string): string[] {
  const mine: string[] = [];
  const others: string[] = [];
  for (const table of tablesOf(sqlite)) {
    for (const row of rowsOf(sqlite, table)) {
      const text = JSON.stringify(row);
      (text.includes(userId) ? mine : others).push(text);
    }
  }
  const words = (texts: string[]) => new Set(texts.flatMap((t) => [...(t.match(UUID) ?? []), ...(t.match(/표식[가-힣]+\d*끝/g) ?? [])]));
  const kept = words(others);
  return [...words(mine)].filter((w) => !kept.has(w));
}

/** 이 글자들 가운데 파일(과 그 -wal·-journal)의 바이트에 있는 것 */
function found(file: string, words: string[]): string[] {
  const bytes = ['', '-wal', '-journal'].map((ext) => (fs.existsSync(file + ext) ? fs.readFileSync(file + ext) : Buffer.alloc(0)));
  return words.filter((w) => bytes.some((b) => b.includes(w)));
}

/** 표식을 넣은 여러 사람이 쓰는 앱. secureDelete·clean을 끄면 고치기 전과 같다 */
async function world({ fixed, clock }: { fixed: boolean; clock?: () => number }) {
  const { db, sqlite, dbPath } = createDb(`file:${path.join(dir, 'haru.sqlite')}`);
  if (!fixed) sqlite.pragma('secure_delete = OFF');
  runMigrations(db);
  await ensureCatalog(db);
  const cleaner = new ResidueCleaner(sqlite, { log: () => {} });
  const app = createApp({
    db,
    jwtSecret: 'residue-test-secret',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
    features: { social: true },
    plazaPhotoDir: path.join(dir, 'photos'),
    avatarDir: path.join(dir, 'avatars'),
    onDeleted: fixed ? () => cleaner.request() : undefined,
    clock,
  });
  const signUp = async () => {
    // 시행일부터는 나이 구간이 없으면 공유·광장 글이 막힌다 (그 전에는 서버가 이 값을 버린다)
    const { token, user } = (await (await app.request('/auth/anonymous', { method: 'POST', body: JSON.stringify({ ageBand: 'adult' }) })).json()) as Json;
    const call = async (method: string, url: string, body?: unknown) => {
      const res = await app.request(url, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const json = (await res.json()) as Json;
      expect(res.status, `${method} ${url} ${JSON.stringify(json)}`).toBeLessThan(300);
      return json;
    };
    return { id: user.id as string, call };
  };
  type Person = Awaited<ReturnType<typeof signUp>>;

  /** 이름·기록·공유·계획·광장 글(사진·연락처)·댓글까지 이 사람 이름이 든 표식으로 */
  const live = async (p: Person, tag: string) => {
    await p.call('PUT', '/me/profile', { displayName: `표식이름${tag}끝` });
    for (let i = 0; i < 4; i++) {
      const rawText = `한강에서 뛰었다 표식원문${tag}${i}끝 ${'바람이 불었다 '.repeat(i * 40)}`;
      const { adventure } = await p.call('POST', '/adventures/generate', { rawText });
      if (i < 2) await p.call('POST', `/adventures/${adventure.id}/share`);
    }
    await p.call('POST', '/me/plans', { date: todayIso(), startMin: 1200, endMin: 1260, act: 'walk', title: `표식계획${tag}끝` });
    await p.call('PUT', '/plaza/me', { region: '서울 마포구' });
    const { photo } = await p.call('POST', '/plaza/photos', { data: PNG.toString('base64') });
    const { post } = await p.call('POST', '/plaza/posts', {
      hobbyId: 'running',
      region: '서울 마포구',
      title: `표식제목${tag}끝`,
      body: `천천히 달려요 표식본문${tag}끝`,
      contact: `https://open.kakao.com/o/표식연락${tag}끝`,
      photoIds: [photo.id],
      detail: { kind: 'meetup', startsAt: `${shiftIsoDate(todayIso(), 3)}T19:30`, online: false },
      adultConfirmed: false,
    });
    const { posts } = await p.call('GET', '/feed');
    for (const card of posts.slice(0, 3)) {
      await p.call('POST', `/feed/${card.id}/reactions`, { type: 'cheer' });
      // 댓글 쓰기는 닫혔다(POB-50). 전에 남긴 댓글도 지워져야 하므로 줄을 직접 넣는다
      sqlite
        .prepare('insert into comments (id, post_id, user_id, body, created_at) values (?, ?, ?, ?, ?)')
        .run(randomUUID(), card.id, p.id, `좋아요 표식댓글${tag}끝`, new Date().toISOString());
    }
    return post.id as string;
  };
  return { sqlite, dbPath, cleaner, signUp, live };
}

/** 운영의 매일 백업처럼 도는 DB의 사본을 뜬다. clean이면 `npm run db:backup` 그대로 */
async function rawBackup(dbPath: string) {
  const out = path.join(dir, 'raw-backup.sqlite');
  const reader = new Database(dbPath, { readonly: true });
  await reader.backup(out);
  reader.close();
  return out;
}

async function run(args: string[], env: Record<string, string>) {
  const child = spawn(process.execPath, ['--import', 'tsx', ...args], {
    cwd: SERVER_DIR,
    env: { PATH: process.env.PATH, NODE_ENV: 'test', DOTENV_CONFIG_PATH: path.join(dir, 'no.env'), JWT_SECRET: 'residue-test-secret', ...env },
  });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  const [code] = await once(child, 'exit');
  return { code, out };
}

/** 색인이 표와 어긋난 DB — VACUUM은 색인을 다시 만들어 깨졌던 흔적을 지운다 */
function broken(): string {
  const file = path.join(dir, 'broken.sqlite');
  const { sqlite } = createDb(`file:${file}`);
  sqlite.exec("create table t (aa text, bb text); create index i on t (aa); insert into t values ('가', '나')");
  sqlite.close();
  fs.writeFileSync(file, fs.readFileSync(file, 'latin1').replace('on t (aa)', 'on t (bb)'), 'latin1');
  return file;
}

describe('계정을 지운 뒤 파일에 남는 글자', () => {
  it('DB 파일·WAL·새 백업에 하나도 없고, 남의 자료는 그대로다', async () => {
    const w = await world({ fixed: true });
    const [a, b, c] = [await w.signUp(), await w.signUp(), await w.signUp()];
    for (const [p, tag] of [[b, '나'], [a, '가'], [c, '다'], [a, '라']] as const) await w.live(p, tag);
    const mine = traces(w.sqlite, a.id);
    expect(mine).toContain(a.id);
    for (const kind of ['이름', '원문', '계획', '제목', '본문', '연락', '댓글']) expect(mine.some((t) => t.startsWith(`표식${kind}`)), kind).toBe(true);
    expect(mine.length).toBeGreaterThan(50);
    expect(found(w.dbPath, mine)).toEqual(mine);

    await a.call('DELETE', '/me');
    const left = contents(w.sqlite);
    await vi.waitFor(() => expect(found(w.dbPath, mine)).toEqual([]), { timeout: 4000 });

    expect(fs.statSync(`${w.dbPath}-wal`).size).toBe(0);
    expect(found(await rawBackup(w.dbPath), mine)).toEqual([]);
    expect(contents(w.sqlite)).toEqual(left);
    expect(w.sqlite.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(w.sqlite.pragma('foreign_key_check')).toEqual([]);
    const others = traces(w.sqlite, b.id);
    expect(found(w.dbPath, others)).toEqual(others);
    w.sqlite.close();
  });

  it('고치기 전에는 DB 파일·WAL·백업에 모두 남는다 (찾는 방법이 맞는지)', async () => {
    const w = await world({ fixed: false });
    const [a, b] = [await w.signUp(), await w.signUp()];
    for (const [p, tag] of [[b, '나'], [a, '가']] as const) await w.live(p, tag);
    const mine = traces(w.sqlite, a.id);
    await a.call('DELETE', '/me');
    expect(found(`${w.dbPath}-wal`, mine)).toEqual(mine);
    w.sqlite.pragma('wal_checkpoint(TRUNCATE)');
    expect(found(w.dbPath, mine).length).toBeGreaterThan(mine.length / 2);
    expect(found(await rawBackup(w.dbPath), mine).length).toBeGreaterThan(mine.length / 2);
    w.sqlite.close();
  });

  it('닉네임이 켜진 뒤(바뀐 약관 시행) 지운 계정의 지금·옛 닉네임도 하나도 없다 — 30일 묶는 것은 비교값뿐이다', async () => {
    const w = await world({ fixed: true, clock: afterTerms });
    const [a, b] = [await w.signUp(), await w.signUp()];
    const names = ['표식옛이름끝', '표식새이름끝'];
    for (const nickname of names) await a.call('PUT', '/me/nickname', { nickname });
    const { adventure } = await a.call('POST', '/adventures/generate', { rawText: '한강에서 뛰었다' });
    await a.call('POST', `/adventures/${adventure.id}/share`);
    await b.call('PUT', '/me/nickname', { nickname: '표식남이름끝' });
    const mine = traces(w.sqlite, a.id);
    expect(mine).toEqual(expect.arrayContaining(names));
    expect(found(w.dbPath, mine)).toEqual(mine);

    await a.call('DELETE', '/me');
    await vi.waitFor(() => expect(found(w.dbPath, mine)).toEqual([]), { timeout: 4000 });
    expect(found(await rawBackup(w.dbPath), mine)).toEqual([]);
    const held = rowsOf(w.sqlite, 'nickname_holds').filter((h) => h.until !== null && h.user_id === null);
    expect(held.map((h) => [h.name, /^[0-9a-f]{64}$/.test(String(h.nickname_key))])).toEqual([[null, true], [null, true], [null, true]]);
    expect(found(w.dbPath, ['표식남이름끝'])).toHaveLength(1);
    w.sqlite.close();
  });

  it('기록 하나, 계획 하나를 지워도 그 글자가 남지 않는다', async () => {
    const w = await world({ fixed: true });
    const a = await w.signUp();
    await w.live(a, '가');
    const { adventure } = await a.call('POST', '/adventures/generate', { rawText: '책을 읽었다 표식하나끝' });
    await a.call('POST', `/adventures/${adventure.id}/share`);
    const plan = await a.call('POST', '/me/plans', { date: todayIso(), startMin: 600, endMin: 660, act: 'walk', title: '표식둘끝' });
    expect(found(w.dbPath, ['표식하나끝', '표식둘끝'])).toHaveLength(2);
    await a.call('DELETE', `/entries/${adventure.entryId}`);
    await a.call('DELETE', `/me/plans/${plan.plan.id}`);
    w.cleaner.flush();
    expect(found(w.dbPath, ['표식하나끝', '표식둘끝'])).toEqual([]);
    expect(found(w.dbPath, ['표식원문가0끝'])).toHaveLength(1);
    w.sqlite.close();
  });
});

describe('비우기', () => {
  /** 씨앗이 같으면 같은 쪽 배치가 나온다 — 스무 사람이 쓰고 고치고 떠난다 */
  function churn(sqlite: Sqlite, onLeave: (gone: string[]) => void) {
    let s = 2 * 7919;
    const rnd = () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const id = () => 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(rnd() * 16).toString(16));
    sqlite.exec(`create table people (id text primary key, name text);
      create table notes (id text primary key, person text, day text, raw text); create index notes_person on notes (person, day);
      create table stories (id text primary key, person text, note text, title text, body text); create index stories_person on stories (person, note);`);
    const people = new Map<string, string[]>();
    let n = 0;
    const join = () => {
      const p = id();
      people.set(p, [p, `NAME${n}~`]);
      sqlite.prepare('insert into people values (?, ?)').run(p, `NAME${n++}~`);
    };
    const pick = () => [...people.keys()][Math.floor(rnd() * people.size)]!;
    for (let i = 0; i < 20; i++) join();
    for (let step = 0; step < 1200; step++) {
      const p = pick();
      const [note, story, raw, title] = [id(), id(), `RAW${n++}~`, `TITLE${n++}~`];
      people.get(p)!.push(note, story, raw, title);
      sqlite.prepare('insert into notes values (?, ?, ?, ?)').run(note, p, '2026-12-25', raw + '가'.repeat(rnd() * 400));
      sqlite.prepare('insert into stories values (?, ?, ?, ?, ?)').run(story, p, note, '초안', title + '나'.repeat(rnd() * 300));
      if (rnd() < 0.6) sqlite.prepare('update stories set title = ?, body = ? where id = ?').run('제목'.repeat(rnd() * 30), title + '다'.repeat(rnd() * 900), story);
      if (rnd() < 0.03) {
        const gone = pick();
        for (const sql of ['delete from stories where person = ?', 'delete from notes where person = ?', 'delete from people where id = ?']) sqlite.prepare(sql).run(gone);
        onLeave(people.get(gone)!);
        people.delete(gone);
        join();
      }
    }
  }

  it('지운 자리는 바로 덮지만(secure_delete) 그것만으로는 조금 남고, 비우면 없다', () => {
    const { sqlite, dbPath } = createDb(`file:${path.join(dir, 'churn.sqlite')}`);
    const gone: string[] = [];
    let leaked = 0;
    churn(sqlite, (words) => {
      gone.push(...words);
      sqlite.pragma('wal_checkpoint(TRUNCATE)');
      leaked += found(dbPath, words).length;
    });
    expect(gone.length).toBeGreaterThan(1000);
    expect(leaked).toBeGreaterThan(0);
    expect(leaked).toBeLessThan(gone.length / 100);
    expect(cleanResidue(sqlite)).toBe(true);
    expect(found(dbPath, gone)).toEqual([]);
    sqlite.close();
  }, 20_000);

  it('앞 버전이 남긴 글자를 서버가 켜질 때 비운다 — 줄·외래 키·무결성은 그대로', async () => {
    const w = await world({ fixed: false });
    const [a, b] = [await w.signUp(), await w.signUp()];
    for (const [p, tag] of [[b, '나'], [a, '가']] as const) await w.live(p, tag);
    const mine = traces(w.sqlite, a.id);
    await a.call('DELETE', '/me');
    w.sqlite.close();
    expect(found(w.dbPath, mine).length).toBeGreaterThan(0);

    const next = createDb(`file:${w.dbPath}`);
    const before = contents(next.sqlite);
    const log: string[] = [];
    new ResidueCleaner(next.sqlite, { log: (line) => log.push(line) }).start();
    expect(found(w.dbPath, mine)).toEqual([]);
    expect(contents(next.sqlite)).toEqual(before);
    expect(next.sqlite.pragma('foreign_key_check')).toEqual([]);
    expect(next.sqlite.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(log).toEqual([expect.stringMatching(/^\[db\] 지운 글자 비움 — \d+KB → \d+KB, \d+ms$/)]);
    next.sqlite.close();
  });

  it('백업 스크립트가 뜬 사본에는 비우기 전에 떠도 지운 글자가 없다', async () => {
    const w = await world({ fixed: false });
    const [a, b] = [await w.signUp(), await w.signUp()];
    for (const [p, tag] of [[b, '나'], [a, '가']] as const) await w.live(p, tag);
    const mine = traces(w.sqlite, a.id);
    await a.call('DELETE', '/me');
    const { code, out } = await run(['src/db/backup.ts'], { DATABASE_URL: `file:${w.dbPath}` });
    expect(code, out).toBe(0);
    const [name, ...rest] = fs.readdirSync(path.join(dir, 'backups'));
    expect(rest).toEqual([]);
    const file = path.join(dir, 'backups', name!);
    expect(found(file, mine)).toEqual([]);
    const copy = new Database(file, { readonly: true });
    expect(contents(copy)).toEqual(contents(w.sqlite));
    copy.close();
    w.sqlite.close();
  }, 20_000);

  it('백업 스크립트는 깨진 DB의 사본을 남기지 않는다', async () => {
    const { code } = await run(['src/db/backup.ts'], { DATABASE_URL: `file:${broken()}` });
    expect(code).not.toBe(0);
    expect(fs.readdirSync(path.join(dir, 'backups'))).toEqual([]);
  }, 20_000);

  it('깨진 DB는 VACUUM으로 덮지 않고 운영 상태에 드러낸다', () => {
    const { sqlite } = createDb(`file:${broken()}`);
    const log: string[] = [];
    const cleaner = new ResidueCleaner(sqlite, { log: (line) => log.push(line) });
    cleaner.start();
    expect(cleaner.stuck()).toBe(true);
    expect(log).toEqual(['[db] 지운 글자를 비우지 못함: Error SQLITE_CORRUPT']);
    expect(sqlite.pragma('integrity_check', { simple: true })).not.toBe('ok');
    sqlite.close();
  });
});

describe('언제 비우나', () => {
  const NOON = Date.parse('2026-12-25T03:00:00Z'); // 한국 시간 정오
  let sqlite: Sqlite;
  let file: string;
  let cleaned: number;
  const cleanerOf = (options: { nowBytes?: number } = {}) =>
    new ResidueCleaner(sqlite, { ...options, log: (line) => void (line.startsWith('[db] 지운 글자 비움') && (cleaned += 1)) });

  beforeEach(() => {
    vi.useFakeTimers({ now: NOON });
    file = path.join(dir, 'when.sqlite');
    sqlite = createDb(`file:${file}`).sqlite;
    sqlite.exec("create table t (id integer primary key, words text); insert into t values (1, '남는 줄')");
    cleaned = 0;
  });
  afterEach(() => {
    sqlite.close();
    vi.useRealTimers();
  });

  it('지운 바로 뒤에 한 번, 1분 안에 더 지우면 묶어서 한 번', () => {
    const cleaner = cleanerOf();
    cleaner.request();
    expect(cleaned).toBe(0); // 지운 사람의 응답을 붙잡지 않는다
    vi.advanceTimersByTime(0);
    expect(cleaned).toBe(1);
    for (let i = 0; i < 5; i++) cleaner.request();
    vi.advanceTimersByTime(CLEAN_GAP_MS - 1);
    expect(cleaned).toBe(1);
    vi.advanceTimersByTime(1);
    expect(cleaned).toBe(2);
    vi.advanceTimersByTime(10 * CLEAN_GAP_MS);
    expect(cleaned).toBe(2);
  });

  it('큰 DB는 켜질 때도 지울 때도 WAL까지만 비우고, 새벽 4시대에 한 번 VACUUM한다', () => {
    const cleaner = cleanerOf({ nowBytes: 1 });
    cleaner.start();
    sqlite.exec("insert into t values (2, '지울 줄')");
    sqlite.pragma('wal_checkpoint(TRUNCATE)');
    sqlite.exec('delete from t where id = 2');
    expect(found(file, ['지울 줄'])).toHaveLength(1);
    cleaner.request();
    vi.advanceTimersByTime(CLEAN_GAP_MS);
    expect(found(file, ['지울 줄'])).toEqual([]);
    cleaner.request();
    cleaner.flush();
    vi.advanceTimersByTime(16 * 3_600_000 - CLEAN_GAP_MS - 1); // 04:00 바로 앞
    expect(cleaned).toBe(0);
    // 새벽 차례가 다른 프로세스 때문에 미뤄져도 풀리는 대로 VACUUM한다
    const other = new Database(file);
    other.exec('begin; select * from t');
    sqlite.exec("insert into t values (3, '새 줄')");
    vi.advanceTimersByTime(1);
    expect(cleaned).toBe(0);
    other.close();
    vi.advanceTimersByTime(CLEAN_GAP_MS);
    expect(cleaned).toBe(1);
    vi.advanceTimersByTime(24 * 3_600_000);
    expect(cleaned).toBe(2);
    expect(cleaner.stuck()).toBe(false);
  });

  it('다른 프로세스가 읽거나 쓰는 중이면 오래 기다리지 않고 1분 뒤 다시 한다', () => {
    const cleaner = cleanerOf();
    const other = new Database(file);
    other.exec('begin; select * from t');
    const walBytes = fs.statSync(`${file}-wal`).size;
    cleaner.request();
    vi.advanceTimersByTime(0);
    vi.advanceTimersByTime(CLEAN_GAP_MS);
    expect(cleaned).toBe(0);
    expect(cleaner.stuck()).toBe(false);
    expect(fs.statSync(`${file}-wal`).size).toBe(walBytes); // 다시 해도 WAL이 불어나지 않는다
    other.exec('commit; begin immediate');
    vi.advanceTimersByTime(CLEAN_GAP_MS);
    expect(cleaned).toBe(0);
    expect(sqlite.pragma('busy_timeout', { simple: true })).toBe(5000);
    other.exec('commit');
    vi.advanceTimersByTime(CLEAN_GAP_MS);
    expect(cleaned).toBe(1);
    other.close();
    // WAL을 비운 뒤 VACUUM 앞에서 다른 프로세스가 끼어든 경우
    const real = sqlite.exec.bind(sqlite);
    sqlite.exec = () => {
      sqlite.exec = real;
      throw Object.assign(new Error('database is locked'), { code: 'SQLITE_BUSY' });
    };
    cleaner.request();
    vi.advanceTimersByTime(CLEAN_GAP_MS);
    expect([cleaned, cleaner.stuck()]).toEqual([1, false]);
    vi.advanceTimersByTime(CLEAN_GAP_MS);
    expect(cleaned).toBe(2);
  });

  it('비우지 못하면 자료는 그대로고 운영 상태에 드러나며, 다음에 되면 풀린다', () => {
    const cleaner = cleanerOf();
    cleaner.start();
    cleaned = 0;
    const ops = new Operations({ db: createDb(':memory:').db, residueStuck: () => cleaner.stuck(), log: () => {} });
    const real = sqlite.exec.bind(sqlite);
    sqlite.exec = (sql: string) => {
      if (sql === 'VACUUM') throw Object.assign(new Error('database or disk is full'), { code: 'SQLITE_FULL' });
      return real(sql);
    };
    cleaner.request();
    vi.advanceTimersByTime(CLEAN_GAP_MS);
    expect(ops.check()).toMatchObject({ ok: false, issues: ['residue'] });
    expect(rowsOf(sqlite, 't')).toHaveLength(1);
    sqlite.exec = real;
    vi.advanceTimersByTime(3_600_000); // 다시 지우는 사람이 없어도 한 시간 안에
    expect(cleaned).toBe(1);
    expect(ops.check()).toMatchObject({ ok: true, issues: [] });
  });

  it('새벽을 넘기도록 비우지 못하면 운영 상태에 드러난다', () => {
    const cleaner = cleanerOf();
    vi.advanceTimersByTime(25 * 3_600_000);
    expect(cleaner.stuck()).toBe(false);
    vi.advanceTimersByTime(2 * 3_600_000);
    expect(cleaner.stuck()).toBe(true);
  });
});

describe('진짜 서버 프로세스', () => {
  const ADMIN_TOKEN = 'residue-test-admin-token';
  /** src/index.ts를 띄우고 답할 때까지 기다린다. 끄는 것은 부른 쪽이 (server.kill) */
  async function serve(dbPath: string) {
    const spare = http.createServer();
    await new Promise<void>((resolve) => spare.listen(0, '127.0.0.1', resolve));
    const { port } = spare.address() as AddressInfo;
    await new Promise((resolve) => spare.close(resolve));
    const base = `http://127.0.0.1:${port}`;
    const server = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
      cwd: SERVER_DIR,
      stdio: 'ignore',
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'test',
        DOTENV_CONFIG_PATH: path.join(dir, 'no.env'),
        DATABASE_URL: `file:${dbPath}`,
        PLAZA_PHOTO_DIR: path.join(dir, 'photos'),
        AVATAR_DIR: path.join(dir, 'avatars'),
        JWT_SECRET: 'residue-test-secret',
        ADMIN_TOKEN,
        HOST: '127.0.0.1',
        PORT: String(port),
        LLM_PROVIDER: 'mock',
      },
    });
    const ready = vi.waitFor(async () => expect((await fetch(`${base}/health`)).ok).toBe(true), { timeout: 20_000, interval: 50 });
    return { base, server, ready };
  }

  it('비우지 못하면 운영 상태(/admin/status)에 residue가 뜬다', async () => {
    const { base, server, ready } = await serve(broken());
    try {
      await ready;
      const status = await fetch(`${base}/admin/status`, { headers: { Authorization: `Bearer ${ADMIN_TOKEN}` } });
      expect(((await status.json()) as Json).issues).toContain('residue');
    } finally {
      server.kill('SIGKILL');
    }
  }, 40_000);

  it('켜질 때, 계정을 지웠을 때, 꺼질 때 비운다', async () => {
    const w = await world({ fixed: false });
    const [gone, a, b] = [await w.signUp(), await w.signUp(), await w.signUp()];
    for (const [p, tag] of [[gone, '가'], [a, '나'], [b, '다']] as const) await w.live(p, tag);
    const old = traces(w.sqlite, gone.id);
    await gone.call('DELETE', '/me');
    // 앞 버전에서 운영자가 지운 글에는 쓴 내용이 남아 있고, 주인 없는 그림 폴더도 하나 있다
    w.sqlite.prepare("update plaza_posts set moderation = 'removed' where user_id = ?").run(b.id);
    const stray = path.join(dir, 'avatars', 'a'.repeat(32));
    fs.mkdirSync(stray, { recursive: true });
    fs.utimesSync(stray, 0, 0);
    const removed = ['표식제목다끝', '표식본문다끝', '표식연락다끝'];
    const next = traces(w.sqlite, a.id);
    w.sqlite.close();
    expect(found(w.dbPath, removed)).toEqual(removed);
    expect(found(w.dbPath, old).length).toBeGreaterThan(0);

    const { base, server, ready } = await serve(w.dbPath);
    try {
      await ready;
      expect(found(w.dbPath, [...old, ...removed])).toEqual([]);
      expect(fs.readdirSync(path.dirname(stray))).toEqual([`${path.basename(stray)}.gone`]);

      // 새 사람이 들어와 쓰고 떠난다. 1분 안에 두 번째 비우기는 미뤄지지만, 꺼질 때 마저 한다
      const { token, user } = (await (await fetch(`${base}/auth/anonymous`, { method: 'POST' })).json()) as Json;
      const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
      for (let i = 0; i < 4; i++) {
        const body = JSON.stringify({ rawText: `산책했다 표식새사람끝 ${'걸었다 '.repeat(480)}` });
        expect((await fetch(`${base}/adventures/generate`, { method: 'POST', headers, body })).status).toBe(201);
      }
      expect(found(w.dbPath, [user.id, '표식새사람끝'])).toHaveLength(2);
      expect((await fetch(`${base}/me`, { method: 'DELETE', headers })).status).toBe(200);
      const exited = once(server, 'exit');
      server.kill('SIGTERM');
      expect(await exited).toEqual([0, null]);
      expect(found(w.dbPath, [user.id, '표식새사람끝'])).toEqual([]);
      expect(found(w.dbPath, next)).toEqual(next);
      // 긴 글이 쓰던 쪽이 빈 쪽으로 남지 않았다 = 덮기만 한 것이 아니라 VACUUM까지 했다
      const after = new Database(w.dbPath, { readonly: true });
      expect(after.pragma('freelist_count', { simple: true })).toBe(0);
      after.close();
    } finally {
      server.kill('SIGKILL'); // 이 시험이 띄운 그 프로세스 하나 (이미 끝났으면 아무 일도 없다)
    }
  }, 40_000);

  it('운영자가 다른 프로세스에서 지운 계정도 남지 않는다 (account-admin)', async () => {
    const w = await world({ fixed: true });
    const [a, b] = [await w.signUp(), await w.signUp()];
    for (const [p, tag] of [[b, '나'], [a, '가']] as const) await w.live(p, tag);
    const mine = traces(w.sqlite, a.id);
    const { code, out } = await run(['scripts/account-admin.ts', 'delete', a.id, '--yes'], {
      DATABASE_URL: `file:${w.dbPath}`,
      PLAZA_PHOTO_DIR: path.join(dir, 'photos'),
      AVATAR_DIR: path.join(dir, 'avatars'),
    });
    expect({ code, out }).toEqual({ code: 0, out: '지웠어요.\n' });
    expect(found(w.dbPath, mine)).toEqual([]);
    w.sqlite.close();
  }, 20_000);
});
