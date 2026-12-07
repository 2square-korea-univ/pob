import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  CURRENCY_KEYS,
  findPrivacyMatches,
  HERO_MOODS,
  LOOT_SLOTS,
  type ThemeText,
} from '../../packages/shared/src/index.js';
import { HUNTER } from '../../packages/shared/src/themes/hunter.js';
import { HUNTER_PROMPT } from '../src/llm/prompts/themes/hunter.js';
import type { ThemePrompt } from '../src/llm/prompts/themes/types.js';
import { alphaAt, isIntegerGrid, isNearestUpscale, readRgbaPng } from './helpers/png.js';

/**
 * 테마 묶음 검사 (테마 뼈대 설계 2.7절). 새 테마는 PACKS에 한 줄 더한다.
 * 타입(칸이 빠지면 컴파일이 안 된다)은 typecheck가, 여기서는 글·그림 규칙을 본다.
 */
const PACKS: { text: ThemeText; prompt: ThemePrompt }[] = [{ text: HUNTER, prompt: HUNTER_PROMPT }];

const ASSETS = join(dirname(fileURLToPath(import.meta.url)), '../../assets/themes');

/** 설계 2.7절 목록: 진단, 비교·서열, 다치거나 깎이는 말 */
const CORE_BANNED = ['우울', '무기력', '등급', 'S급', 'E급', '일류', '삼류', '순위', '내상', '부상', '패배', '강등'];
/** 화면·서사에 나가는 글에서 더 막는 장르 관습과 제품 스펙의 금지 표현 */
const SCREEN_BANNED = [
  ...CORE_BANNED,
  '랭킹',
  '랭커',
  '서열',
  '디버프',
  '페널티',
  '벌칙',
  '감점',
  '사망',
  '처치',
  '게으',
  '레벨이 낮',
  '생산성',
];

/** 객체 안의 모든 문자열을 경로와 함께 */
function strings(value: unknown, path = ''): [string, string][] {
  if (typeof value === 'string') return [[path, value]];
  if (Array.isArray(value)) return value.flatMap((v, i) => strings(v, `${path}[${i}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
  }
  return [];
}

function bannedHits(texts: [string, string][], banned: string[]): string[] {
  return texts.flatMap(([path, text]) => banned.filter((w) => text.includes(w)).map((w) => `${path}: "${w}" in "${text}"`));
}

describe.each(PACKS)('테마 묶음 $text.id', ({ text, prompt }) => {
  it('글·프롬프트 id가 같다', () => {
    expect(prompt.id).toBe(text.id);
  });

  it('화면 글에 금지 낱말이 없다', () => {
    expect(bannedHits(strings(text), SCREEN_BANNED)).toEqual([]);
  });

  it('프롬프트 장면 재료·예시에 금지 낱말이 없고, 세계 설명에도 서열·진단 말이 없다', () => {
    expect(bannedHits(strings({ props: prompt.props, example: prompt.example }), SCREEN_BANNED)).toEqual([]);
    expect(bannedHits([['world', prompt.world]], CORE_BANNED)).toEqual([]);
  });

  it('공유 카드에 실릴 수 있는 글에 개인정보 패턴이 없다', () => {
    const shared = strings({ loot: text.loot, titles: text.titles, engine: text.engine });
    const hits = shared.flatMap(([path, t]) => findPrivacyMatches(t).map((m) => `${path}: ${m.kind} "${m.text}"`));
    expect(hits).toEqual([]);
  });

  it('길이: 전리품 이름 11자, 칭호 12자, 능력치 3자 이하 (띄어쓰기 포함)', () => {
    const over = [
      ...Object.entries(text.loot).filter(([, v]) => v.name.length > 11).map(([k, v]) => `loot.${k}: ${v.name}`),
      ...Object.entries(text.titles).filter(([, v]) => v.length > 12).map(([k, v]) => `titles.${k}: ${v}`),
      ...Object.entries(text.stats).filter(([, v]) => v.length > 3).map(([k, v]) => `stats.${k}: ${v}`),
    ];
    expect(over).toEqual([]);
  });

  it('직업 이름은 레벨 1부터 오름차순', () => {
    const levels = text.words.className.map((c) => c.fromLevel);
    expect(levels[0]).toBe(1);
    expect([...levels].sort((a, b) => a - b)).toEqual(levels);
  });

  it('프롬프트 장면 재료는 30개 안팎이고 겹치지 않는다', () => {
    expect(prompt.props.length).toBeGreaterThanOrEqual(24);
    expect(new Set(prompt.props).size).toBe(prompt.props.length);
  });

  describe('그림', () => {
    const dir = join(ASSETS, text.id);

    it.each(HERO_MOODS)('윤슬 %s: 640×640 투명, @3x는 최근접 확대본', (mood) => {
      const x2 = readRgbaPng(join(dir, 'hero', `${mood}@2x.png`));
      const x3 = readRgbaPng(join(dir, 'hero', `${mood}@3x.png`));
      expect([x2.width, x2.height]).toEqual([640, 640]);
      expect([x3.width, x3.height]).toEqual([960, 960]);
      expect(alphaAt(x2, 0, 0)).toBe(0);
      expect(alphaAt(x2, 639, 0)).toBe(0);
      expect(isNearestUpscale(x2, x3)).toBe(true);
    });

    it.each([
      ...LOOT_SLOTS.map((slot) => ['loot', slot] as const),
      ...CURRENCY_KEYS.map((key) => ['currency', key] as const),
    ])('%s/%s: 256×256 투명, 64칸 격자 ×4', (folder, name) => {
      const img = readRgbaPng(join(dir, folder, `${name}.png`));
      expect([img.width, img.height]).toEqual([256, 256]);
      for (const [x, y] of [[0, 0], [255, 0], [0, 255], [255, 255]]) expect(alphaAt(img, x, y)).toBe(0);
      expect(isIntegerGrid(img, 4)).toBe(true);
    });

    it('파일 이름이 칸 id와 정확히 같다 (남는 파일 없음)', () => {
      const names = (folder: string) => readdirSync(join(dir, folder)).filter((f) => f.endsWith('.png')).sort();
      expect(names('loot')).toEqual(LOOT_SLOTS.map((s) => `${s}.png`).sort());
      expect(names('currency')).toEqual(CURRENCY_KEYS.map((k) => `${k}.png`).sort());
      expect(names('hero')).toEqual(HERO_MOODS.flatMap((m) => [`${m}@2x.png`, `${m}@3x.png`]).sort());
    });

    it('무대 그림(선택)이 있으면 640×640 투명', () => {
      const path = join(dir, 'backdrop@2x.png');
      if (!existsSync(path)) return;
      const img = readRgbaPng(path);
      expect([img.width, img.height]).toEqual([640, 640]);
      expect(alphaAt(img, 0, 0)).toBe(0);
    });
  });
});
