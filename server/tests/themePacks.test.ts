import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import {
  CURRENCY_KEYS,
  type DailyEntry,
  findPrivacyMatches,
  generateAdventureFromEntry,
  HERO_MOODS,
  LOOT_IDS,
  LOOT_SLOTS,
  lootRarity,
  POUCH_ITEMS,
  SCENE_LIGHTS,
  SCENE_PLACES,
  SCENE_PROP_COUNT,
  type SceneInfo,
  THEME_IDS,
  THEME_TEXTS,
  type ThemeId,
  type ThemeText,
  TITLE_SLOTS,
} from '../../packages/shared/src/index.js';
import { bannedWordsIn } from '../src/llm/bannedWords.js';
import { MockAdventureProvider } from '../src/llm/mockProvider.js';
import { buildThemeBlock, THEME_PROMPTS } from '../src/llm/prompts/themes/index.js';
import { LOOT_FOOT_CELLS } from '../../src/theme/packs/lootFeet.js';
import { SEND_OK } from './aiConsentHelper.js';
import { alphaAt, isIntegerGrid, isNearestUpscale, readRgbaPng, webpSize } from './helpers/png.js';

/**
 * 묶음 검사 (framework 2.7) — 테마 묶음을 새로 넣으면 이 파일이 그 묶음을 자동으로 훑는다.
 * 키 빠짐은 타입이 막고, 여기서는 말투·길이·그림·보상 무관을 본다.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = path.resolve(HERE, '../../assets/themes');

const PACKS = Object.entries(THEME_TEXTS) as [ThemeId, ThemeText][];

/** 묶음 안의 모든 글 (경로와 함께) */
function strings(value: unknown, at = ''): [string, string][] {
  if (typeof value === 'string') return [[at, value]];
  if (Array.isArray(value)) return value.flatMap((v, i) => strings(v, `${at}[${i}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => strings(v, at ? `${at}.${k}` : k));
  }
  return [];
}

/** 금지어(server/src/llm/bannedWords.ts)를 글 경로와 함께 */
function bannedHits(texts: [string, string][]): string[] {
  return texts.flatMap(([at, text]) => bannedWordsIn(text).map((hit) => `${at}: "${hit.word}" (${hit.kind})`));
}

/** 화면 자리 길이 (띄어쓰기 포함). 지금 가장 긴 노말 값 기준: 김밥의 회복 두루마리, 마감의 용을 상대한 자, 피로도 */
const MAX_LENGTH = { loot: 11, title: 12, stat: 3 } as const;

/** PNG 머리에서 가로·세로·색 형식을 읽는다 (투명 = 색 형식 6 RGBA) */
function png(file: string): { width: number; height: number; rgba: boolean } {
  const buf = readFileSync(file);
  expect(buf.subarray(1, 4).toString('latin1'), file).toBe('PNG');
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), rgba: buf[25] === 6 };
}

function entry(rawText: string, activityTags: string[] = []): DailyEntry {
  return {
    id: 'pack-check',
    date: '2026-12-07',
    rawText,
    moodTags: [],
    activityTags,
    attachments: [],
    visibility: 'private',
    createdAt: '2026-12-07T12:00:00Z',
  };
}

const SAMPLE_RECORDS = [
  '비 맞으면서 출근하고 회의 3개, 저녁엔 헬스장 갔어요',
  '아무것도 안 하고 푹 쉬었어요',
  '야근하고 너무 힘들어서 울었다',
  '카페에서 친구 만나서 수다 떨고 책 읽었어요',
  '방 청소하고 빨래 개고 설거지까지 끝냈다. 드디어!',
  '오늘은 그냥 그랬다',
];

describe('묶음 등록', () => {
  it('노말이 등록돼 있고, 등록된 id는 정해 둔 테마 id뿐이다', () => {
    expect(THEME_TEXTS.normal).toBeDefined();
    for (const [id, pack] of PACKS) {
      expect(THEME_IDS).toContain(id);
      expect(pack.id).toBe(id);
    }
  });

  it('글 묶음이 있는 테마는 서버 프롬프트 묶음과 앱 그림 폴더도 있다', () => {
    for (const [id] of PACKS) {
      expect(THEME_PROMPTS[id], `${id} 프롬프트`).toBeDefined();
      expect(THEME_PROMPTS[id]!.id).toBe(id);
      expect(existsSync(path.join(ASSETS, id)), `assets/themes/${id}`).toBe(true);
    }
  });
});

describe('금지어 검사 자체', () => {
  it('장르 관습 문구를 잡는다', () => {
    expect(bannedHits([['titles.work', 'E급 헌터의 승급'], ['titles.rest', '삼류 무사의 내상 치료']])).toEqual([
      'titles.work: "E급" (비교·서열)',
      'titles.rest: "삼류" (비교·서열)',
      'titles.rest: "내상" (다침·깎임)',
    ]);
  });
});

describe.each(PACKS)('묶음 검사: %s', (id, pack) => {
  it('칸마다 글이 비어 있지 않다', () => {
    expect(Object.keys(pack.loot).sort()).toEqual([...LOOT_IDS].sort());
    for (const id of LOOT_IDS) {
      expect(pack.loot[id].name.trim(), `loot.${id}`).not.toBe('');
      expect(pack.loot[id].description.trim(), `loot.${id}.description`).not.toBe('');
      expect(pack.loot[id].flavorText.trim(), `loot.${id}.flavorText`).not.toBe('');
    }
    for (const slot of TITLE_SLOTS) expect(pack.titles[slot].trim(), `titles.${slot}`).not.toBe('');
    for (const key of CURRENCY_KEYS) expect(pack.words.currency[key].trim(), `currency.${key}`).not.toBe('');
    for (const mood of HERO_MOODS) expect(pack.mood[mood].line.trim(), `mood.${mood}`).not.toBe('');
    for (const key of ['line', 'hi'] as const) expect(pack.restAwake[key].trim(), `restAwake.${key}`).not.toBe('');
    expect(pack.words.className.length).toBeGreaterThan(0);
    expect(pack.words.className[0].fromLevel).toBe(1);
    // 숙련도 부르는 말 — "러닝 숙련도 Lv 3" 한 줄과 표 제목에 들어가야 한다
    expect(pack.words.skill.trim(), 'words.skill').not.toBe('');
    expect(pack.words.skill.length, 'words.skill').toBeLessThanOrEqual(4);
  });

  it('전리품 이름이 서로 겹치지 않고, 다른 테마와도 같은 이름을 쓰지 않는다', () => {
    const names = LOOT_IDS.map((lootId) => pack.loot[lootId].name);
    expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
    const others = PACKS.filter(([other]) => other !== id).flatMap(([, other]) => LOOT_IDS.map((lootId) => other.loot[lootId].name));
    expect(names.filter((name) => others.includes(name))).toEqual([]);
  });

  it('금지어가 없다 (진단·비교·서열·다침·벌주는 피로)', () => {
    const prompt = THEME_PROMPTS[id]!;
    const texts = [
      ...strings(pack),
      ...strings({ label: prompt.label, world: prompt.world, props: prompt.props, example: prompt.example }, 'prompt'),
    ];
    expect(bannedHits(texts)).toEqual([]);
  });

  it(`길이: 전리품 ${MAX_LENGTH.loot}자, 칭호 ${MAX_LENGTH.title}자, 능력치 ${MAX_LENGTH.stat}자 이하`, () => {
    const over = [
      ...LOOT_IDS.filter((s) => pack.loot[s].name.length > MAX_LENGTH.loot).map((s) => `loot.${s}: ${pack.loot[s].name}`),
      ...TITLE_SLOTS.filter((s) => pack.titles[s].length > MAX_LENGTH.title).map((s) => `titles.${s}: ${pack.titles[s]}`),
      ...Object.entries(pack.stats)
        .filter(([, label]) => label.length > MAX_LENGTH.stat)
        .map(([k, label]) => `stats.${k}: ${label}`),
    ];
    expect(over).toEqual([]);
  });

  it('그림: 윤슬 640×640(@2x)·960×960(@3x), 전리품·재화 256×256, 모두 투명, 파일 이름 = 변형 id', () => {
    const dir = path.join(ASSETS, id);
    for (const mood of HERO_MOODS) {
      expect(png(path.join(dir, 'hero', `${mood}@2x.png`))).toEqual({ width: 640, height: 640, rgba: true });
      expect(png(path.join(dir, 'hero', `${mood}@3x.png`))).toEqual({ width: 960, height: 960, rgba: true });
    }
    for (const lootId of LOOT_IDS) {
      expect(png(path.join(dir, 'loot', `${lootId}.png`))).toEqual({ width: 256, height: 256, rgba: true });
    }
    for (const key of CURRENCY_KEYS) {
      expect(png(path.join(dir, 'currency', `${key}.png`))).toEqual({ width: 256, height: 256, rgba: true });
    }
  });

  it('프롬프트 테마 블록이 이 테마의 전리품 이름·칭호 문구를 칸과 함께 싣는다', () => {
    const block = buildThemeBlock(id);
    for (const slot of LOOT_SLOTS) expect(block).toContain(`- ${slot}: ${pack.loot[slot].name} — `);
    for (const slot of TITLE_SLOTS) expect(block).toContain(`- ${slot}: ${pack.titles[slot]} — `);
  });

  it('보상 무관: 같은 기록이면 경험치·재화·능력치 키·전리품 칸·칭호 칸이 노말과 같다', async () => {
    const normal = THEME_TEXTS.normal!;
    for (const rawText of SAMPLE_RECORDS) {
      const a = generateAdventureFromEntry(entry(rawText), { streakDays: 3 }, pack);
      const b = generateAdventureFromEntry(entry(rawText), { streakDays: 3 }, normal);
      const pick = (r: typeof a) => ({
        xp: r.xpGained,
        currency: r.currencyGained,
        stats: r.statDeltas.map((d) => [d.key, d.delta, d.tone]),
        loot: r.loot.map((l) => [l.id, l.quantity, l.rarity]),
        titleSlot: r.titleSlot,
        heroTheme: r.heroTheme,
      });
      expect(pick(a), rawText).toEqual(pick(b));
      expect(a.themeId).toBe(id);

      const mock = new MockAdventureProvider();
      const input = {
        rawText,
        moodTags: [],
        activityTags: [],
        date: '2026-12-07',
        locale: 'ko-KR' as const,
        profile: { displayName: '모험가', level: 3, className: '탐험가', streakDays: 3 },
        stillOverseas: SEND_OK,
      };
      const [x, y] = await Promise.all([mock.generate({ ...input, theme: id }), mock.generate({ ...input, theme: 'normal' })]);
      const keys = (o: typeof x) => ({
        xp: o.xpGained,
        currency: o.currencyGained,
        stats: o.statDeltas,
        loot: o.loot,
        titleSlot: o.titleSlot,
      });
      expect(keys(x), rawText).toEqual(keys(y));
    }
  });
});

describe('퀘스트 경험치 그림 (모든 테마 같음)', () => {
  it('xp.png 256×256(64칸 ×4)·xp-small.png 64×64(16칸 ×4), 모서리 투명', () => {
    const images = path.resolve(HERE, '../../assets/images');
    for (const [file, size] of [['xp.png', 256], ['xp-small.png', 64]] as const) {
      const img = readRgbaPng(path.join(images, file));
      expect([img.width, img.height], file).toEqual([size, size]);
      expect([alphaAt(img, 0, 0), alphaAt(img, size - 1, size - 1)], file).toEqual([0, 0]);
      expect(isIntegerGrid(img, 4), file).toBe(true);
    }
  });
});

describe.each(PACKS)('묶음 검사 (픽셀·파일 이름·개인정보·장면 재료): %s', (id, pack) => {
  const dir = path.join(ASSETS, id);

  it.each(HERO_MOODS)('윤슬 %s: 모서리 투명, @3x는 @2x를 최근접으로 키운 그림', (mood) => {
    const x2 = readRgbaPng(path.join(dir, 'hero', `${mood}@2x.png`));
    const x3 = readRgbaPng(path.join(dir, 'hero', `${mood}@3x.png`));
    expect(alphaAt(x2, 0, 0)).toBe(0);
    expect(alphaAt(x2, 639, 0)).toBe(0);
    expect(isNearestUpscale(x2, x3)).toBe(true);
  });

  it('전리품·재화: 네 모서리 투명, 64칸 격자 ×4 (4×4 칸마다 같은 색)', () => {
    const files = [
      ...LOOT_IDS.map((lootId) => path.join(dir, 'loot', `${lootId}.png`)),
      ...CURRENCY_KEYS.map((key) => path.join(dir, 'currency', `${key}.png`)),
    ];
    const bad = files.filter((file) => {
      const img = readRgbaPng(file);
      const corners = [[0, 0], [255, 0], [0, 255], [255, 255]].every(([x, y]) => alphaAt(img, x, y) === 0);
      return !corners || !isIntegerGrid(img, 4);
    });
    expect(bad.map((f) => path.relative(ASSETS, f))).toEqual([]);
  });

  it('퀘스트 표식: token 256×256(64칸 ×4), token-small·stardust-small 64×64(16칸 ×4), 모서리 투명, 남는 파일 없음', () => {
    const quest = path.join(dir, 'quest');
    expect(readdirSync(quest).filter((f) => f.endsWith('.png')).sort()).toEqual(['stardust-small.png', 'token-small.png', 'token.png']);
    const bad = [
      ['token.png', 256],
      ['token-small.png', 64],
      ['stardust-small.png', 64],
    ].filter(([file, size]) => {
      const img = readRgbaPng(path.join(quest, file as string));
      const edge = (size as number) - 1;
      const corners = [[0, 0], [edge, 0], [0, edge], [edge, edge]].every(([x, y]) => alphaAt(img, x, y) === 0);
      return img.width !== size || img.height !== size || !corners || !isIntegerGrid(img, 4);
    });
    expect(bad.map(([file]) => file)).toEqual([]);
  });

  it('그림 파일 이름이 변형 id·모습 id와 정확히 같다 (남는 파일 없음)', () => {
    const names = (folder: string) => readdirSync(path.join(dir, folder)).filter((f) => f.endsWith('.png')).sort();
    expect(names('loot')).toEqual(LOOT_IDS.map((s) => `${s}.png`).sort());
    expect(names('currency')).toEqual(CURRENCY_KEYS.map((k) => `${k}.png`).sort());
    expect(names('hero')).toEqual(HERO_MOODS.flatMap((m) => [`${m}@2x.png`, `${m}@3x.png`]).sort());
    expect(names('hero-coat')).toEqual(HERO_MOODS.flatMap((m) => [`${m}@2x.png`, `${m}@3x.png`]).sort());
    expect(names('keepsakes')).toEqual(POUCH_ITEMS.map((k) => `${k}.png`).sort());
  });

  it('앱 묶음의 전리품·표시 열쇠가 제 테마 폴더의 같은 이름 파일을 가리킨다', () => {
    const source = readFileSync(path.resolve(HERE, `../../src/theme/packs/${id}.ts`), 'utf8');
    const keysOf = (folder: string) =>
      [...source.matchAll(new RegExp(`^ +'?([\\w.]+)'?: require\\('../../../assets/themes/(\\w+)/${folder}/([\\w.]+)\\.png'\\)`, 'gm'))].map(
        ([, key, theme, file]) => {
          expect([theme, file], `${folder}.${key}`).toEqual([id, key]);
          return key;
        },
      );
    expect(keysOf('loot')).toEqual([...LOOT_IDS]);
    expect(keysOf('loot-marks')).toEqual(LOOT_IDS.filter((lootId) => lootRarity(lootId) >= 2));
  });

  it.each(HERO_MOODS)('코트 입은 윤슬 %s: 640·960 투명, @3x는 @2x를 최근접으로 키운 그림, 발 줄이 원래 윤슬과 같다', (mood) => {
    const x2 = readRgbaPng(path.join(dir, 'hero-coat', `${mood}@2x.png`));
    const x3 = readRgbaPng(path.join(dir, 'hero-coat', `${mood}@3x.png`));
    expect([x2.width, x2.height, x3.width, x3.height]).toEqual([640, 640, 960, 960]);
    expect(alphaAt(x2, 0, 0)).toBe(0);
    expect(alphaAt(x2, 639, 0)).toBe(0);
    expect(isNearestUpscale(x2, x3)).toBe(true);
    // 발 줄(맨 아래 불투명 줄)이 원래 윤슬과 같아야 바닥 그림자·장면 발 줄이 그대로 맞는다.
    // 반투명 점은 세지 않는다 (노말 원래 윤슬 recover에 옅은 점 하나가 있다)
    const plain = readRgbaPng(path.join(dir, 'hero', `${mood}@2x.png`));
    const bottom = (img: typeof x2) => {
      for (let y = img.height - 1; y >= 0; y--) {
        for (let x = 0; x < img.width; x++) if (alphaAt(img, x, y) >= 128) return y;
      }
      return -1;
    };
    expect(Math.abs(bottom(x2) - bottom(plain))).toBeLessThanOrEqual(4);
  });

  it('주머니 물건(주머니·코트·버프권): 256×256, 네 모서리 투명, 64칸 격자 ×4', () => {
    const bad = POUCH_ITEMS.filter((item) => {
      const img = readRgbaPng(path.join(dir, 'keepsakes', `${item}.png`));
      const corners = [[0, 0], [255, 0], [0, 255], [255, 255]].every(([x, y]) => alphaAt(img, x, y) === 0);
      return img.width !== 256 || img.height !== 256 || !corners || !isIntegerGrid(img, 4);
    });
    expect(bad).toEqual([]);
  });

  it('주머니 물건 이름 12자·설명 24자 이하', () => {
    const over = POUCH_ITEMS.flatMap((k) => [
      ...(pack.keepsakes[k].name.length > 12 ? [`${k}.name: ${pack.keepsakes[k].name}`] : []),
      ...(pack.keepsakes[k].description.length > 24 ? [`${k}.description: ${pack.keepsakes[k].description}`] : []),
    ]);
    expect(over).toEqual([]);
  });

  it('광장 카드에 실릴 수 있는 글(전리품·칭호·엔진 문장)에 개인정보 패턴이 없다', () => {
    const shared = strings({ loot: pack.loot, titles: pack.titles, engine: pack.engine });
    const hits = shared.flatMap(([at, text]) => findPrivacyMatches(text).map((m) => `${at}: ${m.kind} "${m.text}"`));
    expect(hits).toEqual([]);
  });

  it('장면 재료는 24개 이상이고 겹치지 않는다 (같은 기록도 다른 장면이 나오게)', () => {
    const { props } = THEME_PROMPTS[id]!;
    expect(props.length).toBeGreaterThanOrEqual(24);
    expect(new Set(props).size).toBe(props.length);
  });
});

/** 장면이 있는 테마 (assets/themes/<테마>/scenes). 지금은 셋 다 — 장면이 없는 테마는 앱이 둥근 무대로 그린다 */
const SCENE_THEMES = PACKS.map(([id]) => id).filter((id) => existsSync(path.join(ASSETS, id, 'scenes')));

/** '#rrggbb'의 상대 밝기 (0 검정 – 1 흰색, sRGB) */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

describe('장면 등록', () => {
  it('지금 테마 셋은 모두 장면이 있다', () => {
    expect(SCENE_THEMES.sort()).toEqual(['hunter', 'murim', 'normal']);
  });
});

describe.each(SCENE_THEMES)('장면 검사: %s', (id) => {
  const dir = path.join(ASSETS, id, 'scenes');
  const info = JSON.parse(readFileSync(path.join(dir, 'scene.json'), 'utf8')) as SceneInfo;

  it('장소 둘 × 낮·밤 그림: @2x 780×1040, @3x 1170×1560 WebP, 남는 파일 없음', () => {
    const expected: string[] = ['scene.json'];
    for (const place of SCENE_PLACES) {
      for (const light of SCENE_LIGHTS) {
        expect(webpSize(path.join(dir, `${place}-${light}@2x.webp`)), `${place}-${light}@2x`).toEqual({ width: 780, height: 1040 });
        expect(webpSize(path.join(dir, `${place}-${light}@3x.webp`)), `${place}-${light}@3x`).toEqual({ width: 1170, height: 1560 });
        expected.push(`${place}-${light}@2x.webp`, `${place}-${light}@3x.webp`);
      }
    }
    expect(readdirSync(dir).sort()).toEqual(expected.sort());
  });

  it(`scene.json: 장소마다 이름, 전리품 자리 ${SCENE_PROP_COUNT}개(그림 안 0–1, 배율 0.5·1), 낮·밤 끝 색`, () => {
    expect(Object.keys(info).sort()).toEqual([...SCENE_PLACES].sort());
    for (const place of SCENE_PLACES) {
      const spot = info[place];
      expect(spot.name.trim(), `${place}.name`).not.toBe('');
      expect(spot.props, `${place}.props`).toHaveLength(SCENE_PROP_COUNT);
      for (const [i, prop] of spot.props.entries()) {
        const where = `${place}.props[${i}]`;
        expect(prop.x, where).toBeGreaterThanOrEqual(0);
        expect(prop.x, where).toBeLessThanOrEqual(1);
        expect(prop.y, where).toBeGreaterThanOrEqual(0);
        expect(prop.y, where).toBeLessThanOrEqual(1);
        expect([0.5, 1], where).toContain(prop.scale);
      }
      expect(spot.fade, `${place}.fade`).toMatch(/^#[0-9a-f]{6}$/);
      expect(spot.fadeNight, `${place}.fadeNight`).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it('밤 그림은 정말 어둡다 (밤 끝 색 밝기 0.1 아래), 낮 끝 색은 밝다', () => {
    for (const place of SCENE_PLACES) {
      expect(luminance(info[place].fadeNight), `${place}.fadeNight ${info[place].fadeNight}`).toBeLessThan(0.1);
      expect(luminance(info[place].fade), `${place}.fade ${info[place].fade}`).toBeGreaterThan(0.6);
    }
  });

  it('전리품 자리는 윤슬이 서는 가운데 폭 40%·발 줄 근처를 피한다', () => {
    for (const place of SCENE_PLACES) {
      for (const [i, prop] of info[place].props.entries()) {
        const inCenter = prop.x > 0.3 && prop.x < 0.7;
        expect(inCenter && prop.y > 0.45, `${place}.props[${i}] (${prop.x}, ${prop.y})`).toBe(false);
      }
    }
  });
});

describe.each(PACKS)('전리품 바닥 표: %s', (id) => {
  it('lootFeet.ts의 아래 빈 줄 수가 그림과 같다 (장면 소품을 보이는 바닥에 맞춘다)', () => {
    const table = LOOT_FOOT_CELLS[id];
    expect(table, `${id} 표`).toBeDefined();
    for (const lootId of LOOT_IDS) {
      const img = readRgbaPng(path.join(ASSETS, id, 'loot', `${lootId}.png`));
      let bottom = img.height - 1;
      while (bottom > 0 && [...Array(img.width).keys()].every((x) => alphaAt(img, x, bottom) === 0)) bottom--;
      expect(table![lootId], `${id}/${lootId}`).toBe((img.height - 1 - bottom) / 4);
    }
  });
});

