import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { type DailyEntry, generateAdventureFromEntry, NORMAL_THEME } from '../../packages/shared/src/index.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { outputToAdventureResult } from '../src/llm/provider.js';
import { SEND_OK } from './aiConsentHelper.js';

/**
 * 키워드 엔진 골든 — 테마 1단계(칸·테마 묶음으로 옮기기) 전 엔진이 낸 값과 노말 테마의 값이 같아야 한다.
 * 픽스처는 옮기기 전 코드에서 뜬 것이고, 전리품 id만 칸 id로 옮겨 적었다.
 * 전리품의 source(얻는 법)는 일부러 바꿨다(현실 말로, framework 2.5) — 그래서 비교에서 뺀다.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));

interface GoldenCase {
  input: { id: string; rawText: string; moodTags: string[]; activityTags: string[]; date: string; streakDays: number };
  output: Record<string, unknown> & {
    loot: { slot: string; name: string; quantity: number }[];
  };
}

const golden = JSON.parse(readFileSync(path.join(HERE, 'fixtures/engine-golden.json'), 'utf8')) as {
  cases: GoldenCase[];
};

function entryOf(input: GoldenCase['input']): DailyEntry {
  return {
    id: input.id,
    date: input.date,
    rawText: input.rawText,
    moodTags: input.moodTags,
    activityTags: input.activityTags,
    attachments: [],
    visibility: 'private',
    createdAt: `${input.date}T12:00:00Z`,
  };
}

describe('키워드 엔진 골든 (노말 테마 = 옮기기 전 엔진)', () => {
  it('픽스처가 충분하다', () => {
    expect(golden.cases.length).toBeGreaterThanOrEqual(40);
  });

  it.each(golden.cases.map((c) => [c.input.id, c] as const))('%s 제목·서사·보상·전리품·칭호가 같다', (_id, c) => {
    const r = generateAdventureFromEntry(entryOf(c.input), { streakDays: c.input.streakDays }, NORMAL_THEME);
    expect({
      title: r.title,
      subtitle: r.subtitle,
      narrative: r.narrative,
      statDeltas: r.statDeltas,
      xpGained: r.xpGained,
      currencyGained: r.currencyGained,
      loot: r.loot.map((l) => ({
        slot: l.id,
        name: l.name,
        description: l.description,
        flavorText: l.flavorText,
        rarity: l.rarity,
        category: l.category,
        colorRole: l.colorRole,
        quantity: l.quantity,
      })),
      titleBadge: r.titleBadge,
      shareCardText: r.shareCardText,
      heroTheme: r.heroTheme,
      privacyWarningKinds: r.privacyWarnings.map((w) => w.kind),
    }).toEqual(c.output);
    expect(r.themeId).toBe('normal');
  });

  it('서버 mock 경로(칸만 고르고 이름은 테마에서 채움)도 엔진과 같은 이름을 낸다', async () => {
    const provider = new MockAdventureProvider();
    for (const c of golden.cases) {
      const output = await provider.generate({
        rawText: c.input.rawText,
        moodTags: c.input.moodTags,
        activityTags: c.input.activityTags,
        date: c.input.date,
        locale: 'ko-KR',
        profile: { displayName: '모험가', level: 1, className: '탐험가', streakDays: c.input.streakDays },
        theme: 'normal',
        stillOverseas: SEND_OK,
      });
      const r = outputToAdventureResult({ output, theme: NORMAL_THEME, id: 'g', entryId: c.input.id, date: c.input.date });
      expect(r.title, c.input.id).toBe(c.output.title);
      expect(r.titleBadge, c.input.id).toBe(c.output.titleBadge);
      expect(r.loot.map((l) => [l.id, l.name]), c.input.id).toEqual(c.output.loot.map((l) => [l.slot, l.name]));
      expect(r.statDeltas, c.input.id).toEqual(c.output.statDeltas);
    }
  });
});
