import { describe, expect, it } from 'vitest';

import {
  LocalAdventureProvider,
  extractJsonObject,
  normalizeLocalOutput,
} from '../src/llm/localProvider.js';
import type { AdventureGenerationInput } from '../src/llm/provider.js';
import { SEND_OK } from './aiConsentHelper.js';

/**
 * LocalAdventureProvider 테스트.
 * - 기본: fetch를 주입해 네트워크 없이 검증한다 (항상 실행, 과금·외부 의존 없음).
 * - 라이브: RUN_LOCAL_LLM_TESTS=true일 때만 localhost의 로컬 LLM 서버를 실제 호출한다.
 *   로컬 자체 호스팅 모델이므로 과금은 없지만, 서버가 떠 있어야 해서 opt-in으로 둔다.
 */

const INPUT: AdventureGenerationInput = {
  rawText: '비 맞으면서 출근하고 회의 3개, 저녁엔 헬스장 갔어요',
  moodTags: ['뿌듯함'],
  activityTags: ['운동'],
  date: '2026-07-05',
  locale: 'ko-KR',
  profile: { displayName: '모험가', level: 12, className: '탐험가', streakDays: 7 },
  stillOverseas: SEND_OK,
};

const VALID_OUTPUT = {
  title: '비의 성채를 통과한 견습 기사',
  subtitle: '세 번의 원탁 회의를 견뎌낸 날',
  narrative: ['빗속을 걸었어요.', '회의를 지켜냈어요.', '내일도 함께할게요.'],
  statDeltas: [{ key: 'will', delta: 3, tone: 'positive' }],
  xpGained: 120,
  currencyGained: 150,
  loot: [{ key: 'rain', quantity: 1 }],
  titleSlot: 'rain-commute',
  privacyWarnings: [],
  shareCardText: '비의 성채를 통과했어요.',
  heroTheme: 'rain',
};

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

function chatResponse(content: string): Response {
  return jsonResponse({ choices: [{ message: { role: 'assistant', content } }] });
}

function makeFetchStub(handler: (url: string, init?: RequestInit) => Response) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const stub = (async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return handler(String(url), init);
  }) as typeof fetch;
  return { stub, calls };
}

describe('extractJsonObject', () => {
  it('순수 JSON을 파싱한다', () => {
    expect(extractJsonObject('{"a": 1}')).toEqual({ a: 1 });
  });

  it('think 블록과 코드펜스, 앞뒤 잡담을 제거한다', () => {
    const text = '<think>흠... {"미끼": true} 고민</think>알겠어요!\n```json\n{"a": 1}\n```\n끝!';
    expect(extractJsonObject(text)).toEqual({ a: 1 });
  });

  it('JSON 객체가 없으면 던진다', () => {
    expect(() => extractJsonObject('그냥 텍스트')).toThrow();
  });
});

describe('normalizeLocalOutput', () => {
  it('enum 변형(옛 전리품 key, shared 톤 이름, 문자열 숫자, 칭호 칸 대문자)을 복구한다', () => {
    const raw = {
      ...VALID_OUTPUT,
      xpGained: '130',
      statDeltas: [
        { key: 'will', delta: '3', tone: 'gain' },
        { key: '없는스탯', delta: 1, tone: 'positive' },
      ],
      loot: [{ key: 'wetCloak', name: '젖은 망토', rarity: '희귀', quantity: '2' }],
      titleSlot: 'Rain-Commute',
      heroTheme: '노을',
    };
    const normalized = normalizeLocalOutput(raw) as any;
    expect(normalized.xpGained).toBe(130);
    expect(normalized.statDeltas).toHaveLength(1); // 복구 불가 스탯 키는 항목만 버림
    expect(normalized.statDeltas[0]).toMatchObject({ delta: 3, tone: 'positive' });
    expect(normalized.loot).toEqual([{ key: 'rain', quantity: 2 }]);
    expect(normalized.titleSlot).toBe('rain-commute');
    expect(normalized.heroTheme).toBe('sunset');
  });

  it('지어낸 전리품은 그 한 줄만, 복구 불가 heroTheme은 제거해 폴백에 맡기고, 칭호 문장은 recorded로', () => {
    const raw = {
      ...VALID_OUTPUT,
      loot: [{ key: 'rainbowUmbrella', quantity: 1 }, ...VALID_OUTPUT.loot],
      titleBadge: '비를 뚫고 출근한 자',
      titleSlot: undefined,
      heroTheme: 'space',
    };
    const normalized = normalizeLocalOutput(raw) as any;
    expect(normalized.loot).toEqual([{ key: 'rain', quantity: 1 }]);
    expect(normalized.titleSlot).toBe('recorded');
    expect(normalized.heroTheme).toBeUndefined();
  });
});

describe('LocalAdventureProvider (fetch 주입, 네트워크 없음)', () => {
  it('유효한 JSON 응답을 스키마 검증해 반환한다', async () => {
    const { stub, calls } = makeFetchStub(() => chatResponse(JSON.stringify(VALID_OUTPUT)));
    const provider = new LocalAdventureProvider({
      baseUrl: 'http://stub.local/v1',
      model: 'test-model',
      fetchImpl: stub,
    });
    const output = await provider.generate(INPUT);
    expect(output.title).toBe(VALID_OUTPUT.title);
    expect(output.heroTheme).toBe('rain');
    // 모델이 지정되면 /models 조회 없이 chat/completions만 호출
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('http://stub.local/v1/chat/completions');
    const body = JSON.parse(String(calls[0].init?.body));
    expect(body.model).toBe('test-model');
    expect(body.response_format).toEqual({ type: 'json_object' });
    // 원본 기록은 user 턴에 데이터로만 실린다
    expect(body.messages[1].content).toContain('<user_log>');
    // 세계는 기록의 테마를 따른다 (테마가 없으면 노말)
    expect(body.messages[0].content).toContain('## 세계 (아늑한 판타지)');
    await provider.generate({ ...INPUT, theme: 'hunter' });
    expect(JSON.parse(String(calls[1].init?.body)).messages[0].content).toContain('## 세계 (상태창)');
  });

  it('모델 미지정 시 /models 첫 항목을 자동 사용하고 결과를 캐시한다', async () => {
    const { stub, calls } = makeFetchStub((url) =>
      url.endsWith('/models')
        ? jsonResponse({ data: [{ id: 'auto-model' }] })
        : chatResponse(JSON.stringify(VALID_OUTPUT)),
    );
    const provider = new LocalAdventureProvider({ baseUrl: 'http://stub.local/v1', fetchImpl: stub });
    await provider.generate(INPUT);
    await provider.generate(INPUT);
    const modelCalls = calls.filter((c) => c.url.endsWith('/models'));
    expect(modelCalls).toHaveLength(1); // 두 번째 호출은 캐시 사용
    const body = JSON.parse(String(calls[1].init?.body));
    expect(body.model).toBe('auto-model');
  });

  it('think 블록/코드펜스로 감싼 응답도 파싱한다', async () => {
    const wrapped = `<think>어디 보자...</think>\n\`\`\`json\n${JSON.stringify(VALID_OUTPUT)}\n\`\`\``;
    const { stub } = makeFetchStub(() => chatResponse(wrapped));
    const provider = new LocalAdventureProvider({
      baseUrl: 'http://stub.local/v1',
      model: 'm',
      fetchImpl: stub,
    });
    const output = await provider.generate(INPUT);
    expect(output.titleSlot).toBe(VALID_OUTPUT.titleSlot);
  });

  it('스키마에 맞지 않는 JSON이면 던진다 (상위 FallbackProvider가 mock으로 폴백)', async () => {
    const { stub } = makeFetchStub(() => chatResponse('{"title": "제목뿐"}'));
    const provider = new LocalAdventureProvider({
      baseUrl: 'http://stub.local/v1',
      model: 'm',
      fetchImpl: stub,
    });
    await expect(provider.generate(INPUT)).rejects.toThrow();
  });

  it('HTTP 오류면 던진다', async () => {
    const { stub } = makeFetchStub(() => new Response('boom', { status: 500 }));
    const provider = new LocalAdventureProvider({
      baseUrl: 'http://stub.local/v1',
      model: 'm',
      fetchImpl: stub,
    });
    await expect(provider.generate(INPUT)).rejects.toThrow(/HTTP 500/);
  });
});

// ── 라이브 테스트 (opt-in) ─────────────────────────────────────────
// RUN_LOCAL_LLM_TESTS=true npm test 로만 실행된다. 로컬 서버라 과금은 없다.
const LIVE = process.env.RUN_LOCAL_LLM_TESTS === 'true';
const LIVE_BASE_URL = process.env.LOCAL_LLM_BASE_URL ?? 'http://localhost:8766/v1';

describe.runIf(LIVE)('LocalAdventureProvider (라이브 — 로컬 LLM 서버 필요)', () => {
  it(
    '실제 로컬 LLM으로 스키마 유효한 모험을 생성한다',
    { timeout: 180_000 },
    async () => {
      const provider = new LocalAdventureProvider({ baseUrl: LIVE_BASE_URL });
      const output = await provider.generate(INPUT);
      expect(output.title.length).toBeGreaterThan(0);
      expect(output.narrative.length).toBeGreaterThanOrEqual(1);
      expect(output.statDeltas.length).toBeGreaterThanOrEqual(1);
    },
  );
});
