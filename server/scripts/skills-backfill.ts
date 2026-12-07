/**
 * 숙련도 다시 세기 — 숙련도가 생기기 전 기록(skill_gains_json이 비어 있는 것)을 저장한 기록 차례로 채운다.
 * 서버가 시작할 때도 같은 일을 하므로 보통은 필요 없다. 서버를 띄우지 않고 DB만 채우고 싶을 때 쓴다.
 * 이미 센 기록은 고치지 않는다 — 레벨은 깎이지 않는다 (docs/GAME_SYSTEM.md 21절).
 *
 *   npm run skills:backfill
 */
import { count, isNull } from 'drizzle-orm';

import { createDb, runMigrations } from '../src/db/index.js';
import { adventures } from '../src/db/schema.js';
import { env } from '../src/env.js';
import { backfillSkills, loadSkills } from '../src/game/skills.js';

const { db, dbPath } = createDb(env.DATABASE_URL);
runMigrations(db);
const result = backfillSkills(db);
const left = db.select({ n: count() }).from(adventures).where(isNull(adventures.skillGainsJson)).get()?.n ?? 0;
const users = db.selectDistinct({ userId: adventures.userId }).from(adventures).all();
const withSkills = users.filter(({ userId }) => loadSkills(db, userId).length > 0).length;
console.log(`[skills] ${dbPath}`);
console.log(`[skills] 채운 기록 ${result.adventures} (사용자 ${result.users}), 남은 빈 기록 ${left}, 숙련도가 있는 사용자 ${withSkills}/${users.length}`);
