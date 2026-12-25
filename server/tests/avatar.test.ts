import { eq } from 'drizzle-orm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { describe, expect, it, vi } from 'vitest';

import { AVATAR_SELFIE_LIMIT, AVATAR_SHEET_ORDER, todayIso } from '../../packages/shared/src/index.js';
import { createApp } from '../src/app.js';
import {
  ImageCallError,
  OpenAiImageGenerator,
  imageCostMicro,
  type AvatarImageGenerator,
  type ImageResult,
} from '../src/avatar/imageClient.js';
import { loadAvatarKit } from '../src/avatar/kit.js';
import { decodePng } from '../src/avatar/raster.js';
import { recolorAll } from '../src/avatar/recolor.js';
import { cutSheet, layoutSheet, SheetError } from '../src/avatar/sheet.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { ASIDE_MS, STRAY_AVATAR_MS, sweepOwnerless } from '../src/db/ownerless.js';
import { avatars, dailyUsage, profiles } from '../src/db/schema.js';
import { ensureCatalog } from '../src/game/starter.js';
import { OpenAiBudget } from '../src/llm/budget.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { Operations } from '../src/ops/operations.js';
import { addUsage, kstDay, SERVICE, usageOf } from '../src/usage.js';
import { agreeToAi, REAL_RECIPIENTS, SEND_OK } from './aiConsentHelper.js';

/**
 * 내 캐릭터 (docs/GAME_SYSTEM.md 24절) — 셀카(가짜 그림 생성, 과금 없음)·고르기·그림 내주기·지우기.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;

const HERE = path.dirname(fileURLToPath(import.meta.url));
const JPEG = fs.readFileSync(path.join(HERE, 'fixtures/plaza-48x32.jpg'));

/** 자홍 바탕 위 3×2 칸마다 외곽선 있는 몸 하나 (생성 시트 흉내). blank 칸은 비운다 */
function fakeSheet(blank: number | null = null): Buffer {
  const W = 1536;
  const H = 1024;
  const png = new PNG({ width: W, height: H });
  for (let i = 0; i < W * H; i++) png.data.set([255, 0, 255, 255], i * 4);
  const fill = (x0: number, y0: number, x1: number, y1: number, rgb: [number, number, number]) => {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) png.data.set([...rgb, 255], (y * W + x) * 4);
  };
  for (let cell = 0; cell < 6; cell++) {
    if (cell === blank) continue;
    const cx = (cell % 3) * 512 + 256;
    const bottom = Math.floor(cell / 3) * 512 + 480;
    fill(cx - 100, bottom - 400, cx + 100, bottom, [60, 30, 25]); // 외곽선
    fill(cx - 94, bottom - 394, cx + 94, bottom - 220, [120, 70, 50]); // 머리
    fill(cx - 94, bottom - 220, cx + 94, bottom - 6, [90, 150, 220]); // 겉옷
  }
  return PNG.sync.write(png);
}

class FakeGenerator implements AvatarImageGenerator {
  readonly recipients = REAL_RECIPIENTS.openai;
  calls: { bytes: Buffer; mime: string }[] = [];
  coatCalls: { avatarSheet: Buffer; coatSheet: Buffer }[] = [];
  open = true;
  next: () => Promise<ImageResult> = async () => ({ png: fakeSheet(), model: 'fake-image', costMicro: 64_000, latencyMs: 5 });
  nextCoat: () => Promise<ImageResult> = async () => ({ png: fakeSheet(), model: 'fake-image', costMicro: 67_000, latencyMs: 5 });
  available() {
    return this.open;
  }
  generateSheet(selfie: { bytes: Buffer; mime: 'image/jpeg' | 'image/png' }) {
    this.calls.push({ bytes: selfie.bytes, mime: selfie.mime });
    return this.next();
  }
  generateCoat(avatarSheet: Buffer, coatSheet: Buffer) {
    this.coatCalls.push({ avatarSheet, coatSheet });
    return this.nextCoat();
  }
}

/** 첫 레벨업 선물을 연 것으로 (코트를 입었는지) — 레벨업을 기다리지 않고 */
function setFirstReward(db: ReturnType<typeof createDb>['db'], userId: string, coatWorn: boolean) {
  db.update(profiles)
    .set({ firstRewardJson: JSON.stringify({ openedAt: new Date().toISOString(), coatWorn, boost: null }) })
    .where(eq(profiles.userId, userId))
    .run();
}

async function setup(options: { generator?: AvatarImageGenerator | null; avatarDailyMicroUsd?: number; budget?: boolean } = {}) {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'haru-avatars-'));
  const budget = options.budget ? new OpenAiBudget(db, { recordsPerUser: 30, dailyMicroUsd: 5_000_000 }) : undefined;
  const ops = new Operations({ db, log: () => {} });
  const app = createApp({
    db,
    ops,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
    avatarDir: dir,
    avatarGenerator: options.generator === undefined ? new FakeGenerator() : options.generator,
    avatarDailyMicroUsd: options.avatarDailyMicroUsd,
    openAiBudget: budget,
  });
  const signUp = async () => {
    const res = await app.request('/auth/anonymous', { method: 'POST' });
    const { token, user } = (await res.json()) as { token: string; user: { id: string } };
    agreeToAi(db, user.id, 'selfie');
    const call = async (method: string, url: string, body?: unknown): Promise<{ status: number; json: Json }> => {
      const r = await app.request(url, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      return { status: r.status, json: await r.json() };
    };
    /** 셀카·코트 그리기가 끝날 때까지 기다린다 */
    const idle = async () => {
      for (let i = 0; i < 200; i++) {
        const view = await call('GET', '/me/avatar');
        if (view.json.avatar.job?.state !== 'making' && !view.json.avatar.coatMaking) return view;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error('셀카 캐릭터가 끝나지 않음');
    };
    /** 셀카를 보내고 만드는 일(뒤이은 코트 차림까지)이 끝날 때까지 기다린다 */
    const selfie = async (bytes: Buffer = JPEG) => {
      const sent = await call('POST', '/me/avatar/selfie', { data: bytes.toString('base64') });
      if (sent.status !== 202) return sent;
      return idle();
    };
    return { id: user.id, token, call, selfie, idle };
  };
  const file = async (url: string) => {
    const res = await app.request(url);
    return {
      status: res.status,
      type: res.headers.get('Content-Type'),
      cache: res.headers.get('Cache-Control'),
      bytes: Buffer.from(await res.arrayBuffer()),
    };
  };
  return { db, dir, app, ops, signUp, file, budget };
}

// 1536×1024 시트를 진짜로 자르는 시험은 하나에 4~5초가 걸려, 다른 일이 겹친 컴퓨터에서는 기본 5초를 넘긴다
vi.setConfig({ testTimeout: 20_000 });

describe('그림 처리 — 생성 시트 자르기', () => {
  it('자홍 바탕을 지우고 모습 여섯을 윤슬 자리(몸 높이·발 줄)에 3px 격자로 세운다', () => {
    const kit = loadAvatarKit();
    const moods = cutSheet(decodePng(fakeSheet()), kit);
    expect(Object.keys(moods).sort()).toEqual([...AVATAR_SHEET_ORDER].sort());
    for (const mood of AVATAR_SHEET_ORDER) {
      const r = moods[mood];
      expect([r.width, r.height]).toEqual([640, 640]);
      let top = 640;
      let bottom = -1;
      let magenta = 0;
      let offGrid = 0;
      for (let y = 0; y < 640; y++) {
        for (let x = 0; x < 640; x++) {
          const o = (y * 640 + x) * 4;
          if (r.data[o + 3] === 0) continue;
          top = Math.min(top, y);
          bottom = Math.max(bottom, y);
          if (r.data[o] > 200 && r.data[o + 1] < 60 && r.data[o + 2] > 200) magenta++;
          // 3px 격자: 칸 안의 점이 모두 같다
          const ax = x - (x % 3);
          const ay = y - (y % 3);
          const a = (ay * 640 + ax) * 4;
          for (let k = 0; k < 4; k++) if (r.data[o + k] !== r.data[a + k]) offGrid++;
        }
      }
      expect(offGrid).toBe(0);
      const p = kit.placement[mood];
      expect(magenta).toBe(0);
      expect(Math.abs(bottom - p.bottom)).toBeLessThanOrEqual(3);
      // 몸 높이가 윤슬과 같다 (넓어서 폭에 맞춘 모습은 낮을 수 있다)
      expect(bottom - top).toBeLessThanOrEqual(p.bottom - p.top + 3);
      expect(bottom - top).toBeGreaterThan(150);
    }
  });

  it('칸이 비었으면 시트가 맞지 않는 것으로 본다', () => {
    expect(() => cutSheet(decodePng(fakeSheet(4)), loadAvatarKit())).toThrow(SheetError);
  });

  it('모습 여섯 장을 다시 시트로 모으면(코트 입히기에 보내는 것) 자홍 바탕 3×2이고, 그대로 다시 자를 수 있다', () => {
    const kit = loadAvatarKit();
    const sheet = layoutSheet(kit.coat);
    expect([sheet.width, sheet.height]).toEqual([1536, 1024]);
    expect(Array.from(sheet.data.subarray(0, 4))).toEqual([255, 0, 255, 255]);
    const back = cutSheet(sheet, kit);
    for (const mood of AVATAR_SHEET_ORDER) {
      let bottom = -1;
      for (let i = 0; i < 640 * 640; i++) if (back[mood].data[i * 4 + 3]) bottom = Math.max(bottom, Math.floor(i / 640));
      expect(Math.abs(bottom - kit.placement[mood].bottom)).toBeLessThanOrEqual(3);
    }
  });
});

describe('셀카 → 내 캐릭터', () => {
  it('셀카를 받으면 202로 만드는 중, 끝나면 모습 여섯 × @2x·@3x 그림이 생긴다. 셀카는 어디에도 남지 않는다', async () => {
    const generator = new FakeGenerator();
    const t = await setup({ generator });
    const a = await t.signUp();

    const first = await a.call('GET', '/me/avatar');
    expect(first.json.avatar).toEqual({
      current: null,
      job: null,
      selfiesLeft: AVATAR_SELFIE_LIMIT,
      selfieOpen: true,
      selfieAsk: false,
      coatMaking: false,
    });

    const sent = await a.call('POST', '/me/avatar/selfie', { data: JPEG.toString('base64') });
    expect(sent.status).toBe(202);
    expect(sent.json.avatar.job.state).toBe('making');
    // 만드는 중에는 하나 더 보내지 못한다
    expect((await a.call('POST', '/me/avatar/selfie', { data: JPEG.toString('base64') })).status).toBe(409);

    let avatar = sent.json.avatar;
    for (let i = 0; i < 200 && avatar.job?.state === 'making'; i++) {
      await new Promise((r) => setTimeout(r, 25));
      avatar = (await a.call('GET', '/me/avatar')).json.avatar;
    }
    expect(avatar.job).toBeNull();
    avatar = (await a.idle()).json.avatar;
    expect(avatar.current).toMatchObject({ source: 'selfie', themeId: 'normal', picks: null });
    expect(avatar.current.key).toMatch(/^[0-9a-f]{32}$/);
    expect(avatar.selfiesLeft).toBe(AVATAR_SELFIE_LIMIT - 1);

    // 그림 열두 장 (로그인 없이), 크기는 윤슬과 같다
    for (const mood of AVATAR_SHEET_ORDER) {
      const two = await t.file(`/avatars/${avatar.current.key}/${mood}@2x.png`);
      const three = await t.file(`/avatars/${avatar.current.key}/${mood}@3x.png`);
      expect([two.status, two.type, three.status]).toEqual([200, 'image/png', 200]);
      expect([decodePng(two.bytes).width, decodePng(three.bytes).width]).toEqual([640, 960]);
    }
    // 폴더에는 그림 열두 장씩만(지금 모습·코트 차림) — 셀카(받은 JPEG)는 쓰지 않았다
    expect(fs.readdirSync(t.dir).sort()).toEqual([avatar.current.key, avatar.current.coatKey].sort());
    for (const key of [avatar.current.key, avatar.current.coatKey]) {
      const written = fs.readdirSync(path.join(t.dir, key));
      expect(written).toHaveLength(12);
      expect(written.every((f) => /^(lively|rest|stiff|full|tired|recover)@[23]x\.png$/.test(f))).toBe(true);
    }
    // 그림 생성에는 메타데이터를 지운 셀카 한 장만 갔다 (코트 차림은 셀카 없이 지금 그림으로)
    expect(generator.calls).toHaveLength(1);
    expect(generator.calls[0].mime).toBe('image/jpeg');
    expect(generator.calls[0].bytes.includes(Buffer.from('Exif'))).toBe(false);
    expect(generator.coatCalls).toHaveLength(1);
    // 비용은 그 사람 줄과 오늘 셀카 몫에 남는다 (셀카 + 코트 차림)
    expect(t.db.select().from(avatars).get()!.costMicroUsd).toBe(64_000 + 67_000);
    expect(usageOf(t.db, kstDay(Date.now()), SERVICE, 'avatar_micro_usd')).toBe(64_000 + 67_000);
  });

  it('다시 만들면 새 열쇠로 바뀌고 옛 그림은 지운다. 만들어진 것만 세어 세 번이면 닫힌다', async () => {
    const t = await setup();
    const a = await t.signUp();
    const keys: string[] = [];
    const coats: string[] = [];
    for (let i = 0; i < AVATAR_SELFIE_LIMIT; i++) {
      const done = await a.selfie();
      keys.push(done.json.avatar.current.key);
      coats.push(done.json.avatar.current.coatKey);
      expect(done.json.avatar.selfiesLeft).toBe(AVATAR_SELFIE_LIMIT - 1 - i);
    }
    expect(new Set(keys).size).toBe(AVATAR_SELFIE_LIMIT);
    expect(fs.readdirSync(t.dir).sort()).toEqual([keys.at(-1), coats.at(-1)].sort());
    expect((await t.file(`/avatars/${keys[0]}/lively@2x.png`)).status).toBe(404);
    expect((await t.file(`/avatars/${coats[0]}/lively@2x.png`)).status).toBe(404);
    const over = await a.call('POST', '/me/avatar/selfie', { data: JPEG.toString('base64') });
    expect(over.status).toBe(403);
    expect(over.json.error.code).toBe('selfie_limit');
    // 고르기는 그 뒤에도 된다
    expect((await a.call('PUT', '/me/avatar/picks', { hair: 'black', outfit: 'red' })).status).toBe(200);
  });

  it('만들다 안 되면 지금 모습 그대로 failed이고 횟수는 줄지 않는다. 크레딧이 끝나면 닫혀서 고르기로 간다', async () => {
    const generator = new FakeGenerator();
    const t = await setup({ generator });
    const a = await t.signUp();

    generator.next = async () => {
      throw new ImageCallError('timeout', '시간 초과');
    };
    const timedOut = await a.selfie();
    expect(timedOut.json.avatar.job).toMatchObject({ state: 'failed', reason: 'failed' });
    expect(timedOut.json.avatar.current).toBeNull();
    expect(timedOut.json.avatar.selfiesLeft).toBe(AVATAR_SELFIE_LIMIT);

    // 시트가 이상하면(칸이 빔) 역시 failed
    generator.next = async () => ({ png: fakeSheet(2), model: 'fake-image', costMicro: 64_000, latencyMs: 5 });
    const broken = await a.selfie();
    expect(broken.json.avatar.job).toMatchObject({ state: 'failed', reason: 'failed' });
    expect(broken.json.avatar.selfiesLeft).toBe(AVATAR_SELFIE_LIMIT);

    generator.next = async () => {
      generator.open = false;
      throw new ImageCallError('quota', '크레딧 없음', 429);
    };
    const quota = await a.selfie();
    expect(quota.json.avatar.job).toMatchObject({ state: 'failed', reason: 'closed' });
    expect(quota.json.avatar.selfieOpen).toBe(false);
    const closed = await a.call('POST', '/me/avatar/selfie', { data: JPEG.toString('base64') });
    expect(closed.status).toBe(503);
    expect(closed.json.error.code).toBe('selfie_closed');
    expect(generator.calls).toHaveLength(3);
  });

  it('그림 생성이 없는 서버(키 없음)는 셀카가 닫혀 있다', async () => {
    const t = await setup({ generator: null });
    const a = await t.signUp();
    expect((await a.call('GET', '/me/avatar')).json.avatar.selfieOpen).toBe(false);
    expect((await a.call('POST', '/me/avatar/selfie', { data: JPEG.toString('base64') })).status).toBe(503);
  });

  it('오늘 셀카 몫(또는 OpenAI 전체 상한)에 닿으면 그날은 닫힌다 — 코트 차림도 같은 몫에서', async () => {
    const t = await setup({ avatarDailyMicroUsd: 100_000, budget: true });
    const a = await t.signUp();
    const b = await t.signUp();
    const made = (await a.selfie()).json.avatar; // 셀카 64,000 + 코트 67,000 — 상한을 넘었다
    expect(made.current.source).toBe('selfie');
    expect(made.current.coatKey).toMatch(/^[0-9a-f]{32}$/);
    expect(usageOf(t.db, kstDay(Date.now()), SERVICE, 'avatar_micro_usd')).toBe(131_000);
    expect((await a.call('GET', '/me/avatar')).json.avatar.selfieOpen).toBe(false);
    expect((await b.call('POST', '/me/avatar/selfie', { data: JPEG.toString('base64') })).status).toBe(503);

    const c = await setup({ budget: true });
    const d = await c.signUp();
    c.budget!.spend(5_000_000);
    expect((await d.call('GET', '/me/avatar')).json.avatar.selfieOpen).toBe(false);
  });

  it('JPEG·PNG가 아니면 400, 너무 크면 413', async () => {
    const t = await setup();
    const a = await t.signUp();
    expect((await a.call('POST', '/me/avatar/selfie', { data: Buffer.from('hello world, not a photo').toString('base64') })).status).toBe(400);
    const big = Buffer.alloc(2 * 1024 * 1024 + 10, 1);
    const res = await t.app.request('/me/avatar/selfie', {
      method: 'POST',
      body: JSON.stringify({ data: big.toString('base64') }),
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${a.token}` },
    });
    expect(res.status).toBe(413);
  });
});

describe('고르기 — 머리·옷 색', () => {
  it('윤슬의 머리·겉옷 칸만 색이 바뀐다. 윤슬 그대로를 고르면 따로 그림을 두지 않는다', async () => {
    const t = await setup();
    const a = await t.signUp();
    const picked = await a.call('PUT', '/me/avatar/picks', { hair: 'blonde', outfit: 'purple' });
    expect(picked.status).toBe(200);
    expect(picked.json.avatar.current).toMatchObject({ source: 'picked', picks: { hair: 'blonde', outfit: 'purple' } });
    expect(picked.json.avatar.selfiesLeft).toBe(AVATAR_SELFIE_LIMIT); // 고르기는 셀카 횟수를 쓰지 않는다

    const kit = loadAvatarKit();
    const img = decodePng((await t.file(`/avatars/${picked.json.avatar.current.key}/lively@2x.png`)).bytes);
    const stock = kit.hero.lively;
    let hairChanged = 0;
    let hair = 0;
    let otherChanged = 0;
    for (let i = 0; i < kit.mask.lively.length; i++) {
      const same = img.data[i * 4] === stock.data[i * 4] && img.data[i * 4 + 1] === stock.data[i * 4 + 1] && img.data[i * 4 + 2] === stock.data[i * 4 + 2];
      if (kit.mask.lively[i] === 1) {
        hair++;
        if (!same) hairChanged++;
      } else if (kit.mask.lively[i] === 0 && !same) otherChanged++;
      expect(img.data[i * 4 + 3]).toBe(stock.data[i * 4 + 3]); // 모양(투명도)은 그대로
    }
    expect(hair).toBeGreaterThan(1000);
    expect(hairChanged / hair).toBeGreaterThan(0.9);
    expect(otherChanged).toBe(0);

    // 코트 차림은 코트 입은 윤슬의 머리 칸만 바뀐다 (과금 없음)
    const done = (await a.idle()).json.avatar;
    expect(done.current.coatKey).toMatch(/^[0-9a-f]{32}$/);
    const coat = decodePng((await t.file(`/avatars/${done.current.coatKey}/lively@2x.png`)).bytes);
    const want = recolorAll(kit, { hair: 'blonde', outfit: 'purple' }, true).lively;
    expect(Buffer.from(coat.data).equals(Buffer.from(want.data))).toBe(true);
    let coatHairChanged = 0;
    let coatOtherChanged = 0;
    for (let i = 0; i < kit.coatMask.lively.length; i++) {
      const same = coat.data[i * 4] === kit.coat.lively.data[i * 4] && coat.data[i * 4 + 2] === kit.coat.lively.data[i * 4 + 2];
      if (kit.coatMask.lively[i] === 1 && !same) coatHairChanged++;
      if (kit.coatMask.lively[i] === 0 && !same) coatOtherChanged++;
    }
    expect(coatHairChanged).toBeGreaterThan(1000);
    expect(coatOtherChanged).toBe(0);

    const plain = await a.call('PUT', '/me/avatar/picks', { hair: 'chestnut', outfit: 'blue' });
    expect(plain.json.avatar.current).toBeNull();
    await a.idle();
    expect(fs.readdirSync(t.dir)).toEqual([]);
    expect((await a.call('PUT', '/me/avatar/picks', { hair: 'green', outfit: 'blue' })).status).toBe(400);
  });

  it('미리보기는 로그인 없이 같은 그림을 준다', async () => {
    const t = await setup();
    const ok = await t.file('/avatars/preview/black-red/lively@2x.png');
    expect([ok.status, ok.type]).toEqual([200, 'image/png']);
    expect(decodePng(ok.bytes).width).toBe(640);
    expect((await t.file('/avatars/preview/black-red/tired@3x.png')).status).toBe(200);
    expect((await t.file('/avatars/preview/green-red/lively@2x.png')).status).toBe(404);
    expect((await t.file('/avatars/preview/black-red/dance@2x.png')).status).toBe(404);
    expect((await t.file('/avatars/../etc/lively@2x.png')).status).toBe(404);
  });
});

describe('겨울 코트 (첫 레벨업 선물)', () => {
  it('셀카 캐릭터는 지금 그림 여섯 장과 코트 차림 윤슬을 같은 칸으로 보내 코트 입은 모습을 한 번 더 그린다', async () => {
    const generator = new FakeGenerator();
    const t = await setup({ generator });
    const a = await t.signUp();
    const done = (await a.selfie()).json.avatar;
    expect(done.coatMaking).toBe(false);
    expect(done.current.coatKey).toMatch(/^[0-9a-f]{32}$/);
    expect(done.current.coatKey).not.toBe(done.current.key);
    for (const mood of AVATAR_SHEET_ORDER) {
      expect((await t.file(`/avatars/${done.current.coatKey}/${mood}@2x.png`)).status).toBe(200);
      expect((await t.file(`/avatars/${done.current.coatKey}/${mood}@3x.png`)).status).toBe(200);
    }
    // 보낸 것: 지금 내 캐릭터 시트 + 코트 차림 윤슬 시트 (셀카는 보내지 않는다)
    expect(generator.coatCalls).toHaveLength(1);
    const kit = loadAvatarKit();
    const sent = generator.coatCalls[0];
    const mine = {} as Record<(typeof AVATAR_SHEET_ORDER)[number], ReturnType<typeof decodePng>>;
    for (const mood of AVATAR_SHEET_ORDER) mine[mood] = decodePng((await t.file(`/avatars/${done.current.key}/${mood}@2x.png`)).bytes);
    expect(Buffer.from(decodePng(sent.avatarSheet).data).equals(Buffer.from(layoutSheet(mine).data))).toBe(true);
    expect(Buffer.from(decodePng(sent.coatSheet).data).equals(Buffer.from(layoutSheet(kit.coat).data))).toBe(true);
  });

  it('선물을 열고 코트를 벗었으면 그리지 않고, 입으면 그때 그린다', async () => {
    const generator = new FakeGenerator();
    const t = await setup({ generator });
    const a = await t.signUp();
    setFirstReward(t.db, a.id, false);
    const made = (await a.selfie()).json.avatar;
    expect(made.current.coatKey).toBeNull();
    expect(generator.coatCalls).toHaveLength(0);

    const worn = await a.call('PUT', '/me/first-reward/coat', { worn: true });
    expect(worn.status).toBe(200);
    const after = (await a.idle()).json.avatar;
    expect(after.current.coatKey).toMatch(/^[0-9a-f]{32}$/);
    expect(generator.coatCalls).toHaveLength(1);
    // 다시 벗고 입어도 한 번만 그린다
    await a.call('PUT', '/me/first-reward/coat', { worn: false });
    await a.call('PUT', '/me/first-reward/coat', { worn: true });
    expect((await a.idle()).json.avatar.current.coatKey).toBe(after.current.coatKey);
    expect(generator.coatCalls).toHaveLength(1);
  });

  it('코트 그리기가 안 되면 지금 모습 그대로이고 그날은 다시 그리지 않는다. 닫혀서 못 그렸으면 열리면 그린다', async () => {
    const generator = new FakeGenerator();
    const t = await setup({ generator });
    const a = await t.signUp();
    generator.nextCoat = async () => {
      throw new ImageCallError('timeout', '시간 초과');
    };
    const failed = (await a.selfie()).json.avatar;
    expect(failed.current.source).toBe('selfie');
    expect(failed.current.coatKey).toBeNull();
    expect(failed.job).toBeNull(); // 셀카 캐릭터는 그대로 됐다
    expect((await a.idle()).json.avatar.current.coatKey).toBeNull();
    expect(generator.coatCalls).toHaveLength(1);
    expect(t.db.select().from(avatars).get()!.costMicroUsd).toBeGreaterThan(64_000); // 응답 없는 호출도 어림값으로 센다

    const b = await t.signUp();
    generator.nextCoat = async () => {
      generator.open = false;
      throw new ImageCallError('quota', '크레딧 없음', 429);
    };
    generator.next = async () => ({ png: fakeSheet(), model: 'fake-image', costMicro: 64_000, latencyMs: 5 });
    expect((await b.selfie()).json.avatar.current.coatKey).toBeNull();
    expect(generator.coatCalls).toHaveLength(2);
    generator.open = true;
    generator.nextCoat = async () => ({ png: fakeSheet(), model: 'fake-image', costMicro: 67_000, latencyMs: 5 });
    expect((await b.idle()).json.avatar.current.coatKey).toMatch(/^[0-9a-f]{32}$/);
    expect(generator.coatCalls).toHaveLength(3);
  });

  it('코트를 그리는 동안 다시 찍으면 옛 코트는 버리고 새 캐릭터의 코트를 그린다', async () => {
    const generator = new FakeGenerator();
    const t = await setup({ generator });
    const a = await t.signUp();
    let release: () => void = () => {};
    generator.nextCoat = () =>
      new Promise<ImageResult>((resolve) => {
        release = () => resolve({ png: fakeSheet(), model: 'fake-image', costMicro: 67_000, latencyMs: 5 });
      });
    // 첫 셀카 — 코트는 붙잡혀 있다
    expect((await a.call('POST', '/me/avatar/selfie', { data: JPEG.toString('base64') })).status).toBe(202);
    for (let i = 0; i < 200 && generator.coatCalls.length === 0; i++) await new Promise((r) => setTimeout(r, 25));
    expect((await a.call('GET', '/me/avatar')).json.avatar.coatMaking).toBe(true);
    // 다시 찍기 (코트를 기다리지 않는다)
    expect((await a.call('POST', '/me/avatar/selfie', { data: JPEG.toString('base64') })).status).toBe(202);
    let view = (await a.call('GET', '/me/avatar')).json.avatar;
    for (let i = 0; i < 200 && view.job?.state === 'making'; i++) {
      await new Promise((r) => setTimeout(r, 25));
      view = (await a.call('GET', '/me/avatar')).json.avatar;
    }
    const second = view.current.key;
    generator.nextCoat = async () => ({ png: fakeSheet(), model: 'fake-image', costMicro: 67_000, latencyMs: 5 });
    release();
    const done = (await a.idle()).json.avatar;
    expect(done.current.key).toBe(second);
    expect(done.current.coatKey).toMatch(/^[0-9a-f]{32}$/);
    expect(generator.coatCalls).toHaveLength(2);
    expect(fs.readdirSync(t.dir).sort()).toEqual([second, done.current.coatKey].sort());
  });
});

describe('지우기', () => {
  it('윤슬로 돌아가면 그림 파일을 지운다. 셀카 횟수는 돌려주지 않는다', async () => {
    const t = await setup();
    const a = await t.signUp();
    const made = await a.selfie();
    expect(made.json.avatar.current.coatKey).toMatch(/^[0-9a-f]{32}$/);
    const back = await a.call('DELETE', '/me/avatar');
    expect(back.json.avatar).toMatchObject({ current: null, selfiesLeft: AVATAR_SELFIE_LIMIT - 1 });
    expect(fs.readdirSync(t.dir)).toEqual([]);
    expect((await t.file(`/avatars/${made.json.avatar.current.key}/lively@2x.png`)).status).toBe(404);
  });

  it('계정을 지우면 내 캐릭터 줄과 그림도 지운다 — 남의 것은 남는다', async () => {
    const t = await setup();
    const a = await t.signUp();
    const b = await t.signUp();
    await a.selfie();
    await b.call('PUT', '/me/avatar/picks', { hair: 'pink', outfit: 'yellow' });
    const bView = (await b.idle()).json.avatar;
    expect(fs.readdirSync(t.dir)).toHaveLength(4);
    expect((await a.call('DELETE', '/me')).status).toBe(200);
    expect(t.db.select().from(avatars).all().map((r) => r.userId)).toEqual([b.id]);
    expect(fs.readdirSync(t.dir).sort()).toEqual([bView.current.key, bView.current.coatKey].sort());
    // 중간 캐시(Cloudflare)가 지운 그림을 들고 있지 않게
    expect((await t.file(`/avatars/${bView.current.key}/lively@2x.png`)).cache).toMatch(/^private,/);
  });

  it('셀카를 그리는 동안 계정을 지우면 다 그린 그림을 버린다', async () => {
    const generator = new FakeGenerator();
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    const draw = generator.next;
    generator.next = () => gate.then(draw);
    const t = await setup({ generator });
    const a = await t.signUp();
    expect((await a.call('POST', '/me/avatar/selfie', { data: JPEG.toString('base64') })).status).toBe(202);
    expect((await a.call('DELETE', '/me')).status).toBe(200);
    const written = vi.spyOn(fs, 'writeFileSync');
    release();
    await t.ops.drain(20_000);
    expect(written).toHaveBeenCalledTimes(12); // 정말 다 그린 뒤였다
    written.mockRestore();
    expect(fs.readdirSync(t.dir)).toEqual([]);
  });

  it('색 고르기가 겹쳐도 주인 없는 그림이 생기지 않는다 — 고르는 중에 계정을 지워도', async () => {
    const t = await setup();
    const a = await t.signUp();
    await Promise.all([
      a.call('PUT', '/me/avatar/picks', { hair: 'pink', outfit: 'yellow' }),
      a.call('PUT', '/me/avatar/picks', { hair: 'pink', outfit: 'yellow' }),
    ]);
    const { current } = (await a.idle()).json.avatar;
    expect(fs.readdirSync(t.dir).sort()).toEqual([current.key, current.coatKey].sort());
    const picking = a.call('PUT', '/me/avatar/picks', { hair: 'pink', outfit: 'yellow' });
    await vi.waitFor(() => expect(fs.readdirSync(t.dir)).toHaveLength(3), { interval: 1 });
    expect((await a.call('DELETE', '/me')).status).toBe(200);
    await picking;
    await t.ops.drain(20_000);
    expect(fs.readdirSync(t.dir)).toEqual([]);
  });

  it('그림 파일을 못 지워도 계정은 지워진 것이고, 남은 그림은 한 시간 뒤 청소가 옆에 두었다가 하루 뒤 지운다', async () => {
    const t = await setup();
    const a = await t.signUp();
    const b = await t.signUp();
    await a.call('PUT', '/me/avatar/picks', { hair: 'pink', outfit: 'yellow' });
    await a.idle();
    await b.call('PUT', '/me/avatar/picks', { hair: 'pink', outfit: 'yellow' });
    const bView = (await b.idle()).json.avatar;
    const stuck = vi.spyOn(fs, 'rmSync').mockImplementation(() => {
      throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
    });
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await a.call('DELETE', '/me')).status).toBe(200);
    stuck.mockRestore();
    quiet.mockRestore();
    fs.mkdirSync(path.join(t.dir, 'keep-me')); // 그림 열쇠 이름이 아닌 폴더는 건드리지 않는다
    expect(fs.readdirSync(t.dir)).toHaveLength(5);
    const before = fs.readdirSync(t.dir).sort();
    sweepOwnerless(t.db, t.dir);
    expect(fs.readdirSync(t.dir).sort()).toEqual(before); // 막 쓴 폴더는 줄이 곧 생길 수 있다
    const kept = [bView.current.key, bView.current.coatKey, 'keep-me'];
    const asideAt = Date.now() + STRAY_AVATAR_MS + 1000;
    sweepOwnerless(t.db, t.dir, asideAt);
    const names = before.map((name) => (kept.includes(name) ? name : `${name}.gone`));
    expect(fs.readdirSync(t.dir).sort()).toEqual(names.sort());
    for (const name of names.filter((n) => n.endsWith('.gone'))) {
      expect((await t.file(`/avatars/${name}/lively@2x.png`)).status).toBe(404);
    }
    expect(sweepOwnerless(t.db, t.dir, asideAt + ASIDE_MS - 1000).avatarDirs).toBe(0);
    expect(sweepOwnerless(t.db, t.dir, asideAt + ASIDE_MS).avatarDirs).toBe(2);
    expect(fs.readdirSync(t.dir).sort()).toEqual(kept.sort());
  });

  it('옛 DB로 한 번 켰다가 원래 DB로 돌아와도 살아 있는 사람의 그림은 그대로다', async () => {
    const t = await setup();
    const a = await t.signUp();
    await a.call('PUT', '/me/avatar/picks', { hair: 'pink', outfit: 'yellow' });
    const { current } = (await a.idle()).json.avatar;
    const files = () => fs.readdirSync(t.dir, { recursive: true }).sort();
    const before = files();
    const old = createDb(':memory:').db;
    runMigrations(old);
    sweepOwnerless(old, t.dir, Date.now() + STRAY_AVATAR_MS + 1000);
    expect(fs.existsSync(path.join(t.dir, current.key))).toBe(false);
    sweepOwnerless(t.db, t.dir);
    expect(files()).toEqual(before);
  });

  it('사람마다의 하루 사용량은 30일치만, 없는 사람 것은 바로 지운다. 서비스 합계 줄은 둔다', async () => {
    const t = await setup();
    const a = await t.signUp();
    const now = Date.now();
    const day = (ago: number) => kstDay(now - ago * 86_400_000);
    for (const [ago, subject] of [[0, a.id], [29, a.id], [30, a.id], [30, SERVICE], [0, 'gone-user']] as const) {
      addUsage(t.db, day(ago), subject, 'plaza_photo_bytes', 1);
    }
    expect(sweepOwnerless(t.db, t.dir, now)).toEqual({ avatarDirs: 0, usageRows: 2, removedPosts: 0 });
    const left = t.db.select().from(dailyUsage).all().map((r) => `${r.subject} ${r.day}`);
    expect(left.sort()).toEqual([`${a.id} ${day(0)}`, `${a.id} ${day(29)}`, `${SERVICE} ${day(30)}`].sort());
  });
});

describe('OpenAI 이미지 클라이언트 (가짜 fetch)', () => {
  const sheet = fakeSheet();
  const ok = (usage: object) =>
    new Response(JSON.stringify({ data: [{ b64_json: sheet.toString('base64') }], usage }), { status: 200 });

  it('셀카와 화풍 시트를 보내고, 쓴 토큰으로 비용을 센다', async () => {
    const sent: FormData[] = [];
    const costs: number[] = [];
    const gen = new OpenAiImageGenerator({
      apiKey: 'test',
      model: 'gpt-image-2',
      quality: 'medium',
      onCost: (m) => costs.push(m),
      fetchImpl: (async (_url: string, init: RequestInit) => {
        sent.push(init.body as FormData);
        return ok({ input_tokens: 2957, input_tokens_details: { image_tokens: 2560, text_tokens: 397 }, output_tokens: 1372 });
      }) as typeof fetch,
    });
    const result = await gen.generateSheet({ bytes: JPEG, mime: 'image/jpeg' }, Buffer.from('style'), SEND_OK);
    expect(result.png.equals(sheet)).toBe(true);
    // 잰 값과 같다: 397×$5 + 2560×$8 + 1372×$30 (100만 토큰당) = $0.0636
    expect(result.costMicro).toBe(63_625);
    expect(costs).toEqual([63_625]);
    const form = sent[0];
    expect(form.get('model')).toBe('gpt-image-2');
    expect(form.get('size')).toBe('1536x1024');
    expect(form.getAll('image[]')).toHaveLength(2);
    expect(String(form.get('prompt'))).toContain('magenta');
  });

  it('코트 입히기는 내 캐릭터 시트와 코트 견본 시트 두 장을 보낸다', async () => {
    const sent: FormData[] = [];
    const gen = new OpenAiImageGenerator({
      apiKey: 'test',
      model: 'gpt-image-2',
      quality: 'medium',
      fetchImpl: (async (_url: string, init: RequestInit) => {
        sent.push(init.body as FormData);
        return ok({ input_tokens: 3328, input_tokens_details: { image_tokens: 3072, text_tokens: 256 }, output_tokens: 1372 });
      }) as typeof fetch,
    });
    const result = await gen.generateCoat(Buffer.from('avatar'), Buffer.from('coat'), SEND_OK);
    // 잰 값과 같다: 256×$5 + 3072×$8 + 1372×$30 (100만 토큰당) = $0.0670
    expect(result.costMicro).toBe(67_016);
    const images = sent[0].getAll('image[]') as File[];
    expect(images.map((f) => f.name)).toEqual(['avatar.png', 'coat.png']);
    expect(String(sent[0].get('prompt'))).toContain('duffle coat');
  });

  it('크레딧이 끝나면(429 insufficient_quota) 10분 동안 부르지 않는다', async () => {
    let calls = 0;
    let now = 1_000_000;
    const gen = new OpenAiImageGenerator({
      apiKey: 'test',
      model: 'gpt-image-2',
      quality: 'medium',
      now: () => now,
      log: () => {},
      fetchImpl: (async () => {
        calls++;
        return new Response(JSON.stringify({ error: { code: 'insufficient_quota' } }), { status: 429 });
      }) as unknown as typeof fetch,
    });
    await expect(gen.generateSheet({ bytes: JPEG, mime: 'image/jpeg' }, Buffer.from('s'), SEND_OK)).rejects.toMatchObject({ kind: 'quota' });
    expect(gen.available()).toBe(false);
    await expect(gen.generateSheet({ bytes: JPEG, mime: 'image/jpeg' }, Buffer.from('s'), SEND_OK)).rejects.toMatchObject({ kind: 'blocked' });
    expect(calls).toBe(1);
    now += 10 * 60 * 1000 + 1;
    expect(gen.available()).toBe(true);
  });

  it('그 사진은 안 그리겠다는 답만 거절이다 — 그림을 못 읽는다는 답은 견본 탓일 수 있어 고장으로 센다', async () => {
    const kindOf = (code: string) =>
      new OpenAiImageGenerator({
        apiKey: 'test',
        model: 'gpt-image-2',
        quality: 'medium',
        fetchImpl: (async () => new Response(JSON.stringify({ error: { code } }), { status: 400 })) as unknown as typeof fetch,
      })
        .generateSheet({ bytes: JPEG, mime: 'image/jpeg' }, Buffer.from('s'), SEND_OK)
        .catch((error: { kind: string }) => error.kind);
    expect(await kindOf('moderation_blocked')).toBe('refused');
    expect(await kindOf('invalid_image_file')).toBe('http');
  });

  it('비용: 사용량이 없으면(시간 초과) 넉넉한 어림값', () => {
    expect(imageCostMicro(undefined)).toBeGreaterThan(63_625);
    expect(todayIso()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
