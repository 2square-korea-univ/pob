import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

import { CURRENCY_KEYS, HERO_MOODS, LOOT_SLOTS, MURIM_THEME } from '../../packages/shared/src/index.js';
import { MURIM_PROMPT } from '../src/llm/prompts/themes/murim.js';

/**
 * 하루강호만의 묶음 검사. 모든 테마가 받는 검사(금지어·길이·그림 크기·보상 무관)는 themePacks.test.ts가 하고,
 * 여기서는 무협이라 더 보는 것만 본다: 싸움 말, 그림의 투명 바탕과 64칸 격자, 앱 묶음의 그림 경로, 프롬프트 모양.
 */

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ASSETS = join(ROOT, 'assets/themes/murim');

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

// ── PNG (8비트 RGBA, 인터레이스 없음만 읽는다 — 묶음 규격이 그렇다) ─────────

interface Png {
  width: number;
  height: number;
  colorType: number;
  bitDepth: number;
  pixels: Buffer;
}

function readPng(path: string): Png {
  const buf = readFileSync(path);
  let off = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let interlace = 0;
  const idat: Buffer[] = [];
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
      interlace = data[12];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (bitDepth !== 8 || colorType !== 6 || interlace !== 0) {
    return { width, height, colorType, bitDepth, pixels: Buffer.alloc(0) };
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const px = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x];
      const a = x >= 4 ? px[y * stride + x - 4] : 0;
      const b = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = x >= 4 && y > 0 ? px[(y - 1) * stride + x - 4] : 0;
      let pred = 0;
      if (filter === 1) pred = a;
      else if (filter === 2) pred = b;
      else if (filter === 3) pred = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[y * stride + x] = (v + pred) & 0xff;
    }
  }
  return { width, height, colorType, bitDepth, pixels: px };
}

function alphaAt(png: Png, x: number, y: number): number {
  return png.pixels[(y * png.width + x) * 4 + 3];
}

/** 모서리 네 칸이 비었는지 (투명 바탕) */
function cornersClear(png: Png): boolean {
  const w = png.width - 1;
  const h = png.height - 1;
  return [alphaAt(png, 0, 0), alphaAt(png, w, 0), alphaAt(png, 0, h), alphaAt(png, w, h)].every((a) => a === 0);
}

/** 4×4 칸마다 한 색인지 (64칸 격자를 4배로 키운 그림) */
function isGrid64x4(png: Png): boolean {
  const p = png.pixels;
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const i = (y * png.width + x) * 4;
      const j = ((y - (y % 4)) * png.width + (x - (x % 4))) * 4;
      if (p.readUInt32BE(i) !== p.readUInt32BE(j)) return false;
    }
  }
  return true;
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

describe('하루강호 그림', () => {
  it('윤슬 여섯 모습은 바탕이 투명하다 (모서리가 비었다)', () => {
    for (const mood of HERO_MOODS) {
      for (const scale of ['2', '3']) {
        expect([mood, scale, cornersClear(readPng(join(ASSETS, `hero/${mood}@${scale}x.png`)))]).toEqual([mood, scale, true]);
      }
    }
  });

  it('보물·재화는 64칸 격자를 4배로 키운 투명 그림이다', () => {
    const files = [...LOOT_SLOTS.map((s) => `loot/${s}.png`), ...CURRENCY_KEYS.map((k) => `currency/${k}.png`)];
    for (const file of files) {
      const png = readPng(join(ASSETS, file));
      expect([file, png.colorType, png.bitDepth]).toEqual([file, 6, 8]);
      expect([file, cornersClear(png)]).toEqual([file, true]);
      expect([file, isGrid64x4(png)]).toEqual([file, true]);
    }
  });

  it('앱 묶음(ThemeLook)이 부르는 그림이 다 있다', () => {
    const source = readFileSync(join(ROOT, 'src/theme/packs/murim.ts'), 'utf8');
    const paths = [...source.matchAll(/require\('([^']+)'\)/g)].map((m) => m[1]);
    expect(paths.length).toBe(6 + 10 + 2 + 1);
    const missing = paths.filter((p) => {
      const abs = resolve(ROOT, 'src/theme/packs', p);
      const scaled = [abs.replace(/\.png$/, '@2x.png'), abs.replace(/\.png$/, '@3x.png')];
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

  it('장면 재료는 서로 다른 것 25개 이상', () => {
    expect(new Set(MURIM_PROMPT.props).size).toBe(MURIM_PROMPT.props.length);
    expect(MURIM_PROMPT.props.length).toBeGreaterThanOrEqual(25);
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
