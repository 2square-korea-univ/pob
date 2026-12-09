import { serve } from '@hono/node-server';

import { createApp } from './app.js';
import { createDb, runMigrations } from './db/index.js';
import { seedDemoFeed } from './db/seed.js';
import { backfillThemeKeys } from './db/themeBackfill.js';
import { env } from './env.js';
import { backfillSkills } from './game/skills.js';
import { ensureCatalog } from './game/starter.js';
import { backfillTutorial } from './game/tutorial.js';
import { getAdventureProvider } from './llm/index.js';
import { getStatDecider } from './llm/stats.js';
import { createSite, loadWebBuild } from './web.js';

const { db, dbPath } = createDb(env.DATABASE_URL);
runMigrations(db);
const backfilled = backfillThemeKeys(db); // 칸이 생기기 전 데이터를 키·칸으로 (멱등)
if (backfilled.profiles + backfilled.adventures + backfilled.feedPosts > 0) {
  console.log(`[db] 테마 키로 옮김 — 프로필 ${backfilled.profiles}, 기록 ${backfilled.adventures}, 광장 카드 ${backfilled.feedPosts}`);
}
const tutorial = backfillTutorial(db); // 튜토리얼이 생기기 전 계정: 내 기록이 있으면 다 끝낸 것으로 (멱등)
if (tutorial.completed + tutorial.fresh > 0) {
  console.log(`[db] 튜토리얼 채움 — 끝낸 것으로 ${tutorial.completed}, 처음부터 ${tutorial.fresh}`);
}
const skills = backfillSkills(db); // 숙련도가 생기기 전 기록: 저장한 기록 차례로 숙련 경험치를 센다 (멱등)
if (skills.adventures > 0) {
  console.log(`[db] 숙련도 채움 — 기록 ${skills.adventures} (사용자 ${skills.users})`);
}
await ensureCatalog(db);
await seedDemoFeed(db); // 멱등 — 데모 피드가 비어 있으면 채운다

const app = createApp({
  db,
  jwtSecret: env.JWT_SECRET,
  corsOrigin: env.CORS_ORIGIN,
  provider: getAdventureProvider(),
  statDecider: getStatDecider().decider,
  trustProxy: env.TRUST_PROXY,
  adminToken: env.ADMIN_TOKEN,
  plazaPhotoDir: env.PLAZA_PHOTO_DIR,
});

const web = env.WEB_DIR ? loadWebBuild(env.WEB_DIR) : null;
const site = web ? createSite(app, web, env.DEPLOY_STATUS_FILE) : app;

serve({ fetch: site.fetch, port: env.PORT, hostname: env.HOST }, (info) => {
  console.log(`🏰 하루던전 ${web ? `웹 + API(/api)` : 'API'} — http://${env.HOST ?? 'localhost'}:${info.port}`);
  if (web) console.log(`   웹: ${web.root} (화면 ${web.pages.length}, version.json ${web.version ? '있음' : '없음'})`);
  console.log(`   DB: ${dbPath}`);
  console.log(`   판타지 번역: ${getAdventureProvider().name}`);
  console.log(`   능력치 결정: ${getStatDecider().summary}`);
});
