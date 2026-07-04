import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as schema from './schema.js';

export type DB = ReturnType<typeof createDb>['db'];

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** drizzle 마이그레이션 폴더 (server/drizzle) */
export const MIGRATIONS_FOLDER = path.resolve(HERE, '../../drizzle');

/** DATABASE_URL(file:...) → 실제 파일 경로. ':memory:'는 테스트용 인메모리. */
export function resolveDbPath(databaseUrl: string): string {
  const raw = databaseUrl.replace(/^file:/, '');
  if (raw === ':memory:') return raw;
  return path.resolve(raw);
}

/**
 * SQLite 연결 + Drizzle 초기화.
 * - data 디렉토리가 없으면 자동 생성한다.
 * - WAL 모드로 동시 읽기 성능 확보.
 */
export function createDb(databaseUrl: string) {
  const dbPath = resolveDbPath(databaseUrl);
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const sqlite = new Database(dbPath);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  // 동시 쓰기 시 즉시 SQLITE_BUSY로 실패하지 않고 잠시 대기했다가 재시도한다.
  sqlite.pragma('busy_timeout = 5000');
  const db = drizzle(sqlite, { schema });
  return { db, sqlite, dbPath };
}

/** 마이그레이션 적용 (서버 기동 시 + db:migrate 스크립트에서 호출) */
export function runMigrations(db: DB) {
  migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
}
