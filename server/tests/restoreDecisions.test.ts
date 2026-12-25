import Database from 'better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { dropOldMarks, KEEP_HOURS } from '../src/db/goneMarks.js';
import { createDb, MIGRATIONS_FOLDER } from '../src/db/index.js';
import { sweepOwnerless } from '../src/db/ownerless.js';
import { seedDemoFeed } from '../src/db/seed.js';
import { ORPHAN_PHOTO_MS, sweepPlaza } from '../src/plaza/sweep.js';
import { JPEG, plazaApp, plazaDraft } from './helpers/plaza.js';
import { TERMS_START } from './helpers/terms.js';

/**
 * 백업을 복원할 때 그 뒤에 지운 계정과 광장 상태(고친 글·지운 사진·내린 사진·숨기기·지우기·정지)를 옮기는 일(carry_decisions)과 없는 사진
 * 파일을 채우는 일(fill_photos) — scripts/deploy/restore.sh. 셸은 리눅스 서버에서만 돌므로 그 안의 Python만 꺼내 진짜 DB 파일과
 * 폴더에 돌린다. 복원 전체는 docs/OPERATIONS.md "연습".
 */

const script = (name: string) => fs.readFileSync(path.resolve(import.meta.dirname, `../../scripts/deploy/${name}`), 'utf8');
const RESTORE = script('restore.sh');
const CARRY = /<<'PY'\n([\s\S]*?)\nPY\n/.exec(RESTORE)![1]!;
const FILL = /<<'PHOTOS'\n([\s\S]*?)\nPHOTOS\n/.exec(RESTORE)![1]!;
const LOOK = /<<'LOOK'\n([\s\S]*?)\nLOOK\n/.exec(RESTORE)![1]!;
/** snapshot_db가 백업 사본에서 표식을 빼는 문장 */
const FORGET = /"(DELETE FROM gone_marks [^"]*)"/.exec(script('lib.sh'))![1]!;

let dir: string;
let backup: string;
let live: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-restore-'));
  [backup, live] = [path.join(dir, 'backup.sqlite'), path.join(dir, 'live.sqlite')];
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

/** 끝 코드 0은 빠짐없이 옮김, 5는 백업 뒤에 지운 계정·사진을 다 모름, 6은 기록·공유 카드만 모름. file은 지금 DB가 앱이 쓰던 그 파일인지 — null은 앱이 적은 적이 없을 때 */
function carry(target: string, current: string, mode: 'whole' | 'part' = 'whole', file: 'trusted' | 'replaced' | null = 'trusted') {
  const args = ['-I', '-', target, current, mode, ...(file ? [file] : [])];
  const { status, stdout } = spawnSync('python3', args, { input: CARRY, encoding: 'utf8' });
  return { status, stdout };
}
/** 모드 restore·fill은 lib.sh의 PHOTO_DIR, match는 운영자가 준 폴더 */
function fill(mode: 'match' | 'restore' | 'fill', db: string, folder: string, current = '', places: string[] = []) {
  const args = ['-I', '-', mode, db, folder, String(process.getuid!()), current, ...places];
  const { status, stdout } = spawnSync('python3', args, { input: FILL, encoding: 'utf8' });
  return { status, stdout: stdout.trim() };
}
/** 공개를 열기 전에 놓인 DB를 보는 것 (restore.sh --check). 0은 지우거나 내린 것이 남아 있지 않음 */
function look(db: string) {
  const { status, stdout } = spawnSync('python3', ['-I', '-', db], { input: LOOK, encoding: 'utf8' });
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
    expect(carry(backup, live)).toEqual({ status: 0, stdout: '지운 계정 1, 뒤에 바뀐 글 2, 지운 사진 1, 내린 사진 1, 숨긴 글 1, 지운 글 1, 정지 1, 지금 DB에 없는 글 0, 지운 계정의 닉네임 묶음 0, 사라지는 새 계정 0, 사라지는 새 기록 0\n' });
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
      stdout: '지운 계정 0, 뒤에 바뀐 글 0, 지운 사진 0, 내린 사진 0, 숨긴 글 0, 지운 글 0, 정지 0, 지금 DB에 없는 글 8, 지운 계정의 닉네임 묶음 0, 알 수 없는 계정 9, 알 수 없는 사진 8, 지웠을 수 있는 기록 27, 내렸을 수 있는 카드 0, 옮기지 못한 닉네임 묶음 0\n',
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
    expect(row(wrong, "select mark, kind from gone_marks where kind <> 'origin'")).toEqual([{ mark: draft.slice(0, 18), kind: 'draft' }]);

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
    expect(row(backup, "select mark from gone_marks where kind = 'account'")).toEqual([{ mark: a.id.slice(0, 18) }]);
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

  it('지운 것을 다 알 수 없으면 5로 알리고 아무도 지우지 않는다: 순번이 빔, 계보가 다름, 표식이 없던 백업, 앱이 쓰던 파일이 아닌 DB, 성하지 않은 DB, 백업보다 옛 DB', async () => {
    const t = await plazaApp({ file: live, photoDir: path.join(dir, 'photos') });
    const [stays, leaves] = [await t.person(), await t.person()];
    await stays.write();
    await t.sqlite.backup(backup);
    await leaves.send('DELETE', '/me');
    const whole = await saveAs(t.sqlite, 'whole.sqlite');
    const accountMark = "delete from gone_marks where kind = 'account' returning seq";
    // 순번은 이어지는데 그 계정의 것이 아니다 — 이 DB를 믿을 수 있을 때만 "지운 것이 아니다"가 된다
    const otherMark = "update gone_marks set mark = 'elsewhere' where kind = 'account' returning seq";
    const change = (file: string, sql: string) => () => row(file, sql);
    const cases: Record<string, [() => unknown, ...([mode: 'whole' | 'part', file?: 'replaced' | null] | [])]> = {
      '그 계정의 표식이 없음': [change(live, accountMark)],
      '계보가 다름': [() => [row(live, accountMark), row(backup, "update gone_marks set mark = 'elsewhere' where kind = 'origin' returning mark")]],
      '표식이 없던 백업': [
        () => {
          row(live, accountMark);
          const db = new Database(backup);
          for (const { type, name } of db.prepare("select type, name from sqlite_master where name = 'gone_marks' or name like '%_gone'").all() as { type: string; name: string }[]) {
            db.exec(`drop ${type} ${name}`);
          }
          db.close();
        },
      ],
      '앱이 쓰던 파일인지 모르는 DB': [change(live, otherMark), 'whole', null],
      '앱이 쓰던 파일이 아닌 DB': [change(live, otherMark), 'whole', 'replaced'],
      '성하지 않은 DB': [change(live, otherMark), 'part'],
      '백업보다 옛 DB': [change(backup, "update sqlite_sequence set seq = 1000 where name = 'gone_marks' returning seq")],
    };
    t.sqlite.close();
    const fresh = fs.readFileSync(backup);
    expect(carry(backup, live)).toEqual({ status: 0, stdout: expect.not.stringContaining('알 수 없는') });
    for (const [name, [make, mode, file]] of Object.entries(cases)) {
      fs.writeFileSync(backup, fresh);
      fs.copyFileSync(whole, live);
      make();
      const result = carry(backup, live, mode, file);
      const older = name === '백업보다 옛 DB'; // 지운 계정의 표식은 있어 그 계정은 빠진다
      expect(result, name).toEqual({ status: 5, stdout: expect.stringContaining(`알 수 없는 계정 ${older ? 0 : 1}, 알 수 없는 사진 0`) });
      expect(row(backup, 'select id from users'), name).toHaveLength(older ? 1 : 2); // 지우지는 않는다 — 정상 계정일 수 있다
      expect(row(backup, "select seq from gone_marks where kind = 'origin'"), name).toEqual([]); // 계보를 잇지 않는다
      const known = (db: string) => row(db, "select mark from gone_marks where kind = 'account'");
      expect(known(backup), name).toEqual(expect.arrayContaining(known(live))); // 아는 것은 그래도 옮겨 둔다
    }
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

  it('백업에만 있는 것이 없으면 계보를 몰라도 빠짐이 없다. 앱이 쓰던 파일이 바뀌어 있으면 그래도 5다', async () => {
    const t = await plazaApp({ file: live, photoDir: path.join(dir, 'photos') });
    const author = await t.person();
    await author.write({ photoIds: [await author.upload()] });
    await t.sqlite.backup(backup);
    await t.person();
    t.sqlite.close();
    row(backup, "delete from gone_marks where kind = 'origin' returning mark");
    const fresh = fs.readFileSync(backup);
    expect(carry(backup, live, 'whole', null).status).toBe(0);
    fs.writeFileSync(backup, fresh);
    expect(carry(backup, live, 'whole', 'replaced').status).toBe(5);
    expect(row(backup, "select mark from gone_marks where kind = 'origin'")).toEqual([]); // 믿지 않는 DB의 계보는 잇지 않는다
    expect(carry(backup, live).status).toBe(0);
    expect(row(backup, "select mark from gone_marks where kind = 'origin'")).toEqual(row(live, "select mark from gone_marks where kind = 'origin'"));
  });
});

describe('표식의 기한', () => {
  const HOUR_MS = 3_600_000;
  const marks = (file: string) => row(file, 'select seq, mark, kind, gone_at from gone_marks order by seq');
  /** snapshot_db처럼 — 표식을 빼고 떠 둔다 */
  async function backUp(sqlite: Database.Database, name: string) {
    const file = await saveAs(sqlite, name);
    const db = new Database(file);
    db.pragma('journal_mode = DELETE');
    db.exec(FORGET);
    db.exec('VACUUM');
    db.close();
    return file;
  }

  it('줄이 빠지면 순번·종류·시간만 적는다. 계정과 사진만 번호의 앞 18자를 적고, 기록과 공유 카드는 적지 않는다', async () => {
    const t = await plazaApp({ file: live, photoDir: path.join(dir, 'photos') });
    const me = await t.person();
    const [draft, photo] = [await me.upload(), await me.upload()];
    const post = await me.write({ photoIds: [photo] });
    const made = (await me.send('POST', '/adventures/generate', { rawText: '퇴근하고 동네 한 바퀴 걸었다' })).json.adventure;
    await me.send('POST', `/adventures/${made.id}/share`);
    const before = Date.now();
    await me.send('DELETE', `/adventures/${made.id}/share`);
    await me.send('DELETE', `/entries/${made.entryId}`);
    await me.send('PUT', `/plaza/posts/${post.id}`, plazaDraft());
    sweepPlaza(t.db, t.photoDir, Date.now() + 2 * ORPHAN_PHOTO_MS);
    await me.send('DELETE', '/me'); // 남은 예시 기록 셋도 함께 빠진다
    t.sqlite.close();
    const hour = (ms: number) => `${new Date(ms).toISOString().slice(0, 13)}:00:00Z`;
    const [origin, ...rest] = marks(live);
    expect(origin).toEqual({ seq: 1, mark: expect.stringMatching(/^[0-9a-f]{32}$/), kind: 'origin', gone_at: null });
    expect(rest.map((m) => [m.seq, m.kind, m.mark])).toEqual([
      [2, 'card', null],
      [3, 'record', null],
      [4, 'photo', photo.slice(0, 18)],
      [5, 'draft', draft.slice(0, 18)],
      [6, 'record', null],
      [7, 'record', null],
      [8, 'record', null],
      [9, 'account', me.id.slice(0, 18)],
    ]);
    for (const m of rest) expect([hour(before), hour(Date.now())]).toContain(m.gone_at);
  });

  it(`${KEEP_HOURS}시간이 지나면 치운다 — 바로 앞까지는 남고, 앞날로 적힌 것도 치운다. 계보와 순번은 남는다`, () => {
    const { db, sqlite } = createDb(live);
    migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
    const put = (at: string | null) => sqlite.prepare('insert into gone_marks (mark, kind, gone_at) values (?, ?, ?)').run(at ?? 'line', at ? 'account' : 'origin', at);
    const now = Date.parse('2026-12-25T12:59:59Z');
    for (const at of [null, '2026-12-11T12:00:00Z', '2026-12-11T13:00:00Z', '2026-12-11T14:00:00Z', '2026-12-25T12:00:00Z', '2026-12-25T13:00:00Z', '2026-12-25T14:00:00Z']) put(at);
    const left = () => sqlite.prepare('select mark from gone_marks order by seq').pluck().all();
    expect(sweepOwnerless(db, path.join(dir, 'avatars'), now).marks).toBe(3); // 서버가 켜질 때와 한 시간마다
    expect(left()).toEqual(['line', '2026-12-11T14:00:00Z', '2026-12-25T12:00:00Z', '2026-12-25T13:00:00Z']);
    expect(dropOldMarks(db, now + 1000)).toBe(1); // 13시 정각 — 11일 14시대에 지운 것이 335시간을 채웠다
    // 한 시간마다 치우므로 가장 늦게 치우는 것도 지운 지 14일 안이다
    expect(KEEP_HOURS * HOUR_MS + HOUR_MS).toBe(14 * 24 * HOUR_MS);
    dropOldMarks(db, now + 400 * HOUR_MS);
    expect(left()).toEqual(['line']);
    put('2027-01-11T00:00:00Z');
    expect(sqlite.prepare("select seq from gone_marks where kind = 'account'").pluck().all()).toEqual([8]);
    sqlite.close();
  });

  it('치울 줄 모르는 앞 버전 서버가 도는 동안에도, 계정이나 사진을 지울 때 함께 치운다', async () => {
    const t = await plazaApp({ file: live });
    const [a, b] = [await t.person(), await t.person()];
    const old = t.sqlite.prepare("insert into gone_marks (mark, kind, gone_at) values ('old', 'account', strftime('%Y-%m-%dT%H:00:00Z', 'now', ?))");
    old.run(`-${KEEP_HOURS} hours`);
    old.run(`-${KEEP_HOURS - 1} hours`);
    old.run('+2 hours');
    const left = () => t.sqlite.prepare("select count(*) from gone_marks where mark = 'old'").pluck().get();
    await a.upload();
    t.sqlite.exec('delete from plaza_photos');
    expect(left()).toBe(1);
    old.run('-1000 hours');
    await b.send('DELETE', '/me');
    expect(left()).toBe(1);
  });

  it('백업에는 표식을 싣지 않는다. 그 백업으로도 지운 것은 지운 채고, 이어서 다른 백업으로 가도 같다', async () => {
    const t = await plazaApp({ file: live, photoDir: path.join(dir, 'photos') });
    const [stays, first, second] = [await t.person(), await t.person(), await t.person()];
    const oldest = await backUp(t.sqlite, 'oldest.sqlite');
    await first.send('DELETE', '/me');
    const middle = await backUp(t.sqlite, 'middle.sqlite');
    await second.send('DELETE', '/me');
    const newest = await backUp(t.sqlite, 'newest.sqlite');
    const kept = marks(live);
    t.sqlite.close();
    for (const file of [oldest, middle, newest]) {
      expect(marks(file)).toEqual([kept[0]]);
      expect(fs.readFileSync(file).includes(first.id.slice(0, 18))).toBe(file === oldest); // 그때는 있던 계정이다
    }
    let current = live;
    for (const target of [middle, oldest, newest]) {
      expect(carry(target, current), target).toEqual({ status: 0, stdout: expect.not.stringContaining('알 수 없는') });
      expect(row(target, 'select id from users').map((u) => u.id)).toEqual([stays.id]);
      expect(marks(target)).toEqual(kept); // 순번까지 그대로 이어진다 — 옮기며 빠진 줄을 다시 세지 않는다
      current = target;
    }
  });

  it('기한이 지나 표식을 치운 뒤에는, 그 앞의 백업이 아무리 오래 남아 있어도 믿지 않는다. 지운 것이 없던 동안의 백업은 오래돼도 된다', async () => {
    const photoDir = path.join(dir, 'photos');
    const t = await plazaApp({ file: live, photoDir });
    const [stays, left] = [await t.person(), await t.person()];
    const photo = await stays.upload();
    const post = await stays.write({ photoIds: [photo] });
    await t.admin('POST', `/photos/${photo}/approve`);
    const quiet = await backUp(t.sqlite, 'quiet.sqlite'); // 이 뒤 백업이 내리 실패했다
    const late = Date.now() + (KEEP_HOURS + 1) * HOUR_MS;
    expect(dropOldMarks(t.db, late)).toBe(0);
    const calm = await saveAs(t.sqlite, 'calm.sqlite');
    expect(carry(quiet, calm).status).toBe(0); // 한 달이 지났어도 그 뒤에 지운 것이 없다

    const stale = await backUp(t.sqlite, 'stale.sqlite');
    await left.send('DELETE', '/me');
    const before = await saveAs(t.sqlite, 'before.sqlite'); // 치우기 전 (치우기가 늦어진 때도 같다)
    dropOldMarks(t.db, late);
    const after = await backUp(t.sqlite, 'after.sqlite');
    await stays.send('PUT', `/plaza/posts/${post.id}`, plazaDraft());
    const now = await saveAs(t.sqlite, 'now.sqlite');
    t.sqlite.close();

    const fresh = fs.readFileSync(stale);
    expect(carry(stale, before)).toEqual({ status: 0, stdout: expect.stringContaining('지운 계정 1, ') });
    fs.writeFileSync(stale, fresh);
    // 계정 표식은 치웠고 사진 표식만 남았다 — 남은 것은 지우고, 모르는 것이 있다고 알린다
    expect(carry(stale, now)).toEqual({ status: 5, stdout: expect.stringMatching(/^지운 계정 0, .*알 수 없는 계정 1, 알 수 없는 사진 0, 지웠을 수 있는 기록 3/) });
    expect(row(stale, 'select id from users')).toHaveLength(2);
    expect(photoRows(stale)).toEqual([]);
    // 치운 뒤에 뜬 백업은 그 뒤의 표식이 다 있으니 된다
    expect(carry(after, now)).toEqual({ status: 0, stdout: expect.not.stringContaining('알 수 없는') });
    expect(photoRows(after)).toEqual([]);
  });

  it('여러 표식 가운데 하나만 비어도 믿지 않는다', async () => {
    const t = await plazaApp({ file: live });
    const people = [await t.person(), await t.person(), await t.person()];
    const old = await backUp(t.sqlite, 'old.sqlite');
    for (const p of people) await p.send('DELETE', '/me');
    const seqs = row(live, "select seq from gone_marks where kind <> 'origin'").map((m) => m.seq as number);
    t.sqlite.close();
    const [target, current] = [fs.readFileSync(old), await fs.promises.readFile(live)];
    for (const seq of seqs) {
      fs.writeFileSync(old, target);
      fs.writeFileSync(live, current);
      const gone = row(live, 'delete from gone_marks where seq = ? returning kind', seq)[0]!.kind;
      expect(carry(old, live).status, `${seq} ${gone}`).toBe(gone === 'account' ? 5 : 0); // 기록 표식만 비면 되살아날 계정도 기록도 없다
    }
  });
});

describe('백업 뒤에 지운 기록과 내린 공유 카드', () => {
  async function sharing() {
    const photoDir = path.join(dir, 'photos');
    const t = await plazaApp({ file: live, photoDir });
    const me = await t.person();
    const record = async (rawText: string, share = true) => {
      const { id, entryId } = (await me.send('POST', '/adventures/generate', { rawText })).json.adventure;
      const card = share ? ((await me.send('POST', `/adventures/${id}/share`)).json.post.id as string) : null;
      return { id: id as string, entryId: entryId as string, card };
    };
    const open = (file: string) => plazaApp({ file, photoDir });
    return { t, me, record, open };
  }
  type App = Awaited<ReturnType<typeof plazaApp>>;
  const cardsIn = async (t: App, token: string) => (await t.call(token, 'GET', '/feed')).json.posts.map((p: { id: string }) => p.id);

  it('되살아날 것이 있으면 6이다. 이어서 놓아도 그 카드는 남에게 보이지 않고, 쓴 사람이 내렸다 다시 올리면 보인다', async () => {
    const { t, me, record, open } = await sharing();
    const reader = await t.person();
    const [kept, unshared, removed, quiet] = [await record('한강에서 5km 뛰었다'), await record('책을 읽었다'), await record('집에서 요리했다'), await record('청소를 했다', false)];
    await t.sqlite.backup(backup);
    const fresh = fs.readFileSync(backup);
    expect(carry(backup, live).status).toBe(0);
    fs.writeFileSync(backup, fresh);
    await me.send('DELETE', `/adventures/${unshared.id}/share`);
    await me.send('DELETE', `/entries/${removed.entryId}`);
    await me.send('DELETE', `/entries/${quiet.entryId}`);
    await record('백업 뒤에 산책했다');
    t.sqlite.close();

    expect(carry(backup, live)).toEqual({
      status: 6,
      stdout: expect.stringContaining('사라지는 새 계정 0, 사라지는 새 기록 1, 알 수 없는 계정 0, 알 수 없는 사진 0, 지웠을 수 있는 기록 2, 내렸을 수 있는 카드 2'),
    });
    const back = await open(backup);
    expect(await cardsIn(back, reader.token)).toEqual([kept.card]);
    for (const [card, status] of [[kept.card, 200], [unshared.card, 404], [removed.card, 404]] as const) {
      expect((await back.call(reader.token, 'POST', `/feed/${card}/reactions`, { type: 'cheer' })).status).toBe(status);
    }
    // 이 DB에서 뜬 것이 지금 DB일 때 같은 백업을 다시 복원해도 숨긴 채다
    fs.writeFileSync(live, fresh);
    const held = await saveAs(back.sqlite, 'held.sqlite');
    expect(carry(live, held).status).toBe(0);
    const again = await open(live);
    expect(await cardsIn(again, reader.token)).toEqual([kept.card]);
    expect((await again.call(me.token, 'DELETE', `/adventures/${unshared.id}/share`)).json.removed).toBe(true);
    const card = (await again.call(me.token, 'POST', `/adventures/${unshared.id}/share`)).json.post.id;
    expect((await cardsIn(again, reader.token)).sort()).toEqual([kept.card, card].sort());
  });

  it('앞 버전 서버가 줄만 지웠어도 6이고, 내렸다 다시 올린 카드의 옛것도 센다', async () => {
    const { t, me, record } = await sharing();
    const [one, two] = [await record('한강에서 5km 뛰었다'), await record('책을 읽었다')];
    const [before, later] = [await saveAs(t.sqlite, 'before.sqlite'), await saveAs(t.sqlite, 'later.sqlite')];
    t.sqlite.prepare('delete from feed_posts where id = ?').run(one.card);
    expect(carry(before, live)).toEqual({ status: 6, stdout: expect.stringMatching(/지웠을 수 있는 기록 0, 내렸을 수 있는 카드 1, /) });
    await me.send('DELETE', `/adventures/${two.id}/share`);
    await me.send('POST', `/adventures/${two.id}/share`);
    t.sqlite.close();
    expect(carry(later, live)).toEqual({ status: 6, stdout: expect.stringMatching(/내렸을 수 있는 카드 2, /) });
  });

  it('백업을 잘못 골랐다가 되돌리면 그 사이 지운 것이 없을 때만 그대로 돌아온다', async () => {
    const { t, me, record, open } = await sharing();
    const wrong = await saveAs(t.sqlite, 'wrong.sqlite');
    const [one, two] = [await record('한강에서 5km 뛰었다'), await record('책을 읽었다')];
    const middle = await saveAs(t.sqlite, 'middle.sqlite');
    await me.send('DELETE', `/adventures/${two.id}/share`);
    const safety = await saveAs(t.sqlite, 'safety.sqlite');
    const spare = await saveAs(t.sqlite, 'spare.sqlite');
    t.sqlite.close();

    expect(carry(wrong, live).status).toBe(0);
    expect(row(wrong, 'select id from feed_posts')).toEqual([]);
    // 두 기록이 없던 DB를 거쳐도, 그 앞에 내린 일이 순번으로 남아 있다
    expect(carry(middle, wrong)).toEqual({ status: 6, stdout: expect.stringContaining('내렸을 수 있는 카드 2') });
    expect(carry(safety, wrong)).toEqual({ status: 0, stdout: expect.not.stringContaining('카드') });
    const back = await open(safety);
    expect(await cardsIn(back, me.token)).toEqual([one.card]);
    back.sqlite.close();

    const during = await open(wrong);
    const other = (await during.call(me.token, 'POST', '/adventures/generate', { rawText: '되돌리기 전에 걸었다' })).json.adventure;
    await during.call(me.token, 'DELETE', `/entries/${other.entryId}`);
    during.sqlite.close();
    expect(carry(spare, wrong)).toEqual({ status: 6, stdout: expect.stringContaining('지웠을 수 있는 기록 2, 내렸을 수 있는 카드 0') });
  });

  it('지운 계정의 기록과 카드는 계정과 함께 빠지므로 멈추지 않고, 데모 카드는 세지도 숨기지도 않는다', async () => {
    const { t, record, open, me } = await sharing();
    await record('한강에서 5km 뛰었다');
    await seedDemoFeed(t.db);
    const demo = row(live, 'select id from feed_posts where adventure_id is null').length;
    expect(demo).toBeGreaterThan(0);
    await t.sqlite.backup(backup);
    const fresh = fs.readFileSync(backup);
    await me.send('DELETE', '/me');
    t.sqlite.close();
    expect(carry(backup, live)).toEqual({ status: 0, stdout: expect.stringContaining('지운 계정 1, ') });
    fs.writeFileSync(backup, fresh);
    expect(carry(backup, '', 'part')).toEqual({ status: 5, stdout: expect.stringContaining('내렸을 수 있는 카드 1') });
    const back = await open(backup);
    expect(await cardsIn(back, (await back.person()).token)).toHaveLength(demo);
  });
});

describe('지운 계정의 닉네임 묶음 (바뀐 약관 시행 뒤)', () => {
  const DAY_MS = 86_400_000;
  /** 지운 계정의 묶음 — 비교값과 기한뿐이다. 그 사람이 처음 받은 임시 닉네임의 것도 있다 */
  const holds = (file: string) => row(file, 'select nickname_key as key, name, until from nickname_holds where user_id is null and until is not null order by until, key');
  /** 시행 뒤의 광장 앱 — 닉네임을 고른 사람을 만든다 */
  async function named(file = live) {
    const t = await plazaApp({ file, photoDir: path.join(dir, 'photos') });
    t.clock.ms = Math.max(TERMS_START, Date.now());
    const join = async (nickname: string) => {
      const { token, user } = (await t.call(null, 'POST', '/auth/anonymous', { ageBand: 'adult' })).json;
      const rename = async (name: string) => (await t.call(token, 'PUT', '/me/nickname', { nickname: name })).status;
      expect(await rename(nickname), nickname).toBe(200);
      return { id: user.id as string, rename, leave: () => t.call(token, 'DELETE', '/me') };
    };
    return { t, join };
  }

  it('백업 뒤에 지운 계정은 돌아오지 않고, 쓰던 닉네임은 거듭 복원해도 원래 30일까지만 묶인다', async () => {
    const { t, join } = await named();
    const [leaves, stays] = [await join('가람솔'), await join('새벽별')];
    const later = await saveAs(t.sqlite, 'later.sqlite');
    await t.sqlite.backup(backup);
    t.clock.ms += 3 * DAY_MS;
    const erasedAt = t.clock.ms;
    await leaves.leave();
    t.sqlite.close();
    const until = new Date(erasedAt + 30 * DAY_MS).toISOString();
    const original = holds(live);
    expect(original).toEqual([expect.anything(), { key: expect.stringMatching(/^[0-9a-f]{64}$/), name: null, until }]);

    // 수동 복원, 그 위에 한 번 더
    expect(carry(backup, live)).toEqual({ status: 0, stdout: expect.stringContaining('지운 계정 1, ') });
    expect(carry(later, backup)).toEqual({ status: 0, stdout: expect.stringContaining('지운 계정의 닉네임 묶음 2, ') });
    for (const file of [backup, later]) {
      expect(row(file, "select id, nickname from users where auth_provider <> 'seed'"), file).toEqual([{ id: stays.id, nickname: '새벽별' }]);
      expect(holds(file), file).toEqual(original);
    }
    const back = await named(later);
    const taker = await back.join('달그림자');
    back.t.clock.ms = Date.parse(until) - 1;
    expect(await taker.rename('가람솔')).toBe(409);
    sweepPlaza(back.t.db, back.t.photoDir, back.t.clock.ms);
    expect(holds(later)).toEqual(original.slice(-1));
    back.t.clock.ms += 1;
    expect(sweepPlaza(back.t.db, back.t.photoDir, back.t.clock.ms).nicknameHolds).toBe(1);
    back.t.clock.ms += 30 * DAY_MS; // 방금 고른 닉네임은 30일에 한 번 바꾼다
    expect(await taker.rename('가람솔')).toBe(200);
  });

  it('전에 쓰던 닉네임의 묶음도 저마다의 기한대로 남고, 백업에 이미 있던 묶음은 짧아지지 않는다', async () => {
    const { t, join } = await named();
    const [first, second] = [await join('가람솔'), await join('새벽별')];
    t.clock.ms += 30 * DAY_MS;
    expect(await second.rename('달그림자')).toBe(200); // 새벽별은 그 사람 이름으로 30일 묶인다
    await first.leave();
    await t.sqlite.backup(backup);
    const before = holds(backup); // 가람솔
    t.clock.ms += DAY_MS;
    await second.leave();
    t.sqlite.close();
    const original = holds(live);
    expect([before.length, original.length]).toEqual([1, 3]); // 새벽별은 바꾼 때부터, 달그림자는 지운 때부터
    expect(carry(backup, live).status).toBe(0);
    expect(holds(backup)).toEqual(original);
    expect(row(backup, 'select * from nickname_holds where user_id is not null or name in (?, ?)', '새벽별', '달그림자')).toEqual([]);

    // 같은 비교값이 양쪽에 있으면 늦게 끝나는 쪽
    const key = original[0]!.key as string;
    for (const [mine, theirs] of [['2027-03-01', '2027-03-05'], ['2027-03-05', '2027-03-01']] as const) {
      row(backup, 'update nickname_holds set until = ? where nickname_key = ? returning until', mine, key);
      row(live, 'update nickname_holds set until = ? where nickname_key = ? returning until', theirs, key);
      expect(carry(backup, live).status).toBe(0);
      expect(row(backup, 'select until from nickname_holds where nickname_key = ?', key)).toEqual([{ until: '2027-03-05' }]);
    }
  });

  it('닉네임이 생기기 전 백업에는 옮길 표가 없으므로 6이고, 표를 만들지 않아 그 뒤 마이그레이션이 된다', async () => {
    const { t, join } = await named();
    const leaves = await join('가람솔');
    await t.sqlite.backup(backup);
    const old = new Database(backup);
    old.exec(`drop index users_nickname_key; drop table nickname_holds;
      ${['nickname', 'nickname_key', 'nickname_changed_at', 'nickname_pick', 'nickname_repick'].map((c) => `alter table users drop column ${c}`).join(';')}`);
    old.close();
    const fresh = fs.readFileSync(backup);
    t.sqlite.exec('delete from nickname_holds');
    expect(carry(backup, live).status).toBe(0);
    fs.writeFileSync(backup, fresh);
    await leaves.leave();
    t.sqlite.close();
    expect(carry(backup, live)).toEqual({ status: 6, stdout: expect.stringMatching(/지운 계정의 닉네임 묶음 0, .*옮기지 못한 닉네임 묶음 1\n$/) });
    expect(row(backup, "select name from sqlite_master where name = 'nickname_holds'")).toEqual([]);
  });
});

describe('공개를 다시 열기 전에 보는 것', () => {
  it('옮긴 DB에는 지우거나 내린 것이 없다. 옮기지 않았으면 무엇이 남았는지 센다', async () => {
    await decidedAfterBackup();
    const fresh = fs.readFileSync(backup);
    expect(carry(backup, live).status).toBe(0);
    expect(look(backup)).toEqual({ status: 0, stdout: '확인 전 사진 1, 복원으로 숨긴 글 0, 복원으로 숨긴 공유 카드 0, 처리 전 신고 2, 가리키는 줄이 없는 줄 0' });

    // (확인 전 하나는 바꾼 글에 새로 붙인 사진이다) 결정과 표식만 있고 줄은 그대로인 DB
    fs.writeFileSync(backup, fresh);
    const db = new Database(backup);
    db.prepare('attach ? as cur').run(live);
    db.exec(`insert into gone_marks (mark, kind, gone_at) select mark, kind, gone_at from cur.gone_marks where kind <> 'origin';
      insert into plaza_rejected_photos select * from cur.plaza_rejected_photos;
      update plaza_posts set moderation = 'removed' where id in (select id from cur.plaza_posts where moderation = 'removed')`);
    db.close();
    expect(look(backup)).toEqual({ status: 1, stdout: expect.stringMatching(/^지운 계정 1, 지운 사진 [1-9]\d*, 내린 사진 1, 지운 글의 내용 1$/) });
  });

  it('사람이 볼 것을 세고, 표가 없는 옛 DB에서도 된다. 읽지 못하는 DB는 통과시키지 않는다', async () => {
    await decidedAfterBackup();
    expect(carry(backup, '', 'part').status).toBe(5);
    expect(look(backup)).toEqual({ status: 0, stdout: expect.stringMatching(/^확인 전 사진 8, 복원으로 숨긴 글 8, /) });
    const old = path.join(dir, 'old.sqlite');
    new Database(old).exec('create table users(id primary key)').close();
    expect(look(old).status).toBe(0);
    fs.writeFileSync(old, 'not a database at all, just text'.repeat(100));
    expect(look(old).status).toBe(1);
    const busy = new Database(live);
    busy.exec('pragma journal_mode = delete; begin exclusive');
    expect(look(live).status).toBe(1);
    busy.close();
  }, 20_000);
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
