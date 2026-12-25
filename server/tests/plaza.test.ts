import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  PLAZA_REPORT_HIDE_AT,
  type PlazaPostDraft,
  hobbiesInText,
  isRegionKey,
  plazaPrivacyWarnings,
  plazaProblems,
  plazaTier,
  shiftIsoDate,
  todayIso,
} from '../../packages/shared/src/index.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { plazaAds, plazaPosts, profiles, userInventory, users } from '../src/db/schema.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { PLAZA_DAILY_POSTS } from '../src/plaza/routes.js';
import { stripImageMetadata } from '../src/plaza/photos.js';

/**
 * 광장 사용자 글 — 인메모리 SQLite + 임시 사진 폴더. 실제 LLM 호출 없음.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const JPEG = fs.readFileSync(path.join(HERE, 'fixtures/plaza-48x32.jpg'));
const PNG = fs.readFileSync(path.join(HERE, 'fixtures/plaza-16x16.png'));
const ADMIN = 'test-admin-token-0123456789abcdef';

/** IFD0에 기기 이름(Make), GPS IFD에 위도를 넣은 EXIF APP1 조각을 JPEG 맨 앞(SOI 뒤)에 끼운다 */
function withExif(jpeg: Buffer): Buffer {
  const tiff = Buffer.alloc(200);
  tiff.write('MM', 0, 'latin1');
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);
  // IFD0: Make(0x010f, ASCII) + GPSInfo(0x8825, LONG)
  tiff.writeUInt16BE(2, 8);
  const make = 'SecretPhoneModel\0';
  tiff.writeUInt16BE(0x010f, 10);
  tiff.writeUInt16BE(2, 12);
  tiff.writeUInt32BE(make.length, 14);
  tiff.writeUInt32BE(100, 18);
  tiff.writeUInt16BE(0x8825, 22);
  tiff.writeUInt16BE(4, 24);
  tiff.writeUInt32BE(1, 26);
  tiff.writeUInt32BE(40, 30);
  tiff.writeUInt32BE(0, 34);
  // GPS IFD @40: GPSLatitudeRef 'N', GPSLatitude 37/1 33/1 5665/100
  tiff.writeUInt16BE(2, 40);
  tiff.writeUInt16BE(0x0001, 42);
  tiff.writeUInt16BE(2, 44);
  tiff.writeUInt32BE(2, 46);
  tiff.write('N\0', 50, 'latin1');
  tiff.writeUInt16BE(0x0002, 54);
  tiff.writeUInt16BE(5, 56);
  tiff.writeUInt32BE(3, 58);
  tiff.writeUInt32BE(140, 62);
  tiff.writeUInt32BE(0, 66);
  tiff.write(make, 100, 'latin1');
  [37, 1, 33, 1, 5665, 100].forEach((n, i) => tiff.writeUInt32BE(n, 140 + i * 4));
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const header = Buffer.from([0xff, 0xe1, 0, 0]);
  header.writeUInt16BE(payload.length + 2, 2);
  const comment = Buffer.from('SecretJpegComment', 'latin1');
  const com = Buffer.concat([Buffer.from([0xff, 0xfe, 0, comment.length + 2]), comment]);
  return Buffer.concat([jpeg.subarray(0, 2), header, payload, com, jpeg.subarray(2), Buffer.from('trailing-secret')]);
}

function inDays(days: number, time = '19:30') {
  return `${shiftIsoDate(todayIso(), days)}T${time}`;
}

function draft(over: Partial<PlazaPostDraft> = {}): PlazaPostDraft {
  return {
    hobbyId: 'running',
    region: '서울 마포구',
    title: '금요 나이트런 같이 달려요',
    body: '6분대 페이스로 천천히 7km 달려요. 처음 오셔도 괜찮아요.',
    contact: 'https://open.kakao.com/o/example',
    photoIds: [],
    detail: { kind: 'meetup', startsAt: inDays(3), online: false },
    adultConfirmed: false,
    ...over,
  };
}

async function setup() {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const photoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-plaza-test-'));
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
    adminToken: ADMIN,
    plazaPhotoDir: photoDir,
  });
  const call = async (token: string | null, method: string, url: string, body?: unknown) => {
    const res = await app.request(url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      json = text;
    }
    return { status: res.status, json, raw: text };
  };
  const signUp = async () => {
    const res = await call(null, 'POST', '/auth/anonymous', { ageBand: 'adult' });
    const token = res.json.token as string;
    // 가입 7일이 지난 계정으로 둔다 (하루 상한 시험만 새 계정을 쓴다)
    db.update(users)
      .set({ createdAt: new Date(Date.now() - 30 * 86_400_000).toISOString() })
      .where(eq(users.id, res.json.user.id))
      .run();
    await call(token, 'PUT', '/plaza/me', { region: '서울 마포구' });
    return { token, id: res.json.user.id as string };
  };
  return { db, app, call, signUp, photoDir };
}

describe('광장 공용 규칙', () => {
  it('지역은 시·도 + 시·군·구만 (주소·동은 받지 않는다)', () => {
    expect(isRegionKey('서울 마포구')).toBe(true);
    expect(isRegionKey('경기 광주시')).toBe(true);
    expect(isRegionKey('서울 마포구 망원동')).toBe(false);
    expect(isRegionKey('마포구')).toBe(false);
    expect(isRegionKey('서울 월드컵로 123')).toBe(false);
  });

  it('전화·계좌·오픈채팅 주소는 연락 칸으로', () => {
    const kinds = (text: string) => plazaProblems('used', [text]).map((p) => (p.kind === 'contact_in_text' ? p.what : p.kind));
    expect(kinds('연락은 010-1234-5678로 주세요')).toEqual(['phone']);
    expect(kinds('국민은행 123456-01-234567로 입금')).toEqual(['account']);
    expect(kinds('110-123-456789 계좌')).toEqual(['account']);
    expect(kinds('오픈채팅 https://open.kakao.com/o/abc')).toEqual(['openchat']);
    // 날짜·가격은 연락처가 아니다
    expect(kinds('2026-12-08에 5만원에 팔아요, 120,000원')).toEqual([]);
  });

  it('금지 품목은 사고파는 글에서, 금지 낱말은 모든 글에서 — 뜻이 다른 말은 잡지 않는다', () => {
    expect(plazaProblems('used', ['안 마신 위스키 팝니다']).map((p) => p.kind)).toEqual(['banned_item']);
    expect(plazaProblems('used', ['전자담배 기기 팔아요'])[0]).toMatchObject({ kind: 'banned_item', category: '담배' });
    expect(plazaProblems('meetup', ['위스키 시음 모임'])).toEqual([]);
    expect(plazaProblems('meetup', ['대마 구해요']).map((p) => p.kind)).toEqual(['banned_word']);
    for (const ok of ['와인잔 세트 나눔', '마약김밥 만들기 모임', '기술 미술 수술', '여기가 시발점이에요', '토토로 피규어', '칼국수 맛집 탐방']) {
      expect(plazaProblems('used', [ok]), ok).toEqual([]);
    }
  });

  it('주소·학교 같은 표현은 막지 않고 알려만 준다. 가격 금액은 알리지 않는다', () => {
    expect(plazaPrivacyWarnings(['망원로 12 앞에서 만나요']).map((w) => w.kind)).toEqual(['address']);
    expect(plazaPrivacyWarnings(['5만원에 팝니다'])).toEqual([]);
  });

  it('기록 한 줄에서 취미를 찾는다 ("기타 등등"은 통기타가 아니다)', () => {
    expect(hobbiesInText('한강에서 5km 뛰었다')).toEqual(['running']);
    expect(hobbiesInText('저녁에 통기타 연습')).toEqual(['guitar']);
    expect(hobbiesInText('장보기, 빨래 기타 등등')).toEqual([]);
  });

  it('차례: 내 동네(온라인 포함) → 같은 시·도 → 먼 곳, 그 안에서 내 취미 먼저', () => {
    const viewer = { region: '서울 마포구' as const, hobbies: ['running' as const] };
    const meetup = { kind: 'meetup' as const, startsAt: inDays(1), online: false };
    const tier = (region: string | null, hobbyId: 'running' | 'cooking', online = false) =>
      plazaTier({ region: region as never, hobbyId, detail: { ...meetup, online } }, viewer);
    expect(tier('서울 마포구', 'running')).toBe(0);
    expect(tier(null, 'running', true)).toBe(0);
    expect(tier('서울 마포구', 'cooking')).toBe(1);
    expect(tier('서울 강남구', 'running')).toBe(2);
    expect(tier('부산 중구', 'running')).toBe(4);
    expect(tier('부산 중구', 'cooking')).toBe(5);
  });
});

describe('사진 메타데이터 지우기', () => {
  it('JPEG: EXIF(GPS·기기)·주석·끝 덧데이터를 지우고 그림 조각은 그대로', () => {
    const dirty = withExif(JPEG);
    expect(dirty.includes('SecretPhoneModel')).toBe(true);
    const clean = stripImageMetadata(dirty)!;
    expect(clean).toMatchObject({ mime: 'image/jpeg', width: 48, height: 32 });
    for (const secret of ['Exif', 'SecretPhoneModel', 'SecretJpegComment', 'trailing-secret']) {
      expect(clean.bytes.includes(secret), secret).toBe(false);
    }
    // GPS 위도 유리수 37/1 바이트가 남지 않는다
    expect(clean.bytes.includes(Buffer.from([0, 0, 0, 37, 0, 0, 0, 1]))).toBe(false);
    // 지운 결과는 원래 깨끗한 파일과 같다 (픽셀 조각을 다시 인코딩하지 않는다)
    expect(clean.bytes.equals(stripImageMetadata(JPEG)!.bytes)).toBe(true);
    expect(clean.bytes.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
  });

  it('PNG: 글 덩어리(tEXt)·시각(tIME)을 지운다', () => {
    expect(PNG.includes('SecretPngComment')).toBe(true);
    const clean = stripImageMetadata(PNG)!;
    expect(clean).toMatchObject({ mime: 'image/png', width: 16, height: 16 });
    expect(clean.bytes.includes('SecretPngComment')).toBe(false);
    expect(clean.bytes.includes('tIME')).toBe(false);
    expect(clean.bytes.includes('IDAT')).toBe(true);
  });

  it('그림이 아니거나 깨진 파일은 받지 않는다', () => {
    expect(stripImageMetadata(Buffer.from('GIF89a........'))).toBeNull();
    expect(stripImageMetadata(JPEG.subarray(0, 100))).toBeNull();
  });
});

describe('광장 API', () => {
  let t: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    t = await setup();
  });

  it('지역을 처음 고르기 전에는 null, 고르면 그 값', async () => {
    const res = await t.call(null, 'POST', '/auth/anonymous', { ageBand: 'adult' });
    const me = await t.call(res.json.token, 'GET', '/plaza/me');
    expect(me.json.me).toMatchObject({ region: null, hobbies: [], suspended: false });
    const bad = await t.call(res.json.token, 'PUT', '/plaza/me', { region: '서울 마포구 망원동 12' });
    expect(bad.status).toBe(400);
    const ok = await t.call(res.json.token, 'PUT', '/plaza/me', { region: '서울 마포구', hobbies: ['cooking'] });
    expect(ok.json.me).toMatchObject({ region: '서울 마포구', hobbies: ['cooking'] });
  });

  it('쓰기 → 다른 사람 목록·상세에 보이고, 연락 방법은 연락하기로만 나간다', async () => {
    const a = await t.signUp();
    const b = await t.signUp();
    const created = await t.call(a.token, 'POST', '/plaza/posts', draft());
    expect(created.status).toBe(201);
    expect(created.json.post).toMatchObject({ kind: 'meetup', state: 'open', author: { isMine: true } });
    expect(created.raw).not.toContain('open.kakao.com');

    const feed = await t.call(b.token, 'GET', '/plaza/feed');
    expect(feed.json.posts.map((p: any) => p.id)).toEqual([created.json.post.id]);
    expect(feed.json.posts[0].author.isMine).toBe(false);
    expect(feed.raw).not.toContain('open.kakao.com');
    const detail = await t.call(b.token, 'GET', `/plaza/posts/${created.json.post.id}`);
    expect(detail.raw).not.toContain('open.kakao.com');
    expect(JSON.stringify(detail.json)).not.toMatch(/userId|authorId/);

    const contact = await t.call(b.token, 'POST', `/plaza/posts/${created.json.post.id}/contact`);
    expect(contact.json).toEqual({ contact: 'https://open.kakao.com/o/example' });
    const anon = await t.call(null, 'POST', `/plaza/posts/${created.json.post.id}/contact`);
    expect(anon.status).toBe(401);
  });

  it('글·연락·신고는 보상과 무관하다 (경험치·별가루·능력치·가방 그대로)', async () => {
    const a = await t.signUp();
    const b = await t.signUp();
    const before = t.db.select().from(profiles).where(eq(profiles.userId, a.id)).get();
    const bagBefore = t.db.select().from(userInventory).where(eq(userInventory.userId, a.id)).all();
    const post = await t.call(a.token, 'POST', '/plaza/posts', draft());
    await t.call(a.token, 'POST', `/plaza/posts/${post.json.post.id}/close`);
    const other = await t.call(b.token, 'POST', '/plaza/posts', draft({ title: '일요일 아침 걷뛰' }));
    await t.call(a.token, 'POST', `/plaza/posts/${other.json.post.id}/contact`);
    await t.call(a.token, 'POST', `/plaza/posts/${other.json.post.id}/report`, { reason: 'spam' });
    const after = t.db.select().from(profiles).where(eq(profiles.userId, a.id)).get();
    expect(after).toMatchObject({
      xp: before!.xp,
      level: before!.level,
      stardust: before!.stardust,
      memoryStones: before!.memoryStones,
      statsJson: before!.statsJson,
    });
    expect(t.db.select().from(userInventory).where(eq(userInventory.userId, a.id)).all()).toEqual(bagBefore);
  });

  it('지역: 만나는 글은 시·구가 있어야 하고, 온라인이면 없어도 된다', async () => {
    const a = await t.signUp();
    const noRegion = await t.call(a.token, 'POST', '/plaza/posts', draft({ region: null }));
    expect(noRegion.json.error.code).toBe('region_required');
    const online = await t.call(
      a.token,
      'POST',
      '/plaza/posts',
      draft({ region: null, detail: { kind: 'meetup', startsAt: inDays(2), online: true } }),
    );
    expect(online.status).toBe(201);
    const used = await t.call(a.token, 'POST', '/plaza/posts', draft({ region: null, detail: { kind: 'used', price: 12000 } }));
    expect(used.json.error.code).toBe('region_required');
    const address = await t.call(a.token, 'POST', '/plaza/posts', draft({ region: '서울 마포구 월드컵로 12' as never }));
    expect(address.status).toBe(400);
  });

  it('과외: 성인 확인이 있어야 올라간다', async () => {
    const a = await t.signUp();
    const lesson = draft({
      hobbyId: 'guitar',
      title: '통기타 1:1 첫 수업',
      detail: { kind: 'lesson', subject: '통기타 코드 잡기', online: false, price: 35000 },
    });
    const no = await t.call(a.token, 'POST', '/plaza/posts', lesson);
    expect(no.json.error.code).toBe('adult_required');
    const yes = await t.call(a.token, 'POST', '/plaza/posts', { ...lesson, adultConfirmed: true });
    expect(yes.status).toBe(201);
    expect(yes.json.post.detail).toEqual({ kind: 'lesson', subject: '통기타 코드 잡기', online: false, price: 35000 });
  });

  it('본문의 전화번호·금지 품목·지난 시각은 막고, 주소 같은 건 알려만 준다', async () => {
    const a = await t.signUp();
    const phone = await t.call(a.token, 'POST', '/plaza/posts', draft({ body: '010-1234-5678로 문자 주세요' }));
    expect(phone.json.error).toMatchObject({ code: 'contact_in_text' });
    expect(phone.json.error.message).toContain('연락 칸');
    const banned = await t.call(
      a.token,
      'POST',
      '/plaza/posts',
      draft({ title: '위스키 팝니다', detail: { kind: 'used', price: 30000 } }),
    );
    expect(banned.json.error.code).toBe('banned_item');
    const past = await t.call(a.token, 'POST', '/plaza/posts', draft({ detail: { kind: 'meetup', startsAt: inDays(-1), online: false } }));
    expect(past.json.error.code).toBe('past_time');
    const warned = await t.call(a.token, 'POST', '/plaza/posts', draft({ body: '망원로 12 앞에서 만나요' }));
    expect(warned.status).toBe(201);
    expect(warned.json.privacyWarnings.map((w: any) => w.kind)).toEqual(['address']);
  });

  it('고치기·닫기: 쓴 사람만, 닫으면 목록에서 빠지고 내 글에는 남는다', async () => {
    const a = await t.signUp();
    const b = await t.signUp();
    const post = (await t.call(a.token, 'POST', '/plaza/posts', draft({ detail: { kind: 'used', price: 120000 }, hobbyId: 'guitar', title: '입문용 통기타' }))).json.post;
    const notMine = await t.call(b.token, 'PUT', `/plaza/posts/${post.id}`, draft());
    expect(notMine.status).toBe(404);
    const edited = await t.call(
      a.token,
      'PUT',
      `/plaza/posts/${post.id}`,
      draft({ detail: { kind: 'used', price: 100000 }, hobbyId: 'guitar', title: '입문용 통기타 (가격 내림)' }),
    );
    expect(edited.json.post).toMatchObject({ title: '입문용 통기타 (가격 내림)', detail: { price: 100000 } });
    const kindChange = await t.call(a.token, 'PUT', `/plaza/posts/${post.id}`, draft());
    expect(kindChange.json.error.code).toBe('kind_changed');

    expect((await t.call(b.token, 'POST', `/plaza/posts/${post.id}/close`)).status).toBe(404);
    const closed = await t.call(a.token, 'POST', `/plaza/posts/${post.id}/close`);
    expect(closed.json.post.state).toBe('closed');
    expect((await t.call(b.token, 'GET', '/plaza/feed')).json.posts).toEqual([]);
    expect((await t.call(a.token, 'GET', '/plaza/posts/mine')).json.posts.map((p: any) => p.state)).toEqual(['closed']);
    expect((await t.call(b.token, 'POST', `/plaza/posts/${post.id}/contact`)).status).toBe(409);
  });

  it('신고 3건이면 숨겨지고 운영자 대기열로, 복구하면 같은 신고로 다시 숨겨지지 않는다', async () => {
    const author = await t.signUp();
    const post = (await t.call(author.token, 'POST', '/plaza/posts', draft())).json.post;
    const viewer = await t.signUp();
    const reporters = [await t.signUp(), await t.signUp(), await t.signUp()];

    expect((await t.call(author.token, 'POST', `/plaza/posts/${post.id}/report`, { reason: 'spam' })).status).toBe(400);
    for (const [i, r] of reporters.entries()) {
      await t.call(r.token, 'POST', `/plaza/posts/${post.id}/report`, { reason: 'scam' });
      await t.call(r.token, 'POST', `/plaza/posts/${post.id}/report`, { reason: 'scam' }); // 같은 사람 두 번은 한 번
      // 신고한 사람에게서는 바로 빠진다
      expect((await t.call(r.token, 'GET', '/plaza/feed')).json.posts).toEqual([]);
      const seen = (await t.call(viewer.token, 'GET', '/plaza/feed')).json.posts.length;
      expect(seen, `신고 ${i + 1}건`).toBe(i + 1 < PLAZA_REPORT_HIDE_AT ? 1 : 0);
    }
    expect((await t.call(viewer.token, 'GET', `/plaza/posts/${post.id}`)).status).toBe(404);
    // 쓴 사람에게는 "검토 중"으로 보인다
    expect((await t.call(author.token, 'GET', '/plaza/posts/mine')).json.posts[0].state).toBe('reviewing');
    const editWhileReviewing = await t.call(author.token, 'PUT', `/plaza/posts/${post.id}`, draft({ title: '고친 제목' }));
    expect(editWhileReviewing.json.error.code).toBe('reviewing');

    expect((await t.call(null, 'GET', '/admin/plaza/queue')).status).toBe(401);
    expect((await t.call('wrong-token-wrong-token-wrong', 'GET', '/admin/plaza/queue')).status).toBe(401);
    const queue = await t.call(ADMIN, 'GET', '/admin/plaza/queue');
    expect(queue.json.posts).toHaveLength(1);
    expect(queue.json.posts[0]).toMatchObject({ id: post.id, hiddenReason: 'reports', authorId: author.id, contact: 'https://open.kakao.com/o/example' });
    expect(queue.json.posts[0].reports).toHaveLength(3);

    const restored = await t.call(ADMIN, 'POST', `/admin/plaza/posts/${post.id}/restore`);
    expect(restored.json.post.moderation).toBe('visible');
    expect((await t.call(viewer.token, 'GET', '/plaza/feed')).json.posts).toHaveLength(1);
    // 새 신고 한 건으로는 다시 숨겨지지 않는다
    const late = await t.signUp();
    await t.call(late.token, 'POST', `/plaza/posts/${post.id}/report`, { reason: 'other' });
    expect((await t.call(viewer.token, 'GET', '/plaza/feed')).json.posts).toHaveLength(1);
    // 그래도 그 한 건은 운영자 목록에 나온다
    const again = (await t.call(ADMIN, 'GET', '/admin/plaza/queue')).json.posts;
    expect(again).toHaveLength(1);
    expect(again[0].reports.filter((r: any) => !r.resolvedAt).map((r: any) => r.reason)).toEqual(['other']);
  });

  it('차단하면 서로의 글이 보이지 않고, 풀면 다시 보인다', async () => {
    const a = await t.signUp();
    const b = await t.signUp();
    const postA = (await t.call(a.token, 'POST', '/plaza/posts', draft())).json.post;
    const postB = (await t.call(b.token, 'POST', '/plaza/posts', draft({ title: '토요일 걷뛰 모임' }))).json.post;
    expect((await t.call(a.token, 'POST', `/plaza/posts/${postA.id}/block`)).status).toBe(400);
    await t.call(b.token, 'POST', `/plaza/posts/${postA.id}/block`);

    const ids = async (token: string) => (await t.call(token, 'GET', '/plaza/feed')).json.posts.map((p: any) => p.id);
    expect(await ids(b.token)).toEqual([postB.id]);
    expect(await ids(a.token)).toEqual([postA.id]); // 막힌 쪽도 막은 쪽 글을 못 본다
    expect((await t.call(a.token, 'GET', `/plaza/posts/${postB.id}`)).status).toBe(404);
    expect((await t.call(a.token, 'POST', `/plaza/posts/${postB.id}/contact`)).status).toBe(404);

    const blocks = (await t.call(b.token, 'GET', '/plaza/blocks')).json.blocks;
    expect(blocks).toHaveLength(1);
    expect(JSON.stringify(blocks)).not.toContain(a.id);
    await t.call(b.token, 'DELETE', `/plaza/blocks/${blocks[0].id}`);
    expect((await ids(a.token)).sort()).toEqual([postA.id, postB.id].sort());
  });

  it('운영자: 숨김·삭제, 정지된 사람은 쓸 수 없고 그 글은 빠진다', async () => {
    const a = await t.signUp();
    const b = await t.signUp();
    const post = (await t.call(a.token, 'POST', '/plaza/posts', draft())).json.post;
    await t.call(ADMIN, 'POST', `/admin/plaza/posts/${post.id}/hide`);
    expect((await t.call(b.token, 'GET', '/plaza/feed')).json.posts).toEqual([]);
    await t.call(ADMIN, 'POST', `/admin/plaza/posts/${post.id}/restore`);
    expect((await t.call(b.token, 'GET', '/plaza/feed')).json.posts).toHaveLength(1);

    const suspended = await t.call(ADMIN, 'POST', `/admin/plaza/users/${a.id}/suspend`, { days: 3, reason: '도배' });
    expect(suspended.status).toBe(200);
    expect((await t.call(b.token, 'GET', '/plaza/feed')).json.posts).toEqual([]);
    const blocked = await t.call(a.token, 'POST', '/plaza/posts', draft());
    expect(blocked.json.error.code).toBe('suspended');
    expect((await t.call(a.token, 'GET', '/plaza/me')).json.me.suspended).toBe(true);
    await t.call(ADMIN, 'POST', `/admin/plaza/users/${a.id}/unsuspend`);
    expect((await t.call(b.token, 'GET', '/plaza/feed')).json.posts).toHaveLength(1);

    expect((await t.call(ADMIN, 'DELETE', `/admin/plaza/posts/${post.id}`)).status).toBe(200);
    expect((await t.call(a.token, 'GET', '/plaza/posts/mine')).json.posts).toEqual([]);
    // 신고 기록이 딸린 빈 줄만 남는다 — 쓴 내용과 연락처는 없다
    expect(t.db.select().from(plazaPosts).where(eq(plazaPosts.id, post.id)).get()).toMatchObject({
      moderation: 'removed',
      title: '',
      body: '',
      contact: '',
      region: null,
      startsAt: null,
      detailJson: '{"kind":"meetup"}',
    });
    expect((await t.call(ADMIN, 'GET', `/admin/plaza/posts/${post.id}`)).json.post).toMatchObject({ moderation: 'removed', title: '' });
  });

  it('운영자 토큰을 두지 않으면 운영자 API는 없다', async () => {
    const { db } = createDb(':memory:');
    runMigrations(db);
    const app = createApp({ db, jwtSecret: 'test-secret-1234', corsOrigin: '*', provider: new MockAdventureProvider(), quiet: true, rateLimits: false });
    expect((await app.request('/admin/plaza/queue')).status).toBe(404);
  });

  it('새 계정은 하루 3개까지, 오래된 계정은 10개까지', async () => {
    const fresh = await t.call(null, 'POST', '/auth/anonymous', { ageBand: 'adult' });
    await t.call(fresh.json.token, 'PUT', '/plaza/me', { region: '서울 마포구' });
    for (let i = 0; i < PLAZA_DAILY_POSTS.newAccount; i++) {
      expect((await t.call(fresh.json.token, 'POST', '/plaza/posts', draft({ title: `모임 ${i + 1}` }))).status).toBe(201);
    }
    const over = await t.call(fresh.json.token, 'POST', '/plaza/posts', draft({ title: '하나 더' }));
    expect(over.status).toBe(429);
    expect(over.json.error.code).toBe('daily_limit');

    const old = await t.signUp();
    for (let i = 0; i < PLAZA_DAILY_POSTS.regular; i++) {
      expect((await t.call(old.token, 'POST', '/plaza/posts', draft({ title: `모임 ${i + 1}` }))).status).toBe(201);
    }
    expect((await t.call(old.token, 'POST', '/plaza/posts', draft())).status).toBe(429);
  });

  it('찾기: 내 동네와 내 기록의 취미가 먼저, 지난 모임은 빠진다', async () => {
    const viewer = await t.signUp();
    // 내 숙련도에 러닝이 있다 (저장한 내 기록에서 자랐다 — 예시 기록은 기르지 않는다)
    const run = await t.call(viewer.token, 'POST', '/adventures/generate', { rawText: '한강에서 5km 뛰었다', date: todayIso() });
    await t.call(viewer.token, 'POST', `/adventures/${run.json.adventure.id}/save`);
    const writer = await t.signUp();
    const make = async (title: string, over: Partial<PlazaPostDraft>) =>
      (await t.call(writer.token, 'POST', '/plaza/posts', draft({ title, ...over }))).json.post.id as string;
    const farRun = await make('부산 러닝', { region: '부산 중구' });
    const hereCook = await make('마포 요리 모임', { hobbyId: 'cooking' });
    const nearRun = await make('강남 러닝', { region: '서울 강남구' });
    const hereRun = await make('마포 러닝', {});
    const onlineRun = await make('온라인 러닝 인증', { region: null, detail: { kind: 'meetup', startsAt: inDays(1), online: true } });
    t.db.update(plazaPosts).set({ startsAt: inDays(-1) }).where(eq(plazaPosts.title, '마포 요리 모임')).run();

    const feed = (await t.call(viewer.token, 'GET', '/plaza/feed')).json;
    expect(feed.me.recordHobbies).toEqual(['running']);
    expect(feed.posts.map((p: any) => p.id)).toEqual([onlineRun, hereRun, nearRun, farRun]);
    expect(feed.posts.map((p: any) => p.id)).not.toContain(hereCook);
    // 인기·인원 비교 칸이 없다
    expect(JSON.stringify(feed)).not.toMatch(/views|likes|popular|rank|count/i);
  });

  describe('겨울 장갑 광고', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it.each([
      ['2026-11-30', false],
      ['2026-12-01', true],
      ['2026-12-08', true],
      ['2026-12-15', true],
      ['2026-12-16', false],
    ] as const)('%s 피드 노출 여부는 %s', async (date, visible) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(`${date}T12:00:00`));
      // 씨앗 광고는 연결할 주소가 없어 나오지 않는다 (plazaReports.test.ts) — 기간만 보려고 주소를 넣는다
      t.db.update(plazaAds).set({ url: 'https://example.com/gloves' }).run();
      const viewer = await t.signUp();
      const run = await t.call(viewer.token, 'POST', '/adventures/generate', { rawText: '한강에서 5km 뛰었다', date });
      await t.call(viewer.token, 'POST', `/adventures/${run.json.adventure.id}/save`);
      const feed = (await t.call(viewer.token, 'GET', '/plaza/feed')).json;
      expect(feed.me.recordHobbies).toEqual(['running']);
      if (visible) {
        expect(feed.ad).toMatchObject({
          id: 'ad-winter-gloves',
          advertiser: '바람결 스포츠',
          why: '러닝 기록이 있어서 보여요',
          whyDetail: expect.stringContaining('경험치와 능력치는 그대로'),
        });
      } else {
        expect(feed.ad).toBeNull();
      }
    });
  });

  it('광고 칸: 운영자가 넣은 광고 중 기간 안의 것만, 취미가 맞는 것을 먼저', async () => {
    const viewer = await t.signUp();
    t.db.delete(plazaAds).run();
    expect((await t.call(viewer.token, 'GET', '/plaza/feed')).json.ad).toBeNull();
    t.db.insert(plazaAds)
      .values([
        { id: 'ad-all', advertiser: '모두상점', brandMark: '모두', title: '모두의 광고', meta: '', cta: '보기', url: 'https://example.com/all', createdAt: '2026-01-01' },
        { id: 'ad-old', advertiser: '지난상점', brandMark: '지난', title: '지난 광고', meta: '', cta: '보기', url: 'https://example.com/old', endsOn: '2020-01-01', hobbyId: 'cooking', createdAt: '2026-01-02' },
      ])
      .run();
    await t.call(viewer.token, 'PUT', '/plaza/me', { hobbies: ['cooking'] });
    const ad = (await t.call(viewer.token, 'GET', '/plaza/feed')).json.ad;
    expect(ad).toMatchObject({ id: 'ad-all', why: '광장을 여는 모두에게 보여요' });
  });

  describe('사진', () => {
    it('올리면 EXIF가 지워진 파일만 남고, 보이는 글에 붙고 운영자가 확인한 뒤에만 열린다', async () => {
      const a = await t.signUp();
      const b = await t.signUp();
      const up = await t.call(a.token, 'POST', '/plaza/photos', { data: withExif(JPEG).toString('base64') });
      expect(up.status).toBe(201);
      expect(up.json.photo).toMatchObject({ width: 48, height: 32 });
      const files = fs.readdirSync(t.photoDir);
      expect(files).toEqual([`${up.json.photo.id}.jpg.pending`]);
      const stored = fs.readFileSync(path.join(t.photoDir, files[0]));
      expect(stored.includes('SecretPhoneModel')).toBe(false);
      expect(stored.includes('Exif')).toBe(false);

      // 아직 글에 안 붙었다 → 아무도 못 연다
      expect((await t.call(null, 'GET', up.json.photo.path)).status).toBe(404);
      // 남의 사진은 붙일 수 없다
      const stolen = await t.call(b.token, 'POST', '/plaza/posts', draft({ photoIds: [up.json.photo.id] }));
      expect(stolen.json.error.code).toBe('invalid_photos');
      const post = (await t.call(a.token, 'POST', '/plaza/posts', draft({ photoIds: [up.json.photo.id] }))).json.post;
      expect(post.photos).toMatchObject([{ id: up.json.photo.id, width: 48, height: 32, pending: true }]);
      expect((await t.call(null, 'GET', up.json.photo.path)).status).toBe(404);
      await t.call(ADMIN, 'POST', `/admin/plaza/photos/${up.json.photo.id}/approve`);
      const served = await t.app.request(up.json.photo.path);
      expect(served.status).toBe(200);
      expect(served.headers.get('Content-Type')).toBe('image/jpeg');
      expect(Buffer.from(await served.arrayBuffer()).equals(stored)).toBe(true);

      // 숨기면 사진도 닫힌다
      await t.call(ADMIN, 'POST', `/admin/plaza/posts/${post.id}/hide`);
      expect((await t.call(null, 'GET', up.json.photo.path)).status).toBe(404);
      // 지우면 파일도 사라진다
      await t.call(ADMIN, 'DELETE', `/admin/plaza/posts/${post.id}`);
      expect(fs.readdirSync(t.photoDir)).toEqual([]);
    });

    it('고칠 때 뺀 사진은 지우고, 글마다 3장까지', async () => {
      const a = await t.signUp();
      const ids: string[] = [];
      for (let i = 0; i < 4; i++) ids.push((await t.call(a.token, 'POST', '/plaza/photos', { data: PNG.toString('base64') })).json.photo.id);
      expect((await t.call(a.token, 'POST', '/plaza/posts', draft({ photoIds: ids }))).status).toBe(400);
      const post = (await t.call(a.token, 'POST', '/plaza/posts', draft({ photoIds: ids.slice(0, 3) }))).json.post;
      const edited = await t.call(a.token, 'PUT', `/plaza/posts/${post.id}`, draft({ photoIds: [ids[2], ids[3]] }));
      expect(edited.json.post.photos.map((p: any) => p.id)).toEqual([ids[2], ids[3]]);
      expect(fs.readdirSync(t.photoDir).sort()).toEqual([`${ids[2]}.png.pending`, `${ids[3]}.png.pending`].sort());
    });

    it('그림이 아니거나 너무 크면 받지 않는다', async () => {
      const a = await t.signUp();
      const text = await t.call(a.token, 'POST', '/plaza/photos', { data: Buffer.from('hello world, not an image').toString('base64') });
      expect(text.json.error.code).toBe('invalid_photo');
      const big = Buffer.alloc(3 * 1024 * 1024 + 10, 1);
      const res = await t.call(a.token, 'POST', '/plaza/photos', { data: big.toString('base64') });
      expect(res.status).toBe(413);
    });
  });
});
