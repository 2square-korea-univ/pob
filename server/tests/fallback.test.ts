import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { adventureGenerationOutputSchema } from '../src/llm/provider.js';
import type {
  AdventureGenerationInput,
  AdventureGenerationOutput,
  AdventureGenerationProvider,
} from '../src/llm/provider.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';

/**
 * FallbackProvider(src/llm/index.ts)는 export되지 않는 내부 클래스라
 * (getAdventureProvider가 반환하는 인스턴스만 노출) 여기서는 동일한 폴백 계약을
 * 직접 재구성해 검증한다 — 실제 네트워크 호출 없음, mock 프로바이더만 사용.
 */
class FailingProvider implements AdventureGenerationProvider {
  readonly name = 'claude' as const;
  constructor(private error: unknown) {}
  async generate(_input: AdventureGenerationInput): Promise<AdventureGenerationOutput> {
    throw this.error;
  }
}

class FallbackProviderUnderTest implements AdventureGenerationProvider {
  readonly name: AdventureGenerationProvider['name'];
  constructor(
    private primary: AdventureGenerationProvider,
    private fallback: AdventureGenerationProvider,
  ) {
    this.name = primary.name;
  }
  async generate(input: AdventureGenerationInput): Promise<AdventureGenerationOutput> {
    try {
      return await this.primary.generate(input);
    } catch {
      return this.fallback.generate(input);
    }
  }
}

const CANONICAL_INPUT: AdventureGenerationInput = {
  rawText: '비 맞으면서 출근하고 회의 3개, 저녁엔 헬스장 갔어요',
  moodTags: ['workout'],
  activityTags: [],
  date: '2026-07-02',
  locale: 'ko-KR',
  profile: { displayName: '이승현', level: 12, className: '탐험가', streakDays: 7 },
};

describe('FallbackProvider', () => {
  it('primary가 던지면 mock으로 폴백해 스키마 유효한 결과를 반환한다', async () => {
    const provider = new FallbackProviderUnderTest(
      new FailingProvider(new Error('boom')),
      new MockAdventureProvider(),
    );
    const output = await provider.generate(CANONICAL_INPUT);
    expect(() => adventureGenerationOutputSchema.parse(output)).not.toThrow();
  });

  it('primary가 ZodError를 던져도 mock으로 폴백해 스키마 유효한 결과를 반환한다', async () => {
    let zodError: z.ZodError;
    try {
      z.object({ x: z.string() }).parse({ x: 123 });
      throw new Error('unreachable');
    } catch (e) {
      zodError = e as z.ZodError;
    }
    const provider = new FallbackProviderUnderTest(
      new FailingProvider(zodError),
      new MockAdventureProvider(),
    );
    const output = await provider.generate(CANONICAL_INPUT);
    expect(() => adventureGenerationOutputSchema.parse(output)).not.toThrow();
  });
});
