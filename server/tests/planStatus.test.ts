import { describe, expect, it } from 'vitest';

import { shownPlansStatus } from '../../src/state/planStatus.js';

/** 계획 탭 상태 (src/state/planStatus.ts) — 불러온 뒤 연결이 끊겨도 못 보낸 것이 있으면 오프라인 안내 */
describe('계획 탭 상태', () => {
  it('불러온 뒤 보내려다 닿지 못했고 못 보낸 것이 남으면 오프라인', () => {
    expect(shownPlansStatus('ready', true, 1)).toBe('offline');
  });

  it('보낼 것이 없거나 닿았으면 받은 그대로', () => {
    expect(shownPlansStatus('ready', true, 0)).toBe('ready');
    expect(shownPlansStatus('ready', false, 2)).toBe('ready');
  });

  it('처음 받는 중·받지 못함·처음부터 오프라인은 그대로', () => {
    expect(shownPlansStatus('loading', true, 1)).toBe('loading');
    expect(shownPlansStatus('error', true, 1)).toBe('error');
    expect(shownPlansStatus('offline', false, 0)).toBe('offline');
  });
});
