import { eq, sql } from 'drizzle-orm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { shiftIsoDate, todayIso } from '../../packages/shared/src/index.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { aiConsents, aiReports, feedPosts, users } from '../src/db/schema.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { addUsage, SERVICE, usageOf } from '../src/usage.js';
import { ACCOUNT_LOCAL_KEYS, DEVICE_LOCAL_KEYS, SESSION_LOCAL_KEYS } from '../../src/state/localKeys.js';
import { agreeToAi } from './aiConsentHelper.js';

/**
 * 앱 안에서 계정 전체 지우기 (DELETE /me). 기록·사진·광장 글·공유 카드·토큰까지 지우고, 남의 것은 그대로 둔다.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PNG = fs.readFileSync(path.join(HERE, 'fixtures/plaza-16x16.png'));
const APP_SRC = path.resolve(HERE, '../../src');

async function setup() {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const photoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-account-delete-'));
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
    plazaPhotoDir: photoDir,
  });
  const signUp = async () => {
    const res = await app.request('/auth/anonymous', { method: 'POST', body: JSON.stringify({ ageBand: 'adult' }) });
    const { token, user } = (await res.json()) as { token: string; user: { id: string } };
    const call = async (method: string, url: string, body?: unknown): Promise<{ status: number; json: Json }> => {
      const r = await app.request(url, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      return { status: r.status, json: await r.json() };
    };
    /** 기록 하나를 만들어 광장 카드로 공유하고 카드 id를 돌려준다 */
    const sharedCard = async () => {
      const made = await call('POST', '/adventures/generate', { rawText: '퇴근하고 동네 한 바퀴 걸었다' });
      expect(made.status).toBe(201);
      expect((await call('POST', `/adventures/${made.json.adventure.id}/share`)).status).toBe(200);
      return db.select().from(feedPosts).where(eq(feedPosts.adventureId, made.json.adventure.id)).get()!.id;
    };
    const plazaPost = async () => {
      await call('PUT', '/plaza/me', { region: '서울 마포구' });
      const photo = (await call('POST', '/plaza/photos', { data: PNG.toString('base64') })).json.photo.id as string;
      const res = await call('POST', '/plaza/posts', {
        hobbyId: 'running',
        region: '서울 마포구',
        title: '금요 나이트런 같이 달려요',
        body: '6분대 페이스로 천천히 7km 달려요.',
        contact: 'https://open.kakao.com/o/example',
        photoIds: [photo],
        detail: { kind: 'meetup', startsAt: `${shiftIsoDate(todayIso(), 3)}T19:30`, online: false },
        adultConfirmed: false,
      });
      expect(res.status).toBe(201);
      return { postId: res.json.post.id as string, photoId: photo };
    };
    /** 외부 AI에 동의했고, 공유한 그 이야기를 이상하다고 알려 두었다 */
    const aiRows = (cardId: string) => {
      agreeToAi(db, user.id);
      const { adventureId } = db.select().from(feedPosts).where(eq(feedPosts.id, cardId)).get()!;
      db.insert(aiReports)
        .values({ id: `report-${user.id}`, userId: user.id, kind: 'story', adventureId, reason: 'other', createdAt: new Date().toISOString() })
        .run();
    };
    return { id: user.id, call, sharedCard, plazaPost, aiRows };
  };
  return { db, photoDir, signUp };
}

/** 모든 표에서 이 사람 id가 들어 있는 줄 수 (어느 열이든) */
function rowsMentioning(db: ReturnType<typeof createDb>['db'], userId: string): Record<string, number> {
  const tables = db.all<{ name: string }>(
    sql`select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '__drizzle%'`,
  );
  const found: Record<string, number> = {};
  for (const { name } of tables) {
    const cols = db.all<{ name: string }>(sql.raw(`pragma table_info("${name}")`));
    const where = cols.map((c) => `"${c.name}" = '${userId}'`).join(' or ');
    const [{ n }] = db.all<{ n: number }>(sql.raw(`select count(*) as n from "${name}" where ${where}`));
    if (n > 0) found[name] = n;
  }
  return found;
}

describe('DELETE /me — 계정 전체 지우기', () => {
  it('기록·계획·사진·광장 글·카드·응원·신고·차단·AI 동의와 알림·사용량·토큰까지 지우고, 남의 글과 카드는 남긴다', async () => {
    const t = await setup();
    const a = await t.signUp();
    const b = await t.signUp();

    // a: 기록·공유 카드·계획·광장 글(사진)·AI 동의와 알림·하루 사용량
    const aCard = await a.sharedCard();
    expect((await a.call('POST', '/me/plans', { date: todayIso(), startMin: 1200, endMin: 1260, act: 'walk', title: '저녁 산책' })).status).toBeLessThan(300);
    const aPost = await a.plazaPost();
    a.aiRows(aCard);
    addUsage(t.db, todayIso(), SERVICE, 'openai_micro_usd', 1234);
    addUsage(t.db, todayIso(), a.id, 'openai_records', 3);

    // b: 카드·광장 글, 그리고 a 것에 응원·댓글·신고, a는 b 것에 응원·댓글·신고·차단
    const bCard = await b.sharedCard();
    const bPost = await b.plazaPost();
    b.aiRows(bCard);
    expect((await b.call('POST', `/feed/${aCard}/reactions`, { type: 'cheer' })).status).toBeLessThan(300);
    expect((await b.call('POST', `/feed/${aCard}/comments`, { body: '멋져요' })).status).toBeLessThan(300);
    expect((await b.call('POST', `/plaza/posts/${aPost.postId}/report`, { reason: 'spam' })).status).toBeLessThan(300);
    expect((await a.call('POST', `/feed/${bCard}/reactions`, { type: 'blessing' })).status).toBeLessThan(300);
    expect((await a.call('POST', `/feed/${bCard}/comments`, { body: '좋아요' })).status).toBeLessThan(300);
    expect((await a.call('POST', `/plaza/posts/${bPost.postId}/report`, { reason: 'other' })).status).toBeLessThan(300);
    expect((await a.call('POST', `/plaza/posts/${bPost.postId}/block`)).status).toBeLessThan(300);
    expect(Object.keys(rowsMentioning(t.db, a.id)).length).toBeGreaterThan(10);
    expect(rowsMentioning(t.db, a.id)).toMatchObject({ ai_consents: 1, ai_reports: 1 });

    const res = await a.call('DELETE', '/me');
    expect(res).toEqual({ status: 200, json: { deleted: true } });

    // a의 줄은 어느 표에도 없다
    expect(rowsMentioning(t.db, a.id)).toEqual({});
    // a의 사진 파일도 없다 — b의 사진은 남는다
    expect(fs.readdirSync(t.photoDir)).toEqual([`${bPost.photoId}.png`]);
    // 토큰은 더 받지 않는다 (다시 지우라고 해도 401)
    expect((await a.call('GET', '/me')).status).toBe(401);
    expect((await a.call('DELETE', '/me')).status).toBe(401);

    // b와 b의 것은 그대로 — a가 단 응원·댓글·신고만 빠졌다
    expect((await b.call('GET', '/me')).status).toBe(200);
    for (const table of [aiConsents, aiReports]) expect(t.db.select().from(table).all().map((r) => r.userId)).toEqual([b.id]);
    expect(t.db.select().from(users).where(eq(users.id, b.id)).get()).toBeTruthy();
    expect(t.db.select().from(feedPosts).where(eq(feedPosts.id, bCard)).get()).toBeTruthy();
    const bView = await b.call('GET', '/plaza/posts/mine');
    expect(JSON.stringify(bView.json)).toContain(bPost.postId);
    // 서비스 전체 비용 줄은 사람 정보가 없어 남는다 (그날 상한은 계속 센다)
    expect(usageOf(t.db, todayIso(), SERVICE, 'openai_micro_usd')).toBe(1234);
  });

  it('지운 뒤 같은 기기는 새 익명 계정으로 처음부터 시작할 수 있다', async () => {
    const t = await setup();
    const a = await t.signUp();
    await a.call('DELETE', '/me');
    const again = await t.signUp();
    expect(again.id).not.toBe(a.id);
    const me = await again.call('GET', '/me');
    expect(me.status).toBe(200);
    expect(me.json.profile.level).toBe(1);
  });
});

describe('이 기기에서 지우는 것 (src/state/localKeys.ts)', () => {
  /** 앱 코드에 나오는 'haru.…' 저장 키 */
  function appKeys(): Set<string> {
    const found = new Set<string>();
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name !== 'node_modules') walk(full);
        } else if (/\.(ts|tsx)$/.test(entry.name) && full !== path.join(APP_SRC, 'state/localKeys.ts')) {
          for (const m of fs.readFileSync(full, 'utf8').matchAll(/['`](haru\.[a-zA-Z.]+)['`]/g)) found.add(m[1]);
        }
      }
    };
    walk(APP_SRC);
    return found;
  }

  it('앱이 쓰는 키는 모두 계정·세션·기기 중 하나로 나뉘어 있다', () => {
    const classified = [...ACCOUNT_LOCAL_KEYS, ...SESSION_LOCAL_KEYS, ...DEVICE_LOCAL_KEYS];
    expect(new Set(classified).size).toBe(classified.length);
    const used = appKeys();
    expect(used.size).toBeGreaterThan(10);
    expect([...used].filter((k) => !classified.includes(k as never)).sort()).toEqual([]);
    expect(classified.filter((k) => !used.has(k)).sort()).toEqual([]);
  });

  it('계정을 지워도 남기는 것은 예전에 잃은 다른 계정의 토큰뿐 — 나이 구간은 함께 지워 새 계정이 다시 고른다', () => {
    expect([...DEVICE_LOCAL_KEYS]).toEqual(['haru.auth.previous']);
    expect(ACCOUNT_LOCAL_KEYS).toContain('haru.consent');
  });
});
