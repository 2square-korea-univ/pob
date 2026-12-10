import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { APP_COLUMN_MAX, appColumnWidth, COLUMN_EDGE, columnFramed } from '../../src/theme/appColumn.js';

/**
 * 넓은 화면의 웹 — 앱 전체가 가운데 폰 폭 한 줄 안에 (src/theme/appColumn.ts, src/components/common/AppColumn.tsx).
 * 화면·알림·아래 고정 단추는 루트 _layout의 AppColumn 안에, 모달 시트는 MODAL_COLUMN으로 같은 폭에,
 * 장면·그림 크기는 창 폭이 아니라 한 줄 폭(useAppWidth)으로 잰다.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '../../src');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

const FILES = sourceFiles(SRC).map((file) => ({ rel: path.relative(SRC, file), text: readFileSync(file, 'utf8') }));

describe('한 줄 폭', () => {
  it('웹은 가장 큰 아이폰 폭(440)까지, 앱은 창 폭 그대로', () => {
    expect(APP_COLUMN_MAX).toBe(440);
    expect(appColumnWidth(390, true)).toBe(390);
    expect(appColumnWidth(440, true)).toBe(440);
    expect(appColumnWidth(768, true)).toBe(APP_COLUMN_MAX);
    expect(appColumnWidth(2560, true)).toBe(APP_COLUMN_MAX);
    expect(appColumnWidth(1024, false)).toBe(1024);
  });

  it('테두리는 바깥 바탕이 드러날 때만 — 폰 폭 PWA는 예전 그대로', () => {
    expect(columnFramed(390, true)).toBe(false);
    expect(columnFramed(440, true)).toBe(false);
    expect(columnFramed(APP_COLUMN_MAX + 2 * COLUMN_EDGE, true)).toBe(true);
    expect(columnFramed(2560, true)).toBe(true);
    expect(columnFramed(2560, false)).toBe(false);
  });
});

describe('모든 화면이 한 줄 안에', () => {
  it('루트 _layout이 화면·알림을 AppColumn으로 감싼다', () => {
    const layout = FILES.find((f) => f.rel === path.join('app', '_layout.tsx'))!.text;
    expect(layout).toMatch(/<AppColumn>\s*<Screens \/>\s*<Toast \/>\s*<FreshStartNotice \/>\s*<\/AppColumn>/);
    expect(layout).toMatch(/<AppColumn>\s*<AgeGate/);
    expect(layout).toMatch(/<AppColumn>\s*<AccountDeleted/);
  });

  it('모달은 body에 붙으므로 시트마다 MODAL_COLUMN을 단다', () => {
    const modals = FILES.filter((f) => /<Modal\b/.test(f.text));
    expect(modals.length).toBeGreaterThan(0);
    for (const f of modals) {
      expect(f.text, f.rel).toMatch(/style=\{\[styles\.sheet, MODAL_COLUMN,/);
    }
  });

  it('창 폭으로 그림을 재지 않는다 — useAppWidth를 쓴다 (높이는 괜찮다)', () => {
    const widthUsers = FILES.filter(
      (f) =>
        f.rel !== path.join('components', 'common', 'AppColumn.tsx') &&
        (/useWindowDimensions\(\)\.width/.test(f.text) ||
          /\{[^}]*\bwidth\b[^}]*\}\s*=\s*useWindowDimensions\(\)/.test(f.text) ||
          /Dimensions\.get\(/.test(f.text)),
    );
    expect(widthUsers.map((f) => f.rel)).toEqual([]);
  });
});
