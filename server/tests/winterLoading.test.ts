import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/** 겨울옷 자료(1MB)는 입었거나 옷장을 연 사람만 받는다. 다른 화면이 바로 가져다 쓰면 모두의 첫 화면 묶음에 실린다 */

const src = fileURLToPath(new URL('../../src/', import.meta.url));
const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f));

/** 실행할 때 남는 정적 import만. `import type`과 `import()`는 묶음을 늘리지 않는다 */
function needs(file: string) {
  const text = readFileSync(join(src, file), 'utf8');
  const paths = [
    ...text.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?'([^']+)'/gm),
    ...text.matchAll(/\brequire\('([^']+)'\)/g),
  ].map(([, path]) => path);
  return paths.map((path) => (path.startsWith('@/') ? path.slice(2) : path.startsWith('.') ? relative(src, join(src, dirname(file), path)) : path));
}

describe('겨울옷 자료의 첫 로딩', () => {
  const importers = new Map(files.map((file) => [file, needs(file)]));
  const heavy = [
    'components/wardrobe/WinterSprite', 'components/wardrobe/WinterStage', 'components/wardrobe/partImages',
    'components/emotion/emotion', 'components/emotion/images', '../assets/wardrobe/',
  ];
  /** 나중에 받는 묶음 안의 파일들. 이 안에서는 서로 바로 부른다 */
  const inside = /^components\/(emotion\/|wardrobe\/(WinterSprite|WinterStage|WinterStage\.web|partImages|actor|cells|webStage)\.tsx?$)/;

  it('묶음 밖의 파일은 겨울옷 자료를 바로 가져다 쓰지 않는다', () => {
    const outside = [...importers].filter(([file]) => !inside.test(file));
    const found = outside.flatMap(([file, paths]) => paths
      .filter((path) => heavy.some((h) => path.startsWith(h)) || inside.test(`${path}.ts`) || inside.test(`${path}.tsx`))
      .map((path) => `${file} → ${path}`));
    expect(found).toEqual([]);
  });

  it('찾는 법이 맞는지: 묶음 안의 정적 import는 잡고, 화면은 WinterFigure로 쓴다', () => {
    expect(importers.get('components/wardrobe/WinterSprite.tsx')).toContain('components/wardrobe/partImages');
    expect(importers.get('components/wardrobe/WinterSprite.tsx')).toContain('../assets/wardrobe/yoonseul/manifest.json');
    expect(importers.get('components/hero/Hero.tsx')).toContain('components/wardrobe/WinterFigure');
    expect(readFileSync(join(src, 'components/wardrobe/WinterFigure.tsx'), 'utf8')).toContain("import('./WinterSprite')");
  });

  it('나눠 받는 곳은 앱 전체에서 한 곳이다. 둘이 되면 같이 쓰는 자료가 공통 파일로 묶여 첫 화면에 실린다', () => {
    const split = files.flatMap((file) => [...readFileSync(join(src, file), 'utf8')
      .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
      .matchAll(/(?<!typeof )\bimport\('([^']+)'\)/g)].map(([, path]) => `${file} → ${path}`));
    expect(split).toEqual(['components/wardrobe/WinterFigure.tsx → ./WinterSprite']);
  });
});
