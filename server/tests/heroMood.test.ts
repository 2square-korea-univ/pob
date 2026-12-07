import { describe, expect, it } from 'vitest';

import {
  HERO_MOOD_COPY,
  HERO_MOODS,
  HeroRecord,
  STARTER_RECORD_TAG,
  classifyRecord,
  computeHeroMood,
  computeHeroMoodChange,
  isStarterRecord,
} from '../../packages/shared/src/index.js';

const TODAY = '2026-12-03';

/** n일 전 날짜 (TODAY 기준) */
function ago(n: number): string {
  const d = new Date(Date.UTC(2026, 11, 3 - n));
  return d.toISOString().slice(0, 10);
}

let seq = 0;
function rec(daysAgo: number, rawText: string, extra: Partial<HeroRecord> = {}): HeroRecord {
  seq += 1;
  return { id: `r${seq}`, date: ago(daysAgo), rawText, ...extra };
}

describe('classifyRecord (키워드 분류 — Jev로 바꿀 자리)', () => {
  it('시안 일지의 한 줄들을 운동·식사·업무·휴식으로 나눈다', () => {
    expect(classifyRecord(rec(0, '퇴근하고 한강에서 5km 뛰었다')).kinds).toContain('exercise');
    expect(classifyRecord(rec(0, '점심 먹고 회사 근처 20분 걸었다')).kinds).toEqual(
      expect.arrayContaining(['exercise', 'meal']),
    );
    expect(classifyRecord(rec(0, '오늘도 야근, 집에 오니 11시 반')).kinds).toContain('work');
    expect(classifyRecord(rec(0, '회의만 여섯 시간, 허리가 뻐근')).kinds).toContain('work');
    expect(classifyRecord(rec(0, '하루 종일 집에서 뒹굴었다')).kinds).toContain('rest');
  });

  it('출퇴근만으로는 업무로 보지 않는다', () => {
    expect(classifyRecord(rec(0, '퇴근하고 한강에서 5km 뛰었다')).kinds).not.toContain('work');
  });

  it('"배부르게", "야식"처럼 직접 쓴 말만 든든으로 본다', () => {
    expect(classifyRecord(rec(0, '야식으로 치킨 먹었다')).hearty).toBe(true);
    expect(classifyRecord(rec(0, '점심 먹고 산책')).hearty).toBe(false);
  });

  it('운동 칩 태그도 운동으로 본다', () => {
    expect(classifyRecord(rec(0, '오늘 한 일', { tags: ['workout'] })).kinds).toContain('exercise');
  });
});

describe('computeHeroMood (여섯 모습 규칙)', () => {
  it('기록이 없으면 푹 쉬는 중', () => {
    const r = computeHeroMood({ records: [], today: TODAY });
    expect(r).toMatchObject({ mood: 'rest', rule: 'no-records' });
  });

  it('마지막 기록 뒤 3일 넘게 지나면 푹 쉬는 중, 3일째까지는 아니다', () => {
    expect(computeHeroMood({ records: [rec(4, '산책')], today: TODAY })).toMatchObject({
      mood: 'rest',
      rule: 'away',
    });
    expect(computeHeroMood({ records: [rec(3, '산책')], today: TODAY }).mood).not.toBe('rest');
  });

  it('최근 3일 기록 중 업무가 절반을 넘으면 지쳐 있음', () => {
    const records = [rec(1, '오늘도 야근, 집에 오니 11시 반'), rec(2, '야근하고 편의점 김밥으로 저녁')];
    const r = computeHeroMood({ records, today: TODAY });
    expect(r).toMatchObject({ mood: 'tired', rule: 'overwork' });
    expect(r.evidence.map((e) => e.id)).toEqual(records.map((e) => e.id));
  });

  it('업무 기록이 한 건뿐이면 지쳐 있음이 아니다 — 야근 한 번으로 바로 지치지 않는다', () => {
    const one = computeHeroMood({ records: [rec(0, '오늘도 야근, 집에 오니 11시 반')], today: TODAY });
    expect(one.mood).not.toBe('tired');
    const two = computeHeroMood({ records: [rec(0, '야근'), rec(2, '회의만 여섯 시간')], today: TODAY });
    expect(two).toMatchObject({ mood: 'tired', rule: 'overwork' });
  });

  it('스타터 팩 예시 기록은 모습 계산에서 빠진다 — 새 계정은 푹 쉬는 중으로 시작', () => {
    const starter = [
      rec(0, '퇴근하고 한강에서 5km 뛰었다', { tags: [STARTER_RECORD_TAG] }),
      rec(1, '오늘도 야근', { tags: [STARTER_RECORD_TAG] }),
      rec(2, '야근하고 김밥', { tags: [STARTER_RECORD_TAG] }),
    ];
    expect(starter.every(isStarterRecord)).toBe(true);
    expect(computeHeroMood({ records: starter, today: TODAY })).toMatchObject({ mood: 'rest', rule: 'no-records' });
    // 내 기록이 하나 생기면 그것만 본다
    const withMine = computeHeroMood({ records: [...starter, rec(0, '오늘 한 줄')], today: TODAY });
    expect(withMine.mood).toBe('lively');
    expect(withMine.facts.daysRecorded7).toBe(1);
  });

  it('업무가 딱 절반이면 지쳐 있음이 아니다', () => {
    const records = [rec(1, '야근'), rec(2, '친구랑 수다')];
    expect(computeHeroMood({ records, today: TODAY }).mood).not.toBe('tired');
  });

  it('피로도 70 이상이면 지쳐 있음', () => {
    expect(computeHeroMood({ records: [rec(0, '산책')], today: TODAY, fatigue: 70 })).toMatchObject({
      mood: 'tired',
      rule: 'high-fatigue',
    });
  });

  it('지쳐 있음 다음 날 운동하면 개운한 회복, 바로 전 모습을 함께 준다', () => {
    const records = [
      rec(1, '오늘도 야근, 집에 오니 11시 반'),
      rec(2, '야근하고 편의점 김밥으로 저녁'),
      rec(0, '퇴근하고 한강에서 5km 뛰었다'),
    ];
    const r = computeHeroMood({ records, today: TODAY });
    expect(r).toMatchObject({ mood: 'recover', rule: 'recover' });
    expect(r.previous?.mood).toBe('tired');
    expect(r.evidence.map((e) => e.rawText)).toEqual(['퇴근하고 한강에서 5km 뛰었다']);
  });

  it('개운한 회복은 그날 하루만 — 다음 날에는 다른 모습', () => {
    const records = [rec(2, '야근'), rec(3, '야근'), rec(1, '5km 뛰었다')];
    expect(computeHeroMood({ records, today: TODAY }).mood).not.toBe('recover');
  });

  it('활기 다음에 운동해도 개운한 회복이 아니다', () => {
    const records = [rec(1, '산책 20분'), rec(2, '친구랑 수다'), rec(0, '5km 뛰었다')];
    expect(computeHeroMood({ records, today: TODAY }).mood).toBe('lively');
  });

  it('최근 2일 모두 든든하게 먹었다고 쓰면 든든하고 느긋', () => {
    const records = [rec(0, '야식으로 라면'), rec(1, '고기 배부르게 먹었다')];
    expect(computeHeroMood({ records, today: TODAY })).toMatchObject({ mood: 'full', rule: 'hearty' });
  });

  it('든든한 날이 하루뿐이면 든든하고 느긋이 아니다', () => {
    const records = [rec(0, '야식으로 라면'), rec(0, '저녁도 배부르게')];
    expect(computeHeroMood({ records, today: TODAY }).mood).not.toBe('full');
  });

  it('든든하고 느긋 다음 운동하면 개운한 회복', () => {
    const records = [rec(0, '야식으로 라면'), rec(1, '고기 배부르게 먹었다'), rec(0, '산책 20분')];
    const r = computeHeroMood({ records, today: TODAY });
    expect(r.mood).toBe('recover');
    expect(r.previous?.mood).toBe('full');
  });

  it('꾸준히 기록하는데 5일 동안 운동이 없으면 찌뿌둥', () => {
    const records = [rec(0, '독서'), rec(1, '카페'), rec(2, '친구랑 수다'), rec(3, '청소'), rec(6, '산책')];
    expect(computeHeroMood({ records, today: TODAY })).toMatchObject({ mood: 'stiff', rule: 'no-exercise' });
  });

  it('찌뿌둥 다음 운동하면 개운한 회복', () => {
    const records = [rec(1, '독서'), rec(2, '카페'), rec(3, '친구랑 수다'), rec(4, '청소'), rec(0, '스트레칭 10분')];
    const r = computeHeroMood({ records, today: TODAY });
    expect(r.mood).toBe('recover');
    expect(r.previous?.mood).toBe('stiff');
  });

  it('7일 중 4일 이상 기록 + 운동 2번 + 피로도 60 미만이면 활기', () => {
    const records = [rec(0, '산책 20분'), rec(1, '카페'), rec(2, '5km 뛰었다'), rec(3, '독서')];
    expect(computeHeroMood({ records, today: TODAY, fatigue: 34 })).toMatchObject({
      mood: 'lively',
      rule: 'steady-active',
    });
    expect(computeHeroMood({ records, today: TODAY, fatigue: 65 }).rule).toBe('default');
  });

  it('겹치면 위에서부터 — 업무 과다와 든든이 함께면 지쳐 있음', () => {
    const records = [rec(0, '야근하고 야식'), rec(1, '야근하고 배부르게 먹었다')];
    expect(computeHeroMood({ records, today: TODAY }).mood).toBe('tired');
  });

  it('설정에서 업무·식사 반영을 끌 수 있다', () => {
    const work = [rec(0, '야근'), rec(1, '야근')];
    expect(computeHeroMood({ records: work, today: TODAY, useWork: false }).mood).not.toBe('tired');
    const meal = [rec(0, '야식'), rec(1, '배부르게 먹었다')];
    expect(computeHeroMood({ records: meal, today: TODAY, useMeal: false }).mood).not.toBe('full');
  });

  it('Jev 자리: 미리 나뉜 signals가 있으면 키워드 대신 그것을 쓴다', () => {
    const records: HeroRecord[] = [
      { id: 'a', date: ago(0), rawText: '야근', signals: { kinds: ['exercise'], hearty: false } },
      { id: 'b', date: ago(1), signals: { kinds: ['work'], hearty: false } },
    ];
    // b만 업무 → 1/2, 절반을 넘지 않으므로 지쳐 있음이 아니다
    expect(computeHeroMood({ records, today: TODAY }).mood).not.toBe('tired');
    const viaClassifier = computeHeroMood({
      records: [rec(0, '아무 말'), rec(1, '아무 말')],
      today: TODAY,
      classify: () => ({ kinds: ['work'], hearty: false }),
    });
    expect(viaClassifier.mood).toBe('tired');
  });

  it('앞날짜 기록은 무시한다', () => {
    expect(computeHeroMood({ records: [rec(-1, '야근')], today: TODAY }).rule).toBe('no-records');
  });

  it('입력을 바꾸지 않고, 보상 값(경험치·능력치)을 돌려주지 않는다', () => {
    const records = [rec(1, '야근'), rec(2, '야근')];
    const snapshot = JSON.stringify(records);
    const r = computeHeroMood({ records, today: TODAY, fatigue: 40 });
    expect(JSON.stringify(records)).toBe(snapshot);
    expect(Object.keys(r).sort()).toEqual(['evidence', 'facts', 'mood', 'rule']);
  });
});

describe('computeHeroMoodChange (기록 결과의 모습 바뀜)', () => {
  it('지쳐 있음에 운동 한 줄을 더하면 개운한 회복으로 바뀐다', () => {
    const records = [rec(1, '오늘도 야근'), rec(2, '야근하고 김밥')];
    const change = computeHeroMoodChange({ records, today: TODAY }, rec(0, '퇴근하고 한강에서 5km 뛰었다'));
    expect(change).toMatchObject({ changed: true, from: { mood: 'tired' }, to: { mood: 'recover' } });
  });

  it('푹 쉬는 중에서 한 줄만 남기면 바로 일어난다', () => {
    const change = computeHeroMoodChange({ records: [rec(5, '독서')], today: TODAY }, rec(0, '오늘 한 줄'));
    expect(change.from.mood).toBe('rest');
    expect(change.to.mood).toBe('lively');
  });
});

describe('HERO_MOOD_COPY (카피 톤)', () => {
  it('여섯 모습 모두 이름·돌아오는 길·움직임이 있다 (한 줄·인사·그림 설명은 테마 글 — themePacks.test.ts)', () => {
    for (const mood of HERO_MOODS) {
      const copy = HERO_MOOD_COPY[mood];
      expect(copy.name && copy.wayBack && copy.motion).toBeTruthy();
    }
  });

  it('진단·비교·낙인 표현이 없다', () => {
    const all = Object.values(HERO_MOOD_COPY)
      .flatMap((c) => Object.values(c))
      .join(' ');
    expect(all).not.toMatch(/우울|불안|진단|부족|게으|낮습니다|실패|벌칙|패널티/);
  });
});
