import {
  AVATAR_HAIR,
  AVATAR_OUTFIT,
  AVATAR_SHEET_ORDER,
  type AvatarPicks,
  type HeroMood,
} from '../../../packages/shared/src/index.js';
import type { AvatarKit } from './kit.js';
import { createRaster, hexToRgb, hsvToRgb, rgbToHsv, type Raster } from './raster.js';

/**
 * 고르기 — 노말 윤슬의 머리·겉옷 칸 색만 바꾼다 (셀카 없이, 과금 없이).
 *
 * 칸의 바탕색(꾸러미 base)에서 그 점이 얼마나 밝고 진한지를 덧셈으로 옮긴다: 새 색 = 고른 색 + (그 점 − 바탕색).
 * 곱셈으로 옮기면 금발·회색처럼 밝은 색은 빛 줄이 하얗게 뭉개지고 검정은 그늘이 사라지는데, 덧셈은 그늘·빛의 폭이
 * 그대로 남는다. 색상(H)도 바탕색과의 차이만큼 옮겨 머리 끝의 붉은 기 같은 결이 남는다.
 */

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

function shift(
  r: number,
  g: number,
  b: number,
  base: { h: number; s: number; v: number },
  target: [number, number, number],
): [number, number, number] {
  const [h, s, v] = rgbToHsv(r, g, b);
  const [th, ts, tv] = target;
  let dh = h - base.h;
  if (dh > 180) dh -= 360;
  if (dh < -180) dh += 360;
  // 무채색(회색·검정)에 가까운 고른 색은 바탕의 채도 차이를 덜 옮긴다 — 회색 머리에 붉은 얼룩이 생기지 않게
  const sGain = ts < 0.2 ? 0.3 : 1;
  return hsvToRgb(th + dh, clamp01(ts + (s - base.s) * sGain), clamp01(tv + (v - base.v)));
}

/** coat면 겨울 코트를 입은 윤슬에서 (첫 레벨업 선물을 입은 고르기 캐릭터) */
export function recolorMood(kit: AvatarKit, mood: HeroMood, picks: AvatarPicks, coat = false): Raster {
  const src = coat ? kit.coat[mood] : kit.hero[mood];
  const mask = coat ? kit.coatMask[mood] : kit.mask[mood];
  const out = createRaster(src.width, src.height);
  out.data.set(src.data);
  const hairHex = AVATAR_HAIR.find((h) => h.id === picks.hair)!.hex;
  const outfitHex = AVATAR_OUTFIT.find((o) => o.id === picks.outfit)!.hex;
  const hairTarget = rgbToHsv(...hexToRgb(hairHex));
  const outfitTarget = rgbToHsv(...hexToRgb(outfitHex));
  const keepHair = picks.hair === AVATAR_HAIR[0].id;
  const keepOutfit = picks.outfit === AVATAR_OUTFIT[0].id;
  for (let i = 0; i < mask.length; i++) {
    const label = mask[i];
    if (label === 0 || (label === 1 && keepHair) || (label === 2 && keepOutfit)) continue;
    const o = i * 4;
    const [r, g, b] = shift(
      src.data[o],
      src.data[o + 1],
      src.data[o + 2],
      label === 1 ? kit.base.hair : kit.base.outfit,
      label === 1 ? hairTarget : outfitTarget,
    );
    out.data[o] = r;
    out.data[o + 1] = g;
    out.data[o + 2] = b;
  }
  return out;
}

export function recolorAll(kit: AvatarKit, picks: AvatarPicks, coat = false): Record<HeroMood, Raster> {
  const out = {} as Record<HeroMood, Raster>;
  for (const mood of AVATAR_SHEET_ORDER) out[mood] = recolorMood(kit, mood, picks, coat);
  return out;
}
