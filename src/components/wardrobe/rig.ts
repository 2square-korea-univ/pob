import { isLook, pieces, skinOf, type SkinId, type WinterLook } from './winter';

export const POSES = ['base', 'heart', 'sit'] as const;
export type Pose = (typeof POSES)[number];

/** 바지와 신발. 서기, 앉고 일어서는 사이(`thigh`·`tuck1`~·`heel1`~), 앉기의 그림이 따로 있다 */
export const LEGS = /^(leg|knee|shoe|thigh|tuck|heel|sit)/;

export interface Part {
  file: string;
  width: number;
  height: number;
  group: string;
  origin: number[];
  pivot: number[];
  protect?: Record<'eyes' | 'mouth' | 'chin', number[]>;
}

export interface Placement {
  slot: string;
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
  joint: number[];
}

export interface Frame {
  phase: 'base' | 'enter' | 'hold' | 'return';
  draw: Placement[];
  /** 이 장에서 사라지는 그림이 이 시각에 있었을 자리. 앞 장에서 여기까지 이은 뒤 새 그림으로 바꿔 단다 */
  leave?: Placement[];
}

export interface Clip {
  durationMs: number;
  frames: Frame[];
  /** 마지막 장 다음이 첫 장 */
  loop?: boolean;
}

/** 자세 셋 말고 리그가 줄 수 있는 클립: 숨쉬기, 중심 옮기기, 앉기와 일어서기 따로 */
export type ClipName = Pose | 'idle' | 'shift' | 'sitDown' | 'sitIdle' | 'stand' | 'heartIdle' | 'wave';

export interface Rig {
  version: number;
  canvas: { width: number; height: number };
  fps: number;
  parts: Record<string, Part>;
  skins: Record<SkinId, Record<string, string | null>>;
  clips: Record<Pose, Clip> & Partial<Record<ClipName, Clip>>;
}

export interface Layer {
  id: string;
  slot: string;
  part: Part;
}

export type Costume = Map<string, Layer>;

export function positionsFor(frame: Frame) {
  return new Map(frame.draw.map((placement, index) => [placement.slot, { placement, index }]));
}

export function resolveCostume(rig: Rig, look: WinterLook): Costume | null {
  if (!isLook(look) || rig?.version !== 1 || rig.canvas?.width !== 640 || rig.canvas.height !== 640) return null;
  const skin = rig.skins?.[look.skin];
  if (!skin || !rig.parts || !(rig.fps > 0)) return null;
  const { face, hat } = pieces(look.skin);
  const layers: Costume = new Map();
  const seen = new Set<string>();
  if (!POSES.every((pose) => rig.clips?.[pose])) return null;
  for (const [name, clip] of Object.entries(rig.clips)) {
    const { frames, durationMs } = clip;
    if (!Array.isArray(frames) || !frames.length || !(durationMs > 0)) return null;
    if ((name === 'heart' || name === 'sit') && !frames.some((f) => f?.phase === 'hold')) return null;
    for (const frame of frames) {
      let hasFace = false;
      if (!Array.isArray(frame?.draw) || !frame.draw.some((d) => d?.slot === 'coat')) return null;
      for (const draw of frame.draw) {
        if (!draw?.slot) return null;
        const { slot, x, y, w, h, r } = draw;
        if (![x, y, w, h, r].every(Number.isFinite) || w <= 0 || h <= 0) return null;
        if (!seen.has(slot)) {
          seen.add(slot);
          const id = skin[slot];
          if (id === null && !hat && slot.startsWith('hat')) continue;
          if (!id || !rig.parts[id]) return null;
          const { group } = rig.parts[id];
          const variant = group === 'scarf' || group === 'cape' ? look[group] : 'match';
          if (variant === null) continue;
          const chosen = variant === 'match' ? id : rig.skins[skinOf(face, variant, hat)]?.[slot];
          const part = chosen && rig.parts[chosen];
          if (!chosen || !part || part.group !== group || !part.file || !(part.width > 0 && part.height > 0)) return null;
          layers.set(slot, { id: chosen, slot, part });
        }
        if (layers.get(slot)?.part.group === 'face') hasFace = true;
      }
      if (!hasFace) return null;
    }
  }
  return layers;
}

/** 자세를 한 장으로 보여 줄 때의 프레임 번호. 유지 구간의 가운데다 */
export function stillIndex(rig: Rig, pose: Pose | 'wave'): number {
  const frames = rig.clips[pose]?.frames;
  if (!frames || pose === 'base') return 0;
  const first = frames.findIndex((f) => f.phase === 'hold');
  const count = frames.filter((f) => f.phase === 'hold').length;
  return first + Math.floor(count / 2);
}

// 뼈 변환을 마친 중심 좌표다. 파츠마다 따로 반올림하면 손목과 소매의 경계가 벌어진다.
export function geometry(draw: Placement, part: Part, scale: number) {
  return {
    x: draw.x * scale - part.width / 2,
    y: draw.y * scale - part.height / 2,
    scaleX: (draw.w * scale) / part.width,
    scaleY: (draw.h * scale) / part.height,
    rotation: draw.r,
  };
}
