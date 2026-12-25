import { env } from '../env.js';
import { createDb, runMigrations } from './index.js';
import { backfillSkills } from '../game/skills.js';
import { closeOldPhotoDir } from '../plaza/photoGate.js';
import { backfillThemeKeys } from './themeBackfill.js';

// 공개를 닫을 줄 모르는 앞 스크립트로 배포하면, 실패해 되돌아갈 때 지운 계정이 되살아난 채 공개된다. DB와 사진을 건드리기 전에 멈춰
// 도는 버전을 그대로 둔다 (docs/OPERATIONS.md "첫 전환")
if (env.DEPLOY_STATUS_FILE && !env.POB_CAN_CLOSE) {
  console.error('[db] 앞 버전의 배포 스크립트예요. 아무것도 바꾸지 않았어요 — docs/OPERATIONS.md "첫 전환"대로 스크립트부터 바꾸세요');
  process.exit(1);
}

const { db, dbPath } = createDb(env.DATABASE_URL);
runMigrations(db);
closeOldPhotoDir(env.PLAZA_PHOTO_DIR); // 막지 못하면 여기서 배포가 멈춘다 — 앞 버전이 도는 채로
const backfilled = backfillThemeKeys(db);
console.log(`[db] 테마 키로 옮김 — 프로필 ${backfilled.profiles}, 기록 ${backfilled.adventures}, 광장 카드 ${backfilled.feedPosts}`);
const skills = backfillSkills(db);
console.log(`[db] 숙련도 채움 — 기록 ${skills.adventures} (사용자 ${skills.users})`);
console.log(`[db] 마이그레이션 완료 → ${dbPath}`);
