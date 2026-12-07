import { DEFAULT_THEME_ID } from '../../../../packages/shared/src/index.js';
import { MockAdventureProvider } from '../mockProvider.js';
import type {
  AdventureGenerationInput,
  AdventureGenerationOutput,
  AdventureGenerationProvider,
} from '../provider.js';
import { type LibraryPick, loadTranslationLibrary, type TranslationLibrary } from './library.js';

/**
 * 번역 묶음 프로바이더 — OpenAI 번역이 안 될 때(키 없음·401·429 크레딧 끝·시간 초과) mock 문장 대신 쓴다.
 * 미리 만들어 둔 판타지 번역 중 사용자 기록에 가장 가까운 씨앗의 변주를 고른다 (고르는 법은 library.ts).
 *
 * 이야기(제목·서사·부제·공유 문장·장면 테마)만 묶음에서 오고, 경험치·별가루·능력치·전리품 칸·칭호 칸은 키워드 엔진(mock)
 * 값이다 — 묶음 항목에는 전리품 칸과 칭호 칸을 박아 두지 않는다(ref.titleBadge는 참고용, 읽지 않는다).
 * 칸 이름은 그 기록의 테마에서 채운다. 맞는 씨앗이 없으면 던지고, 상위 FallbackProvider가 mock으로 넘긴다.
 */

export class LibraryMissError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LibraryMissError';
  }
}

export interface LibraryProviderOptions {
  /** 테마 id → 그 테마의 묶음 (없으면 null) */
  libraryFor: (theme: string) => TranslationLibrary | null;
  random?: () => number;
}

export class LibraryAdventureProvider implements AdventureGenerationProvider {
  readonly name = 'library' as const;
  readonly storyOnly = true;
  private base = new MockAdventureProvider();
  private libraryFor: (theme: string) => TranslationLibrary | null;
  private random: () => number;

  constructor(options: LibraryProviderOptions) {
    this.libraryFor = options.libraryFor;
    this.random = options.random ?? Math.random;
  }

  /**
   * 그 사용자 테마의 묶음에서 고르고, 그 테마 묶음이 없거나 맞는 씨앗이 없으면 노말 묶음에서 고른다.
   * 노말에도 없으면 던진다 (상위 FallbackProvider가 mock으로). 고르는 법 자체는 library.ts.
   */
  private pick(input: AdventureGenerationInput): LibraryPick {
    const theme = input.theme ?? DEFAULT_THEME_ID;
    const query = {
      rawText: input.rawText,
      tags: [...input.moodTags, ...input.activityTags],
      recentTitles: input.recentTitles ?? input.recentStories?.map((s) => s.title),
    };
    const tried: string[] = [];
    for (const id of theme === DEFAULT_THEME_ID ? [theme] : [theme, DEFAULT_THEME_ID]) {
      const library = this.libraryFor(id);
      if (!library) {
        tried.push(`${id} 묶음 없음`);
        continue;
      }
      const pick = library.pick(query, this.random);
      if (pick) return pick;
      tried.push(`${id} 맞는 씨앗 없음`);
    }
    throw new LibraryMissError(`번역 묶음에서 고르지 못함 (${tried.join(', ')})`);
  }

  async generate(input: AdventureGenerationInput): Promise<AdventureGenerationOutput> {
    const pick = this.pick(input);

    const base = await this.base.generate(input);
    const { entry } = pick;
    const full = pick.mode === 'full';
    return {
      ...base,
      title: entry.title,
      narrative: pick.narrative,
      // 부제는 현실의 하루를 비추는 말이라 씨앗의 구체적인 내용이 들어 있다 — 통째로 맞을 때만 쓴다
      subtitle: full ? entry.subtitle : base.subtitle,
      shareCardText: full ? entry.shareCardText : `${entry.title} — ${pick.narrative[0]}`,
      heroTheme: entry.heroTheme,
    };
  }
}

const cache = new Map<string, TranslationLibrary | null>();

/** 테마별 묶음을 처음 쓸 때 한 번 읽는다 (dir은 서버 작업 폴더 기준) */
export function cachedLibraryLoader(dir: string, log: (message: string) => void = console.log) {
  return (theme: string): TranslationLibrary | null => {
    const key = `${dir}::${theme}`;
    if (!cache.has(key)) {
      const library = loadTranslationLibrary(dir, theme);
      cache.set(key, library);
      log(
        library
          ? `[llm] 번역 묶음 ${theme}: 씨앗 ${library.seedCount}개 · 번역 ${library.size}개`
          : `[llm] 번역 묶음 ${theme} 없음 (${dir}/${theme}) → mock으로 넘김`,
      );
    }
    return cache.get(key)!;
  };
}
