import { eq, sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDb, MIGRATIONS_FOLDER, runMigrations } from '../src/db/index.js';
import { plazaPhotos, plazaPosts, plazaRejectedPhotos, users } from '../src/db/schema.js';
import { Operations } from '../src/ops/operations.js';
import { runPlazaAdmin } from '../src/plaza/adminCli.js';
import { STRAY_FILE_MS, SWEEP_INTERVAL_MS, sweepPlaza } from '../src/plaza/sweep.js';
import { JPEG, PLAZA_ADMIN_TOKEN, plazaApp, plazaDraft } from './helpers/plaza.js';

/** 광장 사진은 운영자가 확인하기 전까지 쓴 사람에게만 보인다 (docs/PRIVACY_AND_SAFETY.md 7.1) */

let t: Awaited<ReturnType<typeof plazaApp>>;
let author: Awaited<ReturnType<typeof t.person>>;
let reader: Awaited<ReturnType<typeof t.person>>;
beforeEach(async () => {
  t = await plazaApp();
  author = await t.person();
  reader = await t.person();
});
afterEach(() => {
  fs.chmodSync(t.photoDir, 0o755);
  vi.restoreAllMocks();
});

const HOUR = 3_600_000;
const queue = async () => (await t.admin('GET', '/queue')).json;
const minePhotos = async () => (await author.send('GET', '/plaza/posts/mine')).json.posts[0].photos;
const reviewOf = (id: string) => t.db.select().from(plazaPhotos).where(eq(plazaPhotos.id, id)).get()?.review;
const rejectedIds = () => t.db.select().from(plazaRejectedPhotos).all().map((r) => r.id);

/** 사진 하나가 붙은 글과, 쓴 사람이 받은 그 사진의 원래 주소 */
async function posted() {
  const photo = await author.upload();
  const post = await author.write({ photoIds: [photo] });
  return { photo, post, address: post.photos[0].path as string };
}

/** 같은 주소를 여러 사람이 열어 본다. 운영자만 운영자 주소로 연다 */
async function opened(photo: string, address = `/plaza/photos/${photo}`) {
  const status = async (res: ReturnType<typeof t.call>) => (await res).status;
  return {
    author: await status(author.send('GET', address)),
    reader: await status(reader.send('GET', address)),
    signedOut: await status(t.call(null, 'GET', address)),
    badToken: await status(t.call('not-a-token', 'GET', address)),
    adminToken: await status(t.call(PLAZA_ADMIN_TOKEN, 'GET', address)),
    admin: await status(t.admin('GET', `/photos/${photo}`)),
  };
}
const NOBODY = { author: 404, reader: 404, signedOut: 404, badToken: 404, adminToken: 404 };
const EVERYONE = { author: 200, reader: 200, signedOut: 200, badToken: 200, adminToken: 200, admin: 200 };

/** 폴더에 쓰지 못하게 해서 파일 지우기·옮기기가 정말 EACCES로 실패하게 한다 (root는 막히지 않는다) */
const lockFolder = () => fs.chmodSync(t.photoDir, 0o555);
const unlockFolder = () => fs.chmodSync(t.photoDir, 0o755);
const asRoot = process.getuid?.() === 0;

describe('누가 사진을 열 수 있나', () => {
  it('확인 전에는 로그인한 쓴 사람과 운영자만 — 원래 주소를 받은 다른 사람이나 로그인하지 않은 사람은 못 연다', async () => {
    const { photo, post, address } = await posted();
    expect(post.photos).toEqual([{ id: photo, width: 48, height: 32, path: `/plaza/photos/${photo}`, pending: true }]);
    expect(await opened(photo, address)).toEqual({ ...NOBODY, author: 200, admin: 200 });

    const own = await author.send('GET', address);
    expect(own.raw.equals(JPEG)).toBe(true);
    expect(own.headers.get('Cache-Control')).toBe('private, no-store');
    expect(own.headers.get('ETag')).toBeNull();
    // 못 여는 까닭은 어느 것이나 없는 사진과 같다 — 확인을 기다리는 사진이 있다는 것도 알리지 않는다
    const missing = await t.call(null, 'GET', '/plaza/photos/00000000-0000-4000-8000-000000000000');
    for (const res of [await reader.send('GET', address), await t.call(null, 'GET', address)]) {
      expect([res.status, res.json]).toEqual([missing.status, missing.json]);
    }
  });

  it('주소에 무엇을 붙여도 열리지 않는다', async () => {
    const { address } = await posted();
    for (const query of ['?key=1', '?key=9999999999999.x', `?user=${author.id}`, `?token=${PLAZA_ADMIN_TOKEN}`]) {
      expect((await t.call(null, 'GET', address + query)).status, query).toBe(404);
    }
  });

  it('쓴 사람의 세션이 끝나면 그 토큰으로도 열리지 않는다', async () => {
    const { address } = await posted();
    expect((await author.send('GET', address)).status).toBe(200);
    expect((await author.send('DELETE', '/me')).status).toBe(200);
    expect((await author.send('GET', address)).status).toBe(404);
  });

  it('운영자 주소는 운영자 토큰이 있어야 열린다', async () => {
    const { photo } = await posted();
    const url = `/admin/plaza/photos/${photo}`;
    expect((await t.call(null, 'GET', url)).status).toBe(401);
    expect((await author.send('GET', url)).status, '쓴 사람의 토큰으로도 안 된다').toBe(401);
    const seen = await t.admin('GET', `/photos/${photo}`);
    expect(seen.raw.equals(JPEG)).toBe(true);
    expect(seen.headers.get('Cache-Control')).toBe('private, no-store');
  });

  it('확인하면 누구나 연다. 브라우저는 저장한 사진도 볼 때마다 다시 묻고, 내린 뒤에는 404를 받는다', async () => {
    const { photo, address } = await posted();
    await t.admin('POST', `/photos/${photo}/approve`);
    expect(await opened(photo, address)).toEqual(EVERYONE);
    const first = await t.call(null, 'GET', address);
    expect(first.headers.get('Cache-Control')).toBe('private, no-cache');
    const again = () => t.app.request(address, { headers: { 'If-None-Match': first.headers.get('ETag')! } });
    expect((await again()).status).toBe(304);
    await t.admin('POST', `/photos/${photo}/reject`);
    expect((await again()).status).toBe(404);
  });

  it.each([
    ['글을 내리면', (id: string) => t.admin('POST', `/posts/${id}/hide`), (id: string) => t.admin('POST', `/posts/${id}/restore`)],
    ['쓴 사람을 정지하면', () => t.admin('POST', `/users/${author.id}/suspend`, { days: 1 }), () => t.admin('POST', `/users/${author.id}/unsuspend`)],
  ])('%s 확인 전 사진도 확인한 사진도 운영자만 연다. 파일은 그대로 둔다', async (_how, close, reopen) => {
    const [pending, approved] = [await author.upload(), await author.upload()];
    const post = await author.write({ photoIds: [pending, approved] });
    await t.admin('POST', `/photos/${approved}/approve`);
    const files = t.files();
    expect((await close(post.id)).status).toBe(200);
    for (const photo of [pending, approved]) expect(await opened(photo)).toEqual({ ...NOBODY, admin: 200 });
    expect(await minePhotos(), '쓴 사람에게도 주소를 주지 않는다').toEqual([]);

    // 내린 글의 사진은 내린 사진이 아니다 — 며칠 뒤 청소도 지우지 않고, 남은 파일로 알리지도 않는다
    expect(sweepPlaza(t.db, t.photoDir, Date.now() + 90 * 24 * HOUR)).toMatchObject({ orphans: 0, strays: 0, failed: 0 });
    expect(t.files()).toEqual(files);
    expect((await queue()).filesLeft).toEqual([]);

    expect((await reopen(post.id)).status).toBe(200);
    expect(await opened(pending)).toEqual({ ...NOBODY, author: 200, admin: 200 });
    expect(await opened(approved)).toEqual(EVERYONE);
  });

  it('운영자가 지운 글의 사진은 아무도 못 열고, 쓴 내용·사진 줄·파일이 함께 사라진다', async () => {
    const { photo, post, address } = await posted();
    await reader.send('POST', `/plaza/posts/${post.id}/report`, { reason: 'sexual' });
    expect((await t.admin('DELETE', `/posts/${post.id}`)).json).toEqual({ ok: true, filesLeft: 0 });
    expect(await opened(photo, address)).toEqual({ ...NOBODY, admin: 404 });
    expect(t.files()).toEqual([]);
    expect(reviewOf(photo)).toBeUndefined();
    const { post: left } = (await t.admin('GET', `/posts/${post.id}`)).json;
    expect(left).toMatchObject({ moderation: 'removed', title: '', body: '', contact: '', region: null, detail: { kind: 'meetup' }, photos: [] });
    expect(left.reports).toMatchObject([{ reason: 'sexual', resolution: 'delete' }]);
  });
});

describe('확인하기', () => {
  it('글은 바로 보이지만 사진은 남에게 가지 않고, 신고가 없어도 운영자 목록에 나온다', async () => {
    const { photo, post } = await posted();
    expect((await reader.feed()).posts).toMatchObject([{ id: post.id, photos: [] }]);
    expect((await reader.send('GET', `/plaza/posts/${post.id}`)).json.post.photos).toEqual([]);
    const [waiting] = (await queue()).posts;
    expect(waiting).toMatchObject({ id: post.id, reports: [] });
    expect(waiting.photos).toEqual([{ id: photo, review: 'pending' }]);
  });

  it('확인하면 모두에게 보이고 목록에서 빠진다', async () => {
    const { photo } = await posted();
    expect((await t.admin('POST', `/photos/${photo}/approve`)).status).toBe(200);
    const shown = [{ id: photo, width: 48, height: 32, path: `/plaza/photos/${photo}` }];
    expect((await reader.feed()).posts[0].photos).toEqual(shown);
    expect(await minePhotos()).toEqual(shown);
    expect((await queue()).posts).toEqual([]);
  });

  it('내린 사진은 파일까지 지우고, 쓴 사람에게만 몇 장인지 알린다. 글은 남는다', async () => {
    const [keep, drop] = [await author.upload(), await author.upload()];
    const post = await author.write({ photoIds: [keep, drop] });
    await t.admin('POST', `/photos/${keep}/approve`);
    expect((await t.admin('POST', `/photos/${drop}/reject`)).json).toEqual({ photo: { id: drop, review: 'rejected', fileLeft: false } });
    expect(t.files()).toEqual([`${keep}.jpg`]);
    expect(await opened(drop)).toEqual({ ...NOBODY, admin: 404 });
    const mine = (await author.send('GET', `/plaza/posts/${post.id}`)).json.post;
    expect(mine).toMatchObject({ rejectedPhotos: 1, photos: [{ id: keep }] });
    const seen = (await reader.send('GET', `/plaza/posts/${post.id}`)).json.post;
    expect(seen.photos).toHaveLength(1);
    expect(seen.rejectedPhotos).toBeUndefined();
    expect((await t.admin('POST', `/photos/${drop}/approve`)).status, '내린 사진은 다시 켤 수 없다').toBe(409);
    expect((await queue()).posts).toEqual([]);
  });

  it('내린 사진 알림은 쓴 사람이 글을 고치거나 운영자가 글을 지우면 끝난다', async () => {
    const [mine, other] = [await posted(), await posted()];
    for (const { photo } of [mine, other]) await t.admin('POST', `/photos/${photo}/reject`);
    const edited = await author.send('PUT', `/plaza/posts/${mine.post.id}`, plazaDraft());
    expect(edited.json.post.rejectedPhotos).toBeUndefined();
    expect(rejectedIds()).toEqual([other.photo]);
    await t.admin('DELETE', `/posts/${other.post.id}`);
    expect(rejectedIds()).toEqual([]);
  });

  it('확인한 글의 사진을 바꾸면 새 사진만 다시 확인을 기다린다', async () => {
    const { photo: first, post } = await posted();
    await t.admin('POST', `/photos/${first}/approve`);
    const second = await author.upload();
    expect((await author.send('PUT', `/plaza/posts/${post.id}`, plazaDraft({ photoIds: [first, second] }))).status).toBe(200);
    expect((await reader.feed()).posts[0].photos.map((p: { id: string }) => p.id)).toEqual([first]);
    expect((await queue()).posts[0].photos).toEqual([
      { id: first, review: 'approved' },
      { id: second, review: 'pending' },
    ]);
  });

  it('글에 붙지 않은 사진은 쓴 사람도 운영자도 열거나 확인할 수 없다', async () => {
    const photo = await author.upload();
    expect(await opened(photo)).toEqual({ ...NOBODY, admin: 404 });
    for (const action of ['approve', 'reject']) expect((await t.admin('POST', `/photos/${photo}/${action}`)).status).toBe(404);
  });

  it('파일이 없는 사진은 확인되지 않는다', async () => {
    const { photo } = await posted();
    fs.rmSync(path.join(t.photoDir, `${photo}.jpg.pending`));
    expect((await t.admin('POST', `/photos/${photo}/approve`)).json.error.code).toBe('no_file');
    expect(reviewOf(photo)).toBe('pending');
  });
});

describe.skipIf(asRoot)('파일을 지우지 못할 때', () => {
  const run = (...argv: string[]) =>
    runPlazaAdmin(argv, {
      call: async (method, url, body) => {
        const { status, json } = await t.admin(method, url, body);
        return { status, data: json };
      },
    });
  const opsAt = (ms: number) => new Operations({ db: t.db, plazaPhotoDir: t.photoDir, clock: () => ms, log: () => {} }).check();
  beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));

  it.each([
    ['확인 전 사진', false],
    ['보이던 사진', true],
  ])('%s을 내리면 파일이 남아도 곧바로 아무도 못 열고, 다시 하면 파일만 지운다', async (_what, shownBefore) => {
    const { photo, address } = await posted();
    if (shownBefore) await t.admin('POST', `/photos/${photo}/approve`);
    const file = t.files();
    expect(file).toEqual([shownBefore ? `${photo}.jpg` : `${photo}.jpg.pending`]);

    lockFolder();
    const failed = await t.admin('POST', `/photos/${photo}/reject`);
    expect([failed.status, failed.json]).toEqual([200, { photo: { id: photo, review: 'rejected', fileLeft: true } }]);
    expect(t.files()).toEqual(file);
    expect(await opened(photo, address)).toEqual({ ...NOBODY, admin: 404 });
    expect(await minePhotos()).toEqual([]);

    // 운영자가 안다: 목록·명령·상태 점검
    expect((await queue()).filesLeft).toEqual(file);
    const listed = await run('queue');
    expect(listed.text).toContain('못 지운 사진 파일 1개');
    expect(listed.text).toContain(photo);
    expect(opsAt(Date.now())).toMatchObject({ ok: false, issues: ['plaza_files'], plaza: { filesLeft: 1 } });

    // 다시 해도 안 되면 그대로 닫힌 채 실패로 끝나고, 청소도 멈추지 않는다
    const again = await run('photo-no', photo);
    expect(again.ok).toBe(false);
    expect(again.text).toContain('파일은 아직 못 지웠어요');
    expect(sweepPlaza(t.db, t.photoDir, Date.now())).toMatchObject({ strays: 0, failed: 1, error: { code: 'EACCES' } });
    expect(await opened(photo, address)).toEqual({ ...NOBODY, admin: 404 });

    unlockFolder();
    expect(await run('photo-no', photo)).toEqual({ ok: true, text: `사진 내림  ${photo}` });
    expect(t.files()).toEqual([]);
    expect(await opened(photo, address)).toEqual({ ...NOBODY, admin: 404 });
    expect((await queue()).filesLeft).toEqual([]);
    expect(opsAt(Date.now())).toMatchObject({ ok: true, plaza: { filesLeft: 0 } });
    const { actions } = (await t.admin('GET', '/log')).json;
    expect(actions.map((a: { action: string }) => a.action), '다시 한 것은 기록을 늘리지 않는다').toEqual(shownBefore ? ['reject', 'approve'] : ['reject']);
  });

  it('운영자가 다시 하지 않아도 다음 청소가 지운다', async () => {
    const { photo } = await posted();
    lockFolder();
    await t.admin('POST', `/photos/${photo}/reject`);
    unlockFolder();
    expect(sweepPlaza(t.db, t.photoDir, Date.now())).toMatchObject({ strays: 1, failed: 0 });
    expect(t.files()).toEqual([]);
    expect(rejectedIds(), '쓴 사람에게 알릴 줄은 남는다').toEqual([photo]);
  });

  it('내린 뒤 못 지운 파일은 쓴 사람이 계정을 지울 때 함께 지우고, 처리 기록도 남지 않는다', async () => {
    const { photo } = await posted();
    lockFolder();
    await t.admin('POST', `/photos/${photo}/reject`);
    unlockFolder();
    expect((await t.admin('GET', '/log')).json.actions).toHaveLength(1);
    expect((await author.send('DELETE', '/me')).status).toBe(200);
    expect(t.files()).toEqual([]);
    expect(rejectedIds()).toEqual([]);
    expect((await t.admin('GET', '/log')).json.actions).toEqual([]);
  });

  it('글을 지울 때 파일이 남으면 몇 개인지 알리고, 줄 없는 파일로 청소한다', async () => {
    const { photo, post, address } = await posted();
    lockFolder();
    const gone = await run('delete', post.id);
    expect(gone).toMatchObject({ ok: true, text: expect.stringContaining('사진 파일 1개는 아직 못 지웠어요') });
    expect(await opened(photo, address)).toEqual({ ...NOBODY, admin: 404 });
    // 곧 치워질 것은 알리지 않다가, 청소가 두 번 지나도 남으면 알린다
    const later = Date.now() + STRAY_FILE_MS + 2 * SWEEP_INTERVAL_MS + HOUR;
    expect(opsAt(Date.now()).issues).toEqual([]);
    expect(opsAt(later).issues).toEqual(['plaza_files']);
    unlockFolder();
    expect(sweepPlaza(t.db, t.photoDir, Date.now() + 2 * STRAY_FILE_MS)).toMatchObject({ strays: 1, failed: 0 });
    expect(t.files()).toEqual([]);
  });

  it('쓴 사람이 사진을 바꿀 때 옛 파일이 안 지워져도 글은 제대로 바뀐다', async () => {
    const { photo: old, post } = await posted();
    const next = await author.upload();
    lockFolder();
    const res = await author.send('PUT', `/plaza/posts/${post.id}`, plazaDraft({ title: '바꾼 제목이에요', photoIds: [next] }));
    expect(res.status).toBe(200);
    expect(res.json.post).toMatchObject({ title: '바꾼 제목이에요', photos: [{ id: next }] });
    expect(await opened(old)).toEqual({ ...NOBODY, admin: 404 });
  });

  it('확인하다 파일을 옮기지 못하면 확인 전으로 남고, 다시 하면 된다', async () => {
    const { photo } = await posted();
    lockFolder();
    expect((await t.admin('POST', `/photos/${photo}/approve`)).status).toBe(500);
    expect(reviewOf(photo)).toBe('pending');
    expect(await opened(photo)).toEqual({ ...NOBODY, author: 200, admin: 200 });
    unlockFolder();
    expect((await t.admin('POST', `/photos/${photo}/approve`)).status).toBe(200);
    expect(await opened(photo)).toEqual(EVERYONE);
  });

  it('사진 하나가 안 지워져도 나머지는 지운다', async () => {
    const photos = [await author.upload(), await author.upload(), await author.upload()];
    const post = await author.write({ photoIds: photos });
    const rm = fs.rmSync;
    vi.spyOn(fs, 'rmSync').mockImplementation((file, options) => {
      if (String(file).includes(photos[0]!)) throw Object.assign(new Error('synthetic'), { code: 'EACCES' });
      rm(file, options);
    });
    expect((await t.admin('DELETE', `/posts/${post.id}`)).json).toEqual({ ok: true, filesLeft: 1 });
    expect(t.files()).toEqual([`${photos[0]}.jpg.pending`]);
  });

  it('사진 폴더를 읽지 못하면 남은 것이 없다고 하지 않는다', async () => {
    await posted();
    fs.chmodSync(t.photoDir, 0o000);
    expect((await queue()).filesLeft).toBeNull();
    expect((await run('queue')).text).toContain('사진 폴더를 읽지 못해요');
    expect(opsAt(Date.now())).toMatchObject({ issues: ['plaza_files'], plaza: { posts: 1, filesLeft: null } });
  });
});

describe('사진 확인을 모르는 앞 버전으로 되돌릴 때', () => {
  /** 앞 버전(168e055)의 사진 보기: 보이는 글이면 `<id>.jpg`를 찾아 로그인도 확인 여부도 보지 않고 준다 */
  const oldServerOpens = (photo: string) => {
    const row = t.db.select().from(plazaPhotos).where(eq(plazaPhotos.id, photo)).get();
    const post = row?.postId ? t.db.select().from(plazaPosts).where(eq(plazaPosts.id, row.postId)).get() : undefined;
    return post?.moderation === 'visible' && fs.existsSync(path.join(t.photoDir, `${photo}.jpg`));
  };

  it('확인 전 사진은 앞 버전이 찾지 못하고, 확인한 사진은 그대로 열린다', async () => {
    const { photo } = await posted();
    expect(oldServerOpens(photo)).toBe(false);
    await t.admin('POST', `/photos/${photo}/approve`);
    expect(oldServerOpens(photo)).toBe(true);
    await t.admin('POST', `/photos/${photo}/reject`);
    expect(oldServerOpens(photo)).toBe(false);
  });

  it.skipIf(asRoot)('보이던 사진을 내렸는데 파일이 남아도 앞 버전이 열지 못하고, 쓴 사람에게 알리는 수와 남은 파일은 잃지 않는다', async () => {
    const { photo, post } = await posted();
    await t.admin('POST', `/photos/${photo}/approve`);
    expect(oldServerOpens(photo)).toBe(true);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    lockFolder();
    expect((await t.admin('POST', `/photos/${photo}/reject`)).json.photo.fileLeft).toBe(true);
    expect(t.files(), '앞 버전이 찾는 이름 그대로 남았다').toEqual([`${photo}.jpg`]);
    expect(oldServerOpens(photo)).toBe(false);
    expect((await author.send('GET', `/plaza/posts/${post.id}`)).json.post).toMatchObject({ rejectedPhotos: 1, photos: [] });
    expect((await t.admin('GET', `/posts/${post.id}`)).json.post.photos).toEqual([{ id: photo, review: 'rejected' }]);
    expect((await queue()).filesLeft).toEqual([`${photo}.jpg`]);
  });

  /** 앞 버전(168e055)이 사진을 올릴 때 넣는 칸 그대로 — review도 review_gate도 모른다 */
  const oldServerInsert = (userId: string): unknown => {
    try {
      return t.db.run(sql`insert into plaza_photos (id, user_id, post_id, position, mime, bytes, width, height, created_at)
        values ('old-photo', ${userId}, null, 0, 'image/jpeg', 1, 1, 1, ${new Date().toISOString()})`);
    } catch (error) {
      return (error as Error).cause;
    }
  };
  const REFUSED = { code: 'SQLITE_CONSTRAINT_TRIGGER', message: expect.stringContaining('without photo review') };

  it('앞 버전이 새로 받은 사진은 DB가 넣지 않는다. 있던 사진을 붙이고 빼는 것과 새 버전의 올리기는 된다', async () => {
    const { photo, post } = await posted();
    expect(oldServerInsert(author.id)).toMatchObject(REFUSED);
    expect(reviewOf('old-photo')).toBeUndefined();
    t.db.run(sql`update plaza_photos set post_id = ${post.id}, position = 1 where id = ${photo}`);
    t.db.run(sql`delete from plaza_photos where id = ${photo}`);
    await posted();
  });

  it('표를 다시 만드는 마이그레이션이 막는 장치를 지워도 켜질 때 다시 생긴다', () => {
    t.db.run(sql`drop trigger plaza_photos_review_guard`);
    expect(oldServerInsert(author.id)).toMatchObject({ changes: 1 });
    t.db.run(sql`delete from plaza_photos where id = 'old-photo'`);
    runMigrations(t.db);
    expect(oldServerInsert(author.id)).toMatchObject(REFUSED);
    runMigrations(t.db);
  });

  it('앞 버전이 모르는 내린 사진 줄은 계정이나 글을 지울 때 따라 지워진다', async () => {
    const [mine, other] = [await posted(), await posted()];
    for (const { photo } of [mine, other]) await t.admin('POST', `/photos/${photo}/reject`);
    expect(rejectedIds()).toHaveLength(2);
    t.db.run(sql`delete from plaza_posts where id = ${mine.post.id}`);
    expect(rejectedIds()).toEqual([other.photo]);
    const foreignKeys = t.db.all<{ table: string; on_delete: string }>(sql`pragma foreign_key_list(plaza_rejected_photos)`);
    expect(foreignKeys.map((k) => [k.table, k.on_delete]).sort()).toEqual([['plaza_posts', 'CASCADE'], ['users', 'CASCADE']]);
  });

  it('내린 사진을 plaza_photos에 표시하던 DB(0018)도 옮겨서 올린다', () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-migrations-'));
    fs.cpSync(MIGRATIONS_FOLDER, folder, { recursive: true });
    const journalFile = path.join(folder, 'meta/_journal.json');
    const journal = JSON.parse(fs.readFileSync(journalFile, 'utf8'));
    const guard = journal.entries.findIndex((e: { tag: string }) => e.tag.endsWith('_plaza_photo_guard'));
    fs.writeFileSync(journalFile, JSON.stringify({ ...journal, entries: journal.entries.slice(0, guard) }));

    const { db } = createDb(':memory:');
    migrate(db, { migrationsFolder: folder });
    db.insert(users).values({ id: 'u', displayName: '모험가', createdAt: '2026-12-25', updatedAt: '2026-12-25' }).run();
    db.run(sql`insert into plaza_posts (id, user_id, kind, hobby_id, title, body, contact, detail_json, created_at, updated_at)
      values ('p', 'u', 'used', 'running', '제목', '글', '연락', '{}', '2026-12-25', '2026-12-25')`);
    for (const review of ['pending', 'approved', 'rejected']) {
      db.run(sql`insert into plaza_photos (id, user_id, post_id, mime, bytes, width, height, review, reviewed_at, created_at)
        values (${review}, 'u', 'p', 'image/png', 1, 1, 1, ${review}, ${review === 'pending' ? null : '2026-12-26'}, '2026-12-25')`);
    }
    runMigrations(db);
    expect(db.select().from(plazaPhotos).all().map((r) => [r.id, r.review])).toEqual([['pending', 'pending'], ['approved', 'approved']]);
    expect(db.select().from(plazaRejectedPhotos).all()).toEqual([
      { id: 'rejected', userId: 'u', postId: 'p', mime: 'image/png', rejectedAt: '2026-12-26' },
    ]);
  });

  it('확인이 생기기 전 사진은 켜질 때 확인 전 자리로 옮긴다', async () => {
    const [old, seen] = [await author.upload(), await author.upload()];
    await author.write({ photoIds: [old, seen] });
    await t.admin('POST', `/photos/${seen}/approve`);
    fs.renameSync(path.join(t.photoDir, `${old}.jpg.pending`), path.join(t.photoDir, `${old}.jpg`));
    expect(oldServerOpens(old)).toBe(true);
    // 옮기기 전에도 새 버전은 이름이 아니라 확인 여부로 막는다
    expect(await opened(old)).toEqual({ ...NOBODY, author: 200, admin: 200 });

    expect(sweepPlaza(t.db, t.photoDir)).toMatchObject({ held: 1, strays: 0, failed: 0 });
    expect(t.files()).toEqual([`${old}.jpg.pending`, `${seen}.jpg`].sort());
    expect(oldServerOpens(old)).toBe(false);
    expect(await opened(old)).toEqual({ ...NOBODY, author: 200, admin: 200 });
    expect(await opened(seen)).toEqual(EVERYONE);
    expect(sweepPlaza(t.db, t.photoDir)).toMatchObject({ held: 0 });
  });

  it('앞 버전에서 계정을 지워 남은 확인 전 파일은 새 버전이 치운다', async () => {
    const { photo } = await posted();
    t.db.delete(plazaPhotos).where(eq(plazaPhotos.id, photo)).run();
    expect(sweepPlaza(t.db, t.photoDir, Date.now() + 2 * STRAY_FILE_MS)).toMatchObject({ strays: 1 });
    expect(t.files()).toEqual([]);
  });
});
