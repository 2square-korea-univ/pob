import { eq } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

import {
  AVATAR_HAIR,
  AVATAR_OUTFIT,
  AVATAR_SELFIE_BYTES,
  AVATAR_SELFIE_LIMIT,
  AVATAR_SHEET_ORDER,
  isAvatarPicks,
  isDefaultPicks,
  isThemeId,
  type AvatarFailure,
  type AvatarPicks,
  type AvatarSource,
  type AvatarView,
  type HeroMood,
} from '../../../packages/shared/src/index.js';
import type { DB } from '../db/index.js';
import { avatars } from '../db/schema.js';
import { currentUserId } from '../auth.js';
import { errorResponse, parseBody } from '../errors.js';
import type { OpenAiBudget } from '../llm/budget.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { stripImageMetadata } from '../plaza/photos.js';
import { addUsage, kstDay, SERVICE, usageOf } from '../usage.js';
import { IMAGE_TIMEOUT_COST_MICRO, ImageCallError, type AvatarImageGenerator } from './imageClient.js';
import { DEFAULT_KIT_DIR, loadAvatarKit } from './kit.js';
import { decodePng, encodePng, scaleNearest, type Raster } from './raster.js';
import { recolorAll, recolorMood } from './recolor.js';
import { cutSheet, SheetError } from './sheet.js';

/**
 * 내 캐릭터 API (docs/API_SPEC.md "내 캐릭터", docs/GAME_SYSTEM.md 25절).
 *
 *   GET    /me/avatar           지금 캐릭터·셀카 작업·남은 횟수 (AvatarView)
 *   POST   /me/avatar/selfie    셀카 한 장 { data: base64 } → 202, 뒤에서 만든다 (약 30초). 앱은 GET으로 기다린다
 *   PUT    /me/avatar/picks     머리·옷 색 고르기 { hair, outfit } → 바로 만든다 (과금 없음)
 *   DELETE /me/avatar           윤슬로 돌아가기 (그림 파일도 지운다)
 *   GET    /avatars/:key/:모습@2x|3x.png          그림 (로그인 없이 — <Image>가 머리글을 못 보낸다. 열쇠는 추측할 수 없는 128비트)
 *   GET    /avatars/preview/:머리-:옷/:모습@2x|3x.png  고르기 미리보기 (누구나 같은 그림)
 *
 * 셀카는 메모리에만 있다: 받은 바이트에서 메타데이터를 지워 이미지 생성에 보내고, 결과가 오면(안 와도) 버린다.
 * 디스크·DB·로그 어디에도 쓰지 않는다. 셀카로 만든 횟수는 만들어진 것만 센다(AVATAR_SELFIE_LIMIT).
 * 그림 생성이 꺼졌거나(키 없음) 쉬는 중이거나(401·크레딧 끝) 오늘 OpenAI 비용 상한에 닿았으면 셀카는 닫히고
 * 앱은 고르기로 간다. 셀카 비용은 기록 비용과 같은 하루 상한(llm/budget.ts)에 더한다.
 */

type AvatarEnv = { Variables: { userId: string } };

/** POST /me/avatar/selfie 본문의 가장 큰 크기 (base64) */
export const AVATAR_SELFIE_BODY_BYTES = Math.ceil((AVATAR_SELFIE_BYTES * 4) / 3) + 1024;

/** 만드는 중이 이보다 오래면(서버가 다시 켜져 작업이 사라졌으면) 안 된 것으로 본다 */
const STALE_JOB_MS = 4 * 60 * 1000;
/** 셀카 보내기: 사람마다 한 시간에 다섯 번 (안 된 것도 센다 — 만들어진 것만 세는 상한과 따로) */
const SELFIE_RATE = { windowMs: 60 * 60 * 1000, max: 5 };
const PICKS_RATE = { windowMs: 60 * 1000, max: 20 };
const KEY_RE = /^[0-9a-f]{32}$/;
const FILE_RE = /^(lively|rest|stiff|full|tired|recover)@([23])x\.png$/;
const TOO_FAST = '조금 쉬었다가 다시 해 주세요.';

export interface AvatarDeps {
  db: DB;
  /** 그림 파일을 두는 폴더 (AVATAR_DIR) */
  dir: string;
  kitDir?: string;
  /** null이면 셀카가 닫혀 있다 (그림 생성 키가 없는 환경·시험) */
  generator: AvatarImageGenerator | null;
  /** OpenAI 하루 비용 상한 — 닿았으면 셀카를 닫는다 (셀카 비용은 부르는 쪽이 이 상한에도 더한다) */
  budget?: OpenAiBudget;
  /** 셀카 캐릭터 하루 비용 상한 (µ$, 한국 시간 하루) — 전체 상한 안의 셀카 몫. 생략하면 셀카 몫이 따로 없다 */
  dailyMicroUsd?: number;
  rateLimited: boolean;
  byUserOrIp: (c: Context) => string;
  clock?: () => number;
  log?: (message: string) => void;
}

type AvatarRow = typeof avatars.$inferSelect;

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

function parsePicks(json: string | null): AvatarPicks | null {
  if (!json) return null;
  try {
    const value = JSON.parse(json) as unknown;
    return isAvatarPicks(value) ? value : null;
  } catch {
    return null;
  }
}

export function createAvatarRoutes({
  db,
  dir,
  kitDir = DEFAULT_KIT_DIR,
  generator,
  budget,
  dailyMicroUsd,
  rateLimited,
  byUserOrIp,
  clock = Date.now,
  log = (m) => console.warn(m),
}: AvatarDeps) {
  const user = new Hono<AvatarEnv>();
  const files = new Hono();
  /** 사람마다 돌고 있는 셀카 작업 (서버 메모리에만 — 다시 켜지면 사라지고 STALE_JOB_MS 뒤 안 된 것으로 보인다) */
  const jobs = new Map<string, Promise<void>>();
  const previews = new Map<string, Buffer>();

  // 로그인은 app.ts가 /me/*에 건다
  if (rateLimited) {
    user.post('/selfie', rateLimit('avatar-selfie', SELFIE_RATE, byUserOrIp, TOO_FAST));
    user.put('/picks', rateLimit('avatar-picks', PICKS_RATE, byUserOrIp, TOO_FAST));
  }

  const now = () => new Date(clock()).toISOString();

  function rowOf(userId: string): AvatarRow | undefined {
    return db.select().from(avatars).where(eq(avatars.userId, userId)).get();
  }

  function ensureRow(userId: string): AvatarRow {
    const row = rowOf(userId);
    if (row) return row;
    const at = now();
    db.insert(avatars).values({ userId, createdAt: at, updatedAt: at }).onConflictDoNothing().run();
    return rowOf(userId)!;
  }

  function patch(userId: string, values: Partial<AvatarRow>) {
    db.update(avatars).set({ ...values, updatedAt: now() }).where(eq(avatars.userId, userId)).run();
  }

  /** 지금 셀카로 만들 수 있는지 (사람과 상관없는 것만) */
  function selfieOpen(): boolean {
    if (!generator || !generator.available()) return false;
    if (budget && budget.spentToday() >= budget.limits.dailyMicroUsd) return false;
    if (dailyMicroUsd !== undefined && usageOf(db, kstDay(clock()), SERVICE, 'avatar_micro_usd') >= dailyMicroUsd) return false;
    return true;
  }

  function viewOf(userId: string): AvatarView {
    const row = rowOf(userId);
    const selfiesLeft = Math.max(0, AVATAR_SELFIE_LIMIT - (row?.selfieCount ?? 0));
    if (!row) return { current: null, job: null, selfiesLeft, selfieOpen: selfieOpen() };
    let job: AvatarView['job'] = null;
    if (row.jobState === 'making' && row.jobAt) {
      const stale = !jobs.has(userId) && clock() - Date.parse(row.jobAt) > STALE_JOB_MS;
      job = stale ? { state: 'failed', reason: 'failed', at: row.jobAt } : { state: 'making', startedAt: row.jobAt };
    } else if (row.jobState === 'failed' && row.jobAt) {
      job = { state: 'failed', reason: (row.jobReason as AvatarFailure) ?? 'failed', at: row.jobAt };
    }
    const source: AvatarSource | null = row.source === 'selfie' || row.source === 'picked' ? row.source : null;
    const current =
      row.imageKey && source
        ? {
            key: row.imageKey,
            source,
            themeId: isThemeId(row.themeId) ? row.themeId : 'normal',
            picks: parsePicks(row.picksJson),
            createdAt: row.imageCreatedAt ?? row.updatedAt,
          }
        : null;
    return { current, job, selfiesLeft, selfieOpen: selfieOpen() };
  }

  /** 셀카 한 번의 비용 — 그 사람 줄과 오늘 셀카 몫에 더한다 (전체 상한에는 그림 생성 쪽 onCost가 더한다) */
  function spent(userId: string, micro: number) {
    patch(userId, { costMicroUsd: (rowOf(userId)?.costMicroUsd ?? 0) + micro });
    addUsage(db, kstDay(clock()), SERVICE, 'avatar_micro_usd', micro);
  }

  function removeKey(key: string | null | undefined) {
    if (key && KEY_RE.test(key)) fs.rmSync(path.join(dir, key), { recursive: true, force: true });
  }

  /** 모습 여섯 장(@2x) → @2x·@3x 열두 파일을 새 열쇠 폴더에 쓴다. 한 장마다 이벤트 루프를 놓아 다른 요청이 끼어든다 */
  async function writeSet(moods: Record<HeroMood, Raster>): Promise<string> {
    const key = crypto.randomBytes(16).toString('hex');
    const folder = path.join(dir, key);
    fs.mkdirSync(folder, { recursive: true });
    try {
      for (const mood of AVATAR_SHEET_ORDER) {
        const two = moods[mood];
        fs.writeFileSync(path.join(folder, `${mood}@2x.png`), encodePng(two));
        await tick();
        fs.writeFileSync(path.join(folder, `${mood}@3x.png`), encodePng(scaleNearest(two, two.width * 1.5, two.height * 1.5)));
        await tick();
      }
    } catch (error) {
      fs.rmSync(folder, { recursive: true, force: true });
      throw error;
    }
    return key;
  }

  async function runSelfie(userId: string, selfie: { bytes: Buffer; mime: 'image/jpeg' | 'image/png' }) {
    let reason: AvatarFailure = 'failed';
    try {
      const kit = loadAvatarKit(kitDir);
      const result = await generator!.generateSheet(selfie, kit.styleSheet);
      // 셀카는 여기서 더 쓰지 않는다 — 이 함수의 selfie가 사라지면 서버 어디에도 없다
      spent(userId, result.costMicro);
      await tick();
      const sheet = decodePng(result.png);
      await tick();
      const moods = cutSheet(sheet, kit);
      await tick();
      const key = await writeSet(moods);
      const old = rowOf(userId)?.imageKey;
      patch(userId, {
        imageKey: key,
        source: 'selfie',
        themeId: 'normal',
        picksJson: null,
        imageCreatedAt: now(),
        jobState: null,
        jobReason: null,
        jobAt: null,
        selfieCount: (rowOf(userId)?.selfieCount ?? 0) + 1,
      });
      removeKey(old);
      log(`[avatar] 셀카 캐릭터 완성 (${result.model}, ${Math.round(result.latencyMs / 100) / 10}초, $${(result.costMicro / 1e6).toFixed(4)})`);
      return;
    } catch (error) {
      if (error instanceof ImageCallError) {
        if (error.kind === 'timeout') spent(userId, IMAGE_TIMEOUT_COST_MICRO);
        if (error.kind === 'auth' || error.kind === 'quota' || error.kind === 'blocked') reason = 'closed';
        log(`[avatar] 셀카 캐릭터 실패: ${error.kind}${error.status ? ` ${error.status}` : ''}`);
      } else if (error instanceof SheetError) {
        log(`[avatar] 셀카 캐릭터 시트가 맞지 않음: ${error.message}`);
      } else {
        log(`[avatar] 셀카 캐릭터 실패: ${(error as Error).message}`);
      }
    }
    patch(userId, { jobState: 'failed', jobReason: reason, jobAt: now() });
  }

  // ── 라우트 ──

  user.get('/', (c) => c.json({ avatar: viewOf(currentUserId(c)) }));

  user.post('/selfie', async (c) => {
    const parsed = await parseBody(c, z.object({ data: z.string().min(16).max(AVATAR_SELFIE_BODY_BYTES) }));
    if (!parsed.ok) return parsed.response;
    const raw = Buffer.from(parsed.data.data, 'base64');
    if (raw.length > AVATAR_SELFIE_BYTES) return errorResponse(c, 413, 'photo_too_large', '사진이 너무 커요.');
    const clean = stripImageMetadata(raw);
    if (!clean) return errorResponse(c, 400, 'invalid_photo', 'JPEG나 PNG 사진만 받아요.');
    const userId = currentUserId(c);
    const row = ensureRow(userId);
    if (jobs.has(userId)) return errorResponse(c, 409, 'avatar_busy', '지금 만드는 중이에요.', { avatar: viewOf(userId) });
    if (row.selfieCount >= AVATAR_SELFIE_LIMIT) {
      return errorResponse(c, 403, 'selfie_limit', '셀카 다시 찍기는 다 썼어요. 색을 골라 주세요.', { avatar: viewOf(userId) });
    }
    if (!selfieOpen()) {
      patch(userId, { jobState: 'failed', jobReason: 'closed', jobAt: now() });
      return errorResponse(c, 503, 'selfie_closed', '지금은 셀카로 못 그려요. 색을 골라 주세요.', { avatar: viewOf(userId) });
    }
    patch(userId, { jobState: 'making', jobReason: null, jobAt: now() });
    const job = runSelfie(userId, { bytes: clean.bytes, mime: clean.mime }).finally(() => jobs.delete(userId));
    jobs.set(userId, job);
    return c.json({ avatar: viewOf(userId) }, 202);
  });

  user.put('/picks', async (c) => {
    const parsed = await parseBody(
      c,
      z.object({
        hair: z.enum(AVATAR_HAIR.map((h) => h.id) as [AvatarPicks['hair'], ...AvatarPicks['hair'][]]),
        outfit: z.enum(AVATAR_OUTFIT.map((o) => o.id) as [AvatarPicks['outfit'], ...AvatarPicks['outfit'][]]),
      }),
    );
    if (!parsed.ok) return parsed.response;
    const userId = currentUserId(c);
    const row = ensureRow(userId);
    if (jobs.has(userId)) return errorResponse(c, 409, 'avatar_busy', '지금 만드는 중이에요.', { avatar: viewOf(userId) });
    const picks: AvatarPicks = parsed.data;
    const old = row.imageKey;
    // 윤슬 그대로 고르면 그림을 따로 두지 않는다 — 앱이 품은 윤슬 그림을 쓴다
    const key = isDefaultPicks(picks) ? null : await writeSet(recolorAll(loadAvatarKit(kitDir), picks));
    patch(userId, {
      imageKey: key,
      source: key ? 'picked' : null,
      themeId: 'normal',
      picksJson: JSON.stringify(picks),
      imageCreatedAt: key ? now() : null,
      jobState: null,
      jobReason: null,
      jobAt: null,
    });
    removeKey(old);
    return c.json({ avatar: viewOf(userId) });
  });

  user.delete('/', (c) => {
    const userId = currentUserId(c);
    const row = rowOf(userId);
    if (jobs.has(userId)) return errorResponse(c, 409, 'avatar_busy', '지금 만드는 중이에요.', { avatar: viewOf(userId) });
    if (row) {
      patch(userId, { imageKey: null, source: null, picksJson: null, imageCreatedAt: null, jobState: null, jobReason: null, jobAt: null });
      removeKey(row.imageKey);
    }
    return c.json({ avatar: viewOf(userId) });
  });

  files.get('/preview/:combo/:file', (c) => {
    const [hair, outfit] = c.req.param('combo').split('-');
    const file = FILE_RE.exec(c.req.param('file'));
    const picks = { hair, outfit };
    if (!file || !isAvatarPicks(picks)) return errorResponse(c, 404, 'not_found', '그림을 찾을 수 없어요.');
    const cacheKey = `${hair}-${outfit}/${file[0]}`;
    let png = previews.get(cacheKey);
    if (!png) {
      const two = recolorMood(loadAvatarKit(kitDir), file[1] as HeroMood, picks);
      png = encodePng(file[2] === '3' ? scaleNearest(two, two.width * 1.5, two.height * 1.5) : two);
      if (previews.size > 60) previews.delete(previews.keys().next().value!);
      previews.set(cacheKey, png);
    }
    return c.body(new Uint8Array(png), 200, {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    });
  });

  files.get('/:key/:file', (c) => {
    const key = c.req.param('key');
    const name = c.req.param('file');
    if (!KEY_RE.test(key) || !FILE_RE.test(name)) return errorResponse(c, 404, 'not_found', '그림을 찾을 수 없어요.');
    const file = path.join(dir, key, name);
    if (!fs.existsSync(file)) return errorResponse(c, 404, 'not_found', '그림을 찾을 수 없어요.');
    return c.body(new Uint8Array(fs.readFileSync(file)), 200, {
      'Content-Type': 'image/png',
      // 열쇠는 새로 만들 때마다 바뀌므로 같은 주소의 그림은 바뀌지 않는다
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
  });

  return {
    user,
    files,
    /** 계정을 지우기 전에 그 사람 그림 열쇠를 받아 두었다가, 지운 뒤 파일을 지운다 */
    keyOf: (userId: string) => rowOf(userId)?.imageKey ?? null,
    removeKey,
    /** 시험용: 그 사람의 셀카 작업이 끝날 때까지 */
    settled: (userId: string) => jobs.get(userId) ?? Promise.resolve(),
  };
}
