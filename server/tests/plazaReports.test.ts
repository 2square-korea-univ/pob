import { eq, sql } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  PLAZA_REPORT_CHOICES,
  PLAZA_REPORT_HIDE_AT,
  PLAZA_REPORT_LABEL,
  PLAZA_REPORT_REASONS,
  HOBBIES,
  plazaProblems,
  SIDO,
  SIGUNGU,
} from '../../packages/shared/src/index.js';
import { plazaAds, plazaPersonReports, plazaPosts, plazaReports } from '../src/db/schema.js';
import { Operations, OPS_LIMITS } from '../src/ops/operations.js';
import { runPlazaAdmin } from '../src/plaza/adminCli.js';
import { JPEG, plazaApp, plazaDraft } from './helpers/plaza.js';

/** 글·사람·광고 신고가 첫 건부터 운영자 목록에 나오고 처리되는지 (plaza/routes.ts, plaza/moderation.ts, plaza/adminCli.ts) */

let t: Awaited<ReturnType<typeof plazaApp>>;
let author: Awaited<ReturnType<typeof t.person>>;
let reader: Awaited<ReturnType<typeof t.person>>;
beforeEach(async () => {
  t = await plazaApp();
  author = await t.person();
  reader = await t.person();
});

const queue = async () => (await t.admin('GET', '/queue')).json;
const log = async () => (await t.admin('GET', '/log')).json.actions;
const ok = (res: { status: number; json: unknown }) => expect(res.status, JSON.stringify(res.json)).toBe(200);

describe('글 신고', () => {
  it('한 건이면 글은 그대로 보이고 운영자 목록에 나온다', async () => {
    const post = await author.write();
    expect((await queue()).posts).toEqual([]);
    ok(await reader.send('POST', `/plaza/posts/${post.id}/report`, { reason: 'sexual' }));

    const { posts } = await queue();
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      id: post.id,
      moderation: 'visible',
      authorId: author.id,
      reports: [{ reason: 'sexual', resolvedAt: null, resolution: null }],
      waitingSince: expect.any(String),
    });
    expect((await (await t.person()).feed()).posts).toHaveLength(1);
  });

  it('문제없음: 글은 그대로, 신고는 처리한 때와 함께 닫힌다', async () => {
    const post = await author.write();
    await reader.send('POST', `/plaza/posts/${post.id}/report`, { reason: 'spam' });
    const before = new Date().toISOString();
    const cleared = await t.admin('POST', `/posts/${post.id}/clear`);
    ok(cleared);
    expect(cleared.json.post).toMatchObject({ moderation: 'visible', reports: [{ resolution: 'clear' }] });
    expect(cleared.json.post.reports[0].resolvedAt >= before).toBe(true);
    expect((await queue()).posts).toEqual([]);
    expect((await (await t.person()).feed()).posts).toHaveLength(1);
    expect(await log()).toMatchObject([{ target: 'post', targetId: post.id, action: 'clear', reports: 1, createdAt: expect.any(String) }]);
  });

  it('내림 → 되돌림: 남에게서 사라졌다 돌아오고, 쓴 사람에게는 내린 글로 보인다', async () => {
    const post = await author.write();
    await reader.send('POST', `/plaza/posts/${post.id}/report`, { reason: 'scam' });
    ok(await t.admin('POST', `/posts/${post.id}/hide`));
    const other = await t.person();
    expect((await other.feed()).posts).toEqual([]);
    expect((await author.send('GET', '/plaza/posts/mine')).json.posts[0]).toMatchObject({ state: 'reviewing', takenDown: true });
    expect((await queue()).posts, '처리한 글은 목록에서 빠진다').toEqual([]);

    ok(await t.admin('POST', `/posts/${post.id}/restore`));
    expect((await other.feed()).posts).toHaveLength(1);
    expect((await author.send('GET', '/plaza/posts/mine')).json.posts[0].takenDown).toBeUndefined();
    const { post: seen } = (await t.admin('GET', `/posts/${post.id}`)).json;
    expect(seen.reports, '처음 처리한 결과가 남는다').toMatchObject([{ reason: 'scam', resolution: 'hide' }]);
    expect((await log()).map((a: { action: string }) => a.action).sort()).toEqual(['hide', 'restore']);
  });

  it('신고가 쌓여 숨은 글: 신고한 사람이 계정을 지워도 목록에 남고, 문제없음으로는 닫히지 않는다', async () => {
    const post = await author.write();
    const people = [reader, await t.person(), await t.person()];
    for (const p of people) ok(await p.send('POST', `/plaza/posts/${post.id}/report`, { reason: 'hate' }));
    expect(people).toHaveLength(PLAZA_REPORT_HIDE_AT);
    expect((await queue()).posts[0]).toMatchObject({ moderation: 'hidden', hiddenReason: 'reports' });
    expect((await author.send('GET', '/plaza/posts/mine')).json.posts[0].takenDown, '아직 살펴보는 중').toBeUndefined();

    expect((await t.admin('POST', `/posts/${post.id}/clear`)).status).toBe(409);
    for (const p of people) expect((await p.send('DELETE', '/me')).status).toBe(200);
    expect((await queue()).posts).toMatchObject([{ id: post.id, reports: [] }]);
    ok(await t.admin('POST', `/posts/${post.id}/restore`));
    expect((await queue()).posts).toEqual([]);
  });

  it('되돌린 글을 같은 사람들이 다시 신고해도 숨지 않는다 — 목록에는 다시 나온다', async () => {
    const post = await author.write();
    const people = [reader, await t.person(), await t.person()];
    const reportAll = async () => {
      for (const p of people) ok(await p.send('POST', `/plaza/posts/${post.id}/report`, { reason: 'other' }));
    };
    await reportAll();
    ok(await t.admin('POST', `/posts/${post.id}/restore`));
    await reportAll();
    expect((await (await t.person()).feed()).posts).toHaveLength(1);
    expect((await queue()).posts[0].reports.filter((r: { resolvedAt: string | null }) => !r.resolvedAt)).toHaveLength(3);
    // 처음 신고하는 세 사람이면 다시 숨는다
    for (const p of [await t.person(), await t.person(), await t.person()]) {
      ok(await p.send('POST', `/plaza/posts/${post.id}/report`, { reason: 'scam' }));
    }
    expect((await (await t.person()).feed()).posts).toEqual([]);
  });

  it('글을 숨기는 마지막 신고를 한 사람도 이어서 쓴 사람을 신고하고 차단할 수 있다', async () => {
    const post = await author.write();
    for (const p of [await t.person(), await t.person()]) ok(await p.send('POST', `/plaza/posts/${post.id}/report`, { reason: 'scam' }));
    const bystander = await t.person();
    ok(await reader.send('POST', `/plaza/posts/${post.id}/report`, { reason: 'scam' }));
    expect((await queue()).posts[0].moderation).toBe('hidden');
    ok(await reader.send('POST', `/plaza/posts/${post.id}/report-author`, { reason: 'scam' }));
    ok(await reader.send('POST', `/plaza/posts/${post.id}/block`));
    ok(await reader.send('POST', `/plaza/posts/${post.id}/report`, { reason: 'scam' })); // 다시 눌러도 오류가 아니다
    expect((await reader.send('GET', '/plaza/blocks')).json.blocks).toHaveLength(1);
    expect((await queue()).people).toHaveLength(1);
    // 신고하지 않은 사람에게는 여전히 없는 글이다
    expect((await bystander.send('POST', `/plaza/posts/${post.id}/block`)).status).toBe(404);
  });

  it('운영자가 내린 글은 다시 신고해도 처리할 것으로 돌아오지 않는다', async () => {
    const post = await author.write();
    ok(await reader.send('POST', `/plaza/posts/${post.id}/report`, { reason: 'scam' }));
    ok(await t.admin('POST', `/posts/${post.id}/hide`));
    ok(await reader.send('POST', `/plaza/posts/${post.id}/report`, { reason: 'scam' }));
    expect((await queue()).posts).toEqual([]);
    ok(await reader.send('POST', `/plaza/posts/${post.id}/report-author`, { reason: 'scam' })); // 사람 신고는 따로 받는다
    expect((await queue()).people).toHaveLength(1);
  });

  it('신고한 뒤에 고친 글은 운영자에게 표시된다', async () => {
    const post = await author.write();
    await reader.send('POST', `/plaza/posts/${post.id}/report`, { reason: 'spam' });
    expect((await queue()).posts[0].editedAfterReport).toBe(false);
    await new Promise((r) => setTimeout(r, 5));
    ok(await author.send('PUT', `/plaza/posts/${post.id}`, plazaDraft({ title: '얌전한 제목' })));
    expect((await queue()).posts[0]).toMatchObject({ title: '얌전한 제목', editedAfterReport: true });
  });
});

describe('사람 신고', () => {
  it('차단과 따로다: 신고해도 막히지 않고 글도 그대로, 첫 건이 운영자 목록에 나온다', async () => {
    const post = await author.write();
    ok(await reader.send('POST', `/plaza/posts/${post.id}/report-author`, { reason: 'minor' }));
    ok(await reader.send('POST', `/plaza/posts/${post.id}/report-author`, { reason: 'minor' })); // 두 번 눌러도 한 건

    expect((await reader.send('GET', '/plaza/blocks')).json.blocks).toEqual([]);
    expect((await reader.feed()).posts).toHaveLength(1);
    const { posts, people } = await queue();
    expect(posts).toEqual([]);
    expect(people).toMatchObject([{ userId: author.id, suspendedUntil: null, reports: [{ reason: 'minor', postId: post.id, resolvedAt: null }] }]);
    expect(people[0].reports).toHaveLength(1);
  });

  it.each([
    ['상대가 먼저 차단했어도', () => [author, reader] as const],
    ['내가 먼저 차단했어도', () => [reader, author] as const],
  ])('%s 글과 쓴 사람을 신고할 수 있다', async (_who, sides) => {
    const post = await author.write();
    const [blocker, blocked] = sides();
    ok(await blocker.send('POST', `/plaza/posts/${(await blocked.write()).id}/block`));
    expect((await reader.send('GET', `/plaza/posts/${post.id}`)).status).toBe(404);
    ok(await reader.send('POST', `/plaza/posts/${post.id}/report`, { reason: 'abuse' }));
    ok(await reader.send('POST', `/plaza/posts/${post.id}/report-author`, { reason: 'abuse' }));
    expect(await queue()).toMatchObject({ posts: [{ id: post.id }], people: [{ userId: author.id }] });
  });

  it('한 사람이 글마다 신고하면 건수는 늘어도 신고한 사람은 한 명으로 센다', async () => {
    for (const post of [await author.write(), await author.write()]) {
      ok(await reader.send('POST', `/plaza/posts/${post.id}/report-author`, { reason: 'scam' }));
    }
    expect((await queue()).people).toMatchObject([{ reportedBy: 1, reports: [{ reason: 'scam' }, { reason: 'scam' }] }]);
    ok(await (await t.person()).send('POST', `/plaza/posts/${(await author.write()).id}/report-author`, { reason: 'spam' }));
    expect((await queue()).people[0].reportedBy).toBe(2);
    ok(await t.admin('POST', `/users/${author.id}/clear`));
    expect((await t.admin('GET', `/users/${author.id}`)).json.person.reportedBy, '처리한 신고는 세지 않는다').toBe(0);
  });

  it('누가 신고했는지는 상대에게도 운영자 목록에도 나오지 않고, 상대에게는 신고당한 사실도 없다', async () => {
    const post = await author.write();
    const screens = async () =>
      Promise.all(['/me', '/plaza/me', '/plaza/feed', '/plaza/posts/mine', `/plaza/posts/${post.id}`, '/plaza/blocks'].map(async (url) => (await author.send('GET', url)).json));
    const before = await screens();
    ok(await reader.send('POST', `/plaza/posts/${post.id}/report-author`, { reason: 'abuse' }));
    ok(await reader.send('POST', `/plaza/posts/${post.id}/report`, { reason: 'abuse' }));
    expect(await screens()).toEqual(before);

    const seen = JSON.stringify([await queue(), (await t.admin('GET', `/posts/${post.id}`)).json, (await t.admin('GET', `/users/${author.id}`)).json, await log()]);
    expect(seen).toContain('abuse');
    expect(seen).not.toContain(reader.id);
    expect(seen).not.toMatch(/reporter/i);
  });

  it('처리: 문제없음과 정지 — 처리한 때가 남고 목록에서 빠진다', async () => {
    const post = await author.write();
    await reader.send('POST', `/plaza/posts/${post.id}/report-author`, { reason: 'scam' });
    ok(await t.admin('POST', `/users/${author.id}/clear`));
    expect((await queue()).people).toEqual([]);
    expect(t.db.select().from(plazaPersonReports).all()).toMatchObject([{ resolution: 'clear', resolvedAt: expect.any(String) }]);
    expect((await author.send('GET', '/plaza/me')).json.me.suspended).toBe(false);

    ok(await reader.send('POST', `/plaza/posts/${post.id}/report-author`, { reason: 'scam' })); // 처리한 뒤에는 다시 할 수 있다
    expect((await queue()).people).toHaveLength(1);
    ok(await t.admin('POST', `/users/${author.id}/suspend`, { days: 3, reason: '사기' }));
    expect((await queue()).people).toEqual([]);
    expect((await author.send('GET', '/plaza/me')).json.me.suspended).toBe(true);
    ok(await t.admin('POST', `/users/${author.id}/unsuspend`));
    expect((await author.send('GET', '/plaza/me')).json.me.suspended).toBe(false);
    expect((await log()).map((a: { action: string }) => a.action).sort()).toEqual(['clear', 'suspend', 'unsuspend']);
  });

  it('나 자신, 안 보이는 글, 없는 사용자, 로그인 없이는 안 된다', async () => {
    const post = await author.write();
    expect((await author.send('POST', `/plaza/posts/${post.id}/report-author`, { reason: 'spam' })).json.error.code).toBe('own_post');
    expect((await t.call(null, 'POST', `/plaza/posts/${post.id}/report-author`, { reason: 'spam' })).status).toBe(401);
    expect((await reader.send('POST', `/plaza/posts/${post.id}/report-author`, { reason: 'banned' })).status).toBe(400);
    await t.admin('POST', `/posts/${post.id}/hide`);
    expect((await reader.send('POST', `/plaza/posts/${post.id}/report-author`, { reason: 'spam' })).status).toBe(404);
    for (const action of ['clear', 'suspend', 'unsuspend']) expect((await t.admin('POST', `/users/nobody/${action}`)).status).toBe(404);
  });
});

describe('광고', () => {
  const addAd = (id: string, url: string | null) =>
    t.db.insert(plazaAds).values({ id, advertiser: '모두상점', brandMark: '모두', title: '모두의 광고', meta: '', cta: '보기', url, createdAt: '2026-01-01' }).run();
  beforeEach(() => {
    t.db.delete(plazaAds).run();
  });

  it('첫 신고가 운영자 목록에 나오고, 신고한 사람에게는 그 광고가 더 나오지 않는다', async () => {
    addAd('ad-1', 'https://example.com/shop');
    expect((await reader.feed()).ad).toMatchObject({ id: 'ad-1', url: 'https://example.com/shop' });
    ok(await reader.send('POST', '/plaza/ads/ad-1/report', { reason: 'sexual' }));
    expect((await queue()).ads).toMatchObject([{ id: 'ad-1', advertiser: '모두상점', active: true, reports: [{ reason: 'sexual', resolvedAt: null }] }]);
    expect((await reader.feed()).ad).toBeNull();
    expect((await author.feed()).ad).toMatchObject({ id: 'ad-1' });

    ok(await t.admin('POST', '/ads/ad-1/clear'));
    expect((await queue()).ads).toEqual([]);
    expect((await author.feed()).ad).toMatchObject({ id: 'ad-1' });
    expect((await reader.feed()).ad, '문제없어도 신고한 사람에게는 다시 안 보인다').toBeNull();
  });

  it('내림 → 되돌림', async () => {
    addAd('ad-1', 'https://example.com/shop');
    await reader.send('POST', '/plaza/ads/ad-1/report', { reason: 'scam' });
    const hidden = await t.admin('POST', '/ads/ad-1/hide');
    expect(hidden.json.ad).toMatchObject({ active: false, reports: [{ resolution: 'hide', resolvedAt: expect.any(String) }] });
    expect((await author.feed()).ad).toBeNull();
    expect((await queue()).ads).toEqual([]);
    ok(await t.admin('POST', '/ads/ad-1/restore'));
    expect((await author.feed()).ad).toMatchObject({ id: 'ad-1' });
    expect((await log()).map((a: { target: string; action: string }) => `${a.target} ${a.action}`).sort()).toEqual(['ad hide', 'ad restore']);
  });

  it.each([null, '', '   ', 'example.com', 'javascript:alert(1)', '/plaza'])('연결할 웹 주소가 아니면(%j) 내보내지 않고, 다음 광고를 낸다', async (url) => {
    addAd('ad-broken', url);
    expect((await reader.feed()).ad).toBeNull();
    addAd('ad-ok', 'https://example.com/ok');
    expect((await reader.feed()).ad).toMatchObject({ id: 'ad-ok' });
  });

  it('신고된 광고를 DB에서 지워도 다른 신고는 그대로 볼 수 있다', async () => {
    addAd('ad-1', 'https://example.com/shop');
    ok(await reader.send('POST', '/plaza/ads/ad-1/report', { reason: 'scam' }));
    ok(await reader.send('POST', `/plaza/posts/${(await author.write()).id}/report`, { reason: 'spam' }));
    t.db.run(sql`pragma foreign_keys = off`); // 서버의 sqlite3 명령은 외래 키를 보지 않는다
    t.db.delete(plazaAds).run();
    const res = await t.admin('GET', '/queue');
    ok(res);
    expect(res.json).toMatchObject({ posts: [{ reports: [{ reason: 'spam' }] }], ads: [] });
  });

  it('없는 광고, 광고에 없는 이유, 로그인 없이는 안 된다', async () => {
    addAd('ad-1', 'https://example.com/shop');
    expect((await reader.send('POST', '/plaza/ads/nope/report', { reason: 'scam' })).status).toBe(404);
    expect((await reader.send('POST', '/plaza/ads/ad-1/report', { reason: 'spam' })).status).toBe(400);
    expect((await t.call(null, 'POST', '/plaza/ads/ad-1/report', { reason: 'scam' })).status).toBe(401);
    expect((await t.admin('POST', '/ads/nope/clear')).status).toBe(404);
    expect((await t.admin('POST', '/ads/ad-1/explode')).status).toBe(404);
  });
});

describe('신고 이유와 옛 앱', () => {
  it.each(['spam', 'scam', 'banned', 'abuse', 'minor', 'privacy', 'other'])('옛 앱이 보내는 글 신고(%s)를 그대로 받는다', async (reason) => {
    const post = await author.write();
    const res = await reader.send('POST', `/plaza/posts/${post.id}/report`, { reason });
    expect({ status: res.status, json: res.json }).toEqual({ status: 200, json: { ok: true } });
    expect(t.db.select().from(plazaReports).all()).toMatchObject([{ reason, resolvedAt: null }]);
  });

  it('성적인 것·폭력·혐오를 고를 수 있고, 모든 이유에 이름이 있다', () => {
    for (const choices of Object.values(PLAZA_REPORT_CHOICES)) {
      expect(choices).toEqual(expect.arrayContaining(['sexual', 'violence', 'hate', 'minor', 'other']));
      expect(new Set(choices).size).toBe(choices.length);
    }
    for (const reason of PLAZA_REPORT_REASONS) expect(PLAZA_REPORT_LABEL[reason]).toBeTruthy();
  });
});

describe('금지 낱말: 제목·본문·연락 칸', () => {
  it.each([
    ['contact', '조건만남 문의'],
    ['title', '몸캠 하실 분'],
    ['body', '깜둥이는 오지 마세요'],
  ])('%s의 "%s"는 글을 올릴 때도 고칠 때도 막는다', async (field, words) => {
    const posted = await author.send('POST', '/plaza/posts', plazaDraft({ [field]: words }));
    expect(posted.status).toBe(400);
    expect(posted.json.error.code).toBe('banned_word');
    const post = await author.write();
    expect((await author.send('PUT', `/plaza/posts/${post.id}`, plazaDraft({ [field]: words }))).json.error.code).toBe('banned_word');
    expect(t.db.select().from(plazaPosts).all()).toHaveLength(1);
  });

  it('연락 칸의 금지 품목은 사고파는 글에서만 막고, 전화·오픈채팅·계좌는 연락 칸에서 받는다', async () => {
    const used = plazaDraft({ hobbyId: 'guitar', detail: { kind: 'used', price: 10000 } });
    expect((await author.send('POST', '/plaza/posts', { ...used, contact: '전자담배도 있어요' })).json.error.code).toBe('banned_item');
    for (const contact of ['010-1234-5678', 'https://open.kakao.com/o/abc', '국민은행 123456-01-234567']) {
      expect((await author.send('POST', '/plaza/posts', { ...used, contact })).status, contact).toBe(201);
    }
  });

  it('동네·취미 이름과 흔한 말은 걸리지 않는다', () => {
    const names = [...SIDO.flatMap((sido) => SIGUNGU[sido].map((name) => `${sido} ${name}`)), ...HOBBIES.map((h) => h.name)];
    expect(names.length).toBeGreaterThan(200);
    for (const text of [...names, '유니섹스 러닝화', '색소폰·섹스폰 같이 불어요', '급식 봉사 모임', '알몸 등산 아니에요', '한남동에서 만나요', '된장찌개 끓이기']) {
      expect(plazaProblems('used', [text], text), text).toEqual([]);
    }
  });
});

describe('금지 낱말이 잘못 잡던 말', () => {
  it.each([
    '개인정보 보호를 위해 오픈채팅으로 연락 주세요',
    '경기 양주 직거래도 돼요',
    '현장검수 가능해요 010-1234-5678',
    '사진검색은 인스타에서 해 주세요',
    '최소주문 2개, 총기간 3개월',
    '한남충전소 앞에서 만나요',
    '대마도 자전거 여행 이야기도 해요',
    '참가 조건 만남 장소는 연락하면 알려 드려요',
  ])('연락 칸의 "%s"는 막지 않는다', (contact) => {
    expect(plazaProblems('used', ['입문용 통기타'], contact)).toEqual([]);
  });

  it('파는 글의 본문에서는 그대로 막는다', () => {
    const words = (text: string) => plazaProblems('used', [text]).map((p) => ('word' in p ? p.word : p.what));
    expect(words('양주 팔아요')).toEqual(['양주']);
    expect(words('개인정보 팔아요')).toEqual(['개인정보']);
    expect(words('장검 팔아요')).toEqual(['장검']);
  });

  it('풀어쓴 한글이나 폭 없는 문자를 끼워도 같은 말로 본다', () => {
    for (const text of ['조건만남'.normalize('NFD'), '조건\u200b만남', '몸\u2060캠']) {
      expect(plazaProblems('meetup', [text]), JSON.stringify(text)).toHaveLength(1);
      expect(plazaProblems('meetup', ['같이 달려요'], text), JSON.stringify(text)).toHaveLength(1);
    }
  });
});

describe('광장 이야기 댓글', () => {
  it('쓰는 길은 없고(404) 읽는 길은 남는다', async () => {
    const made = await author.send('POST', '/adventures/generate', { rawText: '퇴근하고 동네 한 바퀴 걸었다' });
    const shared = await author.send('POST', `/adventures/${made.json.adventure.id}/share`);
    const url = `/feed/${shared.json.post.id}/comments`;
    expect((await reader.send('POST', url, { body: '멋져요' })).status).toBe(404);
    expect((await reader.send('GET', url)).json.comments).toEqual([]);
  });
});

describe('운영자 명령과 상태 점검', () => {
  const run = (...argv: string[]) =>
    runPlazaAdmin(argv, {
      call: async (method, path, body) => {
        const { status, json, raw } = await t.admin(method, path, body);
        return { status, data: json ?? new Uint8Array(raw) };
      },
    });

  it('목록을 보고 글·사람·광고·사진을 처리하면 목록이 비고 기록이 남는다', async () => {
    expect(await run('queue')).toEqual({ ok: true, text: '처리할 것이 없어요.' });
    const photo = await author.upload();
    const post = await author.write({ title: '사진\u001b[2J 있는 글', photoIds: [photo] });
    t.db.update(plazaAds).set({ url: 'https://example.com/gloves' }).run();
    await reader.send('POST', `/plaza/posts/${post.id}/report`, { reason: 'sexual' });
    await reader.send('POST', `/plaza/posts/${post.id}/report-author`, { reason: 'abuse' });
    await reader.send('POST', '/plaza/ads/ad-winter-gloves/report', { reason: 'scam' });

    const { text } = await run('queue');
    expect(text).toContain('글 1 · 사람 1 · 광고 1');
    for (const part of [post.id, author.id, 'ad-winter-gloves', photo, PLAZA_REPORT_LABEL.sexual, PLAZA_REPORT_LABEL.abuse, PLAZA_REPORT_LABEL.scam]) {
      expect(text).toContain(part);
    }
    expect(text, '누르면 열리는 사진 주소를 찍지 않는다').not.toContain('/plaza/photos/');
    const seen = await run('photo', photo);
    expect(seen).toMatchObject({ ok: true, text: '' });
    expect(Buffer.from(seen.photo!).equals(JPEG)).toBe(true);
    expect(await run('photo', 'nope')).toEqual({ ok: false, text: '404 사진을 찾을 수 없어요.' });
    expect(text, '남이 쓴 제어 문자로 터미널을 바꾸지 못한다').not.toContain('\u001b');
    expect(text).not.toContain(reader.id);

    for (const argv of [['photo-ok', photo], ['clear', post.id], ['person-clear', author.id], ['ad-hide', 'ad-winter-gloves']]) {
      expect(await run(...argv), argv.join(' ')).toMatchObject({ ok: true });
    }
    expect((await run('queue')).text).toBe('처리할 것이 없어요.');
    const lines = (await run('log')).text.split('\n');
    expect(lines).toHaveLength(4);
    expect(lines.join('\n')).toMatch(/광고 내림 \(신고 1건\) {2}ad-winter-gloves/);
  });

  it('글 종류는 한국어로, 사람 신고는 몇 명이 했는지까지 찍는다', async () => {
    const { startsAt } = plazaDraft().detail as { startsAt: string };
    const post = await author.write({ title: '한강 10km', detail: { kind: 'race', startsAt, online: false } });
    await reader.send('POST', `/plaza/posts/${post.id}/report`, { reason: 'spam' });
    for (const { id } of [post, await author.write()]) await reader.send('POST', `/plaza/posts/${id}/report-author`, { reason: 'scam' });
    const { text } = await run('queue');
    expect(text).toContain('[글·대회] 한강 10km');
    expect(text).toContain(`신고 2건 (1명): ${PLAZA_REPORT_LABEL.scam} ×2`);
  });

  it('옛 명령도 그대로 된다', async () => {
    const post = await author.write();
    for (const argv of [['show', post.id], ['hide', post.id], ['restore', post.id], ['suspend', author.id, '3', '도배', '글'], ['unsuspend', author.id], ['delete', post.id]]) {
      expect(await run(...argv), argv.join(' ')).toMatchObject({ ok: true });
    }
    const shown = (await run('show', post.id)).text;
    expect(shown, '지운 글은 쓴 내용 없이 지운 것만 보인다').toContain('(지운 글)');
    expect(shown).not.toContain('본문');
    expect(await run('hide', 'nope')).toMatchObject({ ok: false, text: expect.stringContaining('404') });
    expect((await run()).ok).toBe(false);
    expect((await run('hide')).ok).toBe(false);
  });

  it('하루 넘게 처리하지 않은 신고가 있으면 상태 점검에 걸린다', async () => {
    const post = await author.write();
    await reader.send('POST', `/plaza/posts/${post.id}/report-author`, { reason: 'scam' });
    let now = Date.now();
    const ops = new Operations({ db: t.db, clock: () => now, log: () => {} });
    expect(ops.check()).toMatchObject({ ok: true, plaza: { posts: 0, people: 1, ads: 0 } });
    now += OPS_LIMITS.plazaMaxWaitMs + 60_000;
    expect(ops.check().issues).toEqual(['plaza_waiting']);
    await t.admin('POST', `/users/${author.id}/clear`);
    expect(ops.check()).toMatchObject({ ok: true, plaza: { people: 0, oldestAt: null } });
  });
});

it('운영자가 처리한 기록도 계정을 지우면 함께 지워진다', async () => {
  const post = await author.write({ photoIds: [await author.upload()] });
  await reader.send('POST', `/plaza/posts/${post.id}/report-author`, { reason: 'scam' });
  await t.admin('POST', `/posts/${post.id}/hide`);
  await t.admin('POST', `/photos/${post.photos[0].id}/approve`);
  // 사진 줄이 먼저 사라진 것도: 고치면서 뺀 사진, 운영자가 지운 글의 사진
  const [dropped, gone] = [await author.upload(), await author.upload()];
  const edited = await author.write({ photoIds: [dropped] });
  await t.admin('POST', `/photos/${dropped}/approve`);
  ok(await author.send('PUT', `/plaza/posts/${edited.id}`, plazaDraft({ photoIds: [gone] })));
  await t.admin('POST', `/photos/${gone}/reject`);
  await t.admin('DELETE', `/posts/${edited.id}`);
  await t.admin('POST', `/users/${author.id}/suspend`, { days: 1 });
  expect(await log()).toHaveLength(6);
  expect(JSON.stringify(await log()), '기록에 사진 주인을 따로 싣지 않는다').not.toContain('userId');
  expect((await author.send('DELETE', '/me')).status).toBe(200);
  expect(await log()).toEqual([]);
  expect(t.db.select().from(plazaPosts).where(eq(plazaPosts.id, post.id)).all()).toEqual([]);
});

it('뒤에 더한 표는 사람을 지우면 따라 지워진다 — 앞 버전으로 되돌려도 계정 지우기가 막히지 않게', () => {
  for (const table of ['plaza_person_reports', 'plaza_ad_reports', 'plaza_moderation_log']) {
    const keys = t.db.all<{ on_delete: string }>(sql.raw(`pragma foreign_key_list(${table})`));
    expect(keys.length, table).toBeGreaterThan(0);
    expect(keys.map((k) => k.on_delete), table).toEqual(keys.map(() => 'CASCADE'));
  }
});
