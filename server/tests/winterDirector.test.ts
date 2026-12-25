import { describe, expect, it } from 'vitest';

import { feelingOfMood, feelingOnTap, react, type Progress } from '../../src/components/wardrobe/director';

type Step = Omit<Progress, 'who'> & { who?: string };
const play = (steps: Step[]) => {
  const [first, ...rest] = steps.map((step): Progress => ({ who: 'me', ...step }));
  let seen = first;
  return rest.map((step) => {
    const { progress, feeling } = react(seen, step);
    seen = progress;
    return feeling;
  });
};

describe('겨울옷 감정 신호', () => {
  it('기록 결과를 닫으면 뿌듯, 늦게 온 보상으로 레벨이 오르면 기쁨', () => {
    expect(play([
      { openRecord: undefined, level: 2 },
      { openRecord: 'a', level: 2 },
      { openRecord: undefined, level: 2 },
      { openRecord: undefined, level: 3 },
      { openRecord: undefined, level: 4 },
    ])).toEqual([null, 'proud', 'joy', null]);
  });

  it('기록 없이 바뀐 레벨과 결과를 여는 순간에는 반응하지 않는다', () => {
    expect(play([
      { openRecord: undefined, level: 1 },
      { openRecord: undefined, level: 12 },
      { openRecord: 'a', level: 12 },
      { openRecord: 'b', level: 12 },
    ])).toEqual([null, null, null]);
    expect(play([{ openRecord: 'a', level: 2 }, { openRecord: undefined, level: 3 }])).toEqual(['joy']);
  });

  it('오프라인으로 켜서 기록한 뒤 이어지면, 원래 있던 레벨이 아니라 그 기록으로 오른 레벨에 기뻐한다', () => {
    expect(play([
      { who: 'offline', openRecord: 'a', level: 1 },
      { who: 'offline', openRecord: undefined, level: 1 },
      { openRecord: undefined, level: 8 },
      { openRecord: undefined, level: 9 },
    ])).toEqual(['proud', null, 'joy']);
  });

  it('누르면 별핀 친구는 반기고, 지친 모습만 피곤함이 이어진다', () => {
    expect([feelingOnTap(0), feelingOnTap(1)]).toEqual(['joy', 'greet']);
    expect((['lively', 'recover', 'full', 'rest', 'stiff', 'tired'] as const).map(feelingOfMood))
      .toEqual([null, null, null, null, 'tired', 'tired']);
  });
});
