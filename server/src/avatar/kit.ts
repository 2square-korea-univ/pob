import fs from 'node:fs';
import path from 'node:path';

import { AVATAR_SHEET_ORDER, type HeroMood } from '../../../packages/shared/src/index.js';
import { decodePng, type Raster } from './raster.js';

/**
 * 내 캐릭터 꾸러미 (server/avatar-kit, scripts/avatar/make_kit.py가 만든다).
 * 노말 윤슬 여섯 모습과 칸 지도(머리·겉옷), 모습마다 윤슬이 선 자리, 이미지 생성에 같이 보내는 화풍 시트,
 * 첫 레벨업 선물 겨울 코트를 입은 윤슬과 그 칸 지도(고르기 캐릭터의 코트 모습, 셀카 캐릭터에 입힐 코트 견본).
 * 운영 컨테이너에는 앱 그림(assets)이 없어서 필요한 것만 여기 싣는다.
 */

export interface MoodPlacement {
  /** 640 그림에서 몸 상자 */
  top: number;
  bottom: number;
  left: number;
  right: number;
  /** 발 줄 위 8% 줄의 보이는 점 가운데 (x) — 무대 바닥 그림자(heroFootX)가 여기 맞춰져 있다 */
  footX: number;
}

interface KitJson {
  size: number;
  grid: number;
  moods: Record<HeroMood, MoodPlacement>;
  base: { hair: { h: number; s: number; v: number }; outfit: { h: number; s: number; v: number } };
}

export interface AvatarKit {
  /** 그림 한 변 (640) */
  size: number;
  /** 윤슬 점 한 칸의 크기 (640 그림에서 3px = 1.5pt) */
  grid: number;
  placement: Record<HeroMood, MoodPlacement>;
  base: KitJson['base'];
  hero: Record<HeroMood, Raster>;
  /** 칸 지도: 0 그대로, 1 머리, 2 겉옷 (한 점에 한 바이트) */
  mask: Record<HeroMood, Uint8Array>;
  styleSheet: Buffer;
  /** 겨울 코트를 입은 윤슬 (640, 몸 자리는 hero와 같다) */
  coat: Record<HeroMood, Raster>;
  /** 코트 차림 칸 지도 (머리 1, 담요 2 — 겉옷은 코트에 덮였다) */
  coatMask: Record<HeroMood, Uint8Array>;
}

function readMask(file: string): Uint8Array {
  const m = decodePng(fs.readFileSync(file));
  const labels = new Uint8Array(m.width * m.height);
  for (let i = 0; i < labels.length; i++) labels[i] = m.data[i * 4];
  return labels;
}

export const DEFAULT_KIT_DIR = path.resolve(process.cwd(), 'avatar-kit');

const cache = new Map<string, AvatarKit>();

export function loadAvatarKit(dir: string = DEFAULT_KIT_DIR): AvatarKit {
  const hit = cache.get(dir);
  if (hit) return hit;
  const json = JSON.parse(fs.readFileSync(path.join(dir, 'kit.json'), 'utf8')) as KitJson;
  const hero = {} as Record<HeroMood, Raster>;
  const mask = {} as Record<HeroMood, Uint8Array>;
  const coat = {} as Record<HeroMood, Raster>;
  const coatMask = {} as Record<HeroMood, Uint8Array>;
  for (const mood of AVATAR_SHEET_ORDER) {
    hero[mood] = decodePng(fs.readFileSync(path.join(dir, 'normal', `${mood}.png`)));
    mask[mood] = readMask(path.join(dir, 'normal', `${mood}.mask.png`));
    coat[mood] = decodePng(fs.readFileSync(path.join(dir, 'normal', `coat-${mood}.png`)));
    coatMask[mood] = readMask(path.join(dir, 'normal', `coat-${mood}.mask.png`));
  }
  const kit: AvatarKit = {
    size: json.size,
    grid: json.grid,
    placement: json.moods,
    base: json.base,
    hero,
    mask,
    styleSheet: fs.readFileSync(path.join(dir, 'style-sheet.png')),
    coat,
    coatMask,
  };
  cache.set(dir, kit);
  return kit;
}
