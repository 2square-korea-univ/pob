import { serve } from '@hono/node-server';

import { createApp } from './app.js';
import { createDb, runMigrations } from './db/index.js';
import { seedDemoFeed } from './db/seed.js';
import { env } from './env.js';
import { ensureCatalog } from './game/starter.js';
import { getAdventureProvider } from './llm/index.js';
import { getStatDecider } from './llm/jev/index.js';

const { db, dbPath } = createDb(env.DATABASE_URL);
runMigrations(db);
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
  console.log(`   LLM provider: ${getAdventureProvider().name} (기본 mock, 과금 없음)`);
  console.log(`   능력치 결정: ${getStatDecider().summary}`);
});
