import { describe, expect, it } from 'vitest';

import { detectPrivacyWarnings } from '../../packages/shared/src/index.js';

describe('detectPrivacyWarnings (서버 강제용 공용 감지기)', () => {
  it('전화번호/주소/학교/의료/금융 표현을 감지한다', () => {
    const warnings = detectPrivacyWarnings(
      '오늘 김과장 님이랑 010-1234-5678로 통화하고 강남대로 123 갔다가 연세대학교 근처 정신과 들렀다 월급 300만원 들어옴',
    );
    const kinds = warnings.map((w) => w.kind);
    expect(kinds).toContain('phone');
    expect(kinds).toContain('address');
    expect(kinds).toContain('organization');
    expect(kinds).toContain('medical');
    expect(kinds).toContain('financial');
  });

  it('"~로 + 숫자" 뒤에 시간·거리 단위가 오면 주소로 보지 않는다', () => {
    for (const text of ['버스로 20분 걸려서 도착', '자전거로 10km 달렸다', '화상으로 30분씩 영어로 말해 봐요', '영어로 3회 연습']) {
      expect(detectPrivacyWarnings(text).map((w) => w.kind), text).not.toContain('address');
    }
    for (const text of ['망원로 12 앞에서 만나요', '세종대로 110번길 5', '강남대로 123 갔다가']) {
      expect(detectPrivacyWarnings(text).map((w) => w.kind), text).toContain('address');
    }
  });

  it('평범한 기록에는 경고를 만들지 않는다', () => {
    expect(detectPrivacyWarnings('오늘은 그냥 푹 쉬고 산책했어요')).toEqual([]);
  });

  it('경고 카피는 부드럽다 (겁주는 말 금지)', () => {
    const warnings = detectPrivacyWarnings('010-1234-5678');
    for (const w of warnings) {
      expect(w.message).not.toMatch(/위험|경고|유출|절대/);
    }
  });

  it('서울 지역번호(02) 유선 전화를 감지한다', () => {
    const warnings = detectPrivacyWarnings('02-1234-5678로 전화 줬다');
    expect(warnings.map((w) => w.kind)).toContain('phone');
  });

  it('그 외 지역번호 유선 전화를 감지한다', () => {
    const warnings = detectPrivacyWarnings('031-123-4567');
    expect(warnings.map((w) => w.kind)).toContain('phone');
  });

  it('카드번호 형태의 숫자열을 감지한다', () => {
    const warnings = detectPrivacyWarnings('1234-5678-9012-3456');
    expect(warnings.map((w) => w.kind)).toContain('financial');
  });

  it('날짜/시각 표현은 전화번호나 금융 정보로 오탐하지 않는다', () => {
    expect(detectPrivacyWarnings('2026-07-05')).toEqual([]);
    expect(detectPrivacyWarnings('오후 3시 30분')).toEqual([]);
  });
});
