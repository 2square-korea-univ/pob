import { env } from '../env.js';
import { createDb, runMigrations } from './index.js';
import { backfillThemeKeys } from './themeBackfill.js';

const { db, dbPath } = createDb(env.DATABASE_URL);
runMigrations(db);
const backfilled = backfillThemeKeys(db);
console.log(`[db] 테마 키로 옮김 — 프로필 ${backfilled.profiles}, 기록 ${backfilled.adventures}, 광장 카드 ${backfilled.feedPosts}`);
console.log(`[db] 마이그레이션 완료 → ${dbPath}`);
