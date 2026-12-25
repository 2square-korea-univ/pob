import { serve } from '@hono/node-server';
import type { Server } from 'node:http';
import path from 'node:path';

import { createApp } from './app.js';
import { appLinksOf } from './appLinks.js';
import { createDb, runMigrations } from './db/index.js';
import { startOwnerlessSweep } from './db/ownerless.js';
import { ResidueCleaner } from './db/residue.js';
import { seedDemoFeed } from './db/seed.js';
import { backfillThemeKeys } from './db/themeBackfill.js';
import { env, isDevLoginEnabled } from './env.js';
import { newTermsAt } from '../../packages/shared/src/newTerms.js';
import { featuresFromEnv } from './features.js';
import { createIdentityVerifier, splitIds } from './accounts/identity.js';
import { createKakaoExchange } from './accounts/kakao.js';
import { backfillSkills } from './game/skills.js';
import { ensureCatalog } from './game/starter.js';
import { backfillTutorial } from './game/tutorial.js';
import { OpenAiBudget } from './llm/budget.js';
import { cutAiWaits } from './llm/deadline.js';
import { getAdventureProvider, getBudgetCappedProvider, libraryThenMock } from './llm/index.js';
import { getOpenAiClient, setOpenAiCostListener } from './llm/openai/index.js';
import { getStatDecider } from './llm/stats.js';
import { Operations } from './ops/operations.js';
import { errorTrace } from './ops/safeLog.js';
import { closeOldPhotoDir, holdPhotosOfReplacedDb } from './plaza/photoGate.js';
import { startPlazaSweep } from './plaza/sweep.js';
import { OpenAiImageGenerator } from './avatar/imageClient.js';
import { createSite, loadWebBuild } from './web.js';

// Node가 죽으며 찍는 오류에는 message가 그대로 나온다 (SQL 값·머리글). 종류와 위치만 남기고 끝낸다 — Docker가 다시 띄운다
let onCrash = () => {};
process.on('uncaughtException', (error) => {
  console.error(`[process] ${errorTrace(error)}`);
  onCrash();
  process.exit(1);
});

const { db, sqlite, dbPath } = createDb(env.DATABASE_URL);
runMigrations(db);
const backfilled = backfillThemeKeys(db); // 칸이 생기기 전 데이터를 키·칸으로 (멱등)
if (backfilled.profiles + backfilled.adventures + backfilled.feedPosts > 0) {
  console.log(`[db] 테마 키로 옮김 — 프로필 ${backfilled.profiles}, 기록 ${backfilled.adventures}, 광장 카드 ${backfilled.feedPosts}`);
}
const tutorial = backfillTutorial(db); // 튜토리얼이 생기기 전 계정·여섯 단계였던 때 하던 계정 (멱등)
if (tutorial.completed + tutorial.fresh + tutorial.caughtUp > 0) {
  console.log(
    `[db] 튜토리얼 채움 — 끝낸 것으로 ${tutorial.completed}, 처음부터 ${tutorial.fresh}, 세 단계로 마침 ${tutorial.caughtUp}`,
  );
}
const skills = backfillSkills(db); // 숙련도가 생기기 전 기록: 저장한 기록 차례로 숙련 경험치를 센다 (멱등)
if (skills.adventures > 0) {
  console.log(`[db] 숙련도 채움 — 기록 ${skills.adventures} (사용자 ${skills.users})`);
}
await ensureCatalog(db);
await seedDemoFeed(db); // 멱등 — 데모 피드가 비어 있으면 채운다

// OpenAI 하루 상한 — 키가 있을 때만 (키가 없으면 아무것도 OpenAI로 가지 않는다). 응답마다 비용을 더한다
const openAiBudget = getOpenAiClient()
  ? new OpenAiBudget(db, {
      recordsPerUser: env.OPENAI_DAILY_RECORDS_PER_USER,
      dailyMicroUsd: Math.round(env.OPENAI_DAILY_BUDGET_USD * 1e6),
    })
  : undefined;
if (openAiBudget) setOpenAiCostListener((micro) => openAiBudget.spend(micro));

// 내 캐릭터 셀카 → 이미지 생성 (AVATAR_SELFIE, 비우면 키가 있을 때 openai). 비용은 같은 하루 상한에 더한다
const avatarSelfie = env.AVATAR_SELFIE ?? (env.OPENAI_API_KEY ? 'openai' : 'off');
const avatarGenerator =
  avatarSelfie === 'openai' && env.OPENAI_API_KEY
    ? new OpenAiImageGenerator({
        apiKey: env.OPENAI_API_KEY,
        baseUrl: env.OPENAI_BASE_URL,
        model: env.OPENAI_IMAGE_MODEL,
        quality: env.OPENAI_IMAGE_QUALITY,
        onCost: (micro) => openAiBudget?.spend(micro),
      })
    : null;

// 광장 사진 폴더 — 앞 버전이 쓰던 자리를 막고, DB가 바뀌었으면 확인한 사진을 다시 확인 전으로 (요청을 받기 전에)
const plazaPhotoDir = closeOldPhotoDir(env.PLAZA_PHOTO_DIR);
const heldPhotos = holdPhotosOfReplacedDb(db, dbPath, plazaPhotoDir);
if (heldPhotos > 0) console.log(`[plaza] DB가 바뀌어 확인한 사진 ${heldPhotos}장을 다시 확인 전으로 돌림`);

// 글에 붙지 않은 광장 사진·남은 사진 파일·지난 사용량 청소 — 지금 한 번(요청을 받기 전에), 그 뒤 한 시간마다
startPlazaSweep(db, plazaPhotoDir);

// 지운 계정이 남긴 캐릭터 그림 폴더·사용량 줄 청소 — 지금 한 번, 그 뒤 한 시간마다 (아래 비우기보다 먼저)
startOwnerlessSweep(db, env.AVATAR_DIR);

// 지운 자료의 글자를 DB 파일에서 비운다 — 지금 한 번, 무엇인가 지울 때마다, 매일 새벽
const residue = new ResidueCleaner(sqlite);
residue.start();

// 운영 상태 (docs/OPERATIONS.md "상태 점검") — 1분마다 살피고, 바뀐 순간을 DB 옆 파일에도 남긴다
const dataDir = path.dirname(dbPath);
const ops = new Operations({
  db,
  budget: openAiBudget,
  dataDir,
  deployStatusFile: env.DEPLOY_STATUS_FILE,
  incidentFile: path.join(dataDir, 'ops-incidents.jsonl'),
  plazaPhotoDir,
  residueStuck: () => residue.stuck(),
});
ops.start();
onCrash = () => ops.crashed();

const kakaoIds = splitIds(env.KAKAO_CLIENT_IDS);

const features = featuresFromEnv(env);

const app = createApp({
  features,
  newTermsPostponedTo: env.NEW_TERMS_POSTPONED_TO,
  db,
  jwtSecret: env.JWT_SECRET,
  corsOrigin: env.CORS_ORIGIN,
  provider: getAdventureProvider(),
  statDecider: getStatDecider().decider,
  cappedStatDecider: getStatDecider().withoutOpenAi,
  trustProxy: env.TRUST_PROXY,
  adminToken: env.ADMIN_TOKEN,
  plazaPhotoDir,
  plazaPhotoDailyBytes: Math.round(env.PLAZA_PHOTO_DAILY_MB * 1024 * 1024),
  openAiBudget,
  cappedProvider: getBudgetCappedProvider(),
  domesticProvider: libraryThenMock(),
  // 로그인 — 클라이언트 id가 있는 제공자만 켠다 (docs/API_SPEC.md "계정 지키기")
  identity: createIdentityVerifier({
    audiences: {
      apple: splitIds(env.APPLE_CLIENT_IDS),
      google: splitIds(env.GOOGLE_CLIENT_IDS),
      kakao: kakaoIds,
    },
    devLogin: isDevLoginEnabled(),
  }),
  // 카카오 웹 로그인 — 첫 id(REST API 키)로 코드를 id_token으로 바꾼다
  kakaoExchange: kakaoIds[0] ? createKakaoExchange({ restApiKey: kakaoIds[0], clientSecret: env.KAKAO_CLIENT_SECRET }) : null,
  publicWebUrl: env.PUBLIC_WEB_URL,
  nativeLogin: env.AUTH_NATIVE_LOGIN,
  avatarDir: env.AVATAR_DIR,
  avatarKitDir: env.AVATAR_KIT_DIR,
  avatarGenerator,
  avatarDailyMicroUsd: Math.round(env.AVATAR_DAILY_BUDGET_USD * 1e6),
  ops,
  onDeleted: () => residue.request(),
});

const newTerms = () => newTermsAt(Date.now(), env.NEW_TERMS_POSTPONED_TO);
const web = env.WEB_DIR ? loadWebBuild(env.WEB_DIR) : null;
const links = appLinksOf(env.APPLE_TEAM_ID, env.ANDROID_APP_SHA256);
const site = web ? createSite(app, web, env.DEPLOY_STATUS_FILE, links, newTerms) : app;

// 쉬는 연결은 터널(cloudflared, 90초)보다 늦게 닫는다 — 기본 5초면 터널이 다시 쓰려는 순간 닫혀 그 요청이 502가 될 수 있다
const serverOptions = { keepAliveTimeout: 95_000 };
const server = serve({ fetch: site.fetch, port: env.PORT, hostname: env.HOST, serverOptions }, (info) => {
  console.log(`🏰 하루던전 ${web ? `웹 + API(/api)` : 'API'} — http://${env.HOST ?? 'localhost'}:${info.port}`);
  if (web) console.log(`   웹: ${web.root} (화면 ${web.pages.length}, version.json ${web.version ? '있음' : '없음'})`);
  if (web) console.log(`   초대 링크로 앱 열기: ${links.summary}`);
  console.log(`   DB: ${dbPath}`);
  console.log(`   기능 스위치: ${Object.entries(features).map(([key, on]) => `${key} ${on ? 'on' : 'off'}`).join(', ')}`);
  const terms = newTerms();
  console.log(`   바뀐 약관: ${terms.day} 0시부터 (${terms.inForce ? '시행 중' : '시행 전'})`);
  console.log(`   판타지 번역: ${getAdventureProvider().name}`);
  console.log(`   능력치 결정: ${getStatDecider().summary}`);
  console.log(
    `   셀카 캐릭터: ${avatarGenerator ? `${env.OPENAI_IMAGE_MODEL} ${env.OPENAI_IMAGE_QUALITY}, 하루 $${env.AVATAR_DAILY_BUDGET_USD}까지` : '꺼짐 (머리·옷 색 고르기만)'}`,
  );
  if (openAiBudget) {
    console.log(
      `   OpenAI 하루 상한: 사람당 ${env.OPENAI_DAILY_RECORDS_PER_USER}건, 전체 $${env.OPENAI_DAILY_BUDGET_USD} (한국 시간 자정에 새로)`,
    );
  }
});

/**
 * 끄라는 신호 (배포·되돌리기·복원) — 컨테이너의 첫 프로세스라 받지 않으면 Docker가 10초 뒤 강제로 죽인다.
 * 채우던 이야기가 있으면 요청을 계속 받으며 기다리고, AI_WAIT_MS가 지나면 AI를 끊어 번역 묶음·키워드 엔진으로 끝낸다.
 * 그다음 새 연결을 닫고, 받던 요청에 답하고, 그 요청이 새로 채우던 것까지 끝낸 뒤 나간다.
 */
const STOP_MS = 9_000;
const AI_WAIT_MS = 5_000;
let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  setTimeout(() => process.exit(0), STOP_MS);
  setTimeout(cutAiWaits, AI_WAIT_MS);
  await ops.drain(AI_WAIT_MS + 1_000);
  const http = server as Server;
  const answered = new Promise<void>((resolve) => http.close(() => resolve()));
  // 답을 마친 연결은 keep-alive로 남아 close를 붙잡는다
  const idle = setInterval(() => http.closeIdleConnections(), 20);
  await answered;
  clearInterval(idle);
  await ops.drain(STOP_MS);
  residue.flush();
  sqlite.close();
  process.exit(0);
}
process.on('SIGTERM', () => void stop());
process.on('SIGINT', () => void stop());
