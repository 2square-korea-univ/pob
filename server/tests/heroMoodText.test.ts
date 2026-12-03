import { describe, expect, it } from 'vitest';

import {
  HERO_MOOD_COPY,
  HeroRecord,
  computeHeroMood,
  exercisePhrase,
  moodReasonLine,
  relativeDayWord,
} from '../../packages/shared/src/index.js';

const TODAY = '2026-12-03';

function ago(n: number): string {
  return new Date(Date.UTC(2026, 11, 3 - n)).toISOString().slice(0, 10);
}

let seq = 0;
function rec(daysAgo: number, rawText: string): HeroRecord {
  seq += 1;
  return { id: `t${seq}`, date: ago(daysAgo), rawText };
}

describe('relativeDayWord', () => {
  it('오늘·어제·그저께·n일 전', () => {
    expect(relativeDayWord(ago(0), TODAY)).toBe('오늘');
    expect(relativeDayWord(ago(1), TODAY)).toBe('어제');
    expect(relativeDayWord(ago(2), TODAY)).toBe('그저께');
    expect(relativeDayWord(ago(5), TODAY)).toBe('5일 전');
  });
});

describe('exercisePhrase (운동 한 줄 → 짧은 이름)', () => {
  it('거리와 장소가 있으면 "장소 거리"', () => {
    expect(exercisePhrase('퇴근하고 한강에서 5km 뛰었다')).toBe('한강 5km');
  });
  it('장소 없이 거리만 있으면 "움직임 거리"', () => {
    expect(exercisePhrase('아침에 3.5km 달렸다')).toBe('뛴 3.5km');
  });
  it('시간이 있으면 "움직임 시간", 움직임을 모르면 "운동 시간"', () => {
    expect(exercisePhrase('점심 먹고 회사 근처 20분 걸었다')).toBe('걸은 20분');
    expect(exercisePhrase('헬스 30분')).toBe('운동 30분');
  });
  it('양이 없으면 움직임 이름, 그것도 모르면 "운동"', () => {
    expect(exercisePhrase('저녁에 동네 산책')).toBe('산책');
    expect(exercisePhrase('헬스장 다녀옴')).toBe('운동');
  });
});

describe('moodReasonLine (모습 태그 옆 한 줄)', () => {
  it('개운한 회복이면 오늘 운동 덕분이라고 말한다', () => {
    const records = [rec(1, '오늘도 야근'), rec(2, '야근하고 김밥'), rec(0, '퇴근하고 한강에서 5km 뛰었다')];
    const r = computeHeroMood({ records, today: TODAY });
    expect(r.mood).toBe('recover');
    expect(moodReasonLine(r, TODAY)).toBe('오늘 한강 5km 덕분이에요');
  });

  it('지쳐 있음은 까닭(야근)을 짚지 않고 돌아오는 길만 보여 준다', () => {
    const r = computeHeroMood({ records: [rec(0, '오늘도 야근'), rec(1, '야근하고 김밥')], today: TODAY });
    expect(r.mood).toBe('tired');
    const line = moodReasonLine(r, TODAY);
    expect(line).toBe(HERO_MOOD_COPY.tired.wayBack);
    expect(line).not.toMatch(/야근|회의|업무/);
  });

  it('기록이 없으면 푹 쉬는 중의 돌아오는 길', () => {
    const r = computeHeroMood({ records: [], today: TODAY });
    expect(moodReasonLine(r, TODAY)).toBe(HERO_MOOD_COPY.rest.wayBack);
  });
});
