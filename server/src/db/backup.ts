import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

import { env } from '../env.js';
import { resolveDbPath } from './index.js';

/**
 * SQLite 온라인 백업 — WAL 중에도 안전하게 스냅샷을 뜬다.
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
console.log(`[backup] ${dest}`);
