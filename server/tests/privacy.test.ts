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

  it('평범한 기록에는 경고를 만들지 않는다', () => {
    expect(detectPrivacyWarnings('오늘은 그냥 푹 쉬고 산책했어요')).toEqual([]);
  });

  it('경고 카피는 부드럽다 (겁주는 말 금지)', () => {
    const warnings = detectPrivacyWarnings('010-1234-5678');
    for (const w of warnings) {
      expect(w.message).not.toMatch(/위험|경고|유출|절대/);
    }
  });
});
