import { describe, expect, it } from 'vitest';

import { type DailyEntry, extractActivities, generateAdventureFromEntry, NORMAL_THEME } from '../../packages/shared/src/index.js';

/**
 * "점심", "저녁"은 때 낱말이다 — 다른 활동 낱말이 있으면 그때 한 일이 주인공이고 식사가 아니다
 * (2026-12-09 점검: "점심에 회사 근처 산책 30분"에 김밥 전리품과 "따뜻한 한 끼" 서사가 나왔다).
 */

const ids = (text: string) => extractActivities(text, []).map((h) => h.id);

const entry = (rawText: string): DailyEntry => ({
  id: 'e1',
  date: '2026-12-09',
  rawText,
  moodTags: [],
  activityTags: [],
  attachments: [],
  visibility: 'private',
  createdAt: '2026-12-09T03:00:00Z',
});

describe('때 낱말보다 활동 낱말', () => {
  it.each([
    ['점심에 회사 근처 산책 30분'],
    ['저녁에 스트레칭 20분'],
    ['저녁엔 헬스장 갔어요'],
    ['점심시간에 동료랑 카페'],
    ['저녁에 통기타 연습 30분'],
  ])('"%s"는 식사가 아니다', (text) => {
    expect(ids(text)).not.toContain('meal');
  });

  it('산책·스트레칭 기록에 식사 전리품이 떨어지지 않는다', () => {
    for (const text of ['점심에 회사 근처 산책 30분', '저녁에 스트레칭 20분']) {
      const r = generateAdventureFromEntry(entry(text), { streakDays: 0 }, NORMAL_THEME);
      expect(r.loot.map((l) => l.id), text).not.toContain('meal');
      expect(r.narrative.join(' '), text).not.toContain('한 끼');
    }
  });
});

describe('먹은 기록은 그대로 식사', () => {
  it.each([
    ['맛있는 저녁 먹고 산책했어요'],
    ['오늘아침에 출근하는데 지하철이 막혔고 점심은 국밥먹엇고'],
    ['면접 떨어졌다. 그래도 저녁은 챙겨 먹음'],
    ['저녁밥 든든하게'],
    ['점심 드시고 오셨어요?'],
    ['점심은 회사 앞 국수'],
    ['저녁에 파스타 만들었다'],
    ['김밥 한 줄'],
  ])('"%s"는 식사다', (text) => {
    expect(ids(text)).toContain('meal');
  });

  it('때 낱말만 있고 다른 활동이 없으면 식사로 본다 (예전과 같다)', () => {
    expect(ids('오늘 점심')).toEqual(['meal']);
  });
});
