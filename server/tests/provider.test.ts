import { describe, expect, it } from 'vitest';

import { LOCAL_JSON_FORMAT_INSTRUCTIONS } from '../src/llm/localProvider.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { ADVENTURE_SYSTEM_PROMPT } from '../src/llm/prompts/adventureGenerationPrompt.js';
import { outputToAdventureResult } from '../src/llm/provider.js';

const CANONICAL_INPUT = {
  rawText: '비 맞으면서 출근하고 회의 3개, 저녁엔 헬스장 갔어요',
  moodTags: ['workout'],
  activityTags: [],
  date: '2026-07-02',
  locale: 'ko-KR' as const,
  profile: { displayName: '모험가', level: 12, className: '탐험가', streakDays: 7 },
};

describe('MockAdventureProvider', () => {
  it('대표 예시 입력을 스펙대로 변환한다 (API 키 없이)', async () => {
    const provider = new MockAdventureProvider();
    const output = await provider.generate(CANONICAL_INPUT);

    expect(output.title).toBe('비의 성채를 통과한 견습 기사');
    expect(output.titleBadge).toBe('비를 뚫고 출근한 자');
    expect(output.heroTheme).toBe('rain');
    expect(output.statDeltas.map((d) => `${d.label}+${d.delta}`)).toEqual([
      '체력+2',
      '의지+3',
      '회복+1',
      '피로도+4',
    ]);
    expect(output.statDeltas.find((d) => d.key === 'fatigue')?.tone).toBe('fatigue');
    expect(output.loot.map((l) => l.name)).toEqual([
      '젖은 망토',
      '회의의 룬 조각',
      '김밥의 회복 두루마리',
      '근력의 불씨',
    ]);
    expect(output.loot.map((l) => l.key)).toEqual([
      'wetCloak',
      'meetingRune',
      'gimbapScroll',
      'strengthEmber',
    ]);
  });

  it('같은 입력에 항상 같은 출력을 낸다 (결정성)', async () => {
    const provider = new MockAdventureProvider();
    const a = await provider.generate(CANONICAL_INPUT);
    const b = await provider.generate(CANONICAL_INPUT);
    expect(a).toEqual(b);
  });

  it('출력 → shared AdventureResult 매핑이 카탈로그 아이템을 복원한다', async () => {
    const provider = new MockAdventureProvider();
    const output = await provider.generate(CANONICAL_INPUT);
    const result = outputToAdventureResult({
      output,
      record: CANONICAL_INPUT,
      id: 'adv-1',
      entryId: 'entry-1',
      date: CANONICAL_INPUT.date,
    });
    const cloak = result.loot.find((l) => l.id === 'wet-cloak');
    expect(cloak?.icon).toBe('🧥');
    expect(cloak?.flavorText).toContain('망토');
    expect(result.statDeltas.map((d) => d.tone)).toEqual(['gain', 'gain', 'gentle', 'effort']);
  });

  it('1 미만 delta는 +1로 뒤집지 않고 버린다 (12시간 잔 날 피로도 −5 회귀)', () => {
    const result = outputToAdventureResult({
      output: {
        title: '달잠의 숲에서 보낸 긴 밤',
        subtitle: '테스트',
        narrative: ['푹 잤어요.'],
        statDeltas: [
          { key: 'health', label: '체력', delta: 4, tone: 'positive' },
          { key: 'recovery', label: '회복', delta: 6, tone: 'neutral' }, // 5 초과 → 5
          { key: 'fatigue', label: '피로도', delta: -5, tone: 'fatigue' }, // 피로가 풀림 → 버림
          { key: 'emotion', label: '감성', delta: -2, tone: 'positive' },
          { key: 'will', label: '의지', delta: 0, tone: 'positive' },
          { key: 'luck', label: '행운', delta: 0.4, tone: 'positive' },
        ],
        xpGained: 100,
        currencyGained: 100,
        loot: [],
        titleBadge: '테스트',
        privacyWarnings: [],
        shareCardText: '테스트',
      },
      record: { rawText: '12시간 푹 잤어요', moodTags: [], activityTags: [] },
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
    expect(ADVENTURE_SYSTEM_PROMPT).toContain('delta는 1~5 사이의 양의 정수만');
    expect(LOCAL_JSON_FORMAT_INSTRUCTIONS).toContain('delta는 1~5 정수만');
  });

  it('모르는 loot key는 카탈로그 아이템으로 바꾸고 보상 상한은 지킨다', () => {
    const result = outputToAdventureResult({
      output: {
        title: '테스트',
        subtitle: '테스트',
        narrative: ['하루가 이야기가 되었어요.'],
        statDeltas: [{ key: 'emotion', label: '감성', delta: 1, tone: 'positive' }],
        xpGained: 9999, // 상한 클램프 확인
        currencyGained: 1,
        loot: [
          {
            key: 'brandNewItem',
            name: '새로운 보물',
            description: '테스트',
            rarity: 'legendary',
            quantity: 1,
            flavorText: '테스트',
          },
        ],
        titleBadge: '테스트의 칭호',
        privacyWarnings: [],
        shareCardText: '테스트',
      },
      record: { rawText: '오늘은 카페에서 책을 읽었어요', moodTags: [], activityTags: [] },
      id: 'adv-2',
      entryId: 'entry-2',
      date: '2026-07-05',
    });
    // 카페 → 커피의 성배. 지어낸 legendary 등급은 따라오지 않는다
    expect(result.loot.map((l) => l.id)).toEqual(['coffee-grail']);
    expect(result.loot[0].rarity).toBe(3);
    expect(result.xpGained).toBe(300); // 서버 상한
  });
});
