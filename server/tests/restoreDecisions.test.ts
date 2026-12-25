import Database from 'better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createDb, MIGRATIONS_FOLDER } from '../src/db/index.js';
import { ORPHAN_PHOTO_MS, sweepPlaza } from '../src/plaza/sweep.js';
import { JPEG, plazaApp, plazaDraft } from './helpers/plaza.js';

/**
 * 백업을 복원할 때 그 뒤에 지운 계정과 광장 상태(고친 글·지운 사진·내린 사진·숨기기·지우기·정지)를 옮기는 일(carry_decisions)과 없는 사진
 * 파일을 채우는 일(fill_photos) — scripts/deploy/restore.sh. 셸은 리눅스 서버에서만 돌므로 그 안의 Python만 꺼내 진짜 DB 파일과
 * 폴더에 돌린다. 복원 전체는 docs/OPERATIONS.md "연습".
 */

const RESTORE = fs.readFileSync(path.resolve(import.meta.dirname, '../../scripts/deploy/restore.sh'), 'utf8');
const CARRY = /<<'PY'\n([\s\S]*?)\nPY\n/.exec(RESTORE)![1]!;
const FILL = /<<'PHOTOS'\n([\s\S]*?)\nPHOTOS\n/.exec(RESTORE)![1]!;

let dir: string;
let backup: string;
let live: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-restore-'));
  [backup, live] = [path.join(dir, 'backup.sqlite'), path.join(dir, 'live.sqlite')];
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

/** 끝 코드 0은 빠짐없이 옮김, 5는 백업에만 있는 계정·사진이 지운 것인지 모름. trusted는 지금 DB가 앱이 믿던 그 파일일 때 */
function carry(target: string, current: string, mode: 'whole' | 'part' = 'whole', trusted = true) {
  const args = ['-I', '-', target, current, mode, ...(trusted ? ['trusted'] : [])];
  const { status, stdout } = spawnSync('python3', args, { input: CARRY, encoding: 'utf8' });
  return { status, stdout };
}
/** 모드 restore·fill은 lib.sh의 PHOTO_DIR, match는 운영자가 준 폴더 */
function fill(mode: 'match' | 'restore' | 'fill', db: string, folder: string, current = '', places: string[] = []) {
  const args = ['-I', '-', mode, db, folder, String(process.getuid!()), current, ...places];
  const { status, stdout } = spawnSync('python3', args, { input: FILL, encoding: 'utf8' });
  return { status, stdout: stdout.trim() };
}
const sha = (file: string) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/** 확인한 사진이 붙은 글 여섯과 확인 전 사진 하나가 있을 때 백업을 뜨고, 그 뒤 운영자와 쓴 사람이 저마다 다른 일을 한다 */
async function decidedAfterBackup() {
  const photoDir = path.join(dir, 'photos');
  const t = await plazaApp({ file: live, photoDir });
  const reader = await t.person();
  const make = async (approve = true) => {
    const author = await t.person();
    const photo = await author.upload();
    const post = await author.write({ photoIds: [photo] });
    if (approve) await t.admin('POST', `/photos/${photo}/approve`);
    return { author, photo, post: post.id as string };
  };
  const made = {
    normal: await make(),
    rejected: await make(),
    hidden: await make(),
    removed: await make(),
    suspended: await make(),
    left: await make(),
    swapped: await make(),
    approvedLater: await make(false),
  };
  await t.sqlite.backup(backup);

  const { normal, rejected, hidden, removed, suspended, left, swapped, approvedLater } = made;
  await t.admin('POST', `/photos/${rejected.photo}/reject`);
  await t.admin('POST', `/posts/${hidden.post}/hide`);
  await t.admin('DELETE', `/posts/${removed.post}`);
  await t.admin('POST', `/users/${suspended.author.id}/suspend`, { days: 7, reason: 'spam' });
  await left.author.send('DELETE', '/me');
  await swapped.author.send('PUT', `/plaza/posts/${swapped.post}`, plazaDraft({ photoIds: [await swapped.author.upload()] }));
  await t.admin('POST', `/photos/${approvedLater.photo}/approve`);
  await reader.send('POST', `/plaza/posts/${normal.post}/report`, { reason: 'spam' });
  await reader.send('POST', `/plaza/posts/${normal.post}/report-author`, { reason: 'spam' });
  t.sqlite.close();
  return { ...made, reader, photoDir };
}
type Made = Awaited<ReturnType<typeof decidedAfterBackup>>;
const NAMES = ['normal', 'rejected', 'hidden', 'removed', 'suspended', 'left', 'swapped', 'approvedLater'] as const;

/** 복원한 DB로 켠 서버에서 사진마다 [누구나, 쓴 사람] */
async function photosIn(made: Made) {
  const t = await plazaApp({ file: backup, photoDir: made.photoDir });
  const status = async (token: string | null, photo: string) => (await t.call(token, 'GET', `/plaza/photos/${photo}`)).status;
  const seen: Record<string, [number, number]> = {};
  for (const name of NAMES) seen[name] = [await status(null, made[name].photo), await status(made[name].author.token, made[name].photo)];
  return { t, seen };
}
/** 파일까지 옛날로 돌아온 것으로 — 지운 사진도 모두 다시 있다 */
function filesBack(made: Made) {
  for (const name of NAMES) fs.writeFileSync(path.join(made.photoDir, `${made[name].photo}.jpg`), 'photo');
}

describe('백업 뒤의 결정 옮기기', () => {
  it('옮기지 않으면 내린 사진·숨긴 글·지운 글·정지·지운 계정이 모두 풀린다 (이 시험이 헛돌지 않는지)', async () => {
    const made = await decidedAfterBackup();
    filesBack(made);
    const { seen } = await photosIn(made);
    for (const name of ['rejected', 'hidden', 'removed', 'suspended', 'left', 'swapped'] as const) expect(seen[name], name).toEqual([200, 200]);
  });

  it('파일이 다시 생겨도 내린·숨긴·지운·정지한 것은 닫혀 있고, 확인한 사진은 그대로 보인다', async () => {
    const made = await decidedAfterBackup();
    expect(carry(backup, live)).toEqual({ status: 0, stdout: '지운 계정 1, 뒤에 바뀐 글 2, 지운 사진 1, 내린 사진 1, 숨긴 글 1, 지운 글 1, 정지 1, 지금 DB에 없는 글 0\n' });
    filesBack(made);
    const { t, seen } = await photosIn(made);
    expect(seen).toEqual({
      normal: [200, 200],
      rejected: [404, 404],
      hidden: [404, 404],
      removed: [404, 404],
      suspended: [404, 404],
      left: [404, 404],
      swapped: [404, 404], // 쓴 사람이 글에서 뺀 사진 — 쓴 사람에게도 돌아오지 않는다
      approvedLater: [200, 200],
    });
    // 글도 같다
    const feed = (await t.call(made.approvedLater.author.token, 'GET', '/plaza/feed')).json;
    expect(feed.posts.map((p: { id: string }) => p.id).sort()).toEqual(
      [made.normal.post, made.rejected.post, made.swapped.post, made.approvedLater.post].sort(),
    );
    expect((await t.call(made.rejected.author.token, 'GET', `/plaza/posts/${made.rejected.post}`)).json.post.rejectedPhotos).toBe(1);
    const removed = (await t.admin('GET', `/posts/${made.removed.post}`)).json.post;
    expect(removed).toMatchObject({ moderation: 'removed', title: '', body: '', contact: '', photos: [] });
    expect(t.sqlite.pragma('foreign_key_check')).toEqual([]);
    expect(t.sqlite.pragma('integrity_check', { simple: true })).toBe('ok');
  });

  it('운영자는 백업 뒤의 신고를 목록에서 보고, 처리한 기록도 남는다', async () => {
    const made = await decidedAfterBackup();
    carry(backup, live);
    const { t } = await photosIn(made);
    const queue = (await t.admin('GET', '/queue')).json;
    const waiting = queue.posts.map((p: { id: string; hiddenReason: string | null }) => [p.id, p.hiddenReason]);
    expect(waiting).toContainEqual([made.normal.post, null]);
    expect(queue.people.map((p: { userId: string }) => p.userId)).toEqual([made.normal.author.id]);
    const actions = (await t.admin('GET', '/log')).json.actions.map((a: { action: string }) => a.action);
    for (const action of ['reject', 'hide', 'delete', 'suspend']) expect(actions).toContain(action);
  });

  it('두 번 옮겨도 같고, 되돌림·정지 풀기도 마지막 결정을 따른다', async () => {
    const made = await decidedAfterBackup();
    const now = await plazaApp({ file: live, photoDir: made.photoDir });
    await now.admin('POST', `/posts/${made.hidden.post}/restore`);
    await now.admin('POST', `/users/${made.suspended.author.id}/unsuspend`);
    now.sqlite.close();
    expect(carry(backup, live).status).toBe(0);
    const rows = () => {
      const db = new Database(backup, { readonly: true });
      const all = ['plaza_posts', 'plaza_photos', 'plaza_rejected_photos', 'gone_marks', 'users', 'plaza_members', 'plaza_reports', 'plaza_moderation_log'].map((name) =>
        db.prepare(`select * from ${name} order by 1`).all().map((r) => ({ ...(r as object), hidden_at: null })),
      );
      db.close();
      return all;
    };
    const once = rows();
    expect(carry(backup, live)).toEqual({ status: 0, stdout: expect.stringContaining('지운 계정 0, 뒤에 바뀐 글 0, 지운 사진 0, ') });
    expect(rows()).toEqual(once);
    filesBack(made);
    const { seen } = await photosIn(made);
    expect([seen.hidden, seen.suspended, seen.rejected]).toEqual([[200, 200], [200, 200], [404, 404]]);
  });

  it('지금 DB가 없거나 읽히지 않으면 그 뒤의 일을 알 수 없다 — 글은 지우지 않고 모두 숨기고, 확인했던 사진은 확인 전으로', async () => {
    const made = await decidedAfterBackup();
    expect(carry(backup, '', 'part')).toEqual({
      status: 5,
      stdout: '지운 계정 0, 뒤에 바뀐 글 0, 지운 사진 0, 내린 사진 0, 숨긴 글 0, 지운 글 0, 정지 0, 지금 DB에 없는 글 8, 알 수 없는 계정 9, 알 수 없는 사진 8\n',
    });
    filesBack(made);
    const { t, seen } = await photosIn(made);
    for (const name of NAMES) expect(seen[name], name).toEqual([404, 404]);
    expect(t.sqlite.prepare("select count(*) as n, sum(review = 'pending') as held from plaza_photos").get()).toEqual({ n: 8, held: 8 });
    // 글은 그대로 있고, 운영자가 목록에서 보고 되살린다
    const waiting = (await t.admin('GET', '/queue')).json.posts.map((p: { id: string; hiddenReason: string | null }) => [p.id, p.hiddenReason]);
    expect(waiting).toContainEqual([made.normal.post, 'restore']);
    expect((await t.admin('POST', `/posts/${made.normal.post}/restore`)).status).toBe(200);
    expect((await t.call(made.normal.author.token, 'GET', `/plaza/posts/${made.normal.post}`)).json.post.photos).toHaveLength(1);
  });

  it('지금 DB를 읽지 못하면 실패로 끝나고 복원할 DB는 한 바이트도 바뀌지 않는다', async () => {
    await decidedAfterBackup();
    fs.writeFileSync(live, 'not a database'.repeat(1000));
    new Database(backup).pragma('journal_mode = DELETE');
    const before = sha(backup);
    expect(carry(backup, live)).toMatchObject({ status: 1, stdout: '' });
    expect(sha(backup)).toBe(before);
  });
});

describe('사진 확인이 생기기 전 DB와 오갈 때', () => {
  it('칸이나 표가 없는 옛 DB면 그것만 건너뛴다', () => {
    const photos = "create table plaza_photos (id primary key, mime, bytes); insert into plaza_photos values ('a', 'image/png', 5);";
    const posts = "create table plaza_posts (id primary key, moderation); insert into plaza_posts values ('p', 'visible');";
    for (const [target, current, status] of [
      [photos + posts, photos + posts, 0],
      [photos + posts, '', 5],
      ['create table users (id primary key);', photos + posts, 0],
    ] as const) {
      for (const [file, sql] of [[backup, target], [live, current]] as const) {
        fs.rmSync(file, { force: true });
        const db = new Database(file);
        db.exec(sql || 'create table other (id)');
        db.close();
      }
      expect(carry(backup, live).status).toBe(status);
      if (target.includes('plaza_photos')) expect(row(backup, 'select id from plaza_photos')).toEqual([{ id: 'a' }]);
    }
  });

  /** 광장 사진 확인 앞의 마이그레이션까지만 한 DB (36486a0) */
  function beforeReview(file: string) {
    const folder = path.join(dir, `migrations-${path.basename(file)}`);
    fs.cpSync(MIGRATIONS_FOLDER, folder, { recursive: true });
    const journalFile = path.join(folder, 'meta/_journal.json');
    const journal = JSON.parse(fs.readFileSync(journalFile, 'utf8'));
    const at = journal.entries.findIndex((e: { tag: string }) => e.tag.endsWith('_plaza_moderation'));
    fs.writeFileSync(journalFile, JSON.stringify({ ...journal, entries: journal.entries.slice(0, at) }));
    const { db, sqlite } = createDb(file);
    migrate(db, { migrationsFolder: folder });
    expect(sqlite.pragma('table_info(plaza_photos)')).not.toContainEqual(expect.objectContaining({ name: 'review' }));
    return sqlite;
  }
  /** 복원한 쪽에 지금 쪽의 줄을 같은 칸만 옮긴다 — 같은 자료의 옛 스키마 사본 */
  function copyRows(to: Database.Database, from: string) {
    to.prepare('attach ? as src').run(from);
    to.pragma('foreign_keys = OFF');
    for (const table of ['users', 'sessions', 'plaza_members', 'plaza_posts', 'plaza_photos']) {
      const have = (schema: string) => (to.pragma(`${schema}.table_info(${table})`) as { name: string }[]).map((c) => c.name);
      const names = have('main').filter((name) => have('src').includes(name)).join(', ');
      to.exec(`insert into main.${table} (${names}) select ${names} from src.${table}`);
    }
    to.close();
  }

  it('그 앞의 백업을 복원하면 내린 사진은 줄이 없고 나머지는 모두 확인 전이다', async () => {
    const made = await decidedAfterBackup();
    fs.renameSync(backup, `${backup}.new`);
    copyRows(beforeReview(backup), `${backup}.new`);
    expect(carry(backup, live).status).toBe(0);
    const db = new Database(backup);
    const left = db.prepare('select id from plaza_photos').all().map((r) => (r as { id: string }).id);
    expect(left).not.toContain(made.rejected.photo);
    expect(left).not.toContain(made.removed.photo);
    expect(left).toContain(made.normal.photo);
    db.close();
    filesBack(made);
    const { seen } = await photosIn(made); // 새 서버가 올린다
    for (const name of NAMES) expect(seen[name][0], name).toBe(404);
    expect(seen.normal).toEqual([404, 200]);
    expect([seen.hidden, seen.removed, seen.suspended, seen.rejected]).toEqual(Array(4).fill([404, 404]));
  });

  it('표식이 없던 때의 백업을 이어서 복원해도 지운 계정과 사진은 지운 채고, 그동안 앞 버전에서 지운 것도 적힌다', async () => {
    const made = await decidedAfterBackup();
    const [first, second, third] = ['first', 'second', 'third'].map((name) => path.join(dir, `${name}.sqlite`)) as [string, string, string];
    for (const file of [first, second, third]) copyRows(beforeReview(file), backup);
    expect(carry(first, live).status).toBe(0);
    // 앞 버전이 하는 일 — 줄만 지운다
    row(first, 'delete from plaza_photos where id = ? returning id', made.normal.photo);
    expect(carry(second, first).status).toBe(0);
    const t = await plazaApp({ file: second, photoDir: made.photoDir }); // 새 서버의 마이그레이션이 그대로 된다
    expect((await t.call(made.left.author.token, 'GET', '/me')).status).toBe(401);
    t.sqlite.close();
    expect(carry(third, second).status).toBe(0);
    for (const file of [second, third]) {
      expect(row(file, 'select id from users where id = ?', made.left.author.id)).toEqual([]);
      const left = row(file, 'select id from plaza_photos').map((p) => p.id);
      for (const name of NAMES) expect(left.includes(made[name].photo), name).toBe(['hidden', 'suspended', 'approvedLater'].includes(name));
    }
  });

  it('지금 DB에 확인한 기록이 없으면 백업의 "확인함"을 믿지 않는다', async () => {
    const made = await decidedAfterBackup();
    fs.renameSync(live, `${live}.new`);
    copyRows(beforeReview(live), `${live}.new`);
    // 지운 것의 표식도 내린 사진 표도 없던 때라, 없는 계정(left)과 사진(left·rejected)이 지운 것인지 알 수 없다
    expect(carry(backup, live)).toEqual({ status: 5, stdout: expect.stringContaining('알 수 없는 계정 1, 알 수 없는 사진 2') });
    filesBack(made);
    const { seen } = await photosIn(made);
    for (const name of NAMES) expect(seen[name][0], name).toBe(404);
  });
});

const row = (file: string, sql: string, ...args: unknown[]) => {
  const db = new Database(file);
  try {
    return db.prepare(sql).all(...args) as Record<string, unknown>[];
  } finally {
    db.close();
  }
};
const photoRows = (file: string) => row(file, 'select id, post_id, position, review from plaza_photos order by post_id, position');
const saveAs = async (sqlite: Database.Database, name: string) => {
  const file = path.join(dir, name);
  await sqlite.backup(file);
  return file;
};

describe('백업 뒤에 쓴 사람이 바꾼 것', () => {
  it('고친 글은 고친 그대로다 — 글·연락처·사진 묶음과 차례·마감. 새로 붙인 사진은 확인 여부도 따라간다', async () => {
    const t = await plazaApp({ file: live, photoDir: path.join(dir, 'photos') });
    const author = await t.person();
    const [a, b, c, d] = [await author.upload(), await author.upload(), await author.upload(), await author.upload()];
    const edited = await author.write({ photoIds: [a, b] });
    const closed = await author.write({ title: '토요일 아침 같이 달려요' });
    const same = await author.write({ title: '일요일 저녁 같이 달려요', photoIds: [d] });
    for (const id of [a, b, c, d]) await t.admin('POST', `/photos/${id}/approve`);
    await t.sqlite.backup(backup); // c는 아직 글에 붙지 않았다
    const added = await author.upload();
    const change = plazaDraft({ title: '장소를 바꿨어요', contact: 'https://open.kakao.com/o/changed', photoIds: [c, b, added] });
    expect((await author.send('PUT', `/plaza/posts/${edited.id}`, change)).status).toBe(200);
    await t.admin('POST', `/photos/${added}/approve`);
    expect((await author.send('POST', `/plaza/posts/${closed.id}/close`)).status).toBe(200);
    const now = [row(live, 'select * from plaza_posts order by id'), photoRows(live)];
    t.sqlite.close();

    expect(carry(backup, live).status).toBe(0);
    expect([row(backup, 'select * from plaza_posts order by id'), photoRows(backup)]).toEqual(now);
    expect(photoRows(backup).filter((p) => p.post_id === edited.id).map((p) => p.id)).toEqual([c, b, added]);
    expect(photoRows(backup).filter((p) => p.post_id === same.id)).toEqual([{ id: d, post_id: same.id, position: 0, review: 'approved' }]);
    const after = await plazaApp({ file: backup, photoDir: path.join(dir, 'photos') });
    expect((await after.call(null, 'GET', `/plaza/photos/${a}`)).status).toBe(404);
    expect((await after.call(author.token, 'GET', `/plaza/photos/${a}`)).status).toBe(404);
    expect((await after.call(null, 'GET', `/plaza/photos/${added}`)).status).toBe(200);
  });

  it('앞 버전 서버에서 고치고 뺀 것도 남는다 — 고친 때(edited_at)를 적지 않고 줄만 지운다', async () => {
    const t = await plazaApp({ file: live, photoDir: path.join(dir, 'photos') });
    const author = await t.person();
    const [kept, gone] = [await author.upload(), await author.upload()];
    const post = await author.write({ photoIds: [kept, gone] });
    await t.sqlite.backup(backup);
    // 36486a0의 PUT /plaza/posts/:id가 하는 일
    t.sqlite.prepare("update plaza_posts set body = '앞 버전에서 고침', updated_at = ? where id = ?").run(new Date(Date.now() + 1000).toISOString(), post.id);
    t.sqlite.prepare('delete from plaza_photos where id = ?').run(gone);
    t.sqlite.close();
    for (const [mode, status] of [['part', 5], ['whole', 0]] as const) {
      expect(carry(backup, live, mode).status).toBe(status);
      expect(row(backup, 'select body, edited_at from plaza_posts')).toEqual([{ body: '앞 버전에서 고침', edited_at: null }]);
      expect(photoRows(backup).map((p) => p.id)).toEqual([kept]);
    }
  });

  it('더 옛 백업으로 갔다가 다른 백업으로 가도 지운 사진은 지워진 채다', async () => {
    const t = await plazaApp({ file: live, photoDir: path.join(dir, 'photos') });
    const author = await t.person();
    const older = await saveAs(t.sqlite, 'older.sqlite');
    const photo = await author.upload();
    const post = await author.write({ photoIds: [photo] });
    const newer = await saveAs(t.sqlite, 'newer.sqlite');
    await author.send('PUT', `/plaza/posts/${post.id}`, plazaDraft());
    t.sqlite.close();
    expect(carry(older, live).status).toBe(0); // 옛 백업에는 이 글도 사진도 없었다
    expect(row(older, 'select id from plaza_posts')).toEqual([]);
    expect(carry(newer, older).status).toBe(0);
    expect(photoRows(newer)).toEqual([]);
    expect(row(newer, 'select moderation from plaza_posts')).toEqual([{ moderation: 'hidden' }]);
  });

  it('백업을 잘못 골랐다가 되돌리면 그 백업에 없던 글과 사진이 줄째 남는다 — 그 사이 저절로 치운 사진이라도', async () => {
    const photoDir = path.join(dir, 'photos');
    const t = await plazaApp({ file: live, photoDir });
    const [old, late] = [await t.person(), await t.person()];
    const before = await old.write();
    const draft = await late.upload();
    const wrong = await saveAs(t.sqlite, 'wrong.sqlite'); // 이때 draft는 글에 붙지 않았다
    const written = await late.write({ photoIds: [draft] });
    await t.admin('POST', `/photos/${draft}/approve`);
    await old.send('PUT', `/plaza/posts/${before.id}`, plazaDraft({ title: '백업 뒤에 고친 글' }));
    const safety = await saveAs(t.sqlite, 'safety.sqlite');
    t.sqlite.close();

    expect(carry(wrong, live).status).toBe(0);
    const during = await plazaApp({ file: wrong, photoDir });
    expect(sweepPlaza(during.db, photoDir, Date.now() + 2 * ORPHAN_PHOTO_MS).orphans).toBe(1);
    const older = await saveAs(during.sqlite, 'older.sqlite');
    during.sqlite.close();
    expect(row(wrong, 'select * from gone_marks where kind <> \'origin\'')).toEqual([{ mark: draft.slice(0, 18), kind: 'draft' }]);

    expect(carry(safety, wrong).status).toBe(0);
    expect(photoRows(safety)).toEqual([{ id: draft, post_id: written.id, position: 0, review: 'pending' }]);
    expect(row(safety, 'select title, moderation, hidden_reason from plaza_posts order by created_at')).toEqual([
      { title: '백업 뒤에 고친 글', moderation: 'visible', hidden_reason: null },
      { title: plazaDraft().title, moderation: 'hidden', hidden_reason: 'restore' },
    ]);

    // 그 사진을 이번에는 쓴 사람이 뺐다 — 저절로 치운 때의 표식이 남아 있어도 지운 것이 된다. 그 글이 없는 백업을 거쳐도 같다
    const again = await plazaApp({ file: safety, photoDir });
    await again.admin('POST', `/posts/${written.id}/restore`);
    const last = await saveAs(again.sqlite, 'last.sqlite');
    expect((await again.call(late.token, 'PUT', `/plaza/posts/${written.id}`, plazaDraft())).status).toBe(200);
    again.sqlite.close();
    for (const [target, current] of [[older, safety], [last, older]] as const) {
      expect(carry(target, current).status).toBe(0);
      expect(photoRows(target)).toEqual([]);
    }
  });

  it('복원할 쪽이 더 나중에 고친 글이면 옛글로 덮지 않는다', async () => {
    const t = await plazaApp({ file: live, photoDir: path.join(dir, 'photos') });
    const author = await t.person();
    const photo = await author.upload();
    const post = await author.write();
    const stale = await saveAs(t.sqlite, 'stale.sqlite');
    await author.send('PUT', `/plaza/posts/${post.id}`, plazaDraft({ title: '나중에 고친 글', photoIds: [photo] }));
    await t.sqlite.backup(backup);
    t.sqlite.close();
    // 결정을 옮기지 못한 채 놓인 옛 DB에서 운영자가 숨겼다 — 숨긴 것은 따르고 글은 그대로
    const now = await plazaApp({ file: stale, photoDir: path.join(dir, 'photos') });
    await now.admin('POST', `/posts/${post.id}/hide`);
    now.sqlite.close();
    expect(carry(backup, stale).status).toBe(0);
    expect(row(backup, 'select title, moderation from plaza_posts')).toEqual([{ title: '나중에 고친 글', moderation: 'hidden' }]);
    expect(photoRows(backup).map((p) => p.id)).toEqual([photo]);
  });
});

describe('백업 뒤에 지운 계정', () => {
  /** 표마다 줄 전부. 지운 것의 표식은 따로 본다 */
  function everything(file: string) {
    const db = new Database(file, { readonly: true });
    const tables = db.prepare("select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name <> 'gone_marks' order by 1").pluck().all() as string[];
    const rows = Object.fromEntries(tables.map((name) => [name, db.prepare(`select * from "${name}"`).all().map((r) => JSON.stringify(r)).sort()]));
    db.close();
    return rows;
  }

  it('앱에서 지운 것과 똑같이, 그 계정의 줄만 모든 표에서 사라진다', async () => {
    const photoDir = path.join(dir, 'photos');
    const t = await plazaApp({ file: live, photoDir });
    const [a, b] = [await t.person(), await t.person()];
    const now = new Date().toISOString();
    const lived = async (me: typeof a, other: typeof a, theirs: { card: string; post: string }) => {
      await me.send('POST', `/feed/${theirs.card}/reactions`, { type: 'cheer' });
      t.sqlite.prepare('insert into comments (id, post_id, user_id, body, created_at) values (?, ?, ?, ?, ?)').run(crypto.randomUUID(), theirs.card, me.id, '멋져요', now);
      await me.send('POST', `/plaza/posts/${theirs.post}/report`, { reason: 'spam' });
      await me.send('POST', `/plaza/posts/${theirs.post}/report-author`, { reason: 'abuse' });
      await me.send('POST', '/plaza/ads/ad-winter-gloves/report', { reason: 'scam' });
      await me.send('POST', `/plaza/posts/${theirs.post}/block`);
      t.sqlite.prepare("insert into daily_usage (day, subject, kind, amount, updated_at) values ('2026-12-25', ?, 'openai_records', 3, ?)").run(me.id, now);
      await me.send('POST', '/invites');
      await me.send('POST', '/me/plans', { date: now.slice(0, 10), startMin: 1200, endMin: 1260, act: 'walk', title: '저녁 산책' });
    };
    const things = async (me: typeof a) => {
      const made = (await me.send('POST', '/adventures/generate', { rawText: '퇴근하고 동네 한 바퀴 걸었다' })).json;
      await me.send('POST', `/adventures/${made.adventure.id}/share`);
      const [shown, refused] = [await me.upload(), await me.upload()];
      const post = (await me.write({ photoIds: [shown, refused] })).id as string;
      await t.admin('POST', `/photos/${shown}/approve`);
      await t.admin('POST', `/photos/${refused}/reject`);
      await t.admin('POST', `/users/${me.id}/suspend`, { days: 1, reason: 'spam' });
      await t.admin('POST', `/users/${me.id}/unsuspend`);
      return { card: row(live, 'select id from feed_posts where user_id = ?', me.id)[0]!.id as string, post };
    };
    const [ofA, ofB] = [await things(a), await things(b)];
    await lived(a, b, ofB);
    await lived(b, a, ofA);
    await t.sqlite.backup(backup);
    const mentions = Object.entries(everything(backup)).filter(([, rows]) => rows.some((r) => r.includes(a.id))).map(([name]) => name);
    expect(mentions.length).toBeGreaterThan(15);

    expect((await a.send('DELETE', '/me')).status).toBe(200);
    t.sqlite.close();
    expect(carry(backup, live)).toEqual({ status: 0, stdout: expect.stringContaining('지운 계정 1, ') });
    expect(everything(backup)).toEqual(everything(live));
    expect(row(backup, 'pragma foreign_key_check')).toEqual([]);
    // 지운 글자가 파일의 빈자리에도 남지 않는다
    expect(fs.readFileSync(backup).includes(a.id)).toBe(false);
    // 남는 것은 번호의 앞부분뿐이다
    expect(row(backup, "select * from gone_marks where kind = 'account'")).toEqual([{ mark: a.id.slice(0, 18), kind: 'account' }]);
    expect(JSON.stringify(row(backup, 'select * from gone_marks'))).not.toContain(a.id);

    const back = await plazaApp({ file: backup, photoDir });
    expect((await back.call(a.token, 'GET', '/me')).status).toBe(401);
    expect((await back.call(b.token, 'GET', '/me')).status).toBe(200);
  });

  it('다른 백업을 이어서 복원해도 지운 채다 — 백업에 표식이 있든 지금 DB에 있든', async () => {
    const t = await plazaApp({ file: live, photoDir: path.join(dir, 'photos') });
    const [author, other] = [await t.person(), await t.person()];
    const post = await author.write({ photoIds: [await author.upload()] });
    const [first, second] = [await saveAs(t.sqlite, 'first.sqlite'), await saveAs(t.sqlite, 'second.sqlite')];
    await author.send('DELETE', '/me');
    t.sqlite.close();
    expect(carry(first, live).status).toBe(0);
    expect(carry(second, first).status).toBe(0);
    for (const file of [first, second]) {
      expect(row(file, 'select id from users').map((u) => u.id)).toEqual([other.id]);
      expect(row(file, 'select id from plaza_posts where id = ?', post.id)).toEqual([]);
      expect(photoRows(file)).toEqual([]);
    }
  });

  it('지운 것인지 알 수 없으면 5로 알린다: 계보가 다르거나 표식이 없던 백업, 믿지 않는 DB, 성하지 않은 DB', async () => {
    const t = await plazaApp({ file: live, photoDir: path.join(dir, 'photos') });
    const [stays, leaves] = [await t.person(), await t.person()];
    await stays.write();
    const save = () => t.sqlite.backup(backup);
    await save();
    // 표식을 남기지 않고 사라졌다 — 그 앞 버전에서 지웠거나, 다른 백업에서 왔거나
    const hide = () => t.sqlite.prepare("delete from gone_marks where kind = 'account'").run();
    await leaves.send('DELETE', '/me');
    hide();
    const unknown = { status: 5, stdout: expect.stringContaining('지금 DB에 없는 글 0, 알 수 없는 계정 1, 알 수 없는 사진 0') };
    const cases: Record<string, () => ReturnType<typeof carry>> = {
      '계보가 같음': () => carry(backup, live),
      '믿지 않는 DB': () => carry(backup, live, 'whole', false),
      '성하지 않은 DB': () => carry(backup, live, 'part'),
      '계보가 다름': () => {
        row(backup, "update gone_marks set mark = 'elsewhere' where kind = 'origin' returning mark");
        return carry(backup, live);
      },
      '표식이 없던 백업': () => {
        const db = new Database(backup);
        db.exec('drop trigger users_gone; drop trigger plaza_photos_gone; drop table gone_marks');
        db.close();
        return carry(backup, live);
      },
    };
    const fresh = fs.readFileSync(backup);
    for (const [name, attempt] of Object.entries(cases)) {
      fs.writeFileSync(backup, fresh);
      expect(attempt(), name).toEqual(name === '계보가 같음' ? { status: 0, stdout: expect.not.stringContaining('알 수 없는') } : unknown);
      // 지우지는 않는다 — 정상 계정일 수 있다
      expect(row(backup, 'select id from users'), name).toHaveLength(2);
    }
    t.sqlite.close();
  });

  it('사진만 알 수 없어도 5다', async () => {
    const t = await plazaApp({ file: live, photoDir: path.join(dir, 'photos') });
    const author = await t.person();
    await author.upload();
    await t.sqlite.backup(backup);
    t.sqlite.exec('delete from plaza_photos; delete from gone_marks');
    t.sqlite.close();
    expect(carry(backup, live)).toEqual({ status: 5, stdout: expect.stringContaining('알 수 없는 계정 0, 알 수 없는 사진 1') });
    expect(photoRows(backup)).toHaveLength(1);
  });

  it('백업에만 있는 것이 없으면 계보를 몰라도 빠짐이 없다', async () => {
    const t = await plazaApp({ file: live, photoDir: path.join(dir, 'photos') });
    const author = await t.person();
    await author.write({ photoIds: [await author.upload()] });
    await t.sqlite.backup(backup);
    await t.person();
    t.sqlite.close();
    row(backup, "delete from gone_marks where kind = 'origin' returning mark");
    expect(carry(backup, live, 'whole', false).status).toBe(0);
    expect(row(backup, "select mark from gone_marks where kind = 'origin'")).toEqual([]); // 믿지 않는 DB의 계보는 잇지 않는다
    expect(carry(backup, live).status).toBe(0);
    expect(row(backup, "select mark from gone_marks where kind = 'origin'")).toEqual(row(live, "select mark from gone_marks where kind = 'origin'"));
  });
});

describe('없는 사진 파일 채우기', () => {
  /** 확인한 사진이 있는 DB와 사진 폴더, 그 사본(백업 사진) */
  async function withPhotos(count = 3) {
    const photoDir = path.join(dir, 'photos');
    const t = await plazaApp({ file: live, photoDir });
    const author = await t.person();
    const ids: string[] = [];
    for (let i = 0; i < count; i += 1) {
      ids.push(await author.upload());
      await author.write({ title: `글 ${i}`, photoIds: [ids[i]!] });
    }
    for (const id of ids) await t.admin('POST', `/photos/${id}/approve`);
    await t.sqlite.backup(backup);
    t.sqlite.close();
    const saved = path.join(dir, 'saved');
    fs.cpSync(photoDir, saved, { recursive: true, preserveTimestamps: true });
    const file = (id: string, folder = photoDir) => path.join(folder, `${id}.jpg`);
    const reviews = () => Object.fromEntries(photoRows(backup).map((p) => [p.id, p.review]));
    return { photoDir, saved, ids: ids as [string, string, string, string], file, reviews };
  }
  const nothing = '어디에도 없음 0';

  it('없거나 크기가 다른 것만 채우고, 줄이 없는 사진은 가져오지 않는다. 하드링크로 묶인 백업은 그대로다', async () => {
    const { photoDir, saved, ids, file } = await withPhotos(4);
    fs.writeFileSync(path.join(saved, 'ffffffff-0000-4000-8000-000000000000.jpg'), 'removed by its author');
    const [lost, cut, fine, linkedAway] = ids;
    const linked = path.join(dir, 'linked');
    fs.mkdirSync(linked);
    fs.writeFileSync(file(cut), 'cut');
    fs.linkSync(file(cut), file(cut, linked));
    fs.rmSync(file(lost));
    fs.rmSync(file(linkedAway));
    fs.symlinkSync(file(linkedAway, saved), file(linkedAway)); // 매일 백업은 링크를 사진으로 치지 않는다
    fs.chmodSync(file(lost, saved), 0o600);
    const kept = fs.statSync(file(fine)).ino;
    expect(fill('restore', backup, photoDir, live, [linked, saved])).toEqual({ status: 0, stdout: `사진 4장 가운데 채움 3, ${nothing}` });
    expect(fs.lstatSync(file(linkedAway)).isFile()).toBe(true);
    expect(fs.readdirSync(photoDir).sort()).toEqual(ids.map((id) => `${id}.jpg`).sort());
    for (const id of ids) expect(fs.readFileSync(file(id)).equals(JPEG)).toBe(true);
    expect(fs.statSync(file(lost)).mode & 0o777).toBe(0o644);
    expect(fs.statSync(file(lost)).mtimeMs).toBeCloseTo(fs.statSync(file(lost, saved)).mtimeMs, 0);
    expect(fs.statSync(file(fine)).ino).toBe(kept);
    expect(fs.readFileSync(file(cut, linked), 'utf8')).toBe('cut');
    expect(fill('restore', backup, photoDir, live, [saved]).stdout).toBe(`사진 4장 가운데 채움 0, ${nothing}`);
  });

  it('폴더가 이상하면 DB를 건드리지 않고 멈추고, 폴더가 돌아온 뒤 다시 하면 된다', async () => {
    const { photoDir, saved, ids, reviews } = await withPhotos();
    const real = path.join(dir, 'real');
    fs.renameSync(photoDir, real);
    const before = sha(backup);
    const odd: Record<string, () => void> = {
      '폴더가 없음': () => {},
      '빈 폴더 (마운트가 빠짐)': () => fs.mkdirSync(photoDir),
      '다른 폴더': () => fs.cpSync(path.dirname(new URL(import.meta.url).pathname), photoDir, { recursive: true }),
      '끊어진 링크': () => fs.symlinkSync('nowhere', photoDir),
      '폴더가 아님': () => fs.writeFileSync(photoDir, ''),
    };
    for (const [name, make] of Object.entries(odd)) {
      make();
      expect(fill('restore', backup, photoDir, live, [saved]).status, name).toBe(3);
      if (name.startsWith('빈')) expect(fs.readdirSync(photoDir)).toEqual([]);
      fs.rmSync(photoDir, { recursive: true, force: true });
    }
    fs.renameSync(real, photoDir);
    expect(sha(backup)).toBe(before);
    expect(fill('restore', backup, photoDir, live, [saved])).toEqual({ status: 0, stdout: `사진 3장 가운데 채움 0, ${nothing}` });
    expect(Object.values(reviews())).toEqual(ids.map(() => 'approved'));
  });

  it.skipIf(process.getuid?.() === 0)('읽거나 쓸 수 없는 폴더에서도 멈춘다', async () => {
    const { photoDir, saved, ids, file } = await withPhotos();
    fs.rmSync(file(ids[0]));
    const before = sha(backup);
    for (const mode of [0o000, 0o444, 0o555]) {
      fs.chmodSync(photoDir, mode);
      const { status, stdout } = fill('restore', backup, photoDir, live, [saved]);
      fs.chmodSync(photoDir, 0o755);
      expect([status, stdout.startsWith('사진 폴더') || stdout.startsWith('지금 DB에 사진이 3장')], mode.toString(8)).toEqual([3, true]);
    }
    expect(sha(backup)).toBe(before);
    expect(fs.readdirSync(photoDir)).toHaveLength(2);
    expect(fill('restore', backup, photoDir, live, [saved]).status).toBe(0);
  });

  it('그 사진만 어디에도 없으면 줄을 확인 전으로 남기고 번호를 알린다. 나중에 찾으면 채운다', async () => {
    const { photoDir, saved, ids, file, reviews } = await withPhotos();
    const lost = ids[1];
    fs.rmSync(file(lost));
    fs.renameSync(file(lost, saved), path.join(dir, 'found-later'));
    expect(fill('restore', backup, photoDir, live, [saved, path.join(dir, 'no-such')])).toEqual({
      status: 4,
      stdout: `사진 3장 가운데 채움 0, 어디에도 없음 1: ${lost}`,
    });
    expect(reviews()).toEqual({ [ids[0]]: 'approved', [lost]: 'pending', [ids[2]]: 'approved' });
    // 도는 앱의 DB는 고치지 않는다
    const before = [sha(backup), sha(live)];
    for (const db of [backup, live]) expect(fill('fill', db, photoDir, '', [saved]).status).toBe(4);
    expect([sha(backup), sha(live)]).toEqual(before);
    fs.renameSync(path.join(dir, 'found-later'), file(lost, saved));
    expect(fill('fill', backup, photoDir, '', [saved])).toEqual({ status: 0, stdout: `사진 3장 가운데 채움 1, ${nothing}` });
    const t = await plazaApp({ file: backup, photoDir });
    expect((await t.call(null, 'GET', `/plaza/photos/${lost}`)).status).toBe(404);
    expect((await t.admin('POST', `/photos/${lost}/approve`)).status).toBe(200);
    expect((await t.call(null, 'GET', `/plaza/photos/${lost}`)).raw.equals(JPEG)).toBe(true);
  });

  it('사진이 정말 모두 없어졌으면 fill로 채운다. 폴더가 없으면 만들지 않는다', async () => {
    const { photoDir, saved } = await withPhotos();
    fs.rmSync(photoDir, { recursive: true });
    expect(fill('fill', backup, photoDir, '', [saved])).toEqual({ status: 3, stdout: '사진 폴더가 없어요' });
    expect(fs.existsSync(photoDir)).toBe(false);
    fs.mkdirSync(photoDir);
    expect(fill('fill', backup, photoDir, '', [saved]).stdout).toBe(`사진 3장 가운데 채움 3, ${nothing}`);
  });

  it('새 서버(지금 DB가 없음)에는 폴더를 만들어 채우고, 사진 줄이 없는 백업은 폴더 때문에 멈추지 않는다', async () => {
    const { photoDir, saved } = await withPhotos();
    fs.rmSync(photoDir, { recursive: true });
    expect(fill('restore', backup, photoDir, '', [saved]).stdout).toBe(`사진 3장 가운데 채움 3, ${nothing}`);
    fs.rmSync(photoDir, { recursive: true });
    row(backup, 'delete from plaza_photos returning id');
    expect(fill('restore', backup, photoDir, live, [saved])).toEqual({ status: 0, stdout: `사진 0장 가운데 채움 0, ${nothing}` });
  });

  it('준 폴더에 이 백업의 사진이 한 장도 없으면 앱을 멈추기 전에 안다', async () => {
    const { saved, ids, file } = await withPhotos();
    expect(fill('match', backup, saved).status).toBe(0);
    for (const id of ids.slice(1)) fs.rmSync(file(id, saved));
    expect(fill('match', backup, saved).status).toBe(0);
    fs.writeFileSync(file(ids[0], saved), 'another photo');
    expect(fill('match', backup, saved).status).toBe(3);
    row(backup, 'delete from plaza_photos returning id');
    expect(fill('match', backup, saved).status).toBe(0);
  });
});
