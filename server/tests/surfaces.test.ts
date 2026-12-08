import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { THEME_TEXTS, type ThemeId } from '../../packages/shared/src/index.js';
import {
  checkContrast,
  F_DAY,
  paletteOf,
  SURFACE_KEYS,
  type SurfaceColors,
  type SurfaceMode,
} from '../../src/theme/palette.js';
import { QUEST_PAPER } from '../../src/theme/questPaper.js';

/**
 * 테마 바탕 검사 (docs/GAME_SYSTEM.md 18절) — 바탕 꾸러미(assets/themes/<테마>/surface)를 넣으면 이 파일이 훑는다.
 * 대비는 화면에 실제로 있는 글·바탕 짝(src/theme/palette.ts CONTRAST_RULES)을 낮·밤 모두 잰다:
 * 글 4.5:1, 보조 글·그림 요소 3:1, 장면 위 알약은 가장 밝은·어두운 장면에 얹은 값으로.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const ASSETS = path.join(ROOT, 'assets/themes');
const THEMES = Object.keys(THEME_TEXTS) as ThemeId[];
const MODES: SurfaceMode[] = ['day', 'night'];

interface SurfaceFile {
  day: SurfaceColors;
  night: SurfaceColors;
  tile: { day: string; night: string; opacity: number; size: number } | null;
  ornament: { file: string; width: number; height: number } | null;
  band: { outdoor: number; indoor: number };
}

function surfaceOf(id: ThemeId): SurfaceFile | null {
  const file = path.join(ASSETS, id, 'surface/surface.json');
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as SurfaceFile) : null;
}

function pngSize(file: string): { width: number; height: number } {
  const buf = readFileSync(file);
  expect(buf.subarray(1, 4).toString('latin1'), file).toBe('PNG');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function failures(results: ReturnType<typeof checkContrast>): string[] {
  return results
    .filter((r) => !r.ok)
    .map((r) => `${r.fg} / ${r.bg}: ${r.ratio.toFixed(2)} (기준 ${r.min}) — ${r.where}`);
}

describe('바탕 등록', () => {
  it('지금 테마 셋은 모두 바탕 꾸러미가 있다 (없는 테마는 시안 F 흰 바탕으로 그린다)', () => {
    expect(THEMES.filter((id) => !surfaceOf(id))).toEqual([]);
  });

  it('꾸러미가 없을 때 쓰는 시안 F 흰 바탕도 대비를 넘는다', () => {
    expect(failures(checkContrast(F_DAY))).toEqual([]);
  });
});

describe.each(THEMES)('바탕 검사: %s', (id) => {
  const surface = surfaceOf(id)!;
  const dir = path.join(ASSETS, id, 'surface');

  it('낮·밤 여덟 색이 모두 #rrggbb', () => {
    for (const mode of MODES) {
      for (const key of SURFACE_KEYS) {
        expect(surface[mode][key], `${mode}.${key}`).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });

  it.each(MODES)('대비 (%s): 글 4.5:1, 보조 글·그림 3:1, 광고 표시·장면 위 알약·밤 능력치 색·계획 칸·퀘스트 종이 포함', (mode) => {
    expect(QUEST_PAPER[id], `${id} 의뢰서 종이`).toBeDefined();
    expect(failures(checkContrast(paletteOf(surface[mode], mode, QUEST_PAPER[id][mode])))).toEqual([]);
  });

  it.each(MODES)('퀘스트 종이 (%s): 색이 모두 #rrggbb, 종이 없이 그려도(카드색) 대비를 넘는다', (mode) => {
    for (const [key, value] of Object.entries(QUEST_PAPER[id][mode])) expect(value, `${mode}.${key}`).toMatch(/^#[0-9a-f]{6}$/);
    expect(failures(checkContrast(paletteOf(surface[mode], mode)))).toEqual([]);
  });

  it('밤 바탕은 정말 어둡고 낮 바탕은 밝다 (장면 흐림이 이어지게)', () => {
    const lum = (hex: string) => {
      const n = parseInt(hex.slice(1), 16);
      return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
    };
    expect(lum(surface.night.page)).toBeLessThan(0.2);
    expect(lum(surface.day.page)).toBeGreaterThan(0.85);
  });

  it('무늬: 32·64 정사각형, @2x·@3x는 정수배, 투명도 0.2 이하', () => {
    if (!surface.tile) return;
    expect([32, 64]).toContain(surface.tile.size);
    expect(surface.tile.opacity).toBeGreaterThan(0);
    expect(surface.tile.opacity).toBeLessThanOrEqual(0.2);
    for (const mode of MODES) {
      const base = path.join(dir, `tile-${mode}`);
      expect(pngSize(`${base}.png`)).toEqual({ width: surface.tile.size, height: surface.tile.size });
      expect(pngSize(`${base}@2x.png`).width).toBe(surface.tile.size * 2);
      expect(pngSize(`${base}@3x.png`).width).toBe(surface.tile.size * 3);
    }
  });

  it('장식: 그릴 크기(pt)와 그림이 맞고, 띠 가운데 줄은 0–1', () => {
    if (surface.ornament) {
      const size = pngSize(path.join(dir, surface.ornament.file));
      expect(size).toEqual({ width: surface.ornament.width, height: surface.ornament.height });
    }
    for (const place of ['outdoor', 'indoor'] as const) {
      expect(surface.band[place]).toBeGreaterThanOrEqual(0);
      expect(surface.band[place]).toBeLessThanOrEqual(1);
    }
  });

  it('남는 파일 없음', () => {
    const expected = new Set(['surface.json']);
    if (surface.tile) {
      for (const mode of MODES) for (const s of ['', '@2x', '@3x']) expected.add(`tile-${mode}${s}.png`);
    }
    if (surface.ornament) for (const s of ['', '@2x', '@3x']) expected.add(surface.ornament.file.replace('.png', `${s}.png`));
    expect(readdirSync(dir).sort()).toEqual([...expected].sort());
  });
});

/**
 * 화면 부품에 색을 직접 적지 않는다 — 흰색·회색이 다시 들어오면 밤·테마 바탕에서 흰 판이 뜬다.
 * 색은 useF()·useFStyles()의 fColors로. 바탕과 상관없는 그림 색(장면 빛·밤 그늘)만 여기 적어 둔 자리에 둔다.
 */
describe('하드코딩된 색 없음', () => {
  const ALLOWED: Record<string, number> = {
    // 아침·저녁 빛(장면 그림에 덧입히는 노을), 다크 모드 낮 장면 누름, 밤 윤슬 그늘 — 그림 색
    'src/components/hero/SceneLayer.tsx': 8,
  };
  const COLOR = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b|rgba?\(|'white'|'black'|oklch\(/g;

  function files(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(path.join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : [],
    );
  }

  it('src/app·src/components에 색 글자가 없다 (그림 색 자리 빼고)', () => {
    const found: string[] = [];
    for (const file of [...files(path.join(ROOT, 'src/app')), ...files(path.join(ROOT, 'src/components'))]) {
      const rel = path.relative(ROOT, file);
      const code = readFileSync(file, 'utf8')
        .split('\n')
        .filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line))
        .join('\n');
      const hits = code.match(COLOR)?.length ?? 0;
      if (hits > (ALLOWED[rel] ?? 0)) found.push(`${rel}: ${hits}`);
    }
    expect(found).toEqual([]);
  });

  it("부품은 바탕을 따르는 색만 쓴다 (예전 고정 색 fColors·fType을 '@/theme/f'에서 가져오지 않는다)", () => {
    const found = [...files(path.join(ROOT, 'src/app')), ...files(path.join(ROOT, 'src/components'))].filter((file) =>
      /import \{[^}]*\b(fColors|fType)\b[^}]*\} from '@\/theme\/f'/.test(readFileSync(file, 'utf8')),
    );
    expect(found).toEqual([]);
  });
});
