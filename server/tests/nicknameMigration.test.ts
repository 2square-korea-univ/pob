import type Database from 'better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { nicknameProblem } from '../../packages/shared/src/nickname.js';
import { createApp } from '../src/app.js';
import { issueToken } from '../src/auth.js';
import { createDb, MIGRATIONS_FOLDER, runMigrations, type DB } from '../src/db/index.js';
import { seedDemoFeed } from '../src/db/seed.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { backfillNicknames, type NicknameBackfill } from '../src/social/nicknames.js';
import { afterTerms, TERMS_START } from './helpers/terms.js';

/**
 * 닉네임이 생기기 전 DB 옮기기 — 마이그레이션은 빈 칸만 만들고, 이름은 바뀐 약관이 시행된 뒤 첫 요청에서
 * backfillNicknames가 준다 (언제 도는지는 nicknameTerms.test.ts).
 * 닉네임 바로 앞 번호까지만 적용한 파일 DB에 앞 버전 모양으로 사람·기록을 넣고 옮긴다.
 */

type Json = any;
type Sqlite = InstanceType<typeof Database>;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SECRET = 'nickname-migration-secret';
const AT = '2026-12-01T00:00:00.000Z';
const TEMPORARY = /^모험가\d{6}$/;

/** 임시 닉네임이 고르기 시작하는 숫자 — 정해 두면 늘 그 숫자부터라 일부러 부딪히게 할 수 있다 */
const dice = vi.hoisted(() => ({ start: null as number | null }));
vi.mock('node:crypto', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:crypto')>();
  return { ...actual, randomInt: (max: number) => dice.start ?? actual.randomInt(max) };
});

/** 겹치는 이름 — 겹친 사람 모두 임시 닉네임을 받는다 */
const SHARED: [id: string, displayName: string][] = [
  ['sky-1', '하늘'],
  ['sky-2', '하늘'],
  ['sky-3', '하늘'],
  // 대소문자만
  ['jimin-1', 'Jimin'],
  ['jimin-2', 'jimin'],
  // 띄어쓰기만
  ['star-1', '별 빛'],
  ['star-2', '별빛'],
  // 한글 조합만
  ['sunset-1', '노을'.normalize('NFC')],
  ['sunset-2', '노을'.normalize('NFD')],
  // 띄어쓰기와 대소문자가 섞여 셋
  ['sea-1', 'Sea Side'],
  ['sea-2', 'seaside'],
  ['sea-3', 'SEASIDE'],
];
const SHARED_NAMES = ['하늘', 'jimin', '별빛', '노을', 'seaside'];

/** 규칙에 안 맞는 이름 — 임시 닉네임 */
const UNFIT: [id: string, displayName: string][] = [
  ['emoji', '🌙밤'],
  ['banned', '도박왕'],
  ['staff', '하루던전 운영자'],
  ['npc-name', '민지'],
  ['phone', '010-1234-5678'],
  ['phone-in-name', '전화01012345678'],
  ['digits', '12345'],
  ['long', '가'.repeat(30)],
  ['short', '눈'],
  ['default', '모험가'],
  ['default-spaced', '모험 가'],
  ['empty', ''],
  ['blank', '   '],
];

/** 혼자 쓰는 좋은 이름 — 그대로. 띄어쓰기만 뺀 사람은 이름이 바뀌었으니 다시 고를 수 있다 */
const KEPT: [id: string, displayName: string, nickname: string, pick: 'moved' | null][] = [
  ['trail', '산 길', '산길', 'moved'],
  ['moon', '달빛', '달빛', null],
  ['mixed', 'Run_ner.7', 'Run_ner.7', null],
  // 한글이 풀려(NFD) 저장된 이름 — 보기에 같아서 다시 묻지 않는다
  ['decomposed', '새벽녘'.normalize('NFD'), '새벽녘', null],
  // 임시 닉네임과 같은 모양의 진짜 이름. 임시 닉네임을 받을 사람들보다 뒤에 있다
  ['numbered', '모험가123456', '모험가123456', null],
];

const NPCS: [id: string, displayName: string][] = [['npc-minji', '민지'], ['npc-hyunwoo', '현우'], ['npc-sohee', '소희']];

const PEOPLE = [...SHARED, ...UNFIT, ...KEPT.map(([id, name]): [string, string] => [id, name])];

// ── 옛 DB 만들기 ────────────────────────────────────────────

let tmp: string;
/** 닉네임 바로 앞까지만 담은 마이그레이션 폴더 — 앞 버전이 들고 있던 것 */
let oldMigrations: string;
const open: Sqlite[] = [];
let files = 0;

beforeAll(() => {
  tmp = mkdtempSync(path.join(os.tmpdir(), 'haru-pre-nickname-'));
  oldMigrations = path.join(tmp, 'drizzle');
  const journal = JSON.parse(readFileSync(path.join(MIGRATIONS_FOLDER, 'meta/_journal.json'), 'utf8'));
  journal.entries = journal.entries.slice(0, journal.entries.findIndex((e: { tag: string }) => e.tag.endsWith('_nicknames')));
  expect(journal.entries.length).toBeGreaterThan(0);
  mkdirSync(path.join(oldMigrations, 'meta'), { recursive: true });
  writeFileSync(path.join(oldMigrations, 'meta/_journal.json'), JSON.stringify(journal));
  for (const { tag } of journal.entries) cpSync(path.join(MIGRATIONS_FOLDER, `${tag}.sql`), path.join(oldMigrations, `${tag}.sql`));
});
afterEach(() => {
  dice.start = null;
  for (const sqlite of open.splice(0)) sqlite.close();
});
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function connect(file: string) {
  const { db, sqlite } = createDb(`file:${file}`);
  open.push(sqlite);
  return { file, db, sqlite };
}

/** 앞 버전의 users INSERT — 나이 구간은 알고 닉네임 칸은 모른다 */
const OLD_INSERT_USER =
  'insert into "users" ("id", "display_name", "avatar_key", "auth_provider", "age_band", "created_at", "updated_at") values (?, ?, ?, ?, ?, ?, ?)';

function oldDb(people: readonly (readonly [id: string, displayName: string])[]) {
  const c = connect(path.join(tmp, `old-${files++}.sqlite`));
  migrate(c.db, { migrationsFolder: oldMigrations });
  const user = c.sqlite.prepare(OLD_INSERT_USER);
  const profile = c.sqlite.prepare('insert into profiles (user_id, stats_json, created_at, updated_at) values (?, ?, ?, ?)');
  const entry = c.sqlite.prepare('insert into entries (id, user_id, date, raw_text, created_at, updated_at) values (?, ?, ?, ?, ?, ?)');
  const adventure = c.sqlite.prepare(
    `insert into adventures (id, user_id, entry_id, date, title, narrative_json, stat_deltas_json, loot_json, title_badge, share_card_text, is_saved, is_shared, created_at, updated_at)
     values (?, ?, ?, '2026-12-01', '산책로의 여행자', '["느린 걸음"]', '[]', '[]', '', '느린 걸음', 1, 1, ?, ?)`,
  );
  const card = c.sqlite.prepare(
    `insert into feed_posts (id, user_id, adventure_id, author_name, adventure_title, summary_json, created_at, updated_at)
     values (?, ?, ?, ?, '산책로의 여행자', '["느린 걸음"]', ?, ?)`,
  );
  c.sqlite.transaction(() => {
    for (const [id, name] of NPCS) user.run(id, name, '🧙', 'seed', null, AT, AT);
    for (const [id, name] of people) {
      user.run(id, name, '🧑‍🎓', 'anonymous', 'adult', AT, AT);
      profile.run(id, '[]', AT, AT);
      entry.run(`e-${id}`, id, '2026-12-01', `${name} 산책\n한강 🌙 5km  걸음`, AT, AT);
      adventure.run(`a-${id}`, id, `e-${id}`, AT, AT);
      card.run(`p-${id}`, id, `a-${id}`, name, AT, AT);
    }
    // 나이 구간과 카카오 연결 해제가 남긴 값
    c.sqlite.prepare(`update users set age_band = 'under14', age_band_set_at = ? where id = 'sea-3'`).run(AT);
    c.sqlite.prepare(`update users set age_band = null, recovery_card_seen_at = ? where id = 'emoji'`).run(AT);
    c.sqlite.prepare(`update users set login_lost_provider = 'kakao' where id = 'moon'`).run();
  })();
  return c;
}

/** 새 버전을 켜고 시행일이 지나 첫 요청이 온 것 */
function upgrade(db: DB): NicknameBackfill {
  runMigrations(db);
  return backfillNicknames(db, SECRET, TERMS_START);
}

function migrated(people: readonly (readonly [string, string])[] = PEOPLE) {
  const c = oldDb(people);
  return { ...c, result: upgrade(c.db) };
}

type Columns = Record<string, string[]>;

function columnsOf(sqlite: Sqlite): Columns {
  const tables = sqlite
    .prepare(`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '__drizzle%' order by name`)
    .pluck()
    .all() as string[];
  return Object.fromEntries(tables.map((t) => [t, sqlite.prepare(`select name from pragma_table_info('${t}')`).pluck().all() as string[]]));
}

/** 표마다 모든 줄 — 값은 SQL 글자(quote)로 떠서 null·빈 글자·숫자·한글 조합까지 가린다 */
function contents(sqlite: Sqlite, columns: Columns = columnsOf(sqlite)) {
  return Object.fromEntries(
    Object.entries(columns).map(([table, cols]) => [
      table,
      sqlite.prepare(`select ${cols.map((c) => `quote("${c}")`).join(', ')} from "${table}" order by rowid`).raw().all(),
    ]),
  );
}

interface UserRow {
  id: string;
  display_name: string;
  nickname: string | null;
  nickname_key: string | null;
  nickname_pick: string | null;
  nickname_changed_at: string | null;
}
const allUsers = (sqlite: Sqlite) => sqlite.prepare('select * from users').all() as UserRow[];
const userOf = (sqlite: Sqlite, id: string) => allUsers(sqlite).find((u) => u.id === id)!;
/** 닉네임으로 쓰거나 묶어 둔 값 모두 */
const takenKeys = (sqlite: Sqlite) =>
  sqlite.prepare('select nickname_key from users union all select nickname_key from nickname_holds').pluck().all() as string[];

/** 옮긴 DB 위의 API — 이 사람의 토큰으로 부른다 */
async function signedIn(db: DB, userId: string) {
  const app = createApp({
    db,
    jwtSecret: SECRET,
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
    features: { social: true },
    clock: afterTerms,
  });
  const token = await issueToken(db, SECRET, userId);
  const call = async (method: string, url: string, body?: unknown): Promise<{ status: number; json: Json }> => {
    const res = await app.request(url, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  };
  return { call, name: (nickname: string) => call('PUT', '/me/nickname', { nickname }) };
}

// ── 시험 ────────────────────────────────────────────────────

describe('닉네임이 생기기 전 사용자 옮기기', () => {
  it('겹친 사람은 모두 임시 닉네임, 규칙에 안 맞아도 임시 닉네임, 혼자 쓰는 좋은 이름은 그대로', () => {
    const { sqlite, result } = migrated();
    expect(result).toEqual({
      users: PEOPLE.length + NPCS.length,
      shared: SHARED.length,
      temporary: SHARED.length + UNFIT.length,
    });
    for (const [id, displayName] of [...SHARED, ...UNFIT]) {
      const user = userOf(sqlite, id);
      expect(user.nickname, displayName).toMatch(TEMPORARY);
      expect(user.nickname_pick, displayName).toBe('moved');
    }
    for (const [id, displayName, nickname, pick] of KEPT) {
      expect(userOf(sqlite, id), displayName).toMatchObject({ nickname, nickname_pick: pick });
    }
    for (const [id, name] of NPCS) expect(userOf(sqlite, id)).toMatchObject({ nickname: name, nickname_pick: null });

    const rows = allUsers(sqlite);
    expect(new Set(rows.map((u) => u.nickname_key)).size).toBe(rows.length);
    for (const u of rows) {
      expect(u.nickname_changed_at).toBeNull();
      if (!u.id.startsWith('npc-') || u.id === 'npc-name') expect(nicknameProblem(u.nickname!), u.nickname!).toBeNull();
    }
  });

  it('옮기기 전부터 있던 모든 표는 줄 수도 내용도 그대로다', () => {
    const { db, sqlite } = oldDb(PEOPLE);
    const columns = columnsOf(sqlite);
    const before = contents(sqlite);
    for (const table of ['users', 'profiles', 'entries', 'adventures', 'feed_posts']) {
      expect(before[table].length, table).toBeGreaterThanOrEqual(PEOPLE.length);
    }
    upgrade(db);
    expect(contents(sqlite, columns)).toEqual(before);
    expect(Object.keys(columnsOf(sqlite)).filter((t) => !(t in columns))).toEqual(['ai_consents', 'ai_reports', 'nickname_holds']); // 앞의 둘은 다음 번호(0021)의 것
    expect(sqlite.pragma('foreign_key_check')).toEqual([]);
  });

  it('겹치던 이름은 아무에게도 남지 않아 먼저 고른 사람이 쓰고, 이 한 번은 바꾸기 횟수에 들지 않는다', async () => {
    const { db, sqlite } = migrated();
    expect(takenKeys(sqlite).filter((key) => SHARED_NAMES.includes(key))).toEqual([]);

    const first = await signedIn(db, 'sky-2');
    const late = await signedIn(db, 'sky-1');
    const outsider = await signedIn(db, 'emoji');
    expect((await first.call('GET', '/me')).json.profile).toMatchObject({
      name: expect.stringMatching(TEMPORARY),
      nicknameState: { pick: 'moved', changedAt: null, previous: null },
    });
    expect((await first.call('GET', '/friends')).json.error.code).toBe('nickname_required');

    const picked = await first.name('하늘');
    expect(picked.status).toBe(200);
    expect(picked.json.profile).toMatchObject({ name: '하늘', nicknameState: { pick: null, changedAt: null } });
    expect((await late.name('하늘')).json.error.code).toBe('nickname_taken');
    // 겹쳤던 사람이 아니어도 먼저 고르면 쓴다
    expect((await outsider.name('SeaSide')).status).toBe(200);

    const changed = await first.name('파란하늘');
    expect(changed.json.profile.nicknameState.changedAt).not.toBeNull();
    expect((await first.name('저녁하늘')).json.error.code).toBe('nickname_cooldown');
  });

  it('임시 닉네임은 아직 옮기지 않은 사람의 진짜 이름("모험가123456")을 피해 간다', () => {
    dice.start = 123456;
    const { sqlite } = migrated();
    const temporary = [...SHARED, ...UNFIT].map(([id]) => userOf(sqlite, id).nickname);
    expect([...temporary].sort()).toEqual(temporary.map((_, i) => `모험가${123457 + i}`));
    expect(userOf(sqlite, 'numbered')).toMatchObject({ nickname: '모험가123456', nickname_pick: null });
  });

  it('임시 닉네임은 묶여 있는 번호도 피해 간다', () => {
    dice.start = 200000;
    const { db, sqlite } = oldDb([['late', '모험가']]);
    runMigrations(db);
    sqlite.prepare('insert into nickname_holds (nickname_key, until) values (?, ?)').run('모험가200000', '2999-01-01T00:00:00.000Z');
    backfillNicknames(db, SECRET, TERMS_START);
    expect(userOf(sqlite, 'late').nickname).toBe('모험가200001');
  });

  it('여러 번 돌려도, 서버를 다시 켜도 똑같다', () => {
    const { file, db, sqlite } = migrated();
    const after = contents(sqlite);
    for (let i = 0; i < 2; i++) expect(upgrade(db)).toEqual({ users: 0, shared: 0, temporary: 0 });
    expect(contents(sqlite)).toEqual(after);

    const restarted = connect(file);
    expect(upgrade(restarted.db).users).toBe(0);
    expect(contents(restarted.sqlite)).toEqual(after);
  });

  it('NPC는 이름을 그대로 갖고, 이어 도는 데모 시드도 그대로 돈다', async () => {
    const { db, sqlite } = migrated();
    const people = allUsers(sqlite);
    await seedDemoFeed(db);
    await seedDemoFeed(db);
    expect(allUsers(sqlite)).toEqual(people);

    const viewer = await signedIn(db, 'moon');
    const { posts } = (await viewer.call('GET', '/feed')).json;
    const authorOf = (id: string) => posts.find((p: Json) => p.id === id).author.name;
    expect(['post-minji-subway', 'post-hyunwoo-deadline', 'post-sohee-rest'].map(authorOf)).toEqual(['민지', '현우', '소희']);
    // 옛 카드는 올린 때 이름이 아니라 지금 닉네임으로
    expect(authorOf('p-npc-name')).toBe(userOf(sqlite, 'npc-name').nickname);
  });
});

describe('앞 버전으로 되돌렸다가 다시 올리기', () => {
  it('앞 버전의 SQL이 새 스키마에서 그대로 돌고, 그사이 생긴 사람은 다시 올릴 때 닉네임을 받는다', async () => {
    const { file, db, sqlite } = migrated();
    expect((await (await signedIn(db, 'sky-1')).name('새벽길')).status).toBe(200);
    // 바꾸기 전 닉네임이 묶여 있는 사람 — 앞 버전이 이 사람을 지운다
    expect((await (await signedIn(db, 'moon')).name('보름달')).status).toBe(200);
    const renamed = await signedIn(db, 'sky-3');
    for (const nickname of ['첫이름', '둘째이름']) expect((await renamed.name(nickname)).status).toBe(200);
    const picked = userOf(sqlite, 'sky-1');

    const old = connect(file);
    migrate(old.db, { migrationsFolder: oldMigrations });
    // 앞 버전은 display_name만 읽는다 — 새로 고른 닉네임이 거기에도 있다
    const oldRead = old.sqlite.prepare(
      'select "id", "display_name", "avatar_key", "auth_provider", "created_at", "updated_at" from "users" where "users"."id" = ?',
    );
    expect(oldRead.get('sky-1')).toMatchObject({ display_name: '새벽길' });
    expect(oldRead.get('sky-2')).toMatchObject({ display_name: '하늘' });

    const insert = old.sqlite.prepare(OLD_INSERT_USER);
    const late = {
      'late-default': '모험가', 'late-taken': '새벽길', 'late-alone': '바람개비', 'late-1': '쌍둥이', 'late-2': '쌍둥이',
      // 바꾸기 전 닉네임으로 묶인 이름, 앞서 겹쳐서 비워 둔 이름
      'late-held': '첫이름', 'late-shared': '하늘',
    };
    for (const [id, name] of Object.entries(late)) insert.run(id, name, '🧑‍🎓', 'anonymous', 'adult', AT, AT);
    const rename = old.sqlite.prepare('update "users" set "display_name" = ?, "updated_at" = ? where "users"."id" = ?');
    expect(rename.run('되돌린 사이', AT, 'sky-1').changes).toBe(1);
    for (const table of ['feed_posts', 'adventures', 'entries', 'sessions', 'profiles']) {
      old.sqlite.prepare(`delete from "${table}" where "user_id" = ?`).run('moon');
    }
    expect(old.sqlite.prepare('delete from "users" where "users"."id" = ?').run('moon').changes).toBe(1);
    expect(old.sqlite.pragma('foreign_key_check')).toEqual([]);

    const again = connect(file);
    const others = allUsers(again.sqlite).filter((u) => !u.id.startsWith('late-'));
    expect(upgrade(again.db)).toEqual({ users: 7, shared: 3, temporary: 6 });
    for (const id of ['late-default', 'late-taken', 'late-1', 'late-2', 'late-held', 'late-shared']) {
      expect(userOf(again.sqlite, id), id).toMatchObject({ nickname: expect.stringMatching(TEMPORARY), nickname_pick: 'moved' });
    }
    expect(userOf(again.sqlite, 'late-alone')).toMatchObject({ nickname: '바람개비', nickname_pick: null });
    // 이미 닉네임이 있던 사람은 아무것도 바뀌지 않는다
    expect(allUsers(again.sqlite).filter((u) => !u.id.startsWith('late-'))).toEqual(others);
    expect(userOf(again.sqlite, 'sky-1')).toMatchObject({ nickname: '새벽길', nickname_key: picked.nickname_key, nickname_pick: null });
  });
});

describe('두 프로세스가 같은 DB를 동시에 옮기기', () => {
  /** 다른 프로세스로 띄우고, 준비가 끝나면 go로 출발시킨다 */
  async function startWorker(file: string) {
    const worker = spawn(process.execPath, ['--import', 'tsx', path.join(HERE, 'helpers/backfillNicknames.ts'), file, SECRET, String(TERMS_START)], {
      cwd: path.resolve(HERE, '..'),
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    const lines = createInterface({ input: worker.stdout })[Symbol.asyncIterator]();
    expect((await lines.next()).value).toBe('ready');
    return {
      go: () => worker.stdin.write('go\n'),
      result: async () => JSON.parse(String((await lines.next()).value)) as NicknameBackfill,
    };
  }

  it('한 사람도 빠지거나 두 번 옮겨지지 않고, 결과는 혼자 돌린 것과 같다', async () => {
    const crowd = Array.from({ length: 400 }, (_, i): [string, string][] => [
      [`default-${i}`, '모험가'],
      [`pair-${i}-a`, `짝꿍${i}`],
      [`pair-${i}-b`, `짝꿍${i}`],
      [`alone-${i}`, `혼자${i}`],
    ]).flat();
    const { file, db, sqlite } = oldDb(crowd);
    runMigrations(db);

    const workers = await Promise.all([startWorker(file), startWorker(file)]);
    for (const w of workers) w.go();
    const results = await Promise.all(workers.map((w) => w.result()));
    const total = (key: keyof NicknameBackfill) => results[0][key] + results[1][key];
    expect([total('users'), total('shared'), total('temporary')]).toEqual([crowd.length + NPCS.length, 800, 1200]);

    const rows = allUsers(sqlite);
    expect(new Set(rows.map((u) => u.nickname_key)).size).toBe(rows.length);
    for (const u of rows) {
      const keeps = /^(npc|alone)-/.test(u.id);
      if (keeps) expect(u.nickname).toBe(u.display_name);
      else expect(u.nickname, u.id).toMatch(TEMPORARY);
      expect(u.nickname_pick, u.id).toBe(keeps ? null : 'moved');
    }
    expect(sqlite.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(backfillNicknames(db, SECRET, TERMS_START).users).toBe(0);
  }, 60_000);
});
