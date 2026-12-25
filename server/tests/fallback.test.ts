import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { FallbackProvider, libraryThenMock } from '../src/llm/index.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import {
  type AdventureGenerationInput,
  adventureGenerationOutputSchema,
  type AdventureGenerationProvider,
  generateAdventure,
  type ProviderName,
} from '../src/llm/provider.js';
import { REAL_RECIPIENTS, SEND_OK } from './aiConsentHelper.js';

/**
 * 프로바이더 넘김(FallbackProvider, src/llm/index.ts)의 계약 — 앞이 무엇을 던져도 뒤가 이야기를 쓴다.
 * OpenAI·번역 묶음까지 이은 전체 흐름은 aiOutage.test.ts. 네트워크·과금 없음.
 */

const INPUT: AdventureGenerationInput = {
  rawText: '비 맞으면서 출근하고 회의 3개, 저녁엔 헬스장 갔어요',
  moodTags: ['workout'],
  activityTags: [],
  date: '2026-07-02',
  locale: 'ko-KR',
  profile: { displayName: '모험가', level: 12, className: '탐험가', streakDays: 7 },
  stillOverseas: SEND_OK,
};

/** 늘 던지는 프로바이더 */
function failing(error: unknown, options: { name?: ProviderName; storyOnly?: boolean } = {}) {
  const provider = {
    name: options.name ?? ('openai' as const),
    storyOnly: options.storyOnly,
    recipients: REAL_RECIPIENTS[options.name ?? 'openai'],
    calls: 0,
    async generate(): Promise<never> {
      provider.calls += 1;
      throw error;
    },
  };
  return provider satisfies AdventureGenerationProvider;
}

function zodError(): z.ZodError {
  const parsed = z.object({ title: z.string() }).safeParse({ title: 123 });
  if (parsed.success) throw new Error('검증이 통과하면 안 된다');
  return parsed.error;
}

// 넘김 로그는 시험 출력에 쏟지 않는다
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('FallbackProvider', () => {
  it.each([
    ['Error', new Error('boom')],
    ['ZodError', zodError()],
    ['Error가 아닌 값', 'boom'],
    ['undefined', undefined],
  ])('앞이 %s를 던지면 뒤가 쓴 이야기를 그대로 준다', async (_name, error) => {
    const mock = new MockAdventureProvider();
    const primary = failing(error);
    const { output, generatedBy } = await new FallbackProvider(primary, mock).generateWithSource(INPUT);
    expect(primary.calls).toBe(1); // 같은 기록으로 다시 부르지 않는다 (과금·기다림)
    expect(output).toEqual(await mock.generate(INPUT));
    expect(() => adventureGenerationOutputSchema.parse(output)).not.toThrow();
    // 감싼 쪽(openai)이 아니라 실제로 쓴 쪽을 적는다
    expect(generatedBy).toBe('mock');
  });

  it('앞이 되면 뒤를 부르지 않는다', async () => {
    const fallback = failing(new Error('불리면 안 된다'), { name: 'mock' });
    const { generatedBy } = await new FallbackProvider(new MockAdventureProvider(), fallback).generateWithSource(INPUT);
    expect(generatedBy).toBe('mock');
    expect(fallback.calls).toBe(0);
  });

  it('겹쳐 감싸도 맨 끝에서 쓴 프로바이더 이름이 남는다', async () => {
    const chain = new FallbackProvider(
      failing(new Error('openai')),
      new FallbackProvider(failing(new Error('묶음에 없음'), { name: 'library' }), new MockAdventureProvider()),
    );
    expect(chain.name).toBe('openai');
    expect((await generateAdventure(chain, INPUT)).generatedBy).toBe('mock');
  });

  it('뒤까지 던지면 던진다 — 그래서 맨 끝은 늘 mock이어야 한다', async () => {
    const chain = new FallbackProvider(failing(new Error('앞')), failing(new Error('뒤'), { name: 'library' }));
    await expect(chain.generate(INPUT)).rejects.toThrow('뒤');
  });

  it('storyOnly는 둘 다 이야기만 쓸 때만 — 아니면 보상을 먼저 보낼 수 없다', () => {
    const mock = new MockAdventureProvider();
    expect(new FallbackProvider(failing(null, { storyOnly: true }), mock).storyOnly).toBe(true);
    expect(new FallbackProvider(failing(null, { name: 'claude' }), mock).storyOnly).toBe(false);
    expect(new FallbackProvider(mock, failing(null, { name: 'claude' })).storyOnly).toBe(false);
  });
});

describe('libraryThenMock', () => {
  it('번역 묶음 파일이 깨져 있어도 키워드 엔진이 쓴다', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'haru-library-broken-'));
    mkdirSync(path.join(dir, 'normal'));
    writeFileSync(path.join(dir, 'normal', 'library.jsonl'), '{"id":"normal-1","theme":"nor');
    const chain = libraryThenMock(dir);
    // 한 번 실패한 뒤의 기록도 같다
    for (let i = 0; i < 2; i++) expect((await generateAdventure(chain, INPUT)).generatedBy).toBe('mock');
  });
});
