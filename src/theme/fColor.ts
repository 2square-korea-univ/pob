/**
 * 시안 F의 색은 oklch로 정의돼 있다(design/mockups/f-hero/style.css).
 * 원본 값을 그대로 옮겨 적고 여기서 sRGB hex로 바꾼다 — 시안과 숫자를 나란히 대조할 수 있게.
 * mix()는 CSS `color-mix(in oklab, a p%, b)`와 같은 계산이다.
 */

type Lab = [number, number, number];

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

function toGamma(x: number): number {
  return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

function toLinear(x: number): number {
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}

function labToRgb([L, a, b]: Lab): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    clamp01(toGamma(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
    clamp01(toGamma(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
    clamp01(toGamma(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)),
  ];
}

function rgbToLab([r, g, b]: [number, number, number]): Lab {
  const lr = toLinear(r);
  const lg = toLinear(g);
  const lb = toLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function hex2(x: number): string {
  return Math.round(x * 255)
    .toString(16)
    .padStart(2, '0');
}

function rgbToHex([r, g, b]: [number, number, number]): string {
  return `#${hex2(r)}${hex2(g)}${hex2(b)}`;
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1, 7), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** oklch(L% C h [/ alpha]) → '#rrggbb' (alpha가 있으면 rgba 문자열) */
export function oklch(lightnessPct: number, chroma: number, hue: number, alpha?: number): string {
  const h = (hue * Math.PI) / 180;
  const rgb = labToRgb([lightnessPct / 100, chroma * Math.cos(h), chroma * Math.sin(h)]);
  if (alpha === undefined) return rgbToHex(rgb);
  const [r, g, b] = rgb.map((x) => Math.round(x * 255));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** CSS `color-mix(in oklab, a pct%, b)` — a와 b는 '#rrggbb' */
export function mix(a: string, pct: number, b: string): string {
  const la = rgbToLab(hexToRgb(a));
  const lb = rgbToLab(hexToRgb(b));
  const t = pct / 100;
  return rgbToHex(labToRgb([0, 1, 2].map((i) => la[i] * t + lb[i] * (1 - t)) as Lab));
}
