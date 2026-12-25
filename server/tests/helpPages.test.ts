import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * 앱 밖 도움 페이지(public/)는 앱 화면의 단추 이름을 그대로 적는다. 이름이 바뀌면 앱을 지운 사람이 계정을 지울 길을 잃는다.
 */

const root = path.resolve(__dirname, '../..');
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8');
const strongs = (html: string) => [...html.matchAll(/<strong>([^<]+)<\/strong>/g)].map((m) => m[1]!);

const screens = [
  'src/components/legal/AgeGate.tsx',
  'src/components/legal/AccountDelete.tsx',
  'src/app/(tabs)/_layout.tsx',
].map(read).join('\n');

describe('앱 밖 도움 페이지', () => {
  it.each(['public/delete-account.html', 'public/support.html'])('%s의 단추 이름이 앱 화면에 있다', (file) => {
    const names = strongs(read(file));
    expect(names.length).toBeGreaterThan(0);
    for (const name of names) expect(screens, name).toContain(name);
  });

  it('문의 주소는 처리방침과 같다', () => {
    const address = /'개인정보 문의', '([^']+)'/.exec(read('src/components/legal/legalDocs.ts'))![1]!;
    for (const file of ['public/delete-account.html', 'public/support.html']) {
      const mails = [...read(file).matchAll(/mailto:([^?"]+)/g)].map((m) => m[1]);
      expect(mails, file).toEqual([address]);
    }
  });
});
