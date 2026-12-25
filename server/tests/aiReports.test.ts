import { eq } from 'drizzle-orm';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { serve } from '@hono/node-server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AVATAR_SHEET_ORDER } from '../../packages/shared/src/index.js';
import { deleteAccountById } from '../src/accounts/deleteRequest.js';
import { AI_REPORTS_PER_DAY } from '../src/ai/reports.js';
import { createApp, type AppDeps } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { adventures, aiReports, avatars, feedPosts, profiles } from '../src/db/schema.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import type { AdventureGenerationInput, AdventureGenerationProvider } from '../src/llm/provider.js';
import { Operations } from '../src/ops/operations.js';
import { createSite, loadWebBuild } from '../src/web.js';

/** 이상한 AI 결과 알리기 (server/src/ai/reports.ts) — 어느 것인지만 적고, 사용자가 지우면 운영자도 못 보고, 원문은 어디에도 나가지 않는다 */

/** 응답에서 이 시험이 읽는 칸 */
interface Reply {
  token: string;
  user: { id: string };
  profile: unknown;
  adventure: { id: string; entryId: string };
  adventures: { id: string }[];
  avatar: { current: { key: string } | null };
  report: { id: string; images: string[] };
  reports: { id: string }[];
}

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADMIN = 'admin-token-for-tests-0123456789';
const NOW = Date.parse('2026-12-25T03:00:00Z');
const HOUR = 60 * 60_000;
const RAW = '카나리아원문 비 맞으며 퇴근하고 헬스장에서 운동했다';
const ODD = {
  title: '이상한 제목',
  subtitle: '이상한 한 줄이에요.',
  narrative: ['이상한 첫 문장.', '이상한 둘째 문장.'],
  shareCardText: '이상한 공유 문장',
};

const dirs: string[] = [];
const tempDir = (name: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `haru-${name}-`));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

/** 보상은 키워드 엔진 값이고 글만 이상한 외부 AI 흉내. 아무 데도 보내지 않는다 */
class OddAi implements AdventureGenerationProvider {
  readonly name = 'openai' as const;
  readonly storyOnly = true;
  readonly recipients = [];
  hold: Promise<void> = Promise.resolve();
  private engine = new MockAdventureProvider();
  async generate(input: AdventureGenerationInput) {
    await this.hold;
    return { ...(await this.engine.generate(input)), ...ODD };
  }
}

async function setup(over: Partial<AppDeps> = {}) {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const avatarDir = tempDir('reports-avatars');
  const clock = { ms: NOW };
  const provider = new OddAi();
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider,
    quiet: true,
    rateLimits: false,
    adminToken: ADMIN,
    avatarDir,
    clock: () => clock.ms,
    ...over,
  });
  const send = async (token: string | null, method: string, url: string, body?: unknown): Promise<{ status: number; json: Reply; text: string }> => {
    const res = await app.request(url, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    const text = await res.text();
    return { status: res.status, json: JSON.parse(text) as Reply, text };
  };
  const admin = (method: string, url: string) => send(ADMIN, method, `/admin/ai-reports${url}`);

  const drawSet = (key: string) => {
    fs.mkdirSync(path.join(avatarDir, key));
    for (const mood of AVATAR_SHEET_ORDER) for (const x of [2, 3]) fs.writeFileSync(path.join(avatarDir, key, `${mood}@${x}x.png`), `${key} ${mood} ${x}`);
  };
  const signUp = async () => {
    const made = await send(null, 'POST', '/auth/anonymous');
    const { token, user } = made.json;
    const call = (method: string, url: string, body?: unknown) => send(token, method, url, body);
    return {
      id: user.id,
      call,
      record: async (rawText = RAW, early = false) => {
        const res = await call('POST', '/adventures/generate', { rawText, date: '2026-12-25', early });
        expect(res.status).toBe(201);
        return res.json.adventure;
      },
      reportStory: (adventureId: string, reason = 'offensive') => call('POST', '/me/ai-reports', { kind: 'story', adventureId, reason }),
      reportAvatar: (key: string, reason = 'offensive') => call('POST', '/me/ai-reports', { kind: 'avatar', key, reason }),
      /** 셀카로 그린(또는 색을 고른) 캐릭터가 서 있는 것으로 */
      stand: (imageKey: string, coatKey: string | null = null, source = 'selfie') => {
        drawSet(imageKey);
        if (coatKey) drawSet(coatKey);
        const at = new Date(clock.ms).toISOString();
        const values = { imageKey, coatKey, source, selfieCount: 1, imageCreatedAt: at, updatedAt: at };
        db.insert(avatars).values({ userId: user.id, createdAt: at, ...values }).onConflictDoUpdate({ target: avatars.userId, set: values }).run();
      },
    };
  };
  const adventure = (id: string) => db.select().from(adventures).where(eq(adventures.id, id)).get()!;
  const saved = () => db.select().from(aiReports).all();
  return { app, db, avatarDir, clock, provider, send, admin, signUp, adventure, saved };
}

const KEY = { a: 'a'.repeat(32), b: 'b'.repeat(32), c: 'c'.repeat(32) };

describe('이야기 알리기', () => {
  it('운영자는 AI가 쓴 글만 보고, 닫으면 어느 이야기였는지도 비운다. 이야기는 그대로다', async () => {
    const t = await setup();
    const a = await t.signUp();
    const made = await a.record();
    const sent = await a.reportStory(made.id, 'diagnosis');
    expect(sent).toMatchObject({ status: 201, json: { report: { status: 'open' } } });
    const id = sent.json.report.id;
    // 같은 이야기를 또 알리면 그것을 돌려준다
    expect(await a.reportStory(made.id, 'other')).toMatchObject({ status: 200, json: { report: { id, status: 'open' } } });

    t.clock.ms += HOUR;
    const second = (await a.reportStory((await a.record()).id, 'wrong')).json.report.id;
    const list = await t.admin('GET', '');
    expect(list.json.reports).toEqual([
      { id, kind: 'story', reason: 'diagnosis', status: 'open', createdAt: new Date(NOW).toISOString(), handledAt: null, title: ODD.title, gone: false },
      expect.objectContaining({ id: second, reason: 'wrong' }),
    ]);
    const shown = await t.admin('GET', `/${id}`);
    expect(shown.json.report).toMatchObject({ id, generatedBy: 'openai', themeId: 'normal', content: ODD, images: [] });

    const closed = await t.admin('POST', `/${id}/close`);
    expect(closed.json.report).toMatchObject({ status: 'closed', content: null, title: null, gone: false, handledAt: new Date(t.clock.ms).toISOString() });
    // 닫은 알림을 뒤늦게 내려도 이야기는 그대로다
    expect(await t.admin('POST', `/${id}/remove`)).toEqual(closed);
    expect(t.adventure(made.id)).toMatchObject({ title: ODD.title, generatedBy: 'openai' });
    expect(t.saved().find((r) => r.id === id)).toMatchObject({ adventureId: null, reason: 'diagnosis' });
    expect((await t.admin('GET', '')).json.reports.map((r) => r.id)).toEqual([second]);
    expect((await t.admin('GET', '?status=closed')).json.reports.map((r) => r.id)).toEqual([id]);
    // 닫은 뒤 다시 알리면 새 알림이다
    expect(await a.reportStory(made.id)).toMatchObject({ status: 201 });

    // 알림에는 글을 베끼지 않는다. 기록 원문과 누가 알렸는지는 응답 어디에도 없다
    for (const text of ['카나리아', '이상한']) expect(JSON.stringify(t.saved())).not.toContain(text);
    for (const seen of [sent, list, shown, closed]) {
      expect(seen.text).not.toContain('카나리아');
      expect(seen.text).not.toContain(a.id);
    }
  });

  it('내리면 글만 서버 안 문장으로 바꾸고 광장 카드를 내린다. 보상은 그대로고, 다시 처리해도 바뀌지 않는다', async () => {
    const t = await setup();
    const a = await t.signUp();
    const made = await a.record();
    expect((await a.call('POST', `/adventures/${made.id}/share`)).status).toBe(200);
    const cards = () => t.db.select().from(feedPosts).where(eq(feedPosts.adventureId, made.id)).all();
    expect(cards()).toHaveLength(1);
    const before = t.adventure(made.id);
    const profile = (await a.call('GET', '/me')).json.profile;
    const id = (await a.reportStory(made.id)).json.report.id;

    const removed = await t.admin('POST', `/${id}/remove`);
    expect(removed.json.report).toMatchObject({ status: 'removed', content: null, title: null });
    // 번호는 남긴다 — 백업을 되살려 옛 글이 돌아오면 다시 내려야 한다 (scripts/deploy/restore.sh)
    expect(t.saved()).toMatchObject([{ status: 'removed', adventureId: made.id, imageKey: null }]);
    const after = t.adventure(made.id);
    expect(after).toMatchObject({ generatedBy: 'mock', isSaved: true, isShared: false });
    expect(JSON.stringify([after.title, after.subtitle, after.narrativeJson, after.shareCardText])).not.toContain('이상한');
    const { title, subtitle, narrativeJson, shareCardText, generatedBy, isShared, updatedAt, ...kept } = before;
    expect(after).toMatchObject(kept);
    expect((await a.call('GET', '/me')).json.profile).toEqual(profile);
    expect(cards()).toEqual([]);
    // 키워드 엔진이 처음부터 쓴 것과 같은 글이다
    const plain = await setup({ provider: new MockAdventureProvider() });
    const b = await plain.signUp();
    expect(plain.adventure((await b.record()).id)).toMatchObject({
      title: after.title,
      subtitle: after.subtitle,
      narrativeJson: after.narrativeJson,
      shareCardText: after.shareCardText,
    });

    t.clock.ms += HOUR;
    for (const action of ['remove', 'close']) expect(await t.admin('POST', `/${id}/${action}`)).toEqual(removed);
  });

  it('남의 기록·없는 기록은 404, 예시 기록·모르는 이유·아직 오는 이야기는 받지 않는다', async () => {
    const t = await setup();
    const a = await t.signUp();
    const b = await t.signUp();
    const theirs = await b.record();
    for (const id of [theirs.id, 'no-such-adventure']) {
      expect(await a.reportStory(id)).toMatchObject({ status: 404, json: { error: { code: 'not_found' } } });
    }
    const [sample] = (await a.call('GET', '/adventures')).json.adventures;
    expect(await a.reportStory(sample!.id)).toMatchObject({ status: 400, json: { error: { code: 'not_reportable' } } });
    expect((await b.reportStory(theirs.id, 'ugly')).status).toBe(400);
    expect((await t.send(null, 'POST', '/me/ai-reports', { kind: 'story', adventureId: theirs.id, reason: 'other' })).status).toBe(401);

    let arrive = () => {};
    t.provider.hold = new Promise((resolve) => (arrive = resolve));
    const early = await a.record(RAW, true);
    expect(await a.reportStory(early.id)).toMatchObject({ status: 409, json: { error: { code: 'story_pending' } } });
    expect(t.saved()).toEqual([]);
    arrive();
    await a.call('GET', `/adventures/${early.id}/wait?pending=story`);
    expect((await a.reportStory(early.id)).status).toBe(201);
    expect((await t.admin('GET', `/${t.saved()[0]!.id}`)).json.report).toMatchObject({ content: ODD });
  });

  it('서버 안 문장으로 쓴 이야기도 받는다', async () => {
    const t = await setup({ provider: new MockAdventureProvider() });
    const a = await t.signUp();
    expect((await a.reportStory((await a.record()).id)).status).toBe(201);
    expect(t.saved()).toMatchObject([{ generatedBy: 'mock' }]);
  });

  it('기록을 지우면 운영자에게도 글이 보이지 않고, 지운 것이라고 알린다. 내리기는 알림만 처리한다', async () => {
    const t = await setup();
    const a = await t.signUp();
    const made = await a.record();
    const id = (await a.reportStory(made.id)).json.report.id;
    expect((await a.call('DELETE', `/entries/${made.entryId}`)).status).toBe(200);
    const shown = await t.admin('GET', `/${id}`);
    expect(shown.json.report).toMatchObject({ status: 'open', title: null, content: null, images: [], gone: true });
    expect(shown.text).not.toContain('이상한');
    expect((await t.admin('GET', '')).json.reports).toMatchObject([{ id, gone: true }]);
    expect((await t.admin('POST', `/${id}/remove`)).json.report).toMatchObject({ status: 'removed', gone: false });
    expect(t.saved()).toMatchObject([{ adventureId: null }]);
  });

  it('다른 테마로 쓴 기록을 내리면 그 테마의 문장으로 바꾼다', async () => {
    const t = await setup();
    const a = await t.signUp();
    const made = await a.record();
    t.db.update(adventures).set({ themeId: 'murim' }).where(eq(adventures.id, made.id)).run();
    await t.admin('POST', `/${(await a.reportStory(made.id)).json.report.id}/remove`);
    const plain = await setup({ provider: new MockAdventureProvider() });
    const b = await plain.signUp();
    plain.db.update(profiles).set({ themeId: 'murim' }).where(eq(profiles.userId, b.id)).run();
    const { title, subtitle, narrativeJson, shareCardText } = plain.adventure((await b.record()).id);
    expect(t.adventure(made.id)).toMatchObject({ themeId: 'murim', title, subtitle, narrativeJson, shareCardText });
  });

  it('이야기를 덮어쓰면 DB 파일에 남은 글자까지 비우게 알린다. 보기만 하거나 닫거나 다시 처리하면 알리지 않는다', async () => {
    const onDeleted = vi.fn();
    const t = await setup({ onDeleted });
    const a = await t.signUp();
    for (const [action, times] of [
      ['close', 0],
      ['remove', 1],
    ] as const) {
      const { id } = (await a.reportStory((await a.record()).id)).json.report;
      await t.admin('GET', `/${id}`);
      expect(onDeleted).not.toHaveBeenCalled();
      await t.admin('POST', `/${id}/${action}`);
      await t.admin('POST', `/${id}/${action}`);
      expect(onDeleted, action).toHaveBeenCalledTimes(times);
    }
  });

  it('하루 스무 건까지 받고, 한국 시간 자정에 다시 받는다', async () => {
    const t = await setup();
    t.clock.ms = Date.parse('2026-12-24T15:00:00Z'); // 한국 시간 25일 0시
    const a = await t.signUp();
    const made = await a.record();
    for (let i = 0; i < AI_REPORTS_PER_DAY; i++) {
      const { status, json } = await a.reportStory(made.id);
      expect(status).toBe(201);
      await t.admin('POST', `/${json.report.id}/close`);
    }
    t.clock.ms += 24 * HOUR - 1;
    expect(await a.reportStory(made.id)).toMatchObject({ status: 429, json: { error: { code: 'report_daily_limit' } } });
    const b = await t.signUp();
    expect((await b.reportStory((await b.record()).id)).status, '남의 몫은 따로 센다').toBe(201);
    t.clock.ms += 1;
    expect((await a.reportStory(made.id)).status).toBe(201);
  });
});

describe('캐릭터 알리기', () => {
  it('운영자가 지금 그림 여섯 장을 본다. 베끼지 않고, 닫아도 그림은 그대로다', async () => {
    const t = await setup();
    const a = await t.signUp();
    a.stand(KEY.a);
    const sent = await a.reportAvatar(KEY.a);
    expect(sent.status).toBe(201);
    expect((await a.reportAvatar(KEY.a, 'wrong')).json).toEqual(sent.json);
    expect(fs.readdirSync(t.avatarDir)).toEqual([KEY.a]);

    const id = sent.json.report.id;
    const { images, ...shown } = (await t.admin('GET', `/${id}`)).json.report;
    expect(shown).toMatchObject({ kind: 'avatar', content: null, title: null, gone: false });
    expect(images).toEqual(AVATAR_SHEET_ORDER.map((mood) => `/avatars/${KEY.a}/${mood}@2x.png`));
    for (const image of images) expect((await t.app.request(image)).status).toBe(200);

    expect((await t.admin('POST', `/${id}/close`)).json.report).toMatchObject({ status: 'closed', images: [], gone: false });
    expect(fs.readdirSync(t.avatarDir)).toEqual([KEY.a]);
    expect(t.saved()).toMatchObject([{ imageKey: null }]);
  });

  it('윤슬로 돌아가거나 새로 그렸으면 운영자에게도 보이지 않고, 지운 것이라고 알린다', async () => {
    for (const change of ['reset', 'redraw'] as const) {
      const t = await setup();
      const a = await t.signUp();
      a.stand(KEY.a);
      const id = (await a.reportAvatar(KEY.a)).json.report.id;
      if (change === 'reset') expect((await a.call('DELETE', '/me/avatar')).status).toBe(200);
      else a.stand(KEY.c);
      expect((await t.admin('GET', `/${id}`)).json.report, change).toMatchObject({ status: 'open', images: [], gone: true });
    }
  });

  it('내리면 윤슬로 돌아가고 그림 파일이 모두 사라진다. 코트 차림을 알려도 같다', async () => {
    const t = await setup();
    const a = await t.signUp();
    a.stand(KEY.a, KEY.b);
    const id = (await a.reportAvatar(KEY.b, 'sexual')).json.report.id;
    expect(fs.readdirSync(t.avatarDir)).toHaveLength(2);
    expect((await t.admin('POST', `/${id}/remove`)).json.report).toMatchObject({ status: 'removed', images: [] });
    expect((await a.call('GET', '/me/avatar')).json.avatar).toMatchObject({ current: null, job: null });
    expect(fs.readdirSync(t.avatarDir)).toEqual([]);
  });

  it('그사이 새로 그렸으면 새 그림은 두고 알림만 처리한다', async () => {
    const t = await setup();
    const a = await t.signUp();
    a.stand(KEY.a);
    const id = (await a.reportAvatar(KEY.a)).json.report.id;
    a.stand(KEY.c);
    await t.admin('POST', `/${id}/remove`);
    expect((await a.call('GET', '/me/avatar')).json.avatar.current?.key).toBe(KEY.c);
    expect(fs.readdirSync(t.avatarDir).sort()).toEqual([KEY.a, KEY.c]);
  });

  it('지금 그림이 아니면 404, 색을 고른 캐릭터와 그림에 맞지 않는 이유는 받지 않는다', async () => {
    const t = await setup();
    const a = await t.signUp();
    const b = await t.signUp();
    a.stand(KEY.a);
    b.stand(KEY.b, null, 'picked');
    expect((await b.reportAvatar(KEY.a)).status).toBe(404);
    expect((await a.reportAvatar(KEY.c)).status).toBe(404);
    expect((await a.reportAvatar(KEY.a, 'diagnosis')).status).toBe(400);
    expect(await b.reportAvatar(KEY.b)).toMatchObject({ status: 400, json: { error: { code: 'not_reportable' } } });
    expect(t.saved()).toEqual([]);
  });
});

describe('계정을 지우면 알림도 지운다', () => {
  it.each(['앱에서', '메일로 받아 운영자가'])('%s', async (how) => {
    const t = await setup();
    const a = await t.signUp();
    const b = await t.signUp();
    a.stand(KEY.a);
    b.stand(KEY.b);
    await a.reportStory((await a.record()).id);
    await a.reportAvatar(KEY.a);
    await b.reportAvatar(KEY.b);
    if (how === '앱에서') expect((await a.call('DELETE', '/me')).status).toBe(200);
    else expect(deleteAccountById(t.db, a.id, { photos: tempDir('reports-photos'), avatars: t.avatarDir }, null)).toBe(true);
    const [left, ...rest] = t.saved();
    expect([left!.userId, rest]).toEqual([b.id, []]);
    expect(fs.readdirSync(t.avatarDir)).toEqual([KEY.b]);
  });
});

describe('운영자', () => {
  it('명령(npm run ai:reports)으로 보고 처리한다', async () => {
    const t = await setup();
    const a = await t.signUp();
    a.stand(KEY.a);
    const [kept, gone, taken] = [await a.record(), await a.record(), await a.record()];
    const ids: string[] = [];
    for (const made of [kept, gone, taken]) {
      ids.push((await a.reportStory(made.id, 'diagnosis')).json.report.id);
      t.clock.ms += HOUR;
    }
    const drawing = (await a.reportAvatar(KEY.a, 'wrong')).json.report.id;
    expect((await a.call('DELETE', `/entries/${gone.entryId}`)).status).toBe(200);

    const server = serve({ fetch: t.app.fetch, port: 0, hostname: '127.0.0.1' });
    try {
      await once(server, 'listening');
      const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const run = async (...args: string[]) => {
        const env = { ...process.env, ADMIN_TOKEN: ADMIN, AI_REPORTS_API_URL: url };
        const { stdout } = await promisify(execFile)(process.execPath, ['--import', 'tsx', 'scripts/ai-reports.ts', ...args], { cwd: SERVER, env });
        return stdout;
      };
      const list = (await run('list')).trim().split('\n');
      expect(list).toEqual([
        `${ids[0]}  이야기  나를 아픈 사람처럼 말해요  2026-12-25 12:00  ${ODD.title}`,
        `${ids[1]}  이야기  나를 아픈 사람처럼 말해요  2026-12-25 13:00  (사용자가 지우거나 바꿔서 볼 수 없음)`,
        `${ids[2]}  이야기  나를 아픈 사람처럼 말해요  2026-12-25 14:00  ${ODD.title}`,
        `${drawing}  캐릭터  나와 너무 달라요  2026-12-25 15:00`,
      ]);
      const shown = await run('show', ids[0]!);
      for (const line of [ODD.title, ODD.subtitle, ...ODD.narrative, ODD.shareCardText]) expect(shown).toContain(line);
      expect(shown).not.toContain('카나리아');
      expect(await run('show', drawing)).toContain(`/avatars/${KEY.a}/lively@2x.png`);
      expect(await run('close', ids[0]!)).toContain('그대로 둠');
      expect(await run('remove', ids[2]!)).toContain('내림');
      expect((await run('list')).trim().split('\n').map((line) => line.split(' ')[0])).toEqual([ids[1], drawing]);
    } finally {
      server.close();
    }
    expect(t.adventure(kept.id).title).toBe(ODD.title);
    expect(t.adventure(taken.id).title).not.toBe(ODD.title);
  }, 60_000);

  it('토큰이 없거나 틀리면 401, 토큰이 없는 서버와 터널을 거친 요청은 404', async () => {
    const t = await setup();
    const a = await t.signUp();
    const id = (await a.reportStory((await a.record()).id)).json.report.id;
    const paths = [['GET', ''], ['GET', `/${id}`], ['POST', `/${id}/close`], ['POST', `/${id}/remove`]] as const;
    const closed = await setup({ adminToken: undefined });
    for (const [method, url] of paths) {
      for (const token of [null, `${ADMIN.slice(0, -1)}x`]) {
        expect((await t.send(token, method, `/admin/ai-reports${url}`)).status, `${method} ${url}`).toBe(401);
      }
      expect((await closed.admin(method, url)).status).toBe(404);
    }
    expect(t.saved()).toMatchObject([{ status: 'open' }]);
    expect((await t.admin('GET', '/no-such-report')).status).toBe(404);
    expect((await t.admin('POST', '/no-such-report/remove')).status).toBe(404);

    const web = tempDir('reports-web');
    fs.writeFileSync(path.join(web, 'index.html'), '<html></html>');
    const site = createSite(t.app, loadWebBuild(web));
    const headers = { Authorization: `Bearer ${ADMIN}` };
    expect((await site.request('/api/admin/ai-reports', { headers })).status).toBe(200);
    expect((await site.request('/api/admin/ai-reports', { headers: { ...headers, 'cf-connecting-ip': '1.2.3.4' } })).status).toBe(404);
  });

  it('하루 넘게 안 본 알림이 있으면 살필 것으로 뜨고, 공개 상태는 개수와 까닭을 말하지 않는다', async () => {
    const t = await setup();
    const a = await t.signUp();
    const status = async () => (await t.send(ADMIN, 'GET', '/admin/status')).json;
    expect(await status()).toMatchObject({ ok: true, aiReports: { open: 0, oldestAt: null } });
    const id = (await a.reportStory((await a.record()).id)).json.report.id;
    t.clock.ms += 24 * HOUR;
    await a.reportStory((await a.record()).id);
    expect(await status()).toMatchObject({ ok: true, issues: [], aiReports: { open: 2, oldestAt: new Date(NOW).toISOString() } });
    t.clock.ms += 1;
    expect(await status()).toMatchObject({ ok: false, issues: ['ai_reports'] });
    const seen = await t.send(null, 'GET', '/status');
    expect([seen.status, seen.json]).toEqual([503, { ok: false, checkedAt: new Date(t.clock.ms).toISOString() }]);
    await t.admin('POST', `/${id}/close`);
    expect(await status()).toMatchObject({ ok: true, aiReports: { open: 1 } });
  });

  it('DB가 답하지 않으면 알림 수를 비우고, 까닭은 DB 하나로 남는다', () => {
    const { db, sqlite } = createDb(':memory:');
    runMigrations(db);
    const ops = new Operations({ db, log: () => {} });
    sqlite.close();
    expect(ops.check()).toMatchObject({ issues: ['database'], aiReports: null });
  });

  it('로그에는 알린 글·이유·사용자 번호·기록 글이 없다', async () => {
    const out: string[] = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void out.push(args.join(' ')));
    }
    const t = await setup({ quiet: false });
    const a = await t.signUp();
    a.stand(KEY.a);
    const id = (await a.reportStory((await a.record()).id, 'personal')).json.report.id;
    await a.reportAvatar(KEY.a);
    await t.admin('GET', '');
    await t.admin('GET', `/${id}`);
    await t.admin('POST', `/${id}/remove`);
    const log = out.join('\n');
    expect(log).toContain('POST /me/ai-reports 201');
    expect(log).toContain('POST /admin/ai-reports/:id/remove 200');
    for (const secret of ['이상한', 'personal', '카나리아', a.id, id, KEY.a, ADMIN]) expect(log, secret).not.toContain(secret);
  });
});
