import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

import { storyProblems, type LibraryStory } from '../src/llm/library/check.js';
import type { LibraryEntry } from '../src/llm/library/types.js';

/**
 * 번역 묶음 파일 검사 — server/translations/<테마>/의 묶음을 모두 읽어 항목마다 그 테마 검사를 통과하는지 본다.
 * 묶음을 새로 만들거나 테마를 등록하면(ThemePrompt.avoid) 이 파일이 자동으로 다시 훑는다. 네트워크 없음.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TRANSLATIONS = path.resolve(HERE, '../translations');

function readEntries(theme: string): LibraryEntry[] {
  const plain = path.join(TRANSLATIONS, theme, 'library.jsonl');
  const text = existsSync(plain)
    ? readFileSync(plain, 'utf8')
    : gunzipSync(readFileSync(`${plain}.gz`)).toString('utf8');
  return text
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line) as LibraryEntry);
}

const THEMES = readdirSync(TRANSLATIONS).filter((theme) =>
  ['library.jsonl', 'library.jsonl.gz'].some((file) => existsSync(path.join(TRANSLATIONS, theme, file))),
);

const story = (over: Partial<LibraryStory>): LibraryStory => ({
  title: '제목',
  subtitle: '현실 한 줄이에요.',
  narrative: ['첫 장면이에요.'],
  shareCardText: '공유 문장',
  ...over,
});

describe('묶음 검사 자체', () => {
  it('공통 금지어는 모든 테마에서, 테마가 막은 낱말은 그 테마에서만 잡는다', () => {
    const lost = story({ narrative: ['[2대 0 패배] 휘슬이 울렸어요.'] });
    expect(storyProblems(lost, 'normal').map((p) => p.detail)).toEqual(['narrative[0]: "패배" (다침·깎임)']);
    expect(storyProblems(lost, 'murim').map((p) => p.kind)).toEqual(['금지어']);

    const exp = story({ title: '칭찬 EXP 획득' });
    expect(storyProblems(exp, 'hunter')).toEqual([{ kind: '테마가 막은 낱말', detail: 'title: "EXP"' }]);
    expect(storyProblems(exp, 'normal')).toEqual([]);
  });

  it('금지어를 품었지만 뜻이 다른 낱말은 넘긴다', () => {
    expect(storyProblems(story({ narrative: ['장부상 밑에서 양말이 나왔어요.'] }), 'normal')).toEqual([]);
    expect(storyProblems(story({ narrative: ['발목 부상이 나았어요.'] }), 'normal')).toHaveLength(1);
  });

  it('번역문의 개인정보를 잡는다', () => {
    const problems = storyProblems(story({ shareCardText: '010-1234-5678로 연락했어요' }), 'normal');
    expect(problems.map((p) => p.kind)).toEqual(['번역문에 개인정보·의료 낱말']);
  });
});

describe.each(THEMES)('번역 묶음 파일: %s', (theme) => {
  const entries = readEntries(theme);

  it('항목이 이 테마 것이고 id가 겹치지 않는다', () => {
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.filter((e) => e.theme !== theme).map((e) => e.id)).toEqual([]);
    expect(new Set(entries.map((e) => e.id)).size).toBe(entries.length);
  });

  it('모든 항목이 테마 검사를 통과한다 (금지어·테마가 막은 낱말·개인정보)', () => {
    const failed = entries.flatMap((e) => storyProblems(e, theme).map((p) => `${e.id} ${p.kind} ${p.detail}`));
    expect(failed).toEqual([]);
  });
});
