import { env } from '../env.js';
import { createDb, runMigrations } from './index.js';
import { backfillSkills } from '../game/skills.js';
import { backfillNicknames } from '../social/nicknames.js';
import { backfillThemeKeys } from './themeBackfill.js';

const { db, dbPath } = createDb(env.DATABASE_URL);
runMigrations(db);
const backfilled = backfillThemeKeys(db);
console.log(`[db] 테마 키로 옮김 — 프로필 ${backfilled.profiles}, 기록 ${backfilled.adventures}, 광장 카드 ${backfilled.feedPosts}`);
const nicknames = backfillNicknames(db, env.JWT_SECRET);
console.log(`[db] 닉네임 채움 — 사용자 ${nicknames.users} (겹친 사람 ${nicknames.shared}, 임시 닉네임 ${nicknames.temporary})`);
const skills = backfillSkills(db);
console.log(`[db] 숙련도 채움 — 기록 ${skills.adventures} (사용자 ${skills.users})`);
console.log(`[db] 마이그레이션 완료 → ${dbPath}`);
