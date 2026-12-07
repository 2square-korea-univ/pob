import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

/**
 * 테마 그림 검사용 PNG 읽기. 8비트 RGBA(색 형식 6), 비월(interlace) 없음만 읽는다 —
 * 테마 그림 규격이 투명 PNG라 다른 형식이 오면 규격 위반으로 보고 던진다.
 */
export interface RgbaImage {
  width: number;
  height: number;
  /** 행 우선 RGBA, 픽셀마다 4바이트 */
  data: Uint8Array;
}

export function readRgbaPng(path: string): RgbaImage {
  const buf = readFileSync(path);
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error(`${path}: PNG가 아니에요`);
  let offset = 8;
  let width = 0;
  let height = 0;
  const idat: Buffer[] = [];
  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString('latin1', offset + 4, offset + 8);
    const body = buf.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const [bitDepth, colorType, , , interlace] = body.subarray(8, 13);
      if (bitDepth !== 8 || colorType !== 6 || interlace !== 0) {
        throw new Error(`${path}: 8비트 RGBA가 아니에요 (bitDepth ${bitDepth}, colorType ${colorType}, interlace ${interlace})`);
      }
    } else if (type === 'IDAT') {
      idat.push(body);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const data = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const row = y * stride;
    for (let x = 0; x < stride; x++) {
      const left = x >= 4 ? data[row + x - 4] : 0;
      const up = y > 0 ? data[row - stride + x] : 0;
      const upLeft = y > 0 && x >= 4 ? data[row - stride + x - 4] : 0;
      let predictor = 0;
      if (filter === 1) predictor = left;
      else if (filter === 2) predictor = up;
      else if (filter === 3) predictor = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        predictor = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      } else if (filter !== 0) {
        throw new Error(`${path}: 알 수 없는 필터 ${filter}`);
      }
      data[row + x] = (src[x] + predictor) & 0xff;
    }
  }
  return { width, height, data };
}

export function alphaAt(img: RgbaImage, x: number, y: number): number {
  return img.data[(y * img.width + x) * 4 + 3];
}

/** cell×cell 칸마다 픽셀이 모두 같은지 (64칸 격자를 4배로 키운 그림인지) */
export function isIntegerGrid(img: RgbaImage, cell: number): boolean {
  const { width, height, data } = img;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const anchor = ((y - (y % cell)) * width + (x - (x % cell))) * 4;
      const here = (y * width + x) * 4;
      for (let c = 0; c < 4; c++) if (data[here + c] !== data[anchor + c]) return false;
    }
  }
  return true;
}

/** big이 small을 최근접 이웃(픽셀 가운데 표본)으로 키운 그림인지 (@3x = @2x × 1.5) */
export function isNearestUpscale(small: RgbaImage, big: RgbaImage): boolean {
  for (let y = 0; y < big.height; y++) {
    const sy = Math.floor(((y + 0.5) * small.height) / big.height);
    for (let x = 0; x < big.width; x++) {
      const sx = Math.floor(((x + 0.5) * small.width) / big.width);
      const b = (y * big.width + x) * 4;
      const s = (sy * small.width + sx) * 4;
      for (let c = 0; c < 4; c++) if (big.data[b + c] !== small.data[s + c]) return false;
    }
  }
  return true;
}

/** WebP 머리에서 가로·세로를 읽는다 (VP8 손실·VP8L 무손실·VP8X 확장) */
export function webpSize(path: string): { width: number; height: number } {
  const buf = readFileSync(path);
  if (buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WEBP') {
    throw new Error(`${path}: WebP가 아니에요`);
  }
  const chunk = buf.toString('latin1', 12, 16);
  if (chunk === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  if (chunk === 'VP8L') {
    const bits = buf.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (chunk === 'VP8X') return { width: buf.readUIntLE(24, 3) + 1, height: buf.readUIntLE(27, 3) + 1 };
  throw new Error(`${path}: 모르는 WebP 조각 ${chunk}`);
}
