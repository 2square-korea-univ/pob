import { findPrivacyMatches, isThemeId } from '../../../../packages/shared/src/index.js';
import { bannedWordsIn } from '../bannedWords.js';
import { THEME_PROMPTS } from '../prompts/themes/index.js';
import type { LibraryEntry } from './types.js';

/** 사용자에게 보이는 글. ref.titleBadge는 서버가 읽지 않아서 보지 않는다 */
export type LibraryStory = Pick<LibraryEntry, 'title' | 'subtitle' | 'narrative' | 'shareCardText'>;

export interface StoryProblem {
  kind: '금지어' | '테마가 막은 낱말' | '번역문에 개인정보·의료 낱말';
  /** 어느 글에서 무엇이 걸렸는지 */
  detail: string;
}

/**
 * 번역 묶음 이야기 한 편의 테마 검사. 묶음은 그 기록을 쓴 사람이 아닌 사람에게도 나가므로,
 * 테마 묶음 글과 같은 금지어, 그 테마가 막은 낱말(ThemePrompt.avoid), 번역문의 개인정보·의료 낱말을 본다.
 * 묶음 파일 테스트(server/tests/libraryFiles.test.ts)와 묶음 만들기 거르기(scripts/translation-library/build.ts)가 같이 쓴다.
 */
export function storyProblems(story: LibraryStory, theme: string): StoryProblem[] {
  const fields: [string, string][] = [
    ['title', story.title],
    ['subtitle', story.subtitle],
    ...story.narrative.map((line, i): [string, string] => [`narrative[${i}]`, line]),
    ['shareCardText', story.shareCardText],
  ];
  const avoid = isThemeId(theme) ? THEME_PROMPTS[theme]?.avoid : undefined;
  const problems: StoryProblem[] = [];
  for (const [at, text] of fields) {
    for (const hit of bannedWordsIn(text)) problems.push({ kind: '금지어', detail: `${at}: "${hit.word}" (${hit.kind})` });
    const avoided = avoid ? text.match(avoid) : null;
    if (avoided) problems.push({ kind: '테마가 막은 낱말', detail: `${at}: "${avoided[0]}"` });
  }
  // 판타지 문구에는 지어낸 높임 이름(정령님·이장님)이 많아 이름은 보지 않는다. 숫자를 그대로 두는 테마는
  // "수련길 5km"가 주소("○○길 5")로 읽혀 주소도 보지 않는다 (씨앗은 지어낸 기록이라 주소가 없다).
  // 부제는 씨앗의 현실 한 줄을 비추는 자리라 여기서 보지 않는다 — 원문 누출은 만들 때 거른다.
  const fantasy = fields.filter(([at]) => at !== 'subtitle').map(([, text]) => text).join('\n');
  const sensitive = findPrivacyMatches(fantasy).filter(
    (m) => m.kind !== 'name' && !(theme !== 'normal' && m.kind === 'address'),
  );
  if (sensitive.length) {
    problems.push({ kind: '번역문에 개인정보·의료 낱말', detail: sensitive.map((m) => `${m.kind}:${m.text}`).join(', ') });
  }
  return problems;
}
