/**
 * 전리품 희귀도 표시 그림을 전리품 그림에서 만든다 — assets/themes/<테마>/loot-marks/<변형>.png.
 * ★2는 발밑의 얇은 고리, ★3부터는 물건 둘레. 전리품 그림을 새로 넣거나 고쳤으면 다시 돌린다:
 * `cd server && npx tsx scripts/loot-marks.ts` (server/tests/lootMarks.test.ts가 지금 그림과 맞는지 본다).
 *
 * 밝은 금빛에 어두운 금빛 테두리를 한 칸 두른다 — 낮 바탕에서는 테두리가, 밤 바탕에서는 금빛이 또렷하다.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { PNG } from 'pngjs';

import { LOOT_IDS, lootRarity, type Rarity, THEME_TEXTS } from '../../packages/shared/src/index.js';

/** 전리품 그림의 격자 (256px = 64칸 ×4) */
const CELLS = 64;
const SCALE = 4;
/** 이보다 작은 조각(둘레의 반짝이·김)은 물건으로 치지 않는다 (칸) */
const MIN_PIECE = 40;

/** 한 칸의 값: 빈 칸 · 어두운 테두리 · 밝은 금빛 */
export const MARK_COLORS = [null, [140, 98, 16], [248, 200, 72]] as const;
const RIM = 1;
const GOLD = 2;

/** 둘레: 물건 가장자리에서 두 칸은 금빛, 그다음 한 칸은 테두리 */
const EDGE_GOLD = 2.3;
const EDGE_RIM = 3.3;

/** 고리: 발밑 물건 폭보다 양옆으로 조금 넓은 납작한 타원 (칸) */
const RING_FOOT_ROWS = 8;
const RING_MARGIN = 6;
const RING_HALF_WIDTH = { min: 15, max: 29 };
const RING_HALF_HEIGHT = 5;

const cell = (x: number, y: number) => y * CELLS + x;

/** 물건 칸만 1 (떨어져 있는 작은 반짝이는 뺀다) */
function bodyCells(image: { width: number; data: Uint8Array }): Uint8Array {
  const filled = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < CELLS && y < CELLS && image.data[((y * SCALE + 1) * image.width + x * SCALE + 1) * 4 + 3] > 0;
  const body = new Uint8Array(CELLS * CELLS);
  const seen = new Uint8Array(CELLS * CELLS);
  for (let start = 0; start < seen.length; start++) {
    if (seen[start] || !filled(start % CELLS, Math.floor(start / CELLS))) continue;
    const piece = [start];
    seen[start] = 1;
    for (const at of piece) {
      const [x, y] = [at % CELLS, Math.floor(at / CELLS)];
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (!filled(nx, ny) || seen[cell(nx, ny)]) continue;
        seen[cell(nx, ny)] = 1;
        piece.push(cell(nx, ny));
      }
    }
    if (piece.length >= MIN_PIECE) for (const at of piece) body[at] = 1;
  }
  return body;
}

function edgeCells(body: Uint8Array): Uint8Array {
  const reach = Math.ceil(EDGE_RIM);
  return Uint8Array.from(body, (inside, at) => {
    if (inside) return 0;
    const [x, y] = [at % CELLS, Math.floor(at / CELLS)];
    let near = Infinity;
    for (let by = Math.max(0, y - reach); by <= Math.min(CELLS - 1, y + reach); by++) {
      for (let bx = Math.max(0, x - reach); bx <= Math.min(CELLS - 1, x + reach); bx++) {
        if (body[cell(bx, by)]) near = Math.min(near, Math.hypot(bx - x, by - y));
      }
    }
    return near <= EDGE_GOLD ? GOLD : near <= EDGE_RIM ? RIM : 0;
  });
}

function ringCells(body: Uint8Array): Uint8Array {
  const foot = Math.floor(body.lastIndexOf(1) / CELLS);
  const xs = [...body.keys()].filter((at) => body[at] && Math.floor(at / CELLS) > foot - RING_FOOT_ROWS).map((at) => at % CELLS);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const halfWidth = Math.min(RING_HALF_WIDTH.max, Math.max(RING_HALF_WIDTH.min, (right - left) / 2 + RING_MARGIN));
  const cx = Math.min(CELLS - 2 - halfWidth, Math.max(1 + halfWidth, (left + right) / 2));
  const cy = Math.min(foot, CELLS - 2 - RING_HALF_HEIGHT);
  return Uint8Array.from(body, (_, at) => {
    const [dx, dy] = [(at % CELLS) - cx, Math.floor(at / CELLS) - cy];
    const inEllipse = (w: number, h: number) => (dx / w) ** 2 + (dy / h) ** 2 <= 1;
    if (inEllipse(halfWidth - 2, RING_HALF_HEIGHT - 1)) return 0;
    return inEllipse(halfWidth + 0.5, RING_HALF_HEIGHT + 0.5) ? GOLD : inEllipse(halfWidth + 1.5, RING_HALF_HEIGHT + 1.5) ? RIM : 0;
  });
}

/** 전리품 그림 → 희귀도 표시의 칸별 값 (64×64, MARK_COLORS의 자리) */
export function markCells(image: { width: number; data: Uint8Array }, rarity: Rarity): Uint8Array {
  const body = bodyCells(image);
  return rarity >= 3 ? edgeCells(body) : ringCells(body);
}

function markPng(cells: Uint8Array): Buffer {
  const png = new PNG({ width: CELLS * SCALE, height: CELLS * SCALE });
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const color = MARK_COLORS[cells[cell(Math.floor(x / SCALE), Math.floor(y / SCALE))]];
      png.data.set(color ? [...color, 255] : [0, 0, 0, 0], (y * png.width + x) * 4);
    }
  }
  return PNG.sync.write(png, { deflateLevel: 9 });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const themes = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../assets/themes');
  for (const theme of Object.keys(THEME_TEXTS)) {
    const out = path.join(themes, theme, 'loot-marks');
    mkdirSync(out, { recursive: true });
    for (const id of LOOT_IDS.filter((loot) => lootRarity(loot) >= 2)) {
      const art = PNG.sync.read(readFileSync(path.join(themes, theme, 'loot', `${id}.png`)));
      writeFileSync(path.join(out, `${id}.png`), markPng(markCells(art, lootRarity(id))));
    }
  }
}
