import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { expect, it } from 'vitest';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../drizzle');

/** 두 브랜치가 같은 번호로 만들었을 때 이름만 바꾸면 앞 시각이 남고, drizzle은 이미 올린 것보다 앞선 줄을 말없이 건너뛴다 */
it('마이그레이션은 번호와 시각이 차례대로고, 줄마다 파일이 있다', () => {
  const { entries } = JSON.parse(readFileSync(path.join(DIR, 'meta/_journal.json'), 'utf8')) as { entries: { idx: number; when: number; tag: string }[] };
  expect(entries.map((e) => e.idx)).toEqual(entries.map((_, i) => i));
  for (const [i, entry] of entries.entries()) {
    expect(entry.tag).toMatch(new RegExp(`^${String(i).padStart(4, '0')}_`));
    if (i > 0) expect(entry.when, entry.tag).toBeGreaterThan(entries[i - 1]!.when);
  }
  expect(readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort()).toEqual(entries.map((e) => `${e.tag}.sql`));
});
