import { describe, expect, it } from 'vitest';

import type { AdventureResult } from '../../packages/shared/src/index.js';
import {
  newRecordId,
  parsePendingRecordJobs,
  pendingRecordJobsFor,
  queueRecordJob,
  withoutRecordJob,
  withQueuedAdventures,
  withQueuedRecords,
  type RecordJob,
} from '../../src/state/recordQueue.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';

/**
 * 서버에 닿지 못할 때 쓴 기록의 대기열 (src/state/recordQueue.ts, AppState) — 오프라인에서 쓴 기록이 앱을 다시 켜면
 * 사라지고, 서버가 돌아와도 보내지 않던 것.
 * 앱은 기록 id를 정해 두었다가 연결되면 같은 id로 보낸다(POST /adventures/generate의 id). mock 프로바이더만 쓴다.
 */

type Json = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const adv = (id: string, entryId: string): AdventureResult => ({ id, entryId, date: '2026-12-09' }) as AdventureResult;
const newJob = (n: number, action: 'save' | 'share' = 'save'): RecordJob => ({
  entryId: `e${n}`,
  rawText: `기록 ${n}`,
  moodTags: [],
  date: '2026-12-09',
  createdAt: `2026-12-09T0${n}:00:00.000Z`,
  action,
  adventure: adv(`local-${n}`, `e${n}`),
});

describe('대기열', () => {
  it('같은 기록은 하나로 — 나만 보기로 쌓인 것을 공유로 올리고, 공유를 나만 보기로 내리지 않는다', () => {
    let q = queueRecordJob([], 'me', newJob(1));
    q = queueRecordJob(q, 'me', newJob(2));
    q = queueRecordJob(q, 'me', newJob(1, 'share'));
    expect(q.map((p) => [p.job.adventure.id, p.job.action])).toEqual([
      ['local-1', 'share'],
      ['local-2', 'save'],
    ]);
    q = queueRecordJob(q, 'me', newJob(1, 'save'));
    expect(q[0].job.action).toBe('share');
    expect(withoutRecordJob(q, 'e1').map((p) => p.job.adventure.id)).toEqual(['local-2']);
  });

  it('그 계정 것과 계정이 생기기 전 것만 보낸다 — 다른 계정 것은 섞지 않는다', () => {
    let q = queueRecordJob([], 'a', newJob(1));
    q = queueRecordJob(q, null, newJob(2));
    q = queueRecordJob(q, 'b', newJob(3));
    expect(pendingRecordJobsFor(q, 'a').map((p) => p.job.adventure.id)).toEqual(['local-1', 'local-2']);
    expect(pendingRecordJobsFor(q, 'b').map((p) => p.job.adventure.id)).toEqual(['local-2', 'local-3']);
    // 계정이 생기기 전 것을 그 뒤 계정에서 고치면(공유로 올림) 그 계정 것이 된다
    expect(queueRecordJob(q, 'a', newJob(2, 'share')).find((p) => p.job.entryId === 'e2')?.account).toBe('a');
  });

  it('일지에 얹는다 — 최근 것이 위, 서버가 같은 기록으로 만든 결과가 오면 빼고, 공개 범위는 고른 대로', () => {
    const server = [adv('srv-9', 'e9')];
    const list = withQueuedAdventures(server, [newJob(1), newJob(2, 'share')]);
    expect(list.map((a) => [a.id, a.visibility])).toEqual([
      ['local-2', 'shared'],
      ['local-1', 'private'],
      ['srv-9', undefined],
    ]);
    // 보낸 뒤: 서버 목록에 같은 기록(entryId e1)으로 만든 결과가 있다
    expect(withQueuedAdventures([adv('srv-new', 'e1')], [newJob(1)]).map((a) => a.id)).toEqual(['srv-new']);
    // 이번 세션에 저장해 목록에 이미 같은 결과가 있다
    expect(withQueuedAdventures([adv('local-1', 'e1')], [newJob(1)]).map((a) => a.id)).toEqual(['local-1']);
  });

  it('모습 계산에 못 보낸 기록을 얹는다 — 이미 있는 기록은 두 번 세지 않는다', () => {
    const records = withQueuedRecords([{ id: 'e1', date: '2026-12-09', createdAt: 'x', rawText: '기록 1', tags: [] }], [
      newJob(1),
      newJob(2),
    ]);
    expect(records.map((r) => r.id)).toEqual(['e1', 'e2']);
  });

  it('기기에 적힌 것을 읽을 때 모양이 틀린 것은 버린다', () => {
    const raw = JSON.stringify([
      { account: 'a', job: newJob(1) },
      { account: '', job: newJob(3) },
      null,
      { job: { entryId: 'e9' } },
      { account: 'a', job: { ...newJob(2), action: 'x' } },
    ]);
    expect(parsePendingRecordJobs(raw)).toEqual([
      { account: 'a', job: newJob(1) },
      { account: null, job: newJob(3) },
    ]);
    expect(parsePendingRecordJobs('nope')).toEqual([]);
    expect(parsePendingRecordJobs(null)).toEqual([]);
  });

  it('앱이 정하는 기록 id는 uuid 모양이다 (서버가 uuid로 받는다)', () => {
    for (let i = 0; i < 20; i++) expect(newRecordId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

async function setup() {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const app = createApp({
    db,
    jwtSecret: 'test-secret-1234',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
    today: () => '2026-12-09',
  });
  const signIn = async () => {
    const auth = await app.request('/auth/anonymous', { method: 'POST' });
    const { token } = (await auth.json()) as { token: string };
    const call = async (path: string, body?: unknown): Promise<{ status: number; body: Json }> => {
      const res = await app.request(path, {
        method: body === undefined ? 'GET' : 'POST',
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      });
      return { status: res.status, body: await res.json() };
    };
    return call;
  };
  return { signIn };
}

describe('POST /adventures/generate의 id — 다시 보내도 기록은 하나', () => {
  it('같은 id로 다시 보내면 같은 결과를 200으로, 저장해도 보상은 한 번', async () => {
    const { signIn } = await setup();
    const me = await signIn();
    const id = newRecordId();
    // 오프라인에서 어제 쓴 기록을 오늘 보낸다 — 날짜는 쓴 날 그대로
    const first = await me('/adventures/generate', { id, rawText: '퇴근하고 한강 5km 뛰었다', date: '2026-12-08' });
    expect(first.status).toBe(201);
    expect(first.body.adventure.entryId).toBe(id);
    expect(first.body.adventure.date).toBe('2026-12-08');
    // 응답을 못 받았다고 치고 다시 보낸다
    const again = await me('/adventures/generate', { id, rawText: '퇴근하고 한강 5km 뛰었다', date: '2026-12-08' });
    expect(again.status).toBe(200);
    expect(again.body.adventure.id).toBe(first.body.adventure.id);

    const before = (await me('/me')).body.profile.xp;
    expect((await me(`/adventures/${first.body.adventure.id}/save`, {})).status).toBe(200);
    expect((await me(`/adventures/${again.body.adventure.id}/save`, {})).status).toBe(200);
    expect((await me('/me')).body.profile.xp).toBe(before + first.body.adventure.xpGained);
    const mine = (await me('/adventures')).body.adventures.filter((a: Json) => a.entryId === id);
    expect(mine).toHaveLength(1);
    expect((await me('/entries')).body.entries.filter((e: Json) => e.id === id)).toHaveLength(1);
  });

  it('다른 계정이 쓴 id면 409 — 남의 기록을 보지 못한다', async () => {
    const { signIn } = await setup();
    const a = await signIn();
    const b = await signIn();
    const id = newRecordId();
    expect((await a('/adventures/generate', { id, rawText: '산책 20분' })).status).toBe(201);
    const stolen = await b('/adventures/generate', { id, rawText: '산책 20분' });
    expect(stolen.status).toBe(409);
    expect(stolen.body.error.code).toBe('entry_id_taken');
    expect(JSON.stringify(stolen.body)).not.toContain('산책');
  });

  it('uuid가 아닌 id는 받지 않는다', async () => {
    const { signIn } = await setup();
    const me = await signIn();
    expect((await me('/adventures/generate', { id: 'entry-123', rawText: '산책' })).status).toBe(400);
  });
});
