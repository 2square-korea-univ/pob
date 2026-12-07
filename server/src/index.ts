import { serve } from '@hono/node-server';

import { createApp } from './app.js';
import { createDb, runMigrations } from './db/index.js';
import { seedDemoFeed } from './db/seed.js';
import { backfillThemeKeys } from './db/themeBackfill.js';
import { env } from './env.js';
import { ensureCatalog } from './game/starter.js';
import { getAdventureProvider } from './llm/index.js';
import { getStatDecider } from './llm/stats.js';

const { db, dbPath } = createDb(env.DATABASE_URL);
runMigrations(db);
const backfilled = backfillThemeKeys(db); // 칸이 생기기 전 데이터를 키·칸으로 (멱등)
if (backfilled.profiles + backfilled.adventures + backfilled.feedPosts > 0) {
  console.log(`[db] 테마 키로 옮김 — 프로필 ${backfilled.profiles}, 기록 ${backfilled.adventures}, 광장 카드 ${backfilled.feedPosts}`);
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
});

serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`🏰 하루던전 API — http://localhost:${info.port}`);
  console.log(`   DB: ${dbPath}`);
  console.log(`   판타지 번역: ${getAdventureProvider().name}`);
  console.log(`   능력치 결정: ${getStatDecider().summary}`);
});
