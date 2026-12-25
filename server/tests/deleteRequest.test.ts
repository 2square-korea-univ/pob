import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { deleteAccountById, findAccounts } from '../src/accounts/deleteRequest.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { adventures, avatars, entries, plans, users } from '../src/db/schema.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { kstDay } from '../src/usage.js';

/** 메일로 온 계정 삭제 요청: 처음 쓴 날과 기록 속 낱말로 찾고, 그 계정만 지운다 */

async function setup() {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const dirs = {
    photos: fs.mkdtempSync(path.join(os.tmpdir(), 'haru-photos-')),
    avatars: fs.mkdtempSync(path.join(os.tmpdir(), 'haru-avatars-')),
  };
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
    plazaPhotoDir: dirs.photos,
  });
  const person = async (rawText: string) => {
    const { token, user } = (await (await app.request('/auth/anonymous', { method: 'POST' })).json()) as {
      token: string;
      user: { id: string };
    };
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
    const made = await app.request('/adventures/generate', { method: 'POST', headers, body: JSON.stringify({ rawText }) });
    expect(made.status).toBe(201);
    return { id: user.id, me: async () => (await app.request('/me', { headers })).status };
  };
  return { db, dirs, person };
}

describe('메일로 온 계정 삭제 요청', () => {
  it('처음 쓴 날과 낱말이 모두 맞는 계정만 찾고, 기록 원문은 돌려주지 않는다', async () => {
    const { db, person } = await setup();
    const mine = await person('퇴근하고 한강에서 자전거를 탔다');
    await person('퇴근하고 동네 한 바퀴 걸었다');
    const day = kstDay(Date.now());

    const found = findAccounts(db, day, day, ['한강', '자전거']);
    expect(found).toEqual([
      { id: mine.id, firstDay: day, lastDay: day, records: 1, plazaPosts: 0, logins: [] },
    ]);
    expect(JSON.stringify(found)).not.toContain('한강');
    expect(findAccounts(db, day, day, ['퇴근하고', '퇴근'])).toHaveLength(2);
    expect(findAccounts(db, day, day, ['한강', '수영'])).toEqual([]);
    expect(findAccounts(db, '2020-01-01', day, ['한강', '자전거'])).toEqual([]);
    expect(findAccounts(db, day, '2020-01-01', ['한강', '자전거'])).toEqual([]);
  });

  it('낱말이 모자라거나 날짜가 틀리면 아무도 찾지 않고, 모두가 받는 예시 기록의 낱말로도 찾지 않는다', async () => {
    const { db, person } = await setup();
    const { id } = await person('퇴근하고 한강에서 자전거를 탔다');
    const day = kstDay(Date.now());
    expect(findAccounts(db, day, day, [])).toEqual([]);
    expect(findAccounts(db, day, day, [' ', '강', '거'])).toEqual([]);
    expect(findAccounts(db, day, day, ['한강', '한강'])).toEqual([]);
    expect(findAccounts(db, '어제', day, ['한강', '자전거'])).toEqual([]);

    const sample = db.select().from(entries).all().find((e) => e.userId === id && !e.rawText.includes('한강'))!;
    expect(findAccounts(db, day, day, [sample.rawText.slice(0, 4), sample.rawText.slice(-4)])).toEqual([]);
  });

  it('대소문자와 풀린 한글 자모가 달라도 찾고, 계획만 쓴 사람은 계획 제목으로 찾는다', async () => {
    const { db, person } = await setup();
    const { id } = await person('저녁에 Pilates 다녀왔다');
    const day = kstDay(Date.now());
    expect(findAccounts(db, day, day, ['pilates', '저녁'.normalize('NFD')]).map((a) => a.id)).toEqual([id]);

    db.delete(adventures).where(eq(adventures.userId, id)).run();
    db.delete(entries).where(eq(entries.userId, id)).run();
    const now = new Date().toISOString();
    const plan = { userId: id, date: day, startMin: 600, endMin: 660, act: 'etc', createdAt: now, updatedAt: now };
    db.insert(plans).values([{ ...plan, id: 'p1', title: '치과 예약' }, { ...plan, id: 'p2', title: '바람 쐬며 걷기', questId: 'q' }]).run();
    expect(findAccounts(db, day, day, ['치과', '예약'])).toMatchObject([{ id, records: 0 }]);
    expect(findAccounts(db, day, day, ['바람', '걷기'])).toEqual([]);
  });

  it('고른 계정의 줄과 캐릭터 그림만 지우고 남의 계정은 그대로 둔다', async () => {
    const { db, dirs, person } = await setup();
    const mine = await person('퇴근하고 한강에서 자전거를 탔다');
    const other = await person('퇴근하고 동네 한 바퀴 걸었다');
    const now = new Date().toISOString();
    const key = { mine: 'a'.repeat(32), other: 'b'.repeat(32) };
    for (const [who, id] of [['mine', mine.id], ['other', other.id]] as const) {
      fs.mkdirSync(path.join(dirs.avatars, key[who]));
      db.insert(avatars).values({ userId: id, imageKey: key[who], createdAt: now, updatedAt: now }).run();
    }

    expect(deleteAccountById(db, mine.id, dirs, null)).toBe(true);
    expect(await mine.me()).toBe(401);
    expect(await other.me()).toBe(200);
    expect(fs.readdirSync(dirs.avatars)).toEqual([key.other]);
    expect(db.select().from(users).all().map((u) => u.id)).toEqual([other.id]);
    expect(deleteAccountById(db, mine.id, dirs, null)).toBe(false);
  });
});
