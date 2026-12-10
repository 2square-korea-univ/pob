import { PNG } from 'pngjs';

/**
 * 그림 한 장 (RGBA 8비트, 줄 차례). 서버는 그림 라이브러리 없이 pngjs로만 읽고 쓴다 — 내 캐릭터 그림은
 * 작고(640·960) 픽셀 그림이라 다시 그리기·색 바꾸기를 점 단위로 해도 0.1초 안팎이다.
 */
export interface Raster {
  width: number;
  height: number;
  data: Uint8Array;
}

export function createRaster(width: number, height: number): Raster {
  return { width, height, data: new Uint8Array(width * height * 4) };
}

export function decodePng(bytes: Buffer): Raster {
  const png = PNG.sync.read(bytes);
  return { width: png.width, height: png.height, data: new Uint8Array(png.data.buffer, png.data.byteOffset, png.data.length) };
}

export function encodePng(raster: Raster): Buffer {
  const png = new PNG({ width: raster.width, height: raster.height });
  png.data = Buffer.from(raster.data.buffer, raster.data.byteOffset, raster.data.length);
  // 줄마다 Paeth 거르개 하나로 — 거르개를 줄마다 골라 보는 기본값보다 세 배 빠르고 크기는 같다 (640 그림 약 45KB)
  return PNG.sync.write(png, { colorType: 6, filterType: 4 });
}

/**
 * @2x(640) → @3x(960) 최근접 확대. 정수 산술로 칸을 고른다 — 노말 윤슬 @3x와 같은 방식이라
 * (부동소수 최근접은 경계 줄이 한 칸 어긋난다) 같은 무대에서 윤슬과 내 캐릭터의 점이 같은 자리에 선다.
 */
export function scaleNearest(src: Raster, width: number, height: number): Raster {
  const out = createRaster(width, height);
  for (let y = 0; y < height; y++) {
    const sy = Math.floor(((2 * y + 1) * src.height) / (2 * height));
    for (let x = 0; x < width; x++) {
      const sx = Math.floor(((2 * x + 1) * src.width) / (2 * width));
      const s = (sy * src.width + sx) * 4;
      const o = (y * width + x) * 4;
      out.data[o] = src.data[s];
      out.data[o + 1] = src.data[s + 1];
      out.data[o + 2] = src.data[s + 2];
      out.data[o + 3] = src.data[s + 3];
    }
  }
  return out;
}

export function rgbToHsv(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max === 0 ? 0 : d / max, max / 255];
}

export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const c = v * s;
  const hh = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hh % 2) - 1));
  const [r, g, b] =
    hh < 1 ? [c, x, 0] : hh < 2 ? [x, c, 0] : hh < 3 ? [0, c, x] : hh < 4 ? [0, x, c] : hh < 5 ? [x, 0, c] : [c, 0, x];
  const m = v - c;
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
