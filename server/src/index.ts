import { serve } from '@hono/node-server';

import { createApp } from './app.js';
import { createDb, runMigrations } from './db/index.js';
import { seedDemoFeed } from './db/seed.js';
import { backfillThemeKeys } from './db/themeBackfill.js';
import { env, isDevLoginEnabled } from './env.js';
import { createIdentityVerifier, splitIds } from './accounts/identity.js';
import { createKakaoExchange } from './accounts/kakao.js';
import { backfillSkills } from './game/skills.js';
import { ensureCatalog } from './game/starter.js';
import { backfillTutorial } from './game/tutorial.js';
import { OpenAiBudget } from './llm/budget.js';
import { getAdventureProvider, getBudgetCappedProvider } from './llm/index.js';
import { getOpenAiClient, setOpenAiCostListener } from './llm/openai/index.js';
import { getStatDecider } from './llm/stats.js';
import { startPlazaSweep } from './plaza/sweep.js';
import { backfillNicknames } from './social/nicknames.js';
import { OpenAiImageGenerator } from './avatar/imageClient.js';
import { createSite, loadWebBuild } from './web.js';

const { db, dbPath } = createDb(env.DATABASE_URL);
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
const nicknames = backfillNicknames(db, env.JWT_SECRET); // 닉네임이 생기기 전 계정 (멱등). 이름은 로그에 쓰지 않는다
if (nicknames.users > 0) {
  console.log(`[db] 닉네임 채움 — 사용자 ${nicknames.users} (겹친 사람 ${nicknames.shared}, 임시 닉네임 ${nicknames.temporary})`);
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

// 글에 붙지 않은 광장 사진·지난 사용량·기한이 지난 닉네임 묶음 청소 — 지금 한 번, 그 뒤 한 시간마다
startPlazaSweep(db, env.PLAZA_PHOTO_DIR);

const kakaoIds = splitIds(env.KAKAO_CLIENT_IDS);

const app = createApp({
  features: {
    social: env.FEATURE_SOCIAL === 'on',
    party: env.FEATURE_PARTY === 'on',
    guardian: env.FEATURE_GUARDIAN === 'on',
  },
  db,
  jwtSecret: env.JWT_SECRET,
  corsOrigin: env.CORS_ORIGIN,
  provider: getAdventureProvider(),
  statDecider: getStatDecider().decider,
  cappedStatDecider: getStatDecider().withoutOpenAi,
  trustProxy: env.TRUST_PROXY,
  adminToken: env.ADMIN_TOKEN,
  plazaPhotoDir: env.PLAZA_PHOTO_DIR,
  plazaPhotoDailyBytes: Math.round(env.PLAZA_PHOTO_DAILY_MB * 1024 * 1024),
  openAiBudget,
  cappedProvider: getBudgetCappedProvider(),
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
  avatarDir: env.AVATAR_DIR,
  avatarKitDir: env.AVATAR_KIT_DIR,
  avatarGenerator,
  avatarDailyMicroUsd: Math.round(env.AVATAR_DAILY_BUDGET_USD * 1e6),
});

const web = env.WEB_DIR ? loadWebBuild(env.WEB_DIR) : null;
const site = web ? createSite(app, web, env.DEPLOY_STATUS_FILE) : app;

serve({ fetch: site.fetch, port: env.PORT, hostname: env.HOST }, (info) => {
  console.log(`🏰 하루던전 ${web ? `웹 + API(/api)` : 'API'} — http://${env.HOST ?? 'localhost'}:${info.port}`);
  if (web) console.log(`   웹: ${web.root} (화면 ${web.pages.length}, version.json ${web.version ? '있음' : '없음'})`);
  console.log(`   DB: ${dbPath}`);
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
