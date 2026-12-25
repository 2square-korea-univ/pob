import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

import { env } from '../env.js';
import { resolveDbPath } from './index.js';

/**
 * SQLite 온라인 백업 — WAL 중에도 안전하게 스냅샷을 뜬 뒤, 사본을 VACUUM해서 살아 있는 줄만 남긴다 (db/residue.ts).
 * 사용: npm run db:backup  →  ./data/backups/haru-dungeon-YYYYMMDD-HHmmss.sqlite
 */
const dbPath = resolveDbPath(env.DATABASE_URL);
const backupDir = path.join(path.dirname(dbPath), 'backups');
fs.mkdirSync(backupDir, { recursive: true });

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const dest = path.join(backupDir, `haru-dungeon-${stamp}.sqlite`);

const sqlite = new Database(dbPath, { readonly: true });
await sqlite.backup(dest);
sqlite.close();

const copy = new Database(dest);
const intact = () => copy.pragma('integrity_check', { simple: true }) === 'ok';
let ok = false;
try {
  copy.pragma('journal_mode = DELETE');
  // VACUUM을 거치면 안 보이게 되는 깨짐이 있어 앞에서도 본다
  if (intact()) {
    copy.exec('VACUUM');
    ok = intact();
  }
} finally {
  copy.close();
  if (!ok) for (const ext of ['', '-wal', '-shm', '-journal']) fs.rmSync(dest + ext, { force: true });
}
if (!ok) {
  console.error('[backup] DB가 무결성 검사를 통과하지 못했어요 — 사본을 남기지 않았어요');
  process.exit(1);
}
console.log(`[backup] ${dest}`);
