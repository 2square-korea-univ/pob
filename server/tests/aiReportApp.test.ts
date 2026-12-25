import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

import {
  AI_REPORT_KINDS,
  AI_REPORT_REASON_TEXT,
  aiReportReasonsFor,
  type AdventureResult,
  type AiConsentScope,
  type AiConsentView,
  type AiReportReason,
  type AvatarView,
  type DailyEntry,
  generateAdventureFromEntry,
  STARTER_RECORD_TAG,
} from '../../packages/shared/src/index.js';
import { avatarReportTarget, REPORT_COPY, REPORT_SENDS, storyReportTarget, type AiReportTarget } from '../../src/components/ai/reportTarget.js';
import { newRecordId } from '../../src/state/recordQueue.js';
import { createApp } from '../src/app.js';
import { createDb, runMigrations } from '../src/db/index.js';
import { ensureCatalog } from '../src/game/starter.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';

/**
 * 앱의 "이상한 결과 알리기" (src/components/ai/) — 알릴 수 없는 결과에는 단추가 보이지 않고, 앱이 보내는 것을 서버가 받는다.
 * 서버 쪽 규칙과 운영자 처리는 aiReport 시험이 본다.
 */

/** 앱의 API 모듈이 부르는 request (src/api/client.ts)를 시험 서버에 잇는다 */
type Request = (url: string, init?: { method?: string; body?: unknown }) => Promise<unknown>;
const wire = vi.hoisted(() => ({ request: (async () => undefined) as Request }));
vi.mock('../../src/api/client', () => ({ request: ((url, init) => wire.request(url, init)) satisfies Request }));
// import로 가져오면 react-native의 전역 타입이 서버 타입 검사에 섞인다 — 쓰는 모양만 적고 부를 때 읽는다
const { aiReportsApi } = await vi.importActual<{
  aiReportsApi: { send(target: AiReportTarget, reason: AiReportReason): Promise<{ report: { status: string } }> };
}>('../../src/api/aiReports');
const { aiConsentApi } = await vi.importActual<{
  aiConsentApi: {
    get(): Promise<{ consent: AiConsentView }>;
    decide(answer: { scope: AiConsentScope; granted: boolean; id: string; after: string | null }): Promise<{ consent: AiConsentView }>;
  };
}>('../../src/api/aiConsent');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8');

const SERVER_ADVENTURE = '3f2b8c1e-9a44-4d1f-8f0a-5c6d7e8f9a0b';

async function newAccount() {
  const { db } = createDb(':memory:');
  runMigrations(db);
  await ensureCatalog(db);
  const app = createApp({
    db,
    jwtSecret: 'test-secret-ai-report-app',
    corsOrigin: '*',
    provider: new MockAdventureProvider(),
    quiet: true,
    rateLimits: false,
  });
  const json = { 'Content-Type': 'application/json' };
  const signUp = await app.request('/auth/anonymous', { method: 'POST', body: '{}', headers: json });
  const { token } = (await signUp.json()) as { token: string };
  return async <T>(url: string, body?: unknown, method = body ? 'POST' : 'GET') => {
    const res = await app.request(url, {
      method,
      headers: { ...json, Authorization: `Bearer ${token}` },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, body: (await res.json()) as T };
  };
}

describe('알릴 수 있는 이야기', () => {
  it('서버가 만든 기록은 알릴 수 있고, 앱이 보내는 모양을 서버가 받는다', async () => {
    const call = await newAccount();
    const made = await call<{ adventure: AdventureResult }>('/adventures/generate', { rawText: '한강 5km 뛰었다', date: '2026-12-20' });
    const target = storyReportTarget(made.body.adventure, false);
    expect(target).toEqual({ kind: 'story', adventureId: made.body.adventure.id, title: made.body.adventure.title });

    // 앱의 aiReportsApi가 부르는 주소와 본문 그대로
    const sent: { status: number; body: unknown }[] = [];
    wire.request = async (url, init) => {
      const res = await call(url, init?.body, init?.method);
      sent.push({ status: res.status, body: init?.body });
      return res.body;
    };
    for (let i = 0; i < 2; i++) expect((await aiReportsApi.send(target!, 'wrong')).report.status).toBe('open');
    const body = { kind: 'story', adventureId: made.body.adventure.id, reason: 'wrong' }; // 제목은 화면에만 쓴다
    expect(sent).toEqual([
      { status: 201, body },
      { status: 200, body },
    ]);
    await expect(aiReportsApi.send({ kind: 'avatar', key: 'no-such-key' }, 'wrong')).resolves.toMatchObject({ error: { code: 'not_found' } });
  });

  it('앱의 동의 API가 부르는 주소와 본문을 서버가 받는다', async () => {
    const call = await newAccount();
    wire.request = async (url, init) => (await call(url, init?.body, init?.method)).body;
    // 이 서버는 밖으로 보내지 않아 켤 수 없다. 거절은 저장된다
    const off = { granted: false, ask: false, canTurnOn: false };
    expect((await aiConsentApi.get()).consent).toMatchObject({ record: { ...off, decidedAt: null }, selfie: off });
    const answer = { scope: 'record', id: newRecordId(), after: null } as const;
    expect((await aiConsentApi.decide({ ...answer, granted: false })).consent.record).toMatchObject({ ...off, answerId: answer.id, decidedAt: expect.any(String) });
    await expect(aiConsentApi.decide({ ...answer, id: newRecordId(), granted: true })).resolves.toMatchObject({ error: { code: 'consent_unavailable' } });
  });

  it('새 계정의 예시 기록에는 보이지 않는다', async () => {
    const call = await newAccount();
    const { adventures } = (await call<{ adventures: AdventureResult[] }>('/adventures')).body;
    const { entries } = (await call<{ entries: { id: string; activityTags: string[] }[] }>('/entries')).body;
    expect(adventures.length).toBeGreaterThan(0);
    for (const adventure of adventures) {
      const example = entries.find((e) => e.id === adventure.entryId)!.activityTags.includes(STARTER_RECORD_TAG);
      expect(example).toBe(true);
      expect(storyReportTarget(adventure, example)).toBeNull();
    }
  });

  it('이야기를 채우는 중이면 기다린다 — 능력치만 남았으면 이야기는 다 나왔다', () => {
    expect(storyReportTarget({ id: SERVER_ADVENTURE, title: '제목', pending: ['stats', 'story'] }, false)).toBeNull();
    expect(storyReportTarget({ id: SERVER_ADVENTURE, title: '제목', pending: ['stats'] }, false)).not.toBeNull();
    expect(storyReportTarget({ id: SERVER_ADVENTURE, title: '제목', pending: [] }, false)).not.toBeNull();
  });

  it('서버에 없는 것에는 보이지 않는다: 이 기기에서 만든 결과, 오프라인 데모 기록, 결과가 없는 줄', () => {
    const entry: DailyEntry = {
      id: newRecordId(),
      date: '2026-12-20',
      rawText: '집에서 쉬었다',
      moodTags: [],
      activityTags: [],
      attachments: [],
      visibility: 'private',
      createdAt: '2026-12-20T12:00:00.000Z',
    };
    const local = generateAdventureFromEntry(entry, { streakDays: 1 });
    expect(storyReportTarget(local, false)).toBeNull();
    expect(storyReportTarget(undefined, false)).toBeNull();

    const demo = [...read('src/data/mockData.ts').matchAll(/\bid: '(adv-[^']+)'/g)].map((m) => m[1]!);
    expect(demo.length).toBeGreaterThan(0);
    for (const id of demo) expect(storyReportTarget({ id, title: '제목' }, false), id).toBeNull();
  });
});

describe('알릴 수 있는 캐릭터', () => {
  const drawn = {
    key: 'key-now',
    source: 'selfie',
    themeId: 'normal',
    picks: null,
    createdAt: '2026-12-20T00:00:00.000Z',
    coatKey: 'key-coat',
  } satisfies AvatarView['current'];

  it('셀카로 그린 것만 — 윤슬이나 색 고르기에는 보이지 않는다', () => {
    expect(avatarReportTarget(null, false)).toBeNull();
    expect(avatarReportTarget({ ...drawn, source: 'picked' }, false)).toBeNull();
    expect(avatarReportTarget({ ...drawn, source: 'picked' }, true)).toBeNull();
  });

  it('지금 보이는 그림을 알린다 — 코트를 입었고 코트 차림이 있으면 그 그림', () => {
    expect(avatarReportTarget(drawn, false)).toEqual({ kind: 'avatar', key: 'key-now' });
    expect(avatarReportTarget(drawn, true)).toEqual({ kind: 'avatar', key: 'key-coat' });
    expect(avatarReportTarget({ ...drawn, coatKey: null }, true)).toEqual({ kind: 'avatar', key: 'key-now' });
  });
});

describe('알리는 시트', () => {
  const sheet = read('src/components/ai/ReportSheet.tsx');

  it('고르는 이유는 공용 글에서 온다 — 화면에 다시 적지 않는다', () => {
    expect(sheet).toContain('aiReportReasonsFor(target.kind)');
    expect(sheet).toContain('AI_REPORT_REASON_TEXT[target.kind]');
    const screens = ['ReportSheet.tsx', 'ReportLink.tsx', 'reportTarget.ts'].map((f) => read(`src/components/ai/${f}`)).join('\n');
    for (const kind of AI_REPORT_KINDS) {
      for (const reason of aiReportReasonsFor(kind)) {
        const text = AI_REPORT_REASON_TEXT[kind][reason]!;
        expect(text).not.toBe('');
        expect(screens, text).not.toContain(text);
      }
    }
  });

  it('자유 글 칸이 없고, 무엇이 가는지 종류마다 밝힌다', () => {
    expect(sheet).not.toContain('TextInput');
    expect(sheet).toContain('REPORT_SENDS[target.kind]');
    expect(REPORT_SENDS.story).toContain('내가 쓴 글은 빼고요');
    expect(REPORT_SENDS.avatar).toContain('그려진 그림');
  });

  it('이유는 하나 고르는 칸(radio)이고 고른 상태를 읽어 준다', () => {
    expect(sheet).toContain('accessibilityRole="radiogroup"');
    expect(sheet).toContain('accessibilityRole="radio"');
    expect(sheet).toContain('aria-checked={on}');
  });

  it('이미 떠 있는 "내 모습" 시트 위에는 새 모달을 띄우지 않고 그 안에서 바꾼다', () => {
    const avatarSheet = read('src/components/avatar/AvatarSheet.tsx');
    expect(avatarSheet.match(/<Modal\b/g)).toHaveLength(1);
    expect(avatarSheet).not.toContain('<ReportSheet');
    expect(avatarSheet).toContain('<ReportInSheet.Provider value={setReporting}>');
    expect(read('src/components/ai/ReportLink.tsx')).toContain('{inSheet ? null : <ReportSheet');
  });
});

describe('알리는 자리', () => {
  it('기록 결과·일지·내 모습이 모두 같은 판단(reportTarget.ts)으로 보인다', () => {
    expect(read('src/app/adventure/[id].tsx')).toContain('storyReportTarget(adventure, example)');
    expect(read('src/components/journal/JournalDayRow.tsx')).toContain('storyReportTarget(adventure, example)');
    expect(read('src/components/avatar/SelfieFlow.tsx')).toContain('avatarReportTarget(view.current, coatOn)');
    expect(REPORT_COPY.link).toBe('이상한 결과 알리기');
  });
});
