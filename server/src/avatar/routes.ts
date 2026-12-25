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
import { loadFirstReward } from '../game/firstReward.js';
import { addUsage, kstDay, SERVICE, usageOf } from '../usage.js';
import { errorKind } from '../ops/safeLog.js';
import { IMAGE_TIMEOUT_COST_MICRO, ImageCallError, type AvatarImageGenerator, type ImageResult } from './imageClient.js';
import { DEFAULT_KIT_DIR, loadAvatarKit, type AvatarKit } from './kit.js';
import { decodePng, encodePng, scaleNearest, type Raster } from './raster.js';
import { recolorAll, recolorMood } from './recolor.js';
import { cutSheet, layoutSheet, SheetError } from './sheet.js';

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
 * 첫 레벨업 선물 겨울 코트: 같은 캐릭터가 코트를 입은 여섯 모습을 따로 둔다(coat_key, ensureCoat). 셀카 캐릭터는
 * 지금 그림 여섯 장을 시트로 다시 모아 코트 차림 윤슬 시트와 함께 보내 한 번 더 그리고(셀카와 같은 하루 몫·전체 상한 안),
 * 고르기 캐릭터는 코트 차림 윤슬의 색을 바꾼다(과금 없음). 선물을 아직 열지 않았으면(첫 하루 끝에 곧 받는다) 미리 그리고,
 * 열었으면 입고 있을 때만 그린다. 안 되면 지금 모습 그대로 — 그날(한국 시간)은 다시 그리지 않는다.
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
  /** 지금 이 사람의 그림을 외부로 보내도 되는지 — 동의와 나이 (ai/consent.ts). 보내기 바로 앞마다 다시 묻는다 */
  allows: (userId: string) => boolean;
  /** 아직 동의하지 않았지만 물어보면 켤 수 있는지 */
  canAsk: (userId: string) => boolean;
  rateLimited: boolean;
  byUserOrIp: (c: Context) => string;
  clock?: () => number;
  log?: (message: string) => void;
  /** 그림 생성 호출 하나의 결과 — 실패 종류, 성공이면 null (운영 상태가 센다) */
  onImageCall?: (failure: string | null) => void;
  /** 응답 뒤에 이어서 그리는 일 — 서버가 꺼질 때 잠깐 기다린다 */
  track?: (work: Promise<unknown>) => void;
}

type AvatarRow = typeof avatars.$inferSelect;

const isNoConsent = (error: unknown) => error instanceof ImageCallError && error.kind === 'no_consent';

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
  allows,
  canAsk,
  rateLimited,
  byUserOrIp,
  clock = Date.now,
  log = (m) => console.warn(m),
  onImageCall = () => {},
  track = () => {},
}: AvatarDeps) {
  const user = new Hono<AvatarEnv>();
  const files = new Hono();
  /** 사람마다 돌고 있는 셀카 작업 (서버 메모리에만 — 다시 켜지면 사라지고 STALE_JOB_MS 뒤 안 된 것으로 보인다) */
  const jobs = new Map<string, Promise<void>>();
  /** 사람마다 돌고 있는 코트 그리기 (메모리에만 — 다시 켜지면 사라지고, 다음 GET이 다시 시작한다) */
  const coatJobs = new Map<string, Promise<void>>();
  const previews = new Map<string, Buffer>();
  let coatReference: Buffer | null = null;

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

  /** 지금 서버가 셀카를 그릴 수 있는지 (사람과 상관없는 것만) */
  function drawingOpen(): boolean {
    if (!generator || !generator.available()) return false;
    if (budget && budget.spentToday() >= budget.limits.dailyMicroUsd) return false;
    if (dailyMicroUsd !== undefined && usageOf(db, kstDay(clock()), SERVICE, 'avatar_micro_usd') >= dailyMicroUsd) return false;
    return true;
  }

  /** 이 사람이 지금 셀카로 만들 수 있는지 */
  const selfieOpen = (userId: string) => drawingOpen() && allows(userId);
  /** 동의만 받으면 셀카로 만들 수 있는지 — 앱이 찍기 전에 묻는다 */
  const selfieAsk = (userId: string) => drawingOpen() && !allows(userId) && canAsk(userId);

  function viewOf(userId: string): AvatarView {
    const row = rowOf(userId);
    const doors = { selfieOpen: selfieOpen(userId), selfieAsk: selfieAsk(userId) };
    const selfiesLeft = Math.max(0, AVATAR_SELFIE_LIMIT - (row?.selfieCount ?? 0));
    const coatMaking = coatJobs.has(userId);
    if (!row) return { current: null, job: null, selfiesLeft, ...doors, coatMaking };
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
            coatKey: row.coatKey,
          }
        : null;
    return { current, job, selfiesLeft, ...doors, coatMaking };
  }

  /** 셀카 한 번의 비용 — 그 사람 줄과 오늘 셀카 몫에 더한다 (전체 상한에는 그림 생성 쪽 onCost가 더한다) */
  function spent(userId: string, micro: number) {
    patch(userId, { costMicroUsd: (rowOf(userId)?.costMicroUsd ?? 0) + micro });
    addUsage(db, kstDay(clock()), SERVICE, 'avatar_micro_usd', micro);
  }

  /** 그림 한 번을 받아 비용을 더하고 여섯 모습으로 자른다. 돈을 내고도 자를 수 없는 그림이면 실패로 센다 */
  async function drawn(userId: string, kit: AvatarKit, call: Promise<ImageResult>) {
    try {
      const result = await call;
      spent(userId, result.costMicro);
      await tick();
      const sheet = decodePng(result.png);
      await tick();
      const moods = cutSheet(sheet, kit);
      await tick();
      onImageCall(null);
      return { result, moods };
    } catch (error) {
      // 보내지 않은 것은 그림 생성이 안 된 것이 아니다
      if (!isNoConsent(error)) onImageCall(error instanceof ImageCallError ? error.kind : 'invalid');
      throw error;
    }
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

  /** 그림 폴더의 모습 여섯 장 (@2x) */
  function readSet(key: string): Record<HeroMood, Raster> {
    const moods = {} as Record<HeroMood, Raster>;
    for (const mood of AVATAR_SHEET_ORDER) moods[mood] = decodePng(fs.readFileSync(path.join(dir, key, `${mood}@2x.png`)));
    return moods;
  }

  /** 코트 차림이 필요한지: 선물을 아직 열지 않았으면 곧 받으니 미리, 열었으면 입고 있을 때만 */
  function coatWanted(userId: string): boolean {
    const reward = loadFirstReward(db, userId);
    return !reward.openedAt || reward.coatWorn;
  }

  /**
   * 지금 캐릭터의 코트 차림이 없고 필요하면 그리기 시작한다 (여러 번 불러도 한 사람에 하나).
   * 셀카 캐릭터는 셀카가 닫혀 있으면(상한·크레딧) 다음 기회에, 그날 안 됐으면 다음 날에.
   */
  function ensureCoat(userId: string) {
    if (coatJobs.has(userId)) return;
    const row = rowOf(userId);
    if (!row?.imageKey || row.coatKey) return;
    if (row.source !== 'selfie' && row.source !== 'picked') return;
    if (row.coatFailedAt && kstDay(Date.parse(row.coatFailedAt)) === kstDay(clock())) return;
    if (!coatWanted(userId)) return;
    if (row.source === 'selfie' && !selfieOpen(userId)) return;
    const picks = parsePicks(row.picksJson);
    if (row.source === 'picked' && !picks) return;
    const forKey = row.imageKey;
    const job = runCoat(userId, forKey, row.source === 'picked' ? picks : null).then(
      (stale) => {
        coatJobs.delete(userId);
        // 그리는 동안 캐릭터가 바뀌었으면 새 캐릭터 것을 다시
        if (stale) ensureCoat(userId);
      },
      () => {
        coatJobs.delete(userId);
      },
    );
    coatJobs.set(userId, job);
    track(job);
  }

  /** 코트 차림 여섯 모습을 그려 둔다. 그동안 캐릭터가 바뀌었으면 버리고 true */
  async function runCoat(userId: string, forKey: string, picks: AvatarPicks | null): Promise<boolean> {
    let key: string;
    try {
      const kit = loadAvatarKit(kitDir);
      let moods: Record<HeroMood, Raster>;
      if (picks) {
        moods = recolorAll(kit, picks, true);
      } else {
        const avatarSheet = encodePng(layoutSheet(readSet(forKey)));
        await tick();
        coatReference ??= encodePng(layoutSheet(kit.coat));
        const drawing = await drawn(userId, kit, generator!.generateCoat(avatarSheet, coatReference, () => allows(userId) && rowOf(userId)?.imageKey === forKey));
        moods = drawing.moods;
        const { result } = drawing;
        log(`[avatar] 코트 차림 완성 (${result.model}, ${Math.round(result.latencyMs / 100) / 10}초, $${(result.costMicro / 1e6).toFixed(4)})`);
      }
      key = await writeSet(moods);
    } catch (error) {
      let closed = false;
      if (error instanceof ImageCallError) {
        if (error.kind === 'timeout') spent(userId, IMAGE_TIMEOUT_COST_MICRO);
        closed = error.kind === 'auth' || error.kind === 'quota' || error.kind === 'blocked' || isNoConsent(error);
        log(`[avatar] 코트 차림 실패: ${error.kind}${error.status ? ` ${error.status}` : ''}`);
      } else if (error instanceof SheetError) {
        log(`[avatar] 코트 차림 시트가 맞지 않음: ${error.message}`);
      } else {
        log(`[avatar] 코트 차림 실패: ${errorKind(error)}`);
      }
      // 닫혀서 못 그린 것(크레딧·키·거둔 동의)은 다시 열리면 그린다. 나머지는 그날은 지금 모습 그대로
      if (!closed && rowOf(userId)?.imageKey === forKey) patch(userId, { coatFailedAt: now() });
      return false;
    }
    const row = rowOf(userId);
    if (row?.imageKey !== forKey) {
      removeKey(key);
      return !!row;
    }
    patch(userId, { coatKey: key, coatFailedAt: null });
    removeKey(row.coatKey);
    return false;
  }

  async function runSelfie(userId: string, selfie: { bytes: Buffer; mime: 'image/jpeg' | 'image/png' }) {
    let reason: AvatarFailure = 'failed';
    try {
      const kit = loadAvatarKit(kitDir);
      const { result, moods } = await drawn(userId, kit, generator!.generateSheet(selfie, kit.styleSheet, () => allows(userId)));
      // 셀카는 여기서 더 쓰지 않는다 — 이 함수의 selfie가 사라지면 서버 어디에도 없다
      const key = await writeSet(moods);
      const old = rowOf(userId);
      if (!old) return removeKey(key); // 그리는 동안 계정을 지웠다
      patch(userId, {
        imageKey: key,
        source: 'selfie',
        themeId: 'normal',
        picksJson: null,
        imageCreatedAt: now(),
        coatKey: null,
        coatFailedAt: null,
        jobState: null,
        jobReason: null,
        jobAt: null,
        selfieCount: old.selfieCount + 1,
      });
      removeKey(old.imageKey);
      removeKey(old.coatKey);
      log(`[avatar] 셀카 캐릭터 완성 (${result.model}, ${Math.round(result.latencyMs / 100) / 10}초, $${(result.costMicro / 1e6).toFixed(4)})`);
      ensureCoat(userId);
      return;
    } catch (error) {
      if (error instanceof ImageCallError) {
        if (error.kind === 'timeout') spent(userId, IMAGE_TIMEOUT_COST_MICRO);
        if (error.kind === 'auth' || error.kind === 'quota' || error.kind === 'blocked' || isNoConsent(error)) reason = 'closed';
        log(`[avatar] 셀카 캐릭터 실패: ${error.kind}${error.status ? ` ${error.status}` : ''}`);
      } else if (error instanceof SheetError) {
        log(`[avatar] 셀카 캐릭터 시트가 맞지 않음: ${error.message}`);
      } else {
        log(`[avatar] 셀카 캐릭터 실패: ${errorKind(error)}`);
      }
    }
    patch(userId, { jobState: 'failed', jobReason: reason, jobAt: now() });
  }

  // ── 라우트 ──

  user.get('/', (c) => {
    const userId = currentUserId(c);
    ensureCoat(userId);
    return c.json({ avatar: viewOf(userId) });
  });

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
    if (!selfieOpen(userId)) {
      patch(userId, { jobState: 'failed', jobReason: 'closed', jobAt: now() });
      return errorResponse(c, 503, 'selfie_closed', '지금은 셀카로 못 그려요. 색을 골라 주세요.', { avatar: viewOf(userId) });
    }
    patch(userId, { jobState: 'making', jobReason: null, jobAt: now() });
    const job = runSelfie(userId, { bytes: clean.bytes, mime: clean.mime }).finally(() => jobs.delete(userId));
    jobs.set(userId, job);
    track(job);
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
    ensureRow(userId);
    if (jobs.has(userId)) return errorResponse(c, 409, 'avatar_busy', '지금 만드는 중이에요.', { avatar: viewOf(userId) });
    const picks: AvatarPicks = parsed.data;
    // 윤슬 그대로 고르면 그림을 따로 두지 않는다 — 앱이 품은 윤슬 그림을 쓴다
    const key = isDefaultPicks(picks) ? null : await writeSet(recolorAll(loadAvatarKit(kitDir), picks));
    const old = rowOf(userId); // 쓰는 동안 코트가 끝났거나, 다른 고르기가 먼저 적었거나, 계정을 지웠을 수 있다
    if (!old) removeKey(key);
    patch(userId, {
      imageKey: key,
      source: key ? 'picked' : null,
      themeId: 'normal',
      picksJson: JSON.stringify(picks),
      imageCreatedAt: key ? now() : null,
      coatKey: null,
      coatFailedAt: null,
      jobState: null,
      jobReason: null,
      jobAt: null,
    });
    removeKey(old?.imageKey);
    removeKey(old?.coatKey);
    ensureCoat(userId);
    return c.json({ avatar: viewOf(userId) });
  });

  user.delete('/', (c) => {
    const userId = currentUserId(c);
    const row = rowOf(userId);
    if (jobs.has(userId)) return errorResponse(c, 409, 'avatar_busy', '지금 만드는 중이에요.', { avatar: viewOf(userId) });
    if (row) {
      patch(userId, {
        imageKey: null,
        source: null,
        picksJson: null,
        imageCreatedAt: null,
        coatKey: null,
        coatFailedAt: null,
        jobState: null,
        jobReason: null,
        jobAt: null,
      });
      removeKey(row.imageKey);
      removeKey(row.coatKey);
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
      // 열쇠는 새로 만들 때마다 바뀌므로 같은 주소의 그림은 바뀌지 않는다. private — 지운 그림이 중간 캐시(Cloudflare)에 남지 않게
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
  });

  return {
    user,
    files,
    /** 계정을 지우기 전에 그 사람 그림 열쇠(지금 모습·코트 차림)를 받아 두었다가, 지운 뒤 파일을 지운다 */
    keysOf: (userId: string): string[] => {
      const row = rowOf(userId);
      return [row?.imageKey, row?.coatKey].filter((k): k is string => !!k);
    },
    removeKey,
    /** 이 그림이 아직 지금 모습이나 코트 차림이면 윤슬로 되돌린다 (DELETE /me/avatar와 같다). 새로 그리는 중인 셀카는 그대로 둔다 */
    takeDown: (userId: string, key: string) => {
      const row = rowOf(userId);
      if (!row || (row.imageKey !== key && row.coatKey !== key)) return;
      patch(userId, {
        imageKey: null,
        source: null,
        picksJson: null,
        imageCreatedAt: null,
        coatKey: null,
        coatFailedAt: null,
        ...(jobs.has(userId) ? {} : { jobState: null, jobReason: null, jobAt: null }),
      });
      removeKey(row.imageKey);
      removeKey(row.coatKey);
    },
    /** 첫 레벨업 선물을 열었거나 코트를 입었을 때 — 코트 차림이 없으면 그리기 시작한다 */
    coatFor: ensureCoat,
    /** 시험용: 그 사람의 셀카 작업과 그 뒤 코트 그리기가 끝날 때까지 */
    settled: async (userId: string) => {
      await (jobs.get(userId) ?? Promise.resolve());
      await (coatJobs.get(userId) ?? Promise.resolve());
    },
  };
}
