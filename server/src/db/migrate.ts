import { env } from '../env.js';
import { createDb, runMigrations } from './index.js';
import { backfillSkills } from '../game/skills.js';
import { closeOldPhotoDir } from '../plaza/photoGate.js';
import { backfillThemeKeys } from './themeBackfill.js';

const { db, dbPath } = createDb(env.DATABASE_URL);
runMigrations(db);
closeOldPhotoDir(env.PLAZA_PHOTO_DIR); // 막지 못하면 여기서 배포가 멈춘다 — 앞 버전이 도는 채로
const backfilled = backfillThemeKeys(db);
console.log(`[db] 테마 키로 옮김 — 프로필 ${backfilled.profiles}, 기록 ${backfilled.adventures}, 광장 카드 ${backfilled.feedPosts}`);
const skills = backfillSkills(db);
console.log(`[db] 숙련도 채움 — 기록 ${skills.adventures} (사용자 ${skills.users})`);
console.log(`[db] 마이그레이션 완료 → ${dbPath}`);
