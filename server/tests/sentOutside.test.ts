import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PLAN_ACT_TAG_PREFIX, PLAN_RECORD_TAG, QUEST_RECORD_TAG_PREFIX } from '../../packages/shared/src/index.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { plans, users } from '../src/db/schema.js';
import { ensureCatalog } from '../src/game/starter.js';
import { FallbackProvider } from '../src/llm/index.js';
import { OPENROUTER_DECISIONS_URL, TREG_DECIDE_URL } from '../src/llm/jev/client.js';
import { DEFAULT_JEV_MODEL } from '../src/llm/jev/questions.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { OpenAiResponsesClient } from '../src/llm/openai/client.js';
import { OpenAiAdventureProvider } from '../src/llm/openai/translator.js';
import { selectStatDecider } from '../src/llm/stats.js';
import { AGREED, agreeToAi } from './aiConsentHelper.js';
import { afterTerms } from './helpers/terms.js';

/**
 * 외부 회사로 나가는 요청 본문에 처리방침(src/components/legal/legalDocs.ts "국외로 보내는 것")에 없는 자료가 없는지 본다.
 * 진짜 클라이언트와 결정기를 운영과 같은 차례로 묶고 fetch만 가짜로 바꿔, 실제로 나갈 주소와 본문을 받아 적는다 (과금 없음).
 *
 *   OpenAI              기록 원문, 테마, 최근 판타지 제목·서사 — 태그 없음
 *   Treg → OpenRouter   기록 원문과 활동 태그 (계획·퀘스트로 남긴 기록이라는 꼬리표는 뺀다)
 *   어디에도 없음        열린 계획의 이름·날짜·시각, 기분 태그
 */

const DAY = '2026-12-10';
const OPENAI_URL = 'https://api.openai.com/v1/responses';
const PLANS = [
  { date: DAY, startMin: 19 * 60 + 7, endMin: 20 * 60 + 13, act: 'run', title: '스쿼시' },
  { date: DAY, startMin: 21 * 60 + 3, endMin: 22 * 60 + 16, act: 'run', title: '은하코트 예약' },
  { date: '2026-12-09', startMin: 8 * 60 + 21, endMin: 9 * 60 + 34, act: 'other', title: '보름달치과 예약' },
] as const;
/** 기록 원문에 없는 말로만 — 요청에 하나라도 있으면 계획에서 온 것이다 */
const PLAN_TRACES = ['은하코트', '보름달치과', DAY, '2026-12-09', '19:07', '20:13', '21:03', '22:16', '08:21', '09:34', '19시', '21시', '8시', '1147', '1263', '501'];
/** 계정에서 온 것 — 어느 요청에도 없어야 한다 */
const NAME = '이름표시';
/** 요청에 실리면 태그에서 온 것이다 */
const TAG_TRACES = ['기분태그표시', '활동태그표시', 'workout', 'plan:'];


interface Sent {
  url: string;
  body: string;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

/** 모든 외부 주소가 실패를 돌려준다 — 한 기록이 넘어갈 수 있는 곳을 끝까지 다 지나가게 */
async function setup(jevProvider: 'treg' | 'openrouter', clock?: () => number) {
  const sent: Sent[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    sent.push({ url: String(url), body: String(init.body) });
    return new Response('{}', { status: 500 });
  });
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const quiet = () => {};
  const client = new OpenAiResponsesClient({ apiKey: 'sk-test', log: quiet });
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new FallbackProvider(
      new OpenAiAdventureProvider({ client, model: 'gpt-6.2-sol', log: quiet }),
      new MockAdventureProvider(),
    ),
    statDecider: selectStatDecider({
      setting: 'jev',
      openAiClient: client,
      openAiModel: 'gpt-6.1-terra',
      jev: { provider: jevProvider, tregToken: 'treg-test', openRouterApiKey: 'or-test', model: DEFAULT_JEV_MODEL },
      log: quiet,
    }).decider,
    quiet: true,
    rateLimits: false,
    clock,
  });
  const auth = await app.request('/auth/anonymous', { method: 'POST' });
  const { token, user } = (await auth.json()) as { token: string; user: { id: string } };
  agreeToAi(db, user.id);
  const post = async (path: string, body: unknown) => {
    const res = await app.request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as any };
  };
  const wait = async (id: string) =>
    (
      (await (
        await app.request(`/adventures/${id}/wait?pending=stats,story&timeoutMs=5000`, {
          headers: { Authorization: `Bearer ${token}` },
        })
      ).json()) as any
    ).adventure;
  db.update(users).set({ displayName: NAME, ...(clock && { nickname: NAME, nicknamePick: null }) }).run();
  const planIds: string[] = [];
  for (const plan of PLANS) {
    const id = (await post('/me/plans', { ...plan, consent: AGREED })).body.plan.id as string;
    // 기록보다 먼저 세운 계획이어야 견줄 거리가 된다
    db.update(plans).set({ createdAt: new Date(Date.now() - 2 * 3_600_000).toISOString() }).where(eq(plans.id, id)).run();
    planIds.push(id);
  }
  return { db, sent, post, wait, planIds };
}

const to = (sent: Sent[], url: string) => sent.filter((s) => s.url === url);
/** OpenAI 요청에서 기록이 실리는 칸 (지시문에는 'workout' 같은 칸 이름이 늘 들어 있다) */
const openAiInputs = (sent: Sent[]) => to(sent, OPENAI_URL).map((s) => ({ url: s.url, body: String(JSON.parse(s.body).input) }));

function expectNone(sent: Sent[], traces: readonly string[]) {
  for (const { url, body } of sent) for (const trace of traces) expect(body, `${url} ← ${trace}`).not.toContain(trace);
}

/** 능력치 질문의 활동 태그 칸 */
const activityTags = ({ body }: Sent) => /<activity_tags>(.*?)<\/activity_tags>/.exec(body)?.[1];

describe.each([
  ['treg', TREG_DECIDE_URL],
  ['openrouter', OPENROUTER_DECISIONS_URL],
] as const)('외부로 나가는 요청 (능력치 %s → OpenAI, 번역 OpenAI)', (jevProvider, jevUrl) => {
  it.each([false, true])('기록(early %s): 열린 계획은 어디로도, 태그는 OpenAI로 가지 않는다. 계획은 서버 안에서 잇는다', async (early) => {
    const s = await setup(jevProvider);
    const res = await s.post('/adventures/generate', {
      rawText: '스쿼시 치고 왔다',
      moodTags: ['기분태그표시'],
      activityTags: ['활동태그표시', 'workout'],
      date: DAY,
      early,
      consent: AGREED,
    });
    expect(res.status).toBe(201);
    const adventure = res.body.adventure.pending ? await s.wait(res.body.adventure.id) : res.body.adventure;

    // 세 요청이 모두 나갔다: 능력치 먼저 묻는 곳, 넘겨받은 OpenAI 결정기, OpenAI 번역
    expect(to(s.sent, jevUrl)).toHaveLength(1);
    expect(to(s.sent, OPENAI_URL)).toHaveLength(2);
    expect(s.sent).toHaveLength(3);
    for (const { body } of s.sent) expect(body).toContain('스쿼시 치고 왔다');

    expectNone(s.sent, [...PLAN_TRACES, NAME, '기분태그표시']);
    expectNone(openAiInputs(s.sent), TAG_TRACES);
    expectNone(to(s.sent, OPENAI_URL), ['활동태그표시']);
    expect(to(s.sent, jevUrl)[0].body).toContain('활동태그표시');

    expect(adventure.plan.done).toMatchObject({ id: s.planIds[0], title: '스쿼시' });
    for (const id of s.planIds.slice(1)) {
      expect(s.db.select().from(plans).where(eq(plans.id, id)).get()).toMatchObject({ status: 'planned' });
    }
  });

  it('앱이 스스로 붙이는 꼬리표(계획·퀘스트로 남긴 기록)는 빼고 활동 종류만 간다', async () => {
    const s = await setup(jevProvider);
    const tags = [PLAN_RECORD_TAG, `${PLAN_ACT_TAG_PREFIX}run`, `${QUEST_RECORD_TAG_PREFIX}2026-12-10.walk`, 'workout'];
    expect((await s.post('/adventures/generate', { rawText: '동네를 뛰었다', activityTags: tags, date: DAY, consent: AGREED })).status).toBe(201);
    expect(activityTags(to(s.sent, jevUrl)[0]!)).toBe('workout');
    expectNone(s.sent, ['2026-12-10.walk']);
  });

  it('닉네임이 켜진 뒤에도(바뀐 약관 시행) 고른 닉네임은 어디로도 가지 않는다', async () => {
    const s = await setup(jevProvider, afterTerms);
    expect((await s.post('/adventures/generate', { rawText: '스쿼시 치고 왔다', date: DAY, consent: AGREED })).status).toBe(201);
    expect(s.sent).toHaveLength(3);
    expectNone(s.sent, [NAME]);
  });

  it('계획 묻기로 남긴 기록: 바꿔서 했어는 새로 쓴 한 줄만, 그대로 했어는 그 기록 한 줄만 간다', async () => {
    const s = await setup(jevProvider);
    const changed = await s.post(`/me/plans/${s.planIds[0]}/check`, { result: 'changed', text: '동네를 걸었다', consent: AGREED });
    expect(changed.status).toBe(201);
    expect(s.sent).toHaveLength(3);
    expectNone(s.sent, PLAN_TRACES);
    expect(activityTags(to(s.sent, jevUrl)[0]!)).toBe('(none)');
    expectNone(openAiInputs(s.sent), TAG_TRACES);

    // 그대로 했어는 계획 이름이 기록 원문이 된다. 날짜·시각과 다른 계획은 그래도 가지 않는다
    s.sent.length = 0;
    const kept = await s.post(`/me/plans/${s.planIds[2]}/check`, { result: 'kept', consent: AGREED });
    expect(kept.status).toBe(201);
    expect(s.sent).toHaveLength(3);
    expectNone(s.sent, PLAN_TRACES.filter((t) => t !== '보름달치과'));
    expect(activityTags(to(s.sent, jevUrl)[0]!)).toBe('(none)');
    expectNone(openAiInputs(s.sent), TAG_TRACES);
  });
});
