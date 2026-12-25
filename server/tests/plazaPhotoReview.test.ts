import fs from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';

import { createPhotoLinks } from '../src/plaza/photoLink.js';
import { plazaApp, plazaDraft } from './helpers/plaza.js';

/** 광장 사진은 운영자가 확인하기 전까지 쓴 사람에게만 보인다 (docs/PRIVACY_AND_SAFETY.md 7.1) */

let t: Awaited<ReturnType<typeof plazaApp>>;
let author: Awaited<ReturnType<typeof t.person>>;
let reader: Awaited<ReturnType<typeof t.person>>;
beforeEach(async () => {
  t = await plazaApp();
  author = await t.person();
  reader = await t.person();
});

const open = (path: string) => t.call(null, 'GET', path);
const queuePosts = async () => (await t.admin('GET', '/queue')).json.posts;
const minePhotos = async () => (await author.send('GET', '/plaza/posts/mine')).json.posts[0].photos;

describe('확인 전 사진', () => {
  it('글은 바로 보이지만 사진은 남에게 가지 않고, 신고가 없어도 운영자 목록에 나온다', async () => {
    const photo = await author.upload();
    const post = await author.write({ photoIds: [photo] });
    expect((await reader.feed()).posts).toMatchObject([{ id: post.id, photos: [] }]);
    expect((await reader.send('GET', `/plaza/posts/${post.id}`)).json.post.photos).toEqual([]);
    expect((await open(`/plaza/photos/${photo}`)).status, '주소를 알아도 열리지 않는다').toBe(404);

    // 쓴 사람은 자기만 여는 주소로 본다
    expect(post.photos).toMatchObject([{ id: photo, pending: true }]);
    const own = await open(post.photos[0].path);
    expect(own.status).toBe(200);
    expect(own.headers.get('Cache-Control')).toBe('private, no-store');

    const [waiting] = await queuePosts();
    expect(waiting).toMatchObject({ id: post.id, reports: [], photos: [{ id: photo, review: 'pending' }] });
    expect((await open(waiting.photos[0].path)).raw.equals(own.raw)).toBe(true);
  });

  it('확인하면 모두에게 보이고 목록에서 빠진다', async () => {
    const photo = await author.upload();
    await author.write({ photoIds: [photo] });
    expect((await t.admin('POST', `/photos/${photo}/approve`)).status).toBe(200);
    expect((await reader.feed()).posts[0].photos).toEqual([{ id: photo, width: 48, height: 32, path: `/plaza/photos/${photo}` }]);
    expect((await open(`/plaza/photos/${photo}`)).status).toBe(200);
    expect(await minePhotos()).toEqual([{ id: photo, width: 48, height: 32, path: `/plaza/photos/${photo}` }]);
    expect(await queuePosts()).toEqual([]);
  });

  it('내린 사진은 파일까지 지우고, 쓴 사람에게만 몇 장인지 알린다. 글은 남는다', async () => {
    const [keep, drop] = [await author.upload(), await author.upload()];
    const post = await author.write({ photoIds: [keep, drop] });
    await t.admin('POST', `/photos/${keep}/approve`);
    await t.admin('POST', `/photos/${drop}/reject`);
    expect(fs.readdirSync(t.photoDir)).toEqual([`${keep}.jpg`]);
    const mine = (await author.send('GET', `/plaza/posts/${post.id}`)).json.post;
    expect(mine).toMatchObject({ rejectedPhotos: 1, photos: [{ id: keep }] });
    const seen = (await reader.send('GET', `/plaza/posts/${post.id}`)).json.post;
    expect(seen.photos).toHaveLength(1);
    expect(seen.rejectedPhotos).toBeUndefined();
    expect((await t.admin('POST', `/photos/${drop}/approve`)).status, '지운 사진은 다시 켤 수 없다').toBe(409);
    expect(await queuePosts()).toEqual([]);
  });

  it('확인한 글의 사진을 바꾸면 새 사진만 다시 확인을 기다린다', async () => {
    const first = await author.upload();
    const post = await author.write({ photoIds: [first] });
    await t.admin('POST', `/photos/${first}/approve`);
    const second = await author.upload();
    expect((await author.send('PUT', `/plaza/posts/${post.id}`, plazaDraft({ photoIds: [first, second] }))).status).toBe(200);
    expect((await reader.feed()).posts[0].photos.map((p: { id: string }) => p.id)).toEqual([first]);
    expect((await queuePosts())[0].photos).toMatchObject([
      { id: first, review: 'approved' },
      { id: second, review: 'pending' },
    ]);
  });

  it('글에 붙지 않은 사진은 운영자도 확인할 수 없고, 내린 글의 사진은 확인했어도 닫힌다', async () => {
    const photo = await author.upload();
    expect((await t.admin('POST', `/photos/${photo}/approve`)).status).toBe(404);
    const post = await author.write({ photoIds: [photo] });
    await t.admin('POST', `/photos/${photo}/approve`);
    await t.admin('POST', `/posts/${post.id}/hide`);
    expect((await open(`/plaza/photos/${photo}`)).status).toBe(404);
    expect(await minePhotos(), '쓴 사람에게도 주소를 주지 않는다').toEqual([]);
    await t.admin('POST', `/posts/${post.id}/restore`);
    expect(await minePhotos()).toMatchObject([{ id: photo }]);
  });

  it.each([
    ['내리면', (id: string) => t.admin('POST', `/posts/${id}/hide`)],
    ['쓴 사람을 정지하면', () => t.admin('POST', `/users/${author.id}/suspend`, { days: 1 })],
  ])('파일을 지우지 않고 %s 쓴 사람이 받아 둔 주소도 닫히고, 운영자만 볼 수 있다', async (_how, act) => {
    const photo = await author.upload();
    const post = await author.write({ photoIds: [photo] });
    const kept = post.photos[0].path;
    expect((await open(kept)).status).toBe(200);
    expect((await act(post.id)).status).toBe(200);
    expect((await open(kept)).status).toBe(404);
    expect(await minePhotos()).toEqual([]);
    expect(fs.readdirSync(t.photoDir)).toEqual([`${photo}.jpg`]);
    const { photos } = (await t.admin('GET', `/posts/${post.id}`)).json.post;
    expect((await open(photos[0].path)).status).toBe(200);
  });
});

describe('확인 전 사진 주소', () => {
  it('두 시간이 지나면 닫히고, 서명을 바꾸거나 다른 사진에 붙이면 열리지 않는다', async () => {
    const photo = await author.upload();
    const other = await author.upload();
    const post = await author.write({ photoIds: [photo, other] });
    const { path } = post.photos[0];
    expect((await open(path)).status).toBe(200);
    expect((await open(path.replace(photo, other))).status).toBe(404);
    expect((await open(`${path}x`)).status).toBe(404);
    const [base, key] = path.split('?key=');
    const [expires, sig] = key.split('.');
    expect((await open(`${base}?key=${Number(expires) + 3_600_000}.${sig}`)).status, '끝나는 때를 늘릴 수 없다').toBe(404);
    for (const bad of ['', '.', 'x.y', `${expires}.`, `${expires}.${sig}.z`, `NaN.${sig}`]) {
      expect((await open(`${base}?key=${bad}`)).status, bad).toBe(404);
    }
    t.clock.ms += 2 * 3_600_000;
    expect((await open(path)).status).toBe(404);
    expect((await open((await minePhotos())[0].path)).status, '목록을 다시 받으면 새 주소').toBe(200);
  });

  it('서명은 서버 비밀값에서 나온다', () => {
    const now = () => 1_800_000_000_000;
    const [a, b] = [createPhotoLinks('secret-a', now), createPhotoLinks('secret-b', now)];
    const keyFor = (reader: 'author' | 'admin') => new URLSearchParams(a.sign('p1', reader).split('?')[1]).get('key')!;
    for (const reader of ['author', 'admin'] as const) {
      expect(a.readerOf('p1', keyFor(reader))).toBe(reader);
      expect(b.readerOf('p1', keyFor(reader))).toBeNull();
    }
    expect(a.readerOf('p1', undefined)).toBeNull();
  });
});
