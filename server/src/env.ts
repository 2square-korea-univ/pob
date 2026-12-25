import 'dotenv/config';
import { z } from 'zod';

import { isDay } from '../../packages/shared/src/newTerms.js';

/**
 * 환경변수 검증.
 * - 기본값은 전부 "과금 없는 로컬 데모"를 향한다: mock 프로바이더, 로컬 SQLite.
 *   능력치 결정은 OPENAI_API_KEY가 있을 때만 OpenAI로 가므로, 키 없는 환경은 과금이 없다.
 * - ANTHROPIC_API_KEY·OPENAI_API_KEY·TREG_TOKEN·OPENROUTER_API_KEY는 서버에만 존재한다.
 *   클라이언트로 내려보내는 코드는 금지.
 */

/** 빈 값(FOO=)은 설정하지 않은 것으로 본다 — .env에 빈 줄이 있어도 기본값이 살아 있게 */
const blankAsUnset = (v: unknown) => (v === '' ? undefined : v);
export const envSchema = z.object({
  FEATURE_SOCIAL: z.string().optional(),
  FEATURE_PARTY: z.string().optional(),
  FEATURE_GUARDIAN: z.string().optional(),
  // 바뀐 약관의 시행일 미루기 (YYYY-MM-DD, 그날 한국 시각 0시). 비우면 packages/shared/src/newTerms.ts의 날짜, 그보다 이르면 무시.
  // 꼴이 틀리면 서버가 뜨지 않는다 — 미루려던 것이 조용히 시행되지 않게
  NEW_TERMS_POSTPONED_TO: z.preprocess(blankAsUnset, z.string().refine(isDay, 'YYYY-MM-DD로 적는다').optional()),
  LLM_PROVIDER: z.enum(['mock', 'claude', 'local', 'openai', 'library']).default('mock'),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default('claude-opus-4-8'),
  // 로컬 OpenAI 호환 서버(mlx-lm/llama.cpp/LM Studio 등) — LLM_PROVIDER=local일 때만 사용.
  // 과금 없음. 모델 미지정 시 /models 첫 항목을 자동 사용한다.
  LOCAL_LLM_BASE_URL: z.string().default('http://localhost:8766/v1'),
  LOCAL_LLM_MODEL: z.string().default(''),
  LOCAL_LLM_TIMEOUT_MS: z.coerce.number().default(120_000),
  // OpenAI (Responses API). LLM_PROVIDER=openai면 판타지 번역, STAT_DECIDER=openai면 능력치 결정에 쓴다.
  OPENAI_API_KEY: z.preprocess(blankAsUnset, z.string().optional()),
  OPENAI_BASE_URL: z.preprocess(blankAsUnset, z.string().default('https://api.openai.com/v1')),
  // 기본 모델은 2026-12-04 평가(scripts/experiments/openai-eval)로 골랐다. 바꾸면 평가를 다시 돌릴 것.
  OPENAI_TRANSLATION_MODEL: z.preprocess(blankAsUnset, z.string().default('gpt-6.2-sol')),
  OPENAI_STAT_MODEL: z.preprocess(blankAsUnset, z.string().default('gpt-6.1-terra')),
  // OpenAI 하루 상한 (llm/budget.ts, 하루는 한국 시간 자정에 새로 시작). 넘으면 그날 끝까지 번역 묶음·키워드 엔진.
  // 사람당 기록 수, 서비스 전체 비용(달러, 토큰 수 × 모델 단가로 셈)
  OPENAI_DAILY_RECORDS_PER_USER: z.preprocess(blankAsUnset, z.coerce.number().int().min(0).default(30)),
  OPENAI_DAILY_BUDGET_USD: z.preprocess(blankAsUnset, z.coerce.number().min(0).default(5)),
  // 미리 만들어 둔 판타지 번역 묶음 폴더 (서버 작업 폴더 기준, 그 아래 <테마>/library.jsonl[.gz]).
  // LLM_PROVIDER=openai에서 OpenAI가 안 될 때, LLM_PROVIDER=library면 처음부터 여기서 고르고, 없으면 mock.
  TRANSLATION_LIBRARY_DIR: z.preprocess(blankAsUnset, z.string().default('./translations')),
  // 능력치 결정 경로. 비워 두면 OPENAI_API_KEY가 있을 때 openai, 없으면 keyword(프로바이더 statDeltas).
  STAT_DECIDER: z.preprocess(blankAsUnset, z.enum(['openai', 'jev', 'keyword']).optional()),
  // Jev 호출 경로. 기본 off(로컬·시험). treg|openrouter로 켜면 STAT_DECIDER=jev의 첫 결정기(넘기면 OpenAI → 키워드),
  // 또는 STAT_DECIDER=openai가 넘길 때의 다음 결정기가 된다. 운영은 2026-12-10부터 jev + treg.
  JEV_PROVIDER: z.preprocess(blankAsUnset, z.enum(['treg', 'openrouter', 'off']).default('off')),
  JEV_MODEL: z.string().default(''),
  TREG_TOKEN: z.string().optional(),
  OPENROUTER_API_KEY: z.string().optional(),
  RUN_LIVE_LLM_TESTS: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  JWT_SECRET: z.string().min(8).default('dev-secret-change-me'),
  DATABASE_URL: z.string().default('file:./data/haru-dungeon.sqlite'),
  PORT: z.coerce.number().default(8787),
  // 들을 주소. 비우면 모든 인터페이스(같은 와이파이 실기기 개발용). 운영은 127.0.0.1 — 터널·serve만 닿게
  HOST: z.preprocess(blankAsUnset, z.string().optional()),
  // 웹 정적 빌드 폴더(npx expo export --platform web의 dist). 주면 웹은 `/`, API는 `/api`로 한 주소에서 낸다 (src/web.ts)
  WEB_DIR: z.preprocess(blankAsUnset, z.string().optional()),
  // 배포 상태 파일(배포 스크립트가 쓴다). 주면 WEB_DIR 주소의 /deploy-status.json으로 낸다
  DEPLOY_STATUS_FILE: z.preprocess(blankAsUnset, z.string().optional()),
  // 실패하면 공개를 닫는 배포 스크립트가 넘기는 표시 (scripts/deploy/lib.sh, db/migrate.ts가 본다). 손으로 넣지 않는다
  POB_CAN_CLOSE: z.preprocess(blankAsUnset, z.string().optional()),
  CORS_ORIGIN: z.string().default('*'),
  // TRUST_PROXY는 리버스 프록시(Cloudflare Tunnel 등) 뒤에서만 켤 것 —
  // 포트가 직접 노출된 환경에서 켜면 헤더 스푸핑으로 rate limit 우회 가능.
  TRUST_PROXY: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  NODE_ENV: z.string().default('development'),
  // 광장 운영자 검수 API(/admin/plaza) 토큰 — 24자 이상 무작위 값 (openssl rand -hex 24). 비우면 그 API가 꺼진다
  ADMIN_TOKEN: z.preprocess(blankAsUnset, z.string().min(24).optional()),
  // 광장 사진 폴더 (EXIF를 지운 사진). 파일은 `<이 값>-gated`에 있고 이 자리는 막아 둔다 (plaza/photoGate.ts). 백업은 -gated를
  PLAZA_PHOTO_DIR: z.preprocess(blankAsUnset, z.string().default('./data/plaza-photos')),
  // 광장 사진 사람당 하루 올리기 용량 (MB, 한국 시간 하루) — plaza/routes.ts PLAZA_PHOTO_DAILY_BYTES
  PLAZA_PHOTO_DAILY_MB: z.preprocess(blankAsUnset, z.coerce.number().min(0).default(30)),
  // 로그인(계정 지키기, docs/API_SPEC.md) — 제공자별 클라이언트 id(쉼표로 여럿: iOS·Android·웹). 비우면 그 로그인이 꺼진다.
  // 비밀값이 아니다(id_token의 aud를 맞춰 볼 뿐) — 그래도 앱 번들(EXPO_PUBLIC_*)에는 넣지 않는다
  APPLE_CLIENT_IDS: z.preprocess(blankAsUnset, z.string().optional()),
  GOOGLE_CLIENT_IDS: z.preprocess(blankAsUnset, z.string().optional()),
  KAKAO_CLIENT_IDS: z.preprocess(blankAsUnset, z.string().optional()),
  // 카카오 웹 로그인이 코드를 id_token으로 바꿀 때 내는 client secret (카카오 콘솔에서 켰을 때만). 비밀값 — 서버 환경변수에만
  KAKAO_CLIENT_SECRET: z.preprocess(blankAsUnset, z.string().optional()),
  // 개발용 로그인 (아무 열쇠나 계정이 된다) — 개발 서버에서만. 프로덕션(NODE_ENV=production)에서는 켜지지 않는다
  AUTH_DEV_LOGIN: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  // 운영 웹 주소 (예: https://haru.example) — 친구 초대 링크와 네이티브 앱의 로그인이 쓴다. 비우면 초대 링크는 앱이 자기 주소로 만든다
  PUBLIC_WEB_URL: z.preprocess(blankAsUnset, z.string().url().optional()),
  // 네이티브 앱의 로그인. PUBLIC_WEB_URL도 있어야 켜진다. 다른 앱이 시작한 로그인을 가려내지 못하므로 https 앱 링크로
  // 돌아오게 바꾸기 전에는 켜지 않는다 (docs/API_SPEC.md "남는 위험")
  AUTH_NATIVE_LOGIN: z
    .string()
    .default('false')
    .transform((v) => v === 'true'),
  // 초대 링크를 설치된 앱으로 여는 확인 파일 (appLinks.ts). Apple Team ID, 안드로이드 서명 인증서 SHA-256(쉼표로 여럿).
  // 비밀값이 아니다. 비우거나 꼴이 틀리면 그 파일은 404
  APPLE_TEAM_ID: z.preprocess(blankAsUnset, z.string().optional()),
  ANDROID_APP_SHA256: z.preprocess(blankAsUnset, z.string().optional()),
  // 내 캐릭터 (셀카 → 이미지 생성, avatar/). 비우면 OPENAI_API_KEY가 있을 때 openai, 없으면 off(고르기만, 과금 없음)
  AVATAR_SELFIE: z.preprocess(blankAsUnset, z.enum(['openai', 'off']).optional()),
  // 기본 모델·품질은 2026-12-11 시안(5명)으로 골랐다: gpt-image-2 medium, 한 번에 약 27초·$0.064
  OPENAI_IMAGE_MODEL: z.preprocess(blankAsUnset, z.string().default('gpt-image-2')),
  OPENAI_IMAGE_QUALITY: z.preprocess(blankAsUnset, z.enum(['low', 'medium', 'high']).default('medium')),
  // 셀카 캐릭터에 하루 쓰는 돈의 상한 (달러, 한국 시간 하루). OpenAI 전체 상한(OPENAI_DAILY_BUDGET_USD) 안의 몫이다 —
  // 셀카가 기록 번역 몫을 다 쓰지 않게. 닿으면 그날 끝까지 셀카를 닫고 고르기로 보낸다
  AVATAR_DAILY_BUDGET_USD: z.preprocess(blankAsUnset, z.coerce.number().min(0).default(2)),
  // 내 캐릭터 그림 폴더 (모습 여섯 × @2x·@3x). 백업하지 않는다 (다시 그리면 되는 것, docs/OPERATIONS.md)
  AVATAR_DIR: z.preprocess(blankAsUnset, z.string().default('./data/avatars')),
  // 내 캐릭터 꾸러미 (scripts/avatar/make_kit.py가 만든 server/avatar-kit, 서버 작업 폴더 기준)
  AVATAR_KIT_DIR: z.preprocess(blankAsUnset, z.string().default('./avatar-kit')),
});

export const env = envSchema.parse(process.env);

/** Claude 프로바이더 사용 가능 여부 — 명시적 env 플래그 + API 키 둘 다 필요 */
export function isClaudeEnabled(): boolean {
  return env.LLM_PROVIDER === 'claude' && !!env.ANTHROPIC_API_KEY;
}

/** OpenAI 판타지 번역 사용 가능 여부 — 명시적 env 플래그 + API 키 둘 다 필요 */
export function isOpenAiTranslationEnabled(): boolean {
  return env.LLM_PROVIDER === 'openai' && !!env.OPENAI_API_KEY;
}

/** 로컬 LLM 프로바이더 사용 가능 여부 — API 키 불필요, 과금 없음 */
export function isLocalLlmEnabled(): boolean {
  return env.LLM_PROVIDER === 'local';
}

if (env.LLM_PROVIDER === 'claude' && !env.ANTHROPIC_API_KEY) {
  console.warn(
    '[env] LLM_PROVIDER=claude 이지만 ANTHROPIC_API_KEY가 없어 mock 프로바이더로 동작합니다.',
  );
}

if (env.LLM_PROVIDER === 'openai' && !env.OPENAI_API_KEY) {
  console.warn('[env] LLM_PROVIDER=openai 이지만 OPENAI_API_KEY가 없어 번역 묶음(없으면 mock)으로 동작합니다.');
}

// 테스트(vitest)에서는 NODE_ENV가 'test'거나 미설정일 수 있다 — 아래 프로덕션 전용 검증은
// 절대 테스트 실행 경로에 영향을 주면 안 된다.
const isProduction = env.NODE_ENV === 'production';

if (env.JWT_SECRET === 'dev-secret-change-me') {
  if (isProduction) {
    // 프로덕션에서 기본 시크릿은 심각한 보안 취약점 — 하드 실패로 기동을 막는다.
    console.error(
      '[env] 치명적 오류: 프로덕션에서 기본 JWT_SECRET(dev-secret-change-me)을 사용할 수 없습니다. ' +
        '.env의 JWT_SECRET을 무작위 값으로 교체해 주세요 (예: openssl rand -hex 32).',
    );
    process.exit(1);
  } else {
    console.warn('[env] 개발용 기본 JWT_SECRET을 사용 중입니다. 프로덕션 배포 전 반드시 교체하세요.');
  }
}

if (isProduction && env.AUTH_DEV_LOGIN) {
  console.warn('[env] AUTH_DEV_LOGIN=true는 프로덕션에서 무시합니다 (개발용 로그인은 켜지지 않습니다).');
}

/** 개발용 로그인을 켤지 — 프로덕션에서는 늘 꺼진다 */
export function isDevLoginEnabled(): boolean {
  return env.AUTH_DEV_LOGIN && !isProduction;
}

if (isProduction && env.CORS_ORIGIN === '*') {
  console.warn(
    '[env] 경고: 프로덕션에서 CORS_ORIGIN=*(전체 허용) 상태입니다. ' +
      'Cloudflare Tunnel 도메인 등 실제 클라이언트 출처로 반드시 제한하는 것을 강력히 권장합니다.',
  );
}
