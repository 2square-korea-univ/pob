import { describe, expect, it } from 'vitest';

import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { adventures } from '../src/db/schema.js';
import { env } from '../src/env.js';
import { ensureCatalog } from '../src/game/starter.js';
import type { StatDecisionRecord } from '../src/llm/jev/decider.js';
import { createStatDecider } from '../src/llm/jev/index.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { NORMAL_THEME } from '../../packages/shared/src/index.js';
import { AGREED, agreeToAi, SEND_OK } from './aiConsentHelper.js';

/**
 * Jev 실제 호출 — RUN_LIVE_LLM_TESTS=true이고 TREG_TOKEN이 있을 때만 돈다 (호출 3번, 합계 약 $0.0003).
 *
 *   RUN_LIVE_LLM_TESTS=true TREG_TOKEN=... npx vitest run tests/jev.live.test.ts
 *
 * 같은 기록은 같은 멱등 키라서, 다시 돌리면 Treg가 저장된 답을 돌려주고 과금하지 않는다.
 */
const LIVE = process.env.RUN_LIVE_LLM_TESTS === 'true';

function summarize(label: string, record: StatDecisionRecord, deltas: string) {
  const scores = record.scores
    ? Object.entries(record.scores)
        .map(([k, s]) => `${k} ${s.score.toFixed(2)}/${s.confidence.toFixed(2)}`)
        .join(', ')
    : '-';
  console.log(
    `[jev live] ${label}: ${record.decidedBy}${record.fallbackReason ? `(${record.fallbackReason})` : ''} ` +
      `| ${deltas} | ${record.model} | ${record.latencyMs}ms | ${record.costMicro ?? '?'}µ$ | ${scores}`,
  );
}

function liveDecider() {
  const token = env.TREG_TOKEN;
  if (!token) throw new Error('RUN_LIVE_LLM_TESTS=true인데 TREG_TOKEN이 없습니다');
  return createStatDecider({ provider: 'treg', tregToken: token }).decider;
}

describe.runIf(LIVE)('Jev 라이브 (Treg 경유 실제 호출)', () => {
  it('API: 대표 예시 기록의 능력치를 Jev가 정하고 결정 기록을 저장한다', async () => {
    const { db } = createDb(':memory:');
    runMigrations(db);
    await ensureCatalog(db);
    const app = createApp({
      db,
      jwtSecret: 'live-test-secret',
      corsOrigin: '*',
      provider: new MockAdventureProvider(),
      statDecider: liveDecider(),
      quiet: true,
      rateLimits: false,
    });
    const auth = await app.request('/auth/anonymous', { method: 'POST' });
    const { token, user } = (await auth.json()) as { token: string; user: { id: string } };
    agreeToAi(db, user.id);
    const res = await app.request('/adventures/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ rawText: '비 맞으면서 출근하고 회의 3개, 저녁엔 헬스장 갔어요', date: '2026-12-03', consent: AGREED }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      adventure: { id: string; statDeltas: { label: string; delta: number }[] };
      statsDecidedBy: string;
    };
    const row = db.select().from(adventures).all().find((r) => r.id === body.adventure.id)!;
    const record = JSON.parse(row.statDecisionJson!) as StatDecisionRecord;
    summarize('API 대표 예시', record, body.adventure.statDeltas.map((d) => `${d.label}+${d.delta}`).join(' '));

    expect(body.statsDecidedBy).toBe('jev');
    expect(record.model).toMatch(/^typesafe\/jev-/);
    expect(Object.keys(record.scores!)).toHaveLength(8);
    expect(body.adventure.statDeltas.some((d) => d.label === '체력')).toBe(true);
  }, 30_000);

  for (const [label, rawText] of [
    ['12시간 잔 날 (음수 버그가 났던 기록)', '주말이라 알람 끄고 12시간 잤다'],
    ['한 단어 기록 (실험에서 넘겼던 기록)', '버텼다.'],
  ] as const) {
    it(`결정기: ${label}`, async () => {
      const decision = await liveDecider().decide({
        rawText,
        moodTags: [],
        activityTags: [],
        date: '2026-12-03',
        locale: 'ko-KR',
        profile: { displayName: '모험가', level: 12, className: '탐험가', streakDays: 7 },
        stillOverseas: SEND_OK,
      });
      summarize(label, decision.record, decision.statDeltas?.map((d) => `${NORMAL_THEME.stats[d.key]}+${d.delta}`).join(' ') ?? '(프로바이더 값)');
      // 호출 자체는 성공해야 한다 — 넘기더라도 확신도 때문이어야지 호출·검증 실패면 안 된다
      expect(['jev', 'fallback']).toContain(decision.record.decidedBy);
      expect(decision.record.fallbackReason ?? 'none').not.toMatch(/call_failed|timeout|invalid_response/);
      expect(Object.keys(decision.record.scores!)).toHaveLength(8);
    }, 30_000);
  }
});
