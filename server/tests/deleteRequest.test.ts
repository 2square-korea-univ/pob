import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { todayIso } from '../../packages/shared/src/index.js';
import { deleteAccountById, findAccounts } from '../src/accounts/deleteRequest.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { avatars, entries, users } from '../src/db/schema.js';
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

    const found = findAccounts(db, day, ['한강', '자전거']);
    expect(found).toEqual([
      { id: mine.id, firstDay: day, lastRecordDay: todayIso(), records: 1, plazaPosts: 0, logins: [] },
    ]);
    expect(JSON.stringify(found)).not.toContain('한강');
    expect(findAccounts(db, day, ['퇴근'])).toHaveLength(2);
    expect(findAccounts(db, day, ['한강', '수영'])).toEqual([]);
    expect(findAccounts(db, '2020-01-01', ['한강'])).toEqual([]);
  });

  it('낱말이 없거나 날짜가 틀리면 아무도 찾지 않고, 모두가 받는 예시 기록의 낱말로도 찾지 않는다', async () => {
    const { db, person } = await setup();
    const { id } = await person('퇴근하고 한강에서 자전거를 탔다');
    const day = kstDay(Date.now());
    expect(findAccounts(db, day, [])).toEqual([]);
    expect(findAccounts(db, day, [' '])).toEqual([]);
    expect(findAccounts(db, '어제', ['한강'])).toEqual([]);

    const sample = db.select().from(entries).all().find((e) => e.userId === id && !e.rawText.includes('한강'))!;
    expect(findAccounts(db, day, [sample.rawText])).toEqual([]);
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

    expect(deleteAccountById(db, mine.id, dirs)).toBe(true);
    expect(await mine.me()).toBe(401);
    expect(await other.me()).toBe(200);
    expect(fs.readdirSync(dirs.avatars)).toEqual([key.other]);
    expect(db.select().from(users).all().map((u) => u.id)).toEqual([other.id]);
    expect(deleteAccountById(db, mine.id, dirs)).toBe(false);
  });
});
