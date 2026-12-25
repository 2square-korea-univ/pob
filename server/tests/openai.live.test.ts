import { describe, expect, it } from 'vitest';

import { env } from '../src/env.js';
import { OpenAiResponsesClient } from '../src/llm/openai/client.js';
import { OpenAiStatDecider } from '../src/llm/openai/statDecider.js';
import { OpenAiAdventureProvider } from '../src/llm/openai/translator.js';
import { isLootId, isTitleSlot, NORMAL_THEME } from '../../packages/shared/src/index.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { outputToAdventureResult, type AdventureGenerationInput } from '../src/llm/provider.js';
import { SEND_OK } from './aiConsentHelper.js';

/**
 * OpenAI 실제 호출 — RUN_LIVE_LLM_TESTS=true이고 OPENAI_API_KEY가 있을 때만 돈다.
 * 번역 2번 + 능력치 1번, 기본 모델로 합계 약 $0.02.
 *
 *   RUN_LIVE_LLM_TESTS=true npx vitest run tests/openai.live.test.ts
 */
const LIVE = process.env.RUN_LIVE_LLM_TESTS === 'true';

const RECORD: AdventureGenerationInput = {
  rawText: '버스를 타기 위해 열심히 뛰었다',
  moodTags: [],
  activityTags: [],
  date: '2026-12-04',
  locale: 'ko-KR',
  profile: { displayName: '모험가', level: 12, className: '탐험가', streakDays: 7 },
  theme: 'normal',
  stillOverseas: SEND_OK,
};

function liveClient() {
  if (!env.OPENAI_API_KEY) throw new Error('RUN_LIVE_LLM_TESTS=true인데 OPENAI_API_KEY가 없습니다');
  return new OpenAiResponsesClient({ apiKey: env.OPENAI_API_KEY, baseUrl: env.OPENAI_BASE_URL });
}

describe.runIf(LIVE)('OpenAI 라이브 (실제 호출, 과금)', () => {
  it('같은 기록을 두 번 번역하면 다른 장면이 나오고, 둘 다 저장 가능한 모양이다', async () => {
    const client = liveClient();
    const provider = new OpenAiAdventureProvider({ client, model: env.OPENAI_TRANSLATION_MODEL });
    const first = await provider.generate(RECORD);
    const second = await provider.generate({
      ...RECORD,
      recentStories: [{ title: first.title, narrative: first.narrative }],
    });
    for (const out of [first, second]) {
      console.log(`[openai live] 「${out.title}」 ${out.narrative.join(' ')}`);
      const adventure = outputToAdventureResult({ output: out, theme: NORMAL_THEME, id: 'live', entryId: 'live', date: RECORD.date });
      console.log(`[openai live] 칭호 칸 ${out.titleSlot}(${adventure.titleBadge}) 전리품 ${adventure.loot.map((l) => `${l.id}(${l.name})`).join(' ')}`);
      // 칸 enum 밖 값은 오지 않는다 — 고른 칸에 노말 이름이 채워진다
      expect(isTitleSlot(out.titleSlot)).toBe(true);
      expect(adventure.loot.length).toBeGreaterThan(0);
      expect(adventure.loot.every((l) => isLootId(l.id) && l.name.length > 0)).toBe(true);
      expect(adventure.narrative.length).toBeGreaterThanOrEqual(2);
    }
    expect(second.title).not.toBe(first.title);
    const mock = await new MockAdventureProvider().generate(RECORD);
    expect(first.xpGained).toBe(mock.xpGained);
  }, 60_000);

  it('능력치를 Jev 질문으로 정한다', async () => {
    const decider = new OpenAiStatDecider({ client: liveClient(), model: env.OPENAI_STAT_MODEL });
    const { statDeltas, record } = await decider.decide({
      ...RECORD,
      rawText: '퇴근하고 한강에서 5km 뛰었다. 숨차서 죽는 줄 알았는데 끝까지 완주!',
    });
    console.log(
      `[openai live] 능력치 ${record.decidedBy} ${record.model} ${record.latencyMs}ms ${record.costMicro}µ$ ` +
        (statDeltas ?? []).map((d) => `${NORMAL_THEME.stats[d.key]}+${d.delta}`).join(' '),
    );
    expect(record.decidedBy).toBe('openai');
    expect(statDeltas?.map((d) => d.key)).toContain('health');
  }, 30_000);
});
