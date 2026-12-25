import { describe, expect, it } from 'vitest';

import {
  classifyRecord,
  extractActivities,
  generateAdventureFromEntry,
  getThemeText,
  THEME_IDS,
  type ThemeId,
} from '../../packages/shared/src/index.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { SEND_OK } from './aiConsentHelper.js';

/** 키워드 엔진(mock 프로바이더·Jev 넘김 경로)이 잠·쉼을 휴식으로 알아보는지. */

function input(rawText: string) {
  return {
    rawText,
    moodTags: [],
    activityTags: [],
    date: '2026-12-04',
    locale: 'ko-KR' as const,
    profile: { displayName: '모험가', level: 3, className: '탐험가', streakDays: 0 },
    stillOverseas: SEND_OK,
  };
}

const isRest = (text: string) => extractActivities(text, []).some((h) => h.id === 'rest');

const REST_TEXTS = [
  '12시간 잤다',
  '주말이라 알람 끄고 12시간 잤다',
  '12시간 동안 잤다',
  '푹 잤어요',
  '일찍 잤다',
  '오늘은 일찍 자기',
  '꿀잠 잤음',
  '낮잠 1시간',
  '늦잠 잤다',
  '늦게까지 잤다',
  '숙면했다',
  '소파에서 잠들었다',
  '오늘은 그냥 푹 쉬고 산책했어요',
  '쉬는 날이라 집콕',
  '하루 종일 집에서 뒹굴었다',
];

const NOT_REST_TEXTS = [
  '한숨도 못 잤다',
  '잠을 잘 못 잤다',
  '잘못 잤는지 목이 아프다',
  '밤새 안 자고 과제',
  '잠들지 못했다',
  '하루 종일 쉬지도 못했다',
  '너무 피곤해서 쉬고 싶다',
  '야근하고 늦게 잤어요',
  '잠깐 카페 들렀다',
  '회의 끝나고 잠시 산책',
];

describe('키워드 엔진 — 잠·쉼은 휴식', () => {
  it('"12시간 잤다"는 회복으로 판정되고 전리품이 나온다 (mock 프로바이더)', async () => {
    const output = await new MockAdventureProvider().generate(input('12시간 잤다'));
    expect(output.statDeltas.find((d) => d.key === 'recovery')?.delta).toBe(2);
    expect(output.loot.map((l) => l.key)).toEqual(['rest']);
    expect(output.title).toBe('달잠의 숲을 거닌 여행자');
    expect(output.titleSlot).toBe('rest');
  });

  it.each(REST_TEXTS)('"%s" → 휴식', (text) => {
    expect(isRest(text)).toBe(true);
  });

  it.each(NOT_REST_TEXTS)('"%s" → 휴식 아님 (못 잔 날·쉬고 싶은 날·늦게 잔 날·잠깐)', (text) => {
    expect(isRest(text)).toBe(false);
  });

  it('못 잔 밤 뒤에 낮잠을 잤으면 휴식이다', () => {
    expect(isRest('어젯밤 못 잤는데 낮잠 잤다')).toBe(true);
  });

  it('윤슬 모습 분류(classifyRecord)의 휴식은 보상 엔진과 같다', () => {
    for (const text of [...REST_TEXTS, ...NOT_REST_TEXTS]) {
      const heroRest = classifyRecord({ id: 'r', date: '2026-12-04', rawText: text }).kinds.includes('rest');
      expect({ text, rest: heroRest }).toEqual({ text, rest: isRest(text) });
    }
  });
});

describe('잠·쉼 기록의 첫 문장 (engine.restOpenings, 2026-12-10)', () => {
  const narrative = (rawText: string, theme: ThemeId, moodTags: string[] = []) =>
    generateAdventureFromEntry(
      { id: 'r', date: '2026-12-10', rawText, moodTags, activityTags: [], attachments: [], visibility: 'private', createdAt: '' },
      { streakDays: 0 },
      getThemeText(theme),
    ).narrative;

  it.each(THEME_IDS)('%s: "퇴근하고 12시간 푹 잤다"는 출퇴근 줄이 아니라 잠 첫 문장으로 시작한다', (theme) => {
    const text = getThemeText(theme).engine;
    const lines = narrative('퇴근하고 12시간 푹 잤다', theme);
    expect(lines[0]).toBe(text.restOpenings.sleep);
    expect(lines[0]).not.toBe(text.narratives.commute);
    // 출퇴근도 서사에 남는다 — 첫 문장만 바뀐다
    expect(lines).toContain(text.narratives.commute);
  });

  it.each(THEME_IDS)('%s: 잔 날은 잠, 쉰 날은 쉼 첫 문장', (theme) => {
    const { restOpenings } = getThemeText(theme).engine;
    expect(restOpenings.sleep).not.toBe(restOpenings.rest);
    for (const t of ['주말이라 알람 끄고 12시간 잤다', '낮잠 1시간', '늦잠 잤다', '친구 만나고 일찍 잤다']) {
      expect(narrative(t, theme)[0], t).toBe(restOpenings.sleep);
    }
    for (const t of ['아무것도 안 하고 푹 쉬었어요', '하루 종일 누워서 폰만 봄', '집콕']) {
      expect(narrative(t, theme)[0], t).toBe(restOpenings.rest);
    }
  });

  it('쉬었다고 쓰지 않은 날은 열지 않는다 — 지침 칩만, "못 잤다", "쉬고 싶다"', () => {
    const { restOpenings } = getThemeText('normal').engine;
    const openers = [restOpenings.sleep, restOpenings.rest];
    expect(openers).not.toContain(narrative('야근하고 너무 힘들어서 울었다', 'normal', ['tired'])[0]);
    expect(openers).not.toContain(narrative('어제 못 잤다. 출근함', 'normal')[0]);
    expect(openers).not.toContain(narrative('퇴근하고 쉬고 싶다', 'normal')[0]);
  });

  it('서사는 여전히 세 줄까지 (+ 마무리·인사)', () => {
    expect(narrative('비 맞으며 퇴근하고 친구 만나고 푹 잤다', 'normal')).toHaveLength(5);
  });
});
