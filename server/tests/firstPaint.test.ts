import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

import { SCENE_TIME_STARTS, sceneLightOf, sceneTimeAt, THEME_TEXTS, type ThemeId } from '../../packages/shared/src/index.js';
import {
  firstPaintScript,
  LAST_THEME_KEY,
  NIGHT_BY_HOUR,
  SPLASH_HERO_PT,
  type FirstPaintColors,
} from '../../src/theme/firstPaint.js';
import { paletteOf, type SurfaceColors } from '../../src/theme/palette.js';

/**
 * 첫 화면 (src/theme/firstPaint.ts) — 앱을 열 때 처음 비치는 색이 앱 첫 그림의 바탕과 이어지는지.
 * iOS·Android는 네이티브 스플래시 → BootSplash, 웹은 HTML 머리의 첫 칠 스크립트.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const THEMES = Object.keys(THEME_TEXTS) as ThemeId[];

function surfaceOf(id: ThemeId): { day: SurfaceColors; night: SurfaceColors } {
  return JSON.parse(readFileSync(path.join(ROOT, 'assets/themes', id, 'surface/surface.json'), 'utf8'));
}

/** 앱이 그리는 화면 바탕 (surface.tsx lookOf → paletteOf(...).paper) */
const COLORS: FirstPaintColors = Object.fromEntries(
  THEMES.map((id) => {
    const s = surfaceOf(id);
    return [id, { day: paletteOf(s.day, 'day').paper, night: paletteOf(s.night, 'night').paper }];
  }),
);

describe('네이티브 스플래시 (app.json)', () => {
  const app = JSON.parse(readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
  const plugin = app.expo.plugins.find((p: unknown) => Array.isArray(p) && p[0] === 'expo-splash-screen');
  const splash = plugin?.[1];

  it('노말 낮·밤 바탕 + 노말 윤슬 — BootSplash가 이 그림 그대로 이어받는다', () => {
    expect(splash).toBeTruthy();
    expect(splash.backgroundColor.toLowerCase()).toBe(COLORS.normal!.day);
    expect(splash.dark.backgroundColor.toLowerCase()).toBe(COLORS.normal!.night);
    expect(splash.image).toBe('./assets/themes/normal/hero/lively@2x.png');
    expect(splash.dark.image).toBe(splash.image);
    expect(splash.imageWidth).toBe(SPLASH_HERO_PT);
  });

  it('화면 뒤 바탕도 노말 낮 바탕 (스플래시와 같은 색)', () => {
    expect(app.expo.backgroundColor.toLowerCase()).toBe(COLORS.normal!.day);
  });
});

describe('밤 시각표', () => {
  it('장면 때 고르기와 같다 (20–05시가 밤)', () => {
    expect(NIGHT_BY_HOUR).toHaveLength(24);
    for (let h = 0; h < 24; h++) expect(NIGHT_BY_HOUR[h]).toBe(sceneLightOf(sceneTimeAt(h)) === 'night');
    expect(NIGHT_BY_HOUR[19]).toBe(false);
    expect(NIGHT_BY_HOUR[20]).toBe(true);
    expect(NIGHT_BY_HOUR[4]).toBe(true);
    expect(NIGHT_BY_HOUR[5]).toBe(false);
  });
});

describe('iOS 밤 스플래시 (modules/night-splash)', () => {
  const swift = readFileSync(path.join(ROOT, 'modules/night-splash/ios/NightSplashAppDelegateSubscriber.swift'), 'utf8');

  it('네이티브가 밤으로 옮기는 시각이 장면 때 고르기와 같다', () => {
    expect(Number(/nightStartHour = (\d+)/.exec(swift)?.[1])).toBe(SCENE_TIME_STARTS.night);
    expect(Number(/morningStartHour = (\d+)/.exec(swift)?.[1])).toBe(SCENE_TIME_STARTS.morning);
  });

  it('JS가 같은 이름으로 묻는다', () => {
    const module = readFileSync(path.join(ROOT, 'modules/night-splash/ios/NightSplashModule.swift'), 'utf8');
    const boot = readFileSync(path.join(ROOT, 'src/components/common/BootSplash.tsx'), 'utf8');
    expect(module).toContain('Name("NightSplash")');
    expect(module).toContain('Function("isDimmed")');
    expect(boot).toContain("requireOptionalNativeModule<{ isDimmed(): boolean }>('NightSplash')");
  });
});

describe('웹 첫 칠 스크립트', () => {
  /** 브라우저 흉내: 시각·다크 모드·localStorage를 정해 스크립트를 돌리고 칠한 색을 돌려준다 */
  function paint(opts: { hour: number; dark?: boolean; theme?: string | null; search?: string; dev?: boolean; storageThrows?: boolean }) {
    const appended: { id: string; textContent: string }[] = [];
    const themeColor = { content: '' };
    const hour = opts.hour;
    class FakeDate {
      getHours() {
        return hour;
      }
    }
    const context = {
      Date: FakeDate,
      location: { search: opts.search ?? '' },
      localStorage: {
        getItem(key: string) {
          if (opts.storageThrows) throw new Error('blocked');
          return key === LAST_THEME_KEY ? (opts.theme ?? null) : null;
        },
      },
      window: { matchMedia: (q: string) => ({ matches: q.includes('dark') && !!opts.dark }) },
      document: {
        createElement: () => ({ id: '', textContent: '' }),
        head: { appendChild: (el: { id: string; textContent: string }) => appended.push(el) },
        querySelector: (q: string) =>
          q === 'meta[name="theme-color"]' ? { setAttribute: (k: string, v: string) => k === 'content' && (themeColor.content = v) } : null,
      },
    };
    vm.runInNewContext(firstPaintScript(COLORS, 'normal', opts.dev ?? false), context);
    expect(appended).toHaveLength(1);
    const color = /background-color:(#[0-9a-f]{6})/.exec(appended[0]!.textContent)?.[1];
    // 홈 화면 웹 앱의 상태 막대(theme-color)도 같은 색
    expect(themeColor.content).toBe(color);
    return color;
  }

  it('세 테마 × 낮·밤 × 밝은·다크 모드: 앱 첫 그림과 같은 바탕', () => {
    for (const theme of THEMES) {
      expect(paint({ hour: 12, theme })).toBe(COLORS[theme]!.day);
      expect(paint({ hour: 22, theme })).toBe(COLORS[theme]!.night);
      expect(paint({ hour: 3, theme })).toBe(COLORS[theme]!.night);
      expect(paint({ hour: 12, theme, dark: true })).toBe(COLORS[theme]!.night);
      expect(paint({ hour: 22, theme, dark: true })).toBe(COLORS[theme]!.night);
    }
  });

  it('테마를 모르거나 못 읽으면 노말', () => {
    expect(paint({ hour: 12, theme: null })).toBe(COLORS.normal!.day);
    expect(paint({ hour: 22, theme: 'unknown' })).toBe(COLORS.normal!.night);
    expect(paint({ hour: 22, theme: 'hunter', storageThrows: true })).toBe(COLORS.normal!.night);
  });

  it('?hour=는 개발 중에만 시각을 바꾼다', () => {
    expect(paint({ hour: 12, theme: 'murim', search: '?hour=21', dev: true })).toBe(COLORS.murim!.night);
    expect(paint({ hour: 12, theme: 'murim', search: '?hour=21', dev: false })).toBe(COLORS.murim!.day);
    expect(paint({ hour: 22, theme: 'murim', search: '?x=1&hour=7', dev: true })).toBe(COLORS.murim!.day);
  });
});
