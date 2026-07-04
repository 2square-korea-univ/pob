import { env } from '../env.js';
import { createDb, runMigrations } from './index.js';

const { db, dbPath } = createDb(env.DATABASE_URL);
runMigrations(db);
console.log(`[db] 마이그레이션 완료 → ${dbPath}`);
