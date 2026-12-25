import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';

import { type PlazaPostDraft, shiftIsoDate, todayIso } from '../../../packages/shared/src/index.js';
import { createApp } from '../../src/app.js';
import { createDb, runMigrations } from '../../src/db/index.js';
import { users } from '../../src/db/schema.js';
import { ensureCatalog } from '../../src/game/starter.js';
import { MockAdventureProvider } from '../../src/llm/mockProvider.js';

/** 광장 신고·사진 확인 시험이 같이 쓰는 앱 — 인메모리 SQLite + 임시 사진 폴더, 실제 LLM 호출 없음 */

export const PLAZA_ADMIN_TOKEN = 'test-admin-token-0123456789abcdef';
const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), '../fixtures');
export const JPEG = fs.readFileSync(path.join(FIXTURES, 'plaza-48x32.jpg'));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

export function plazaDraft(over: Partial<PlazaPostDraft> = {}): PlazaPostDraft {
  return {
    hobbyId: 'running',
    region: '서울 마포구',
    title: '금요 나이트런 같이 달려요',
    body: '6분대 페이스로 천천히 7km 달려요. 처음 오셔도 괜찮아요.',
    contact: 'https://open.kakao.com/o/example',
    photoIds: [],
    detail: { kind: 'meetup', startsAt: `${shiftIsoDate(todayIso(), 3)}T19:30`, online: false },
    adultConfirmed: false,
    ...over,
  };
}

/** 파일 DB를 주면 그 파일로 연다 — 복원한 DB를 다시 열어 볼 때. 열쇠가 같아서 앞에서 받은 토큰이 그대로 듣는다 */
export async function plazaApp({ file = ':memory:', photoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-plaza-test-')) } = {}) {
  const { db, sqlite } = createDb(file);
  runMigrations(db);
  await ensureCatalog(db);
  const clock = { ms: Date.now() };
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
    adminToken: PLAZA_ADMIN_TOKEN,
    plazaPhotoDir: photoDir,
    clock: () => clock.ms,
  });
  const call = async (token: string | null, method: string, url: string, body?: unknown) => {
    const res = await app.request(url, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const raw = Buffer.from(await res.arrayBuffer());
    let json: Json = null;
    try {
      json = JSON.parse(raw.toString('utf8'));
    } catch {
      // 사진
    }
    return { status: res.status, headers: res.headers, json, raw };
  };
  const admin = (method: string, url: string, body?: unknown) => call(PLAZA_ADMIN_TOKEN, method, `/admin/plaza${url}`, body);

  /** 동네를 고른 사람 하나 (가입한 지 30일) */
  const person = async () => {
    const { token, user } = (await call(null, 'POST', '/auth/anonymous', {})).json;
    db.update(users).set({ createdAt: new Date(Date.now() - 30 * 86_400_000).toISOString() }).where(eq(users.id, user.id)).run();
    await call(token, 'PUT', '/plaza/me', { region: '서울 마포구' });
    const send = (method: string, url: string, body?: unknown) => call(token, method, url, body);
    return {
      id: user.id as string,
      token: token as string,
      send,
      feed: async (): Promise<Json> => (await send('GET', '/plaza/feed')).json,
      upload: async () => (await send('POST', '/plaza/photos', { data: JPEG.toString('base64') })).json.photo.id as string,
      write: async (over: Partial<PlazaPostDraft> = {}): Promise<Json> => {
        const res = await send('POST', '/plaza/posts', plazaDraft(over));
        expect(res.status, JSON.stringify(res.json)).toBe(201);
        return res.json.post;
      },
    };
  };
  /** 사진 폴더에 있는 파일 이름 */
  const files = () => fs.readdirSync(photoDir).sort();
  return { db, sqlite, app, clock, photoDir, files, call, admin, person };
}
