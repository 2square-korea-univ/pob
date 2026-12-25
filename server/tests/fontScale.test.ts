import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { FONT_SCALE_MAX } from '../../src/theme/fontScale.js';

/**
 * 글자 배율 상한 (src/theme/fontScale.ts, 2026-12-10 오너 결정) — 기기 글자 크기를 1.35배까지만 따른다.
 * iOS 접근성 크기(AX1~)에서 날짜 알약·탭 이름·Lv 칩이 잘리던 것을 막는다.
 */

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HERE, '../../src');
const WRAPPER = path.join(SRC, 'components/common/ScaledText.tsx');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sources(full);
    return /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

describe('글자 배율 상한', () => {
  it('일반 설정의 가장 큰 칸(iOS XXXL 1.35)까지는 따르고, 접근성 크기(AX1 1.64~)부터는 더 키우지 않는다', () => {
    expect(FONT_SCALE_MAX).toBe(1.35);
  });

  it('Text·TextInput은 상한을 기본으로 달고, 한 자리에서 넘기면 그 값을 쓴다', () => {
    const source = readFileSync(WRAPPER, 'utf8');
    expect(source).toContain('<RNText maxFontSizeMultiplier={FONT_SCALE_MAX} {...props} />');
    // 뒤에 붙는 것은 style뿐이다 (안드로이드 기본 여백 없애기)
    expect(source).toContain('<RNTextInput maxFontSizeMultiplier={FONT_SCALE_MAX} {...props} style={[NO_DEFAULT_PADDING, style]} />');
  });

  it('앱 글은 모두 ScaledText로 — react-native의 Text·TextInput을 바로 가져오는 파일이 없다', () => {
    const direct = sources(SRC)
      .filter((file) => file !== WRAPPER)
      .filter((file) => {
        const imports = readFileSync(file, 'utf8').match(/import \{[^}]*\} from 'react-native';/g) ?? [];
        return imports.some((line) => /[{,\s](Text|TextInput)\s*[,}]/.test(line));
      })
      .map((file) => path.relative(SRC, file));
    expect(direct).toEqual([]);
  });

  it('린트도 같은 것을 막는다', () => {
    const config = readFileSync(path.join(HERE, '../../eslint.config.js'), 'utf8');
    expect(config).toContain('importNames: ["Text", "TextInput"]');
    expect(config).toContain('ignores: ["src/components/common/ScaledText.tsx"]');
  });
});
