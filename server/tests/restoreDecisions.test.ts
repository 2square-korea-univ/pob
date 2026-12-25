import Database from 'better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createDb, MIGRATIONS_FOLDER } from '../src/db/index.js';
import { plazaApp, plazaDraft } from './helpers/plaza.js';

/**
 * 백업을 복원할 때 그 뒤의 광장 결정(내린 사진·숨기기·지우기·정지)을 옮기는 일 — scripts/deploy/restore.sh의 carry_decisions.
 * 셸은 리눅스 서버에서만 돌므로 그 안의 Python만 꺼내 진짜 DB 파일에 돌린다. 복원 전체는 docs/OPERATIONS.md "연습".
 */

const RESTORE = fs.readFileSync(path.resolve(import.meta.dirname, '../../scripts/deploy/restore.sh'), 'utf8');
const CARRY = /<<'PY'\n([\s\S]*?)\nPY\n/.exec(RESTORE)![1]!;

let dir: string;
let backup: string;
let live: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-restore-'));
  [backup, live] = [path.join(dir, 'backup.sqlite'), path.join(dir, 'live.sqlite')];
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function carry(target: string, current: string, mode: 'whole' | 'part' = 'whole') {
  const { status, stdout } = spawnSync('python3', ['-I', '-', target, current, mode], { input: CARRY, encoding: 'utf8' });
  return { status, stdout };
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
    expect(carry(backup, live)).toEqual({ status: 0, stdout: '내린 사진 1, 숨긴 글 1, 지운 글 1, 정지 1, 지운 계정의 글 1\n' });
    filesBack(made);
    const { t, seen } = await photosIn(made);
    expect(seen).toEqual({
      normal: [200, 200],
      rejected: [404, 404],
      hidden: [404, 404],
      removed: [404, 404],
      suspended: [404, 404],
      left: [404, 404],
      swapped: [404, 200], // 쓴 사람이 글에서 뺐던 사진 — 다시 확인하기 전에는 쓴 사람만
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

  it('운영자는 백업 뒤의 신고와 되살아난 계정의 글을 목록에서 보고, 처리한 기록도 남는다', async () => {
    const made = await decidedAfterBackup();
    carry(backup, live);
    const { t } = await photosIn(made);
    const queue = (await t.admin('GET', '/queue')).json;
    const waiting = queue.posts.map((p: { id: string; hiddenReason: string | null }) => [p.id, p.hiddenReason]);
    expect(waiting).toContainEqual([made.normal.post, null]);
    expect(waiting).toContainEqual([made.left.post, 'restore']);
    expect(queue.people.map((p: { userId: string }) => p.userId)).toEqual([made.normal.author.id]);
    const actions = (await t.admin('GET', '/log')).json.actions.map((a: { action: string }) => a.action);
    for (const action of ['reject', 'hide', 'delete', 'suspend']) expect(actions).toContain(action);
    expect((await t.admin('POST', `/posts/${made.left.post}/restore`)).status).toBe(200);
  });

  it('두 번 옮겨도 같고, 되돌림·정지 풀기도 마지막 결정을 따른다', async () => {
    const made = await decidedAfterBackup();
    const now = await plazaApp({ file: live, photoDir: made.photoDir });
    await now.admin('POST', `/posts/${made.hidden.post}/restore`);
    await now.admin('POST', `/users/${made.suspended.author.id}/unsuspend`);
    now.sqlite.close();
    const first = carry(backup, live);
    const rows = () => {
      const db = new Database(backup, { readonly: true });
      const all = ['plaza_posts', 'plaza_photos', 'plaza_rejected_photos', 'plaza_members', 'plaza_reports', 'plaza_moderation_log'].map((name) =>
        db.prepare(`select * from ${name} order by 1`).all().map((r) => ({ ...(r as object), hidden_at: null })),
      );
      db.close();
      return all;
    };
    const once = rows();
    expect(carry(backup, live)).toEqual(first);
    expect(rows()).toEqual(once);
    filesBack(made);
    const { seen } = await photosIn(made);
    expect([seen.hidden, seen.suspended, seen.rejected]).toEqual([[200, 200], [200, 200], [404, 404]]);
  });

  it('지금 DB가 성하지 않으면(part) 거기 없는 계정을 지운 것으로 보지 않는다. 읽히는 결정은 옮긴다', async () => {
    const made = await decidedAfterBackup();
    expect(carry(backup, live, 'part').stdout).toContain('지운 계정의 글 0');
    const { t } = await photosIn(made);
    expect((await t.admin('GET', `/posts/${made.left.post}`)).json.post.moderation).toBe('visible');
    expect((await t.admin('GET', `/posts/${made.removed.post}`)).json.post.moderation).toBe('removed');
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

  it('지금 DB에 확인한 기록이 없으면 백업의 "확인함"을 믿지 않는다', async () => {
    const made = await decidedAfterBackup();
    fs.renameSync(live, `${live}.new`);
    copyRows(beforeReview(live), `${live}.new`);
    expect(carry(backup, live).status).toBe(0);
    filesBack(made);
    const { seen } = await photosIn(made);
    for (const name of NAMES) expect(seen[name][0], name).toBe(404);
  });
});

