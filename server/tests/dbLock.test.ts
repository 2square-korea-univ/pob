import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createDb, runMigrations } from '../src/db/index.js';
import { profiles, users } from '../src/db/schema.js';
import { createStarterData, ensureCatalog } from '../src/game/starter.js';
import { recordTutorialMark } from '../src/game/tutorial.js';

/**
 * 같은 DB 파일을 두 프로세스가 쓸 때 (배포: 앱이 도는 중에 migrate.js가 돈다).
 * 읽고 나서 쓰는 트랜잭션이 기다리지 않고 SQLITE_BUSY로 깨지지 않는지 본다.
 */
describe('다른 프로세스와 함께 쓰는 DB', () => {
  let dir: string;
  let file: string;
  let app: ReturnType<typeof createDb>;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-lock-'));
    file = path.join(dir, 'lock.sqlite');
    app = createDb(`file:${file}`);
    runMigrations(app.db);
    await ensureCatalog(app.db);
    const now = new Date().toISOString();
    app.db.insert(users).values({ id: 'u1', displayName: '모험가', createdAt: now, updatedAt: now }).run();
    await createStarterData(app.db, 'u1');
  });

  afterEach(() => {
    app.sqlite.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('쓰기 잠금이 잡혀 있으면 풀릴 때까지 기다렸다가 쓴다', async () => {
    const holder = spawn(process.execPath, [
      '-e',
      `const Database = require(${JSON.stringify(createRequire(import.meta.url).resolve('better-sqlite3'))});
       const db = new Database(${JSON.stringify(file)});
       db.exec('begin immediate');
       console.log('held');
       setTimeout(() => db.exec('commit'), 300);`,
    ]);
    await once(holder.stdout, 'data');
    // 잠금을 쥔 쪽이 끝나기 전에는 돌아올 수 없다 — 던지지 않았다면 기다린 것이다
    const tutorial = recordTutorialMark(app.db, 'u1', { step: 'result' });
    expect(tutorial?.steps.result).toBeTruthy();
    await once(holder, 'exit');
  });

  it('트랜잭션이 읽은 뒤에는 다른 연결이 끼어들어 쓰지 못한다', () => {
    const other = createDb(`file:${file}`);
    other.sqlite.pragma('busy_timeout = 0');
    app.db.transaction((tx) => {
      const before = tx.select().from(profiles).where(eq(profiles.userId, 'u1')).get()!;
      expect(() => other.db.update(profiles).set({ stardust: 7 }).run()).toThrow(/locked/);
      tx.update(profiles).set({ stardust: before.stardust + 1 }).where(eq(profiles.userId, 'u1')).run();
    });
    other.sqlite.close();
    expect(app.db.select().from(profiles).where(eq(profiles.userId, 'u1')).get()?.stardust).toBe(1);
  });
});
