import Database from 'better-sqlite3';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as schema from './schema.js';

export type DB = ReturnType<typeof createDb>['db'];

const HERE = path.dirname(fileURLToPath(import.meta.url));
/**
 * drizzle 마이그레이션 폴더 (server/drizzle).
 * - 개발 모드(tsx, src/db/index.ts): HERE 기준 상대 경로가 정확히 server/drizzle을 가리킨다.
 * - 프로덕션 빌드(dist/index.js로 번들): HERE가 dist/가 되어 상대 경로가 깨지므로,
 *   해당 경로가 없으면 process.cwd() 기준(server 디렉토리에서 실행한다고 가정, 셀프호스팅 문서 참고)으로 폴백한다.
 */
const SOURCE_RELATIVE_MIGRATIONS_FOLDER = path.resolve(HERE, '../../drizzle');
export const MIGRATIONS_FOLDER = fs.existsSync(SOURCE_RELATIVE_MIGRATIONS_FOLDER)
  ? SOURCE_RELATIVE_MIGRATIONS_FOLDER
  : path.resolve(process.cwd(), 'drizzle');

/** 다른 연결이 쓰는 중이면 이만큼 기다렸다가 SQLITE_BUSY로 실패한다 */
export const BUSY_TIMEOUT_MS = 5000;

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
  sqlite.pragma(`busy_timeout = ${BUSY_TIMEOUT_MS}`);
  // 지운 자리를 0으로 덮는다. 이것만으로는 다 지워지지 않아 VACUUM도 한다 (db/residue.ts)
  sqlite.pragma('secure_delete = ON');
  const db = drizzle(sqlite, { schema });
  // 트랜잭션은 처음부터 쓰기 잠금을 잡고 시작한다 (begin immediate). 기본값(deferred)은 읽다가 쓰기로 넘어갈 때 잠금을
  // 잡는데, 그때는 busy_timeout이 듣지 않는다 — 다른 프로세스(배포의 migrate.js)가 쓰는 중이면 바로 SQLITE_BUSY로 던진다.
  const transaction = db.transaction.bind(db);
  db.transaction = (work, config) => transaction(work, { behavior: 'immediate', ...config });
  return { db, sqlite, dbPath };
}

/**
 * 사진 확인을 거치지 않는 서버가 광장 사진을 넣지 못하게 한다. 앞 버전(36486a0까지)으로 되돌리면 그 서버는 올라온 사진을
 * 확인 없이 모두에게 준다. 사진 폴더도 막혀 있지만(plaza/photoGate.ts), 폴더를 다른 곳에 둔 서버까지 막으려고 함께 쓰는
 * DB도 거절한다. 그 서버에서는 사진 올리기만 실패한다(500, 줄이 없어 파일도 열리지 않는다).
 *
 * 마이그레이션 파일에 두지 않는 까닭: 표를 다시 만드는 마이그레이션은 트리거를 말없이 지운다. 켤 때마다 확인한다.
 */
const PHOTO_REVIEW_GUARD = sql.raw(`
  CREATE TRIGGER IF NOT EXISTS plaza_photos_review_guard BEFORE INSERT ON plaza_photos WHEN NEW.review_gate = 0
  BEGIN SELECT RAISE(ABORT, 'plaza photo upload is closed while a server without photo review is running'); END`);

/**
 * 계정과 광장 사진의 줄이 빠지면 표식을 남긴다 (schema.ts goneMarks). 코드가 아니라 DB가 적는 까닭: 지우는 자리가 여럿이고,
 * 앞 버전으로 되돌린 동안 지운 것도 남아야 한다. 마이그레이션 파일에 두지 않는 까닭은 위와 같다.
 */
const GONE_MARKS = [
  sql.raw(`
  CREATE TRIGGER IF NOT EXISTS plaza_photos_gone AFTER DELETE ON plaza_photos
  BEGIN
    INSERT INTO gone_marks (mark, kind) VALUES (substr(OLD.id, 1, 18), iif(OLD.post_id IS NULL, 'draft', 'photo'))
    ON CONFLICT (mark) DO UPDATE SET kind = excluded.kind WHERE kind = 'draft';
  END`),
  sql.raw(`
  CREATE TRIGGER IF NOT EXISTS users_gone AFTER DELETE ON users
  BEGIN
    INSERT OR IGNORE INTO gone_marks (mark, kind) VALUES (substr(OLD.id, 1, 18), 'account');
  END`),
];

/**
 * 이 DB의 계보를 정한다. 있으면 그대로 둔다. 지운 것을 옮기지 않고 놓인 DB는 그동안 지운 것을 모르므로 새 계보로 바꾼다(renew) —
 * 그 앞의 백업을 다시 복원할 때 표식이 빠짐없다고 믿지 않게 (scripts/deploy/restore.sh).
 */
export function settleOrigin(db: DB, { renew = false } = {}) {
  if (renew) db.run(sql`DELETE FROM gone_marks WHERE kind = 'origin'`);
  db.run(sql`INSERT INTO gone_marks (mark, kind) SELECT lower(hex(randomblob(16))), 'origin'
    WHERE NOT EXISTS (SELECT 1 FROM gone_marks WHERE kind = 'origin')`);
}

/** 마이그레이션 적용 (서버 기동 시 + db:migrate 스크립트에서 호출) */
export function runMigrations(db: DB) {
  migrate(db, { migrationsFolder: MIGRATIONS_FOLDER });
  db.run(PHOTO_REVIEW_GUARD);
  for (const trigger of GONE_MARKS) db.run(trigger);
  settleOrigin(db);
}
