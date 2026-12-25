import { describe, expect, it } from 'vitest';

import { LOCAL_JSON_FORMAT_INSTRUCTIONS } from '../src/llm/localProvider.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { ADVENTURE_COMMON_PROMPT } from '../src/llm/prompts/adventureGenerationPrompt.js';
import { NORMAL_THEME } from '../../packages/shared/src/index.js';
import { adventureGenerationOutputSchema, outputToAdventureResult } from '../src/llm/provider.js';
import { SEND_OK } from './aiConsentHelper.js';

const CANONICAL_INPUT = {
  rawText: '비 맞으면서 출근하고 회의 3개, 저녁엔 헬스장 갔어요',
  moodTags: ['workout'],
  activityTags: [],
  date: '2026-07-02',
  locale: 'ko-KR' as const,
  profile: { displayName: '모험가', level: 12, className: '탐험가', streakDays: 7 },
  stillOverseas: SEND_OK,
};

describe('MockAdventureProvider', () => {
  it('대표 예시 입력을 스펙대로 변환한다 (API 키 없이)', async () => {
    const provider = new MockAdventureProvider();
    const output = await provider.generate(CANONICAL_INPUT);

    expect(output.title).toBe('비의 성채를 통과한 견습 기사');
    expect(output.titleSlot).toBe('rain-commute');
    expect(output.heroTheme).toBe('rain');
    expect(output.statDeltas.map((d) => `${d.key}+${d.delta}`)).toEqual([
      'health+2',
      'will+3',
      'fatigue+4',
    ]);
    expect(output.statDeltas.find((d) => d.key === 'fatigue')?.tone).toBe('fatigue');
    // 이름은 출력에 없다 — 칸만 고르고 이름은 그 기록의 테마로 채운다
    // "저녁엔 헬스장"의 저녁은 때 낱말이라 식사가 아니다 (회복 +1·식사 전리품 없음, mealTime.test.ts)
    expect(output.loot).toEqual([
      { key: 'rain', quantity: 1 },
      { key: 'meeting', quantity: 1 },
      { key: 'workout', quantity: 1 },
      { key: 'commute', quantity: 1 },
    ]);
  });

  it('같은 입력에 항상 같은 출력을 낸다 (결정성)', async () => {
    const provider = new MockAdventureProvider();
    const a = await provider.generate(CANONICAL_INPUT);
    const b = await provider.generate(CANONICAL_INPUT);
    expect(a).toEqual(b);
  });

  it('출력 → shared AdventureResult 매핑이 칸에 그 기록 테마의 이름을 채운다', async () => {
    const provider = new MockAdventureProvider();
    const output = await provider.generate(CANONICAL_INPUT);
    const result = outputToAdventureResult({
      output,
      theme: NORMAL_THEME,
      id: 'adv-1',
      entryId: 'entry-1',
      date: CANONICAL_INPUT.date,
    });
    const cloak = result.loot.find((l) => l.id === 'rain');
    expect(cloak?.name).toBe('젖은 망토');
    expect(cloak?.icon).toBe('🧥');
    expect(cloak?.flavorText).toContain('망토');
    expect(result.themeId).toBe('normal');
    expect(result.titleSlot).toBe('rain-commute');
    expect(result.titleBadge).toBe('비를 뚫고 출근한 자');
    expect(result.statDeltas.map((d) => `${d.label}+${d.delta}`)).toEqual(['체력+2', '의지+3', '피로도+4']);
    expect(result.statDeltas.map((d) => d.tone)).toEqual(['gain', 'gain', 'effort']);
  });

  it('1 미만 delta는 +1로 뒤집지 않고 버린다 (12시간 잔 날 피로도 −5 회귀)', () => {
    const result = outputToAdventureResult({
      output: {
        title: '달잠의 숲에서 보낸 긴 밤',
        subtitle: '테스트',
        narrative: ['푹 잤어요.'],
        statDeltas: [
          { key: 'health', delta: 4, tone: 'positive' },
          { key: 'recovery', delta: 6, tone: 'neutral' }, // 5 초과 → 5
          { key: 'fatigue', delta: -5, tone: 'fatigue' }, // 피로가 풀림 → 버림
          { key: 'emotion', delta: -2, tone: 'positive' },
          { key: 'will', delta: 0, tone: 'positive' },
          { key: 'luck', delta: 0.4, tone: 'positive' },
        ],
        xpGained: 100,
        currencyGained: 100,
        loot: [],
        titleSlot: 'rest',
        privacyWarnings: [],
        shareCardText: '테스트',
      },
      theme: NORMAL_THEME,
      id: 'adv-neg',
      entryId: 'entry-neg',
      date: '2026-12-03',
    });
    expect(result.statDeltas).toEqual([
      { key: 'health', label: '체력', delta: 4, tone: 'gain' },
      { key: 'recovery', label: '회복', delta: 5, tone: 'gentle' },
    ]);
  });

  it('프롬프트가 delta를 1~5 양수로만 쓰라고 명시한다', () => {
    expect(ADVENTURE_COMMON_PROMPT).toContain('delta는 1~5 사이의 양의 정수만');
    expect(LOCAL_JSON_FORMAT_INSTRUCTIONS).toContain('delta는 1~5 정수만');
  });

  it('지어낸 전리품·칭호는 스키마에서 걸리고(칸 enum), 겹친 칸은 한 번만, 보상 상한은 지킨다', () => {
    const invented = {
      title: '테스트',
      subtitle: '테스트',
      narrative: ['하루가 이야기가 되었어요.'],
      statDeltas: [{ key: 'emotion', delta: 1, tone: 'positive' }],
      xpGained: 9999,
      currencyGained: 1,
      loot: [{ key: 'brandNewItem', quantity: 1 }],
      titleSlot: 'cafe',
      privacyWarnings: [],
      shareCardText: '테스트',
    };
    expect(adventureGenerationOutputSchema.safeParse(invented).success).toBe(false);
    expect(adventureGenerationOutputSchema.safeParse({ ...invented, loot: [], titleSlot: '테스트의 칭호' }).success).toBe(
      false,
    );

    const result = outputToAdventureResult({
      output: adventureGenerationOutputSchema.parse({
        ...invented,
        loot: [
          { key: 'cafe', quantity: 1 },
          { key: 'cafe', quantity: 2 },
          { key: 'study', quantity: 20 },
        ],
      }),
      theme: NORMAL_THEME,
      id: 'adv-2',
      entryId: 'entry-2',
      date: '2026-07-05',
    });
    expect(result.loot.map((l) => [l.id, l.name, l.quantity])).toEqual([
      ['cafe', '커피의 성배', 1],
      ['study', '지혜의 깃펜', 9],
    ]);
    expect(result.loot[0].rarity).toBe(1); // 칸 id는 그 칸의 첫 ★1 — 별은 저장 직전에 굴린다
    expect(result.titleBadge).toBe('성배의 감별사');
    expect(result.xpGained).toBe(300); // 서버 상한
  });
});
