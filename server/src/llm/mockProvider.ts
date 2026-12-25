import type { DailyEntry } from '../../../packages/shared/src/index.js';
import { generateAdventureFromEntry, getThemeText, isLootSlot } from '../../../packages/shared/src/index.js';
import {
  AdventureGenerationInput,
  AdventureGenerationOutput,
  AdventureGenerationProvider,
  TONE_FROM_SHARED,
} from './provider.js';

/**
 * MockAdventureProvider — 기본 프로바이더.
 * shared의 결정적 키워드 엔진을 그대로 사용한다. API 키 불필요, 과금 없음.
 * 모바일의 "AI 변환 미리보기"와 동일한 로직이라 미리보기↔결과가 일관된다.
 * 문장은 그 기록의 테마 문장표(ThemeText.engine)로 쓴다 — 보상(경험치·별가루·능력치·칸)은 테마와 무관하다.
 */
export class MockAdventureProvider implements AdventureGenerationProvider {
  readonly name = 'mock' as const;
  readonly storyOnly = true;
  readonly recipients = [];

  async generate(input: AdventureGenerationInput): Promise<AdventureGenerationOutput> {
    // 기록 종류 — 능력치 결정기의 답을 기다리는 중이면 기다린다 (없으면 엔진이 원문 규칙으로 정한다)
    const kind = await input.entryKind;
    const entry: DailyEntry = {
      id: 'gen',
      date: input.date,
      rawText: input.rawText,
      moodTags: input.moodTags,
      activityTags: input.activityTags,
      attachments: [],
      visibility: 'private',
      createdAt: `${input.date}T12:00:00Z`,
      ...(kind ? { kind } : {}),
    };
    // 엔진은 프로필에서 streakDays만 읽는다
    const result = generateAdventureFromEntry(entry, { streakDays: input.profile.streakDays }, getThemeText(input.theme));

    return {
      title: result.title,
      subtitle: result.subtitle,
      narrative: result.narrative,
      statDeltas: result.statDeltas.map((d) => ({ key: d.key, delta: d.delta, tone: TONE_FROM_SHARED[d.tone] })),
      xpGained: result.xpGained,
      currencyGained: result.currencyGained,
      loot: result.loot.flatMap((item) => (isLootSlot(item.id) ? [{ key: item.id, quantity: item.quantity }] : [])),
      // 엔진은 늘 칸을 고른다 (아무것도 안 잡히면 'recorded')
      titleSlot: result.titleSlot ?? 'recorded',
      privacyWarnings: result.privacyWarnings.map((w) => ({
        type: w.kind,
        message: w.message,
        severity: 'low' as const,
      })),
      shareCardText: result.shareCardText,
      heroTheme: result.heroTheme,
    };
  }
}
