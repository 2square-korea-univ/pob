import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { MURIM_THEME } from '../../packages/shared/src/index.js';
import { MURIM_PROMPT } from '../src/llm/prompts/themes/murim.js';

/**
 * 하루강호만의 묶음 검사. 모든 테마가 받는 검사(금지어·길이·그림 규격과 격자·파일 이름·개인정보·장면 재료·보상 무관)는
 * themePacks.test.ts가 하고, 여기서는 무협이라 더 보는 것만 본다: 싸움 말, 앱 묶음의 그림 경로, 프롬프트 모양.
 */

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * 무협이 미끄러지기 쉬운 말 — 싸움, 몸이 상하는 비유, 장르의 서열.
 * 화면 글·프롬프트 예시·장면 재료에는 없어야 한다. 세계 설명은 "이 세계에 없는 것" 목록에 싸움 말을 일부러 적으므로 보지 않는다.
 */
const MURIM_BANNED = [
  '칼', '검을', '검으로', '베었', '베어', '살상', '복수', '원수', '결투', '비무', '마교', '정파', '사파', '적을',
  '주화입마', '중독', '천하제일', '최강', '고수', '하수',
];

function allStrings(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(allStrings);
  if (value && typeof value === 'object') return Object.values(value).flatMap(allStrings);
  return [];
}

function bannedIn(texts: string[]): string[] {
  return texts.flatMap((t) => MURIM_BANNED.filter((w) => t.includes(w)).map((w) => `${w} ← ${t}`));
}

// ── 글 ───────────────────────────────────────────────────────

describe('하루강호 글 (ThemeText)', () => {
  it('화면 글에 싸움 말이 없다', () => {
    expect(bannedIn(allStrings(MURIM_THEME))).toEqual([]);
  });

  it('칸 이름이 서로 겹치지 않는다', () => {
    const lootNames = Object.values(MURIM_THEME.loot).map((l) => l.name);
    const titles = Object.values(MURIM_THEME.titles);
    const stats = Object.values(MURIM_THEME.stats);
    expect(new Set(lootNames).size).toBe(lootNames.length);
    expect(new Set(titles).size).toBe(titles.length);
    expect(new Set(stats).size).toBe(stats.length);
  });
});

// ── 그림 ─────────────────────────────────────────────────────

describe('하루강호 그림 경로', () => {
  it('앱 묶음(ThemeLook)이 부르는 그림이 다 있다', () => {
    const source = readFileSync(join(ROOT, 'src/theme/packs/murim.ts'), 'utf8');
    const paths = [...source.matchAll(/require\('([^']+)'\)/g)].map((m) => m[1]);
    // 윤슬 6 + 코트 입은 윤슬 6 + 전리품 51 + 희귀도 표시 20 + 재화 2 + 주머니 물건 3 + 퀘스트 표식 3 + 무대 원판 1 + 장면 4장·scene.json 1
    // + 바탕 surface.json·무늬 2·장식 1
    expect(paths.length).toBe(6 + 6 + 51 + 20 + 2 + 3 + 3 + 1 + 5 + 4);
    const missing = paths.filter((p) => {
      const abs = resolve(ROOT, 'src/theme/packs', p);
      const scaled = [abs.replace(/\.(png|webp)$/, '@2x.$1'), abs.replace(/\.(png|webp)$/, '@3x.$1')];
      return !existsSync(abs) && !scaled.every(existsSync);
    });
    expect(missing).toEqual([]);
  });
});

// ── 프롬프트 ─────────────────────────────────────────────────

describe('하루강호 프롬프트 (ThemePrompt)', () => {
  it('세계 설명은 20~30줄', () => {
    const lines = MURIM_PROMPT.world.split('\n').filter((l) => l.trim() !== '');
    expect(lines.length).toBeGreaterThanOrEqual(20);
    expect(lines.length).toBeLessThanOrEqual(30);
  });

  it('예시와 장면 재료에 싸움 말이 없다 (세계 설명의 "없는 것" 목록에만 있다)', () => {
    expect(bannedIn([MURIM_PROMPT.example, ...MURIM_PROMPT.props])).toEqual([]);
  });

  it('예시는 뼈대 → 여러 사건 → 하나로 쓴 예 순서다', () => {
    const { example } = MURIM_PROMPT;
    const order = ['기록:', '뼈대:', '옮길 수 있는 사건 여럿:', '그중 하나로 쓴 예:', 'title:', 'narrative:'];
    const at = order.map((k) => example.indexOf(k));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });
});
