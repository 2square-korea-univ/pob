import { AVATAR_SHEET_ORDER, type HeroMood } from '../../../packages/shared/src/index.js';
import type { AvatarKit } from './kit.js';
import { createRaster, rgbToHsv, type Raster } from './raster.js';

/**
 * 생성 시트 → 모습 여섯 장. 이미지 생성은 자홍 바탕 위에 3×2로 여섯 모습을 한 번에 그린다(한 번 부르면 얼굴이
 * 여섯 모습에서 같다 — 한 장씩 따로 그리면 모습마다 머리색·모자가 달라졌다, docs/GAME_SYSTEM.md 25절).
 *
 * 1. 자홍 바탕을 지운다 (자홍 근처 색 + 바탕에 붙은 보랏빛 테두리).
 * 2. 남은 점을 덩어리로 묶고, 덩어리 가운데가 있는 칸의 모습에 준다 — 그림이 칸 경계를 조금 넘어도 잘리지 않는다.
 * 3. 모습마다 윤슬과 같은 자리에 세운다: 몸 높이를 그 모습 윤슬과 같게, 발 줄과 발 가운데를 윤슬에 맞춘다
 *    (무대 바닥 그림자 heroFootX를 그대로 쓴다). 너무 넓으면 폭에 맞춰 줄인다.
 * 4. 윤슬 점 크기(640 그림에서 3px) 격자로 다시 찍는다. 칸마다 아홉 점 중 가운데값에 가장 가까운 실제 점을 골라
 *    없던 색이 생기지 않게 한다 (scripts/scenes/prepare_scenes.py와 같은 방식).
 *
 * 시트가 이 모양이 아니면(칸이 비었거나 그림이 너무 작음) SheetError — 부르는 쪽은 만들지 못한 것으로 친다.
 */

export class SheetError extends Error {}

const COLS = 3;
const ROWS = 2;
/** 덩어리로 치지 않는 작은 점 무리 (바탕 얼룩) */
const MIN_PIECE = 40;
/** 넓은 모습(누운 모습)도 캔버스 안에 둔다 */
const MAX_WIDTH = 620;

function isKey(r: number, g: number, b: number): boolean {
  const [h, s, v] = rgbToHsv(r, g, b);
  return h >= 275 && h <= 335 && s > 0.45 && v > 0.45;
}

/**
 * 자홍과 섞인 테두리 색 (갈색 머리 끝 + 자홍 = 진분홍, 외곽선 + 자홍 = 보라).
 * 밝은 분홍(분홍 머리 같은)은 넣지 않는다 — 섞인 색은 외곽선 때문에 어둡다.
 */
function isFringe(r: number, g: number, b: number): boolean {
  const [h, s, v] = rgbToHsv(r, g, b);
  return h >= 255 && h <= 350 && s > 0.3 && v < 0.85;
}

/** 머리카락 사이에 갇힌 작은 분홍 무리 (바탕이 비친 것) — 이보다 크면 그림의 일부로 본다 */
const MAX_TRAPPED = 60;

/** 바탕이면 0, 아니면 1 */
export function keyOut(sheet: Raster): Uint8Array {
  const { width: W, height: H, data } = sheet;
  const fg = new Uint8Array(W * H);
  for (let i = 0; i < fg.length; i++) fg[i] = isKey(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]) ? 0 : 1;
  // 바탕에 붙은 보랏빛 테두리 (자홍과 섞인 외곽선) — 두 번 깎는다
  for (let pass = 0; pass < 2; pass++) {
    const drop: number[] = [];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (!fg[i] || !isFringe(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])) continue;
        const touches =
          (x > 0 && !fg[i - 1]) || (x < W - 1 && !fg[i + 1]) || (y > 0 && !fg[i - W]) || (y < H - 1 && !fg[i + W]);
        if (touches) drop.push(i);
      }
    }
    for (const i of drop) fg[i] = 0;
  }
  // 바탕에 닿지 않은 작은 분홍 무리 — 머리카락 틈으로 비친 바탕
  const seen = new Uint8Array(W * H);
  const stack: number[] = [];
  const group: number[] = [];
  const fringeAt = (i: number) => fg[i] === 1 && isFringe(data[i * 4], data[i * 4 + 1], data[i * 4 + 2]);
  for (let start = 0; start < fg.length; start++) {
    if (seen[start] || !fringeAt(start)) continue;
    group.length = 0;
    stack.push(start);
    seen[start] = 1;
    while (stack.length) {
      const i = stack.pop()!;
      group.push(i);
      const x = i % W;
      for (const n of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
        if (n < 0 || n >= fg.length || seen[n] || !fringeAt(n)) continue;
        seen[n] = 1;
        stack.push(n);
      }
    }
    if (group.length <= MAX_TRAPPED) for (const i of group) fg[i] = 0;
  }
  return fg;
}

/** 덩어리마다 칸(모습 차례)을 정해 점마다 적는다. 바탕·작은 얼룩은 -1 */
export function assignPieces(fg: Uint8Array, W: number, H: number): Int8Array {
  const owner = new Int8Array(W * H).fill(-1);
  const seen = new Uint8Array(W * H);
  const stack: number[] = [];
  const piece: number[] = [];
  for (let start = 0; start < fg.length; start++) {
    if (!fg[start] || seen[start]) continue;
    piece.length = 0;
    stack.push(start);
    seen[start] = 1;
    let x0 = W;
    let y0 = H;
    let x1 = 0;
    let y1 = 0;
    while (stack.length) {
      const i = stack.pop()!;
      piece.push(i);
      const x = i % W;
      const y = (i - x) / W;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const n = ny * W + nx;
          if (fg[n] && !seen[n]) {
            seen[n] = 1;
            stack.push(n);
          }
        }
      }
    }
    if (piece.length < MIN_PIECE) continue;
    const col = Math.min(COLS - 1, Math.floor(((x0 + x1) / 2 / W) * COLS));
    const row = Math.min(ROWS - 1, Math.floor(((y0 + y1) / 2 / H) * ROWS));
    const cell = row * COLS + col;
    for (const i of piece) owner[i] = cell;
  }
  return owner;
}

interface Figure {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  footX: number;
  area: number;
}

function figureOf(owner: Int8Array, W: number, H: number, cell: number): Figure | null {
  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  let area = 0;
  for (let i = 0; i < owner.length; i++) {
    if (owner[i] !== cell) continue;
    const x = i % W;
    const y = (i - x) / W;
    area++;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  if (area === 0) return null;
  const band = Math.max(2, Math.round((y1 - y0) * 0.08));
  let sum = 0;
  let n = 0;
  for (let y = y1 - band + 1; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (owner[y * W + x] === cell) {
        sum += x;
        n++;
      }
    }
  }
  return { x0, y0, x1, y1, footX: n > 0 ? sum / n : (x0 + x1) / 2, area };
}

/** 칸 하나: 아홉 점 중 이 모습 점이 다섯 넘으면 그 점들의 가운데값에 가장 가까운 실제 점 */
function sampleCell(
  sheet: Raster,
  owner: Int8Array,
  cell: number,
  sx0: number,
  sy0: number,
  sx1: number,
  sy1: number,
): [number, number, number] | null {
  const { width: W, height: H, data } = sheet;
  const picks: number[] = [];
  for (const fy of [1 / 6, 3 / 6, 5 / 6]) {
    for (const fx of [1 / 6, 3 / 6, 5 / 6]) {
      const x = Math.floor(sx0 + (sx1 - sx0) * fx);
      const y = Math.floor(sy0 + (sy1 - sy0) * fy);
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const i = y * W + x;
      if (owner[i] === cell) picks.push(i * 4);
    }
  }
  if (picks.length < 5) return null;
  const median = (k: number) => {
    const v = picks.map((o) => data[o + k]).sort((a, b) => a - b);
    return v[v.length >> 1];
  };
  const mr = median(0);
  const mg = median(1);
  const mb = median(2);
  let best = picks[0];
  let bestD = Infinity;
  for (const o of picks) {
    const d = (data[o] - mr) ** 2 + (data[o + 1] - mg) ** 2 + (data[o + 2] - mb) ** 2;
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return [data[best], data[best + 1], data[best + 2]];
}

function placeFigure(sheet: Raster, owner: Int8Array, cell: number, fig: Figure, kit: AvatarKit, mood: HeroMood): Raster {
  const p = kit.placement[mood];
  const g = kit.grid;
  const size = kit.size;
  const figW = fig.x1 - fig.x0 + 1;
  const figH = fig.y1 - fig.y0 + 1;
  let scale = (p.bottom - p.top + 1) / figH;
  if (figW * scale > MAX_WIDTH) scale = MAX_WIDTH / figW;
  // 캔버스 x = p.footX + (시트 x − 발 가운데) × scale, 캔버스 y = p.bottom + 1 + (시트 y − 발 줄 아래) × scale
  const toSheetX = (cx: number) => fig.footX + (cx - p.footX) / scale;
  const toSheetY = (cy: number) => fig.y1 + 1 + (cy - (p.bottom + 1)) / scale;
  const cells = Math.floor(size / g);
  const colors: ([number, number, number] | null)[] = new Array(cells * cells).fill(null);
  for (let gy = 0; gy < cells; gy++) {
    for (let gx = 0; gx < cells; gx++) {
      colors[gy * cells + gx] = sampleCell(
        sheet,
        owner,
        cell,
        toSheetX(gx * g),
        toSheetY(gy * g),
        toSheetX((gx + 1) * g),
        toSheetY((gy + 1) * g),
      );
    }
  }
  // 격자로 찍은 뒤에도 바깥에 닿은 분홍·보라 테두리 칸이 남으면 지운다 (두 번)
  for (let pass = 0; pass < 2; pass++) {
    const drop: number[] = [];
    for (let gy = 0; gy < cells; gy++) {
      for (let gx = 0; gx < cells; gx++) {
        const c = colors[gy * cells + gx];
        if (!c || !isFringe(c[0], c[1], c[2])) continue;
        const empty = (x: number, y: number) => x < 0 || y < 0 || x >= cells || y >= cells || !colors[y * cells + x];
        if (empty(gx - 1, gy) || empty(gx + 1, gy) || empty(gx, gy - 1) || empty(gx, gy + 1)) drop.push(gy * cells + gx);
      }
    }
    for (const i of drop) colors[i] = null;
  }
  const out = createRaster(size, size);
  for (let gy = 0; gy < cells; gy++) {
    for (let gx = 0; gx < cells; gx++) {
      const color = colors[gy * cells + gx];
      if (!color) continue;
      for (let y = gy * g; y < (gy + 1) * g; y++) {
        for (let x = gx * g; x < (gx + 1) * g; x++) {
          const o = (y * size + x) * 4;
          out.data[o] = color[0];
          out.data[o + 1] = color[1];
          out.data[o + 2] = color[2];
          out.data[o + 3] = 255;
        }
      }
    }
  }
  return out;
}

/** 생성 시트 한 장 → 모습 여섯 장 (640×640, 윤슬과 같은 자리·같은 점 크기) */
export function cutSheet(sheet: Raster, kit: AvatarKit): Record<HeroMood, Raster> {
  const { width: W, height: H } = sheet;
  if (W < 600 || H < 400) throw new SheetError(`sheet too small: ${W}x${H}`);
  const fg = keyOut(sheet);
  const owner = assignPieces(fg, W, H);
  const cellW = W / COLS;
  const cellH = H / ROWS;
  const out = {} as Record<HeroMood, Raster>;
  AVATAR_SHEET_ORDER.forEach((mood, cell) => {
    const fig = figureOf(owner, W, H, cell);
    if (!fig) throw new SheetError(`empty cell ${cell} (${mood})`);
    if (fig.area < cellW * cellH * 0.02 || fig.y1 - fig.y0 < cellH * 0.25) {
      throw new SheetError(`figure too small in cell ${cell} (${mood})`);
    }
    out[mood] = placeFigure(sheet, owner, cell, fig, kit, mood);
  });
  return out;
}

/**
 * 모습 여섯 장(640) → 시트 한 장 (자르기의 거꾸로). 코트를 입힐 때 보내는 그림이다: 내 캐릭터 시트와 코트 차림 윤슬
 * 시트를 같은 칸 자리로 그려 보내면, 이미지 생성이 칸마다 같은 자세 그대로 코트만 입힌다.
 * 칸은 512 — 640 그림을 512로 줄여(최근접) 칸 왼쪽 위에 둔다. 바탕은 자홍(투명한 점은 자홍과 섞는다).
 */
export function layoutSheet(moods: Record<HeroMood, Raster>): Raster {
  const cell = 512;
  const W = cell * COLS;
  const H = cell * ROWS;
  const out = createRaster(W, H);
  for (let i = 0; i < W * H; i++) out.data.set([255, 0, 255, 255], i * 4);
  AVATAR_SHEET_ORDER.forEach((mood, index) => {
    const src = moods[mood];
    const ox = (index % COLS) * cell;
    const oy = Math.floor(index / COLS) * cell;
    for (let y = 0; y < cell; y++) {
      const sy = Math.floor(((2 * y + 1) * src.height) / (2 * cell));
      for (let x = 0; x < cell; x++) {
        const sx = Math.floor(((2 * x + 1) * src.width) / (2 * cell));
        const s = (sy * src.width + sx) * 4;
        const a = src.data[s + 3] / 255;
        if (a === 0) continue;
        const o = ((oy + y) * W + ox + x) * 4;
        for (let k = 0; k < 3; k++) out.data[o + k] = Math.round(src.data[s + k] * a + out.data[o + k] * (1 - a));
      }
    }
  });
  return out;
}
