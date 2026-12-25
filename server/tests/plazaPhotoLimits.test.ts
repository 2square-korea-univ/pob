import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { shiftIsoDate, todayIso } from '../../packages/shared/src/index.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { plazaPhotos } from '../src/db/schema.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { stripImageMetadata } from '../src/plaza/photos.js';
import { PLAZA_PHOTO_DAILY_BYTES } from '../src/plaza/routes.js';
import { ORPHAN_PHOTO_MS, STRAY_FILE_MS, sweepPlaza, USAGE_KEEP_DAYS } from '../src/plaza/sweep.js';
import { addUsage, kstDay, SERVICE, usageOf } from '../src/usage.js';

/**
 * 광장 사진 사람당 하루 용량과 청소 (plaza/routes.ts, plaza/sweep.ts). 시계를 돌려 본다.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PNG = fs.readFileSync(path.join(HERE, 'fixtures/plaza-16x16.png'));
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
/** 메타데이터를 지운 뒤 저장되는 크기 — 하루 용량은 이것으로 센다 */
const STORED = stripImageMetadata(PNG)!.bytes.length;

async function setup(photoDailyBytes?: number) {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const photoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-plaza-sweep-'));
  const clock = { ms: Date.parse('2026-12-10T14:00:00Z') }; // 한국 밤 11시
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
    plazaPhotoDir: photoDir,
    plazaPhotoDailyBytes: photoDailyBytes,
    clock: () => clock.ms,
  });
  const signUp = async () => {
    const res = await app.request('/auth/anonymous', { method: 'POST', body: JSON.stringify({ ageBand: 'adult' }) });
    const { token, user } = (await res.json()) as { token: string; user: { id: string } };
    const call = async (method: string, url: string, body: unknown): Promise<{ status: number; json: Json }> => {
      const r = await app.request(url, {
        method,
        body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      return { status: r.status, json: await r.json() };
    };
    const upload = (bytes: Buffer = PNG) => call('POST', '/plaza/photos', { data: bytes.toString('base64') });
    /** 사진을 붙인 모임 글 하나 */
    const post = async (photoIds: string[]) => {
      await call('PUT', '/plaza/me', { region: '서울 마포구' });
      const res = await call('POST', '/plaza/posts', {
        hobbyId: 'running',
        region: '서울 마포구',
        title: '금요 나이트런 같이 달려요',
        body: '6분대 페이스로 천천히 7km 달려요.',
        contact: 'https://open.kakao.com/o/example',
        photoIds,
        detail: { kind: 'meetup', startsAt: `${shiftIsoDate(todayIso(), 3)}T19:30`, online: false },
        adultConfirmed: false,
      });
      expect(res.status).toBe(201);
      return res.json.post;
    };
    return { id: user.id, upload, post };
  };
  return { db, photoDir, clock, signUp };
}

describe('광장 사진 하루 용량', () => {
  it('기본은 사람당 30MB', () => {
    expect(PLAZA_PHOTO_DAILY_BYTES).toBe(30 * 1024 * 1024);
  });

  it('넘으면 그날은 더 받지 않고(429), 한국 자정에 다시 받는다 — 다른 사람은 따로', async () => {
    const t = await setup(STORED * 3); // 이 시험에서는 작은 그림 세 장
    const a = await t.signUp();
    for (let i = 0; i < 3; i++) expect((await a.upload()).status).toBe(201);
    const over = await a.upload();
    expect(over.status).toBe(429);
    expect(over.json.error.code).toBe('photo_daily_limit');
    expect(over.json.error.message).toBe('오늘은 사진을 더 올릴 수 없어요. 내일 다시 올려 주세요.');
    expect(over.json.error.message).not.toMatch(/MB|상한|용량/);
    expect(fs.readdirSync(t.photoDir)).toHaveLength(3); // 받지 않은 것은 파일도 없다
    expect(usageOf(t.db, '2026-12-10', a.id, 'plaza_photo_bytes')).toBe(STORED * 3);

    const b = await t.signUp();
    expect((await b.upload()).status).toBe(201);

    t.clock.ms = Date.parse('2026-12-10T15:00:00Z'); // 한국 자정
    expect((await a.upload()).status).toBe(201);
  });
});

describe('광장 사진 청소', () => {
  it('글에 붙지 않고 하루 지난 사진·줄 없는 오래된 파일·30일 지난 사용량을 지운다', async () => {
    const t = await setup();
    const a = await t.signUp();
    const oldPhoto = (await a.upload()).json.photo.id as string;
    const freshPhoto = (await a.upload()).json.photo.id as string;
    const postedPhoto = (await a.upload()).json.photo.id as string;
    await a.post([postedPhoto]);
    // oldPhoto·postedPhoto는 25시간 전에 올린 것으로 — 글에 붙은 것은 남는다
    const longAgo = new Date(Date.now() - ORPHAN_PHOTO_MS - HOUR).toISOString();
    for (const id of [oldPhoto, postedPhoto]) {
      t.db.update(plazaPhotos).set({ createdAt: longAgo }).where(eq(plazaPhotos.id, id)).run();
    }
    const stray = path.join(t.photoDir, `${crypto.randomUUID()}.jpg`);
    fs.writeFileSync(stray, 'x');
    const oldTime = (Date.now() - STRAY_FILE_MS - HOUR) / 1000;
    fs.utimesSync(stray, oldTime, oldTime);
    const newStray = path.join(t.photoDir, `${crypto.randomUUID()}.png`);
    fs.writeFileSync(newStray, 'x'); // 막 쓴 파일은 남긴다
    const otherFile = path.join(t.photoDir, 'README.txt');
    fs.writeFileSync(otherFile, 'x');
    fs.utimesSync(otherFile, oldTime, oldTime); // 사진 이름이 아닌 파일은 건드리지 않는다
    const now = Date.now();
    const oldDay = kstDay(now - 40 * DAY);
    const recentDay = kstDay(now - 10 * DAY);
    addUsage(t.db, oldDay, SERVICE, 'openai_micro_usd', 10);
    addUsage(t.db, recentDay, SERVICE, 'openai_micro_usd', 10);

    const result = sweepPlaza(t.db, t.photoDir, now);
    expect(result).toEqual({ orphans: 1, strays: 1, usageRows: 1, nicknameHolds: 0, failed: 0 });
    const left = t.db.select({ id: plazaPhotos.id }).from(plazaPhotos).all().map((r) => r.id);
    expect(left.sort()).toEqual([freshPhoto, postedPhoto].sort());
    expect(fs.readdirSync(t.photoDir).sort()).toEqual(
      [`${freshPhoto}.png`, `${postedPhoto}.png`, path.basename(newStray), 'README.txt'].sort(),
    );
    expect(usageOf(t.db, oldDay, SERVICE, 'openai_micro_usd')).toBe(0);
    expect(usageOf(t.db, recentDay, SERVICE, 'openai_micro_usd')).toBe(10); // 30일 안
    expect(USAGE_KEEP_DAYS).toBe(30);
    // 다시 돌려도 지울 것이 없다
    expect(sweepPlaza(t.db, t.photoDir, now)).toEqual({ orphans: 0, strays: 0, usageRows: 0, nicknameHolds: 0, failed: 0 });
  });
});
