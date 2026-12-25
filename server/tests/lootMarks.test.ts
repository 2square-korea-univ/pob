import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { CHEER_KINDS, CHEER_NAMES, LOOT_IDS, lootRarity, PARTY_NEWS, PARTY_NEWS_NAMES, THEME_IDS } from '../../packages/shared/src/index.js';
import { MARK_COLORS, markCells } from '../scripts/loot-marks.js';
import { alphaAt, readRgbaPng } from './helpers/png.js';

const ASSETS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../assets');
const RARE = LOOT_IDS.filter((id) => lootRarity(id) >= 2);

describe.each(THEME_IDS)('희귀도 표시 그림: %s', (theme) => {
  const dir = path.join(ASSETS, 'themes', theme);

  it('★2 이상만 하나씩 있다', () => {
    expect(readdirSync(path.join(dir, 'loot-marks')).sort()).toEqual(RARE.map((id) => `${id}.png`).sort());
  });

  it.each(RARE)('%s: 지금 전리품 그림에서 만든 것이다 (고쳤으면 server/scripts/loot-marks.ts를 다시)', (id) => {
    const art = readRgbaPng(path.join(dir, 'loot', `${id}.png`));
    const mark = readRgbaPng(path.join(dir, 'loot-marks', `${id}.png`));
    const cells = markCells(art, lootRarity(id));
    expect([mark.width, mark.height]).toEqual([256, 256]);
    const wrong = [...cells.keys()].filter((at) => {
      const from = ((Math.floor(at / 64) * 4 + 1) * mark.width + (at % 64) * 4 + 1) * 4;
      const [r, g, b, a] = mark.data.subarray(from, from + 4);
      const color = MARK_COLORS[cells[at]];
      return color ? r !== color[0] || g !== color[1] || b !== color[2] || a !== 255 : a !== 0;
    });
    expect(wrong).toEqual([]);
    // 물건에 다 가리지 않고 보이는 칸이 있다
    const seen = [...cells.keys()].filter((at) => cells[at] === 2 && alphaAt(art, (at % 64) * 4 + 1, Math.floor(at / 64) * 4 + 1) === 0);
    expect(seen.length).toBeGreaterThan(20);
  });
});

describe('파티 그림', () => {
  it('응원 셋 × 테마(256px), 좋은 소식 넷(128px), 초대 미리보기', () => {
    const cheers = THEME_IDS.flatMap((theme) => CHEER_KINDS.map((kind) => `${theme}-${kind}.png`));
    const news = PARTY_NEWS.map((kind) => `news-${kind}.png`);
    expect(readdirSync(path.join(ASSETS, 'party')).filter((f) => !f.startsWith('.')).sort()).toEqual([...cheers, ...news, 'invite.jpg'].sort());
    for (const file of cheers) expect(readRgbaPng(path.join(ASSETS, 'party', file)).width, file).toBe(256);
    for (const file of news) expect(readRgbaPng(path.join(ASSETS, 'party', file)).width, file).toBe(128);
  });

  it('이름은 단추 셋이 한 줄에 놓이게 여섯 자까지', () => {
    for (const theme of THEME_IDS) {
      for (const kind of CHEER_KINDS) expect(CHEER_NAMES[theme][kind].length, `${theme}.${kind}`).toBeLessThanOrEqual(6);
      for (const kind of PARTY_NEWS) expect(PARTY_NEWS_NAMES[theme][kind].length, `${theme}.${kind}`).toBeGreaterThan(0);
    }
  });
});
