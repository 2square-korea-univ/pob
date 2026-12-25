import type { Pieces } from './player';
import { LEGS, type Placement, type Rig } from './rig';

/** 감정 연기가 몸에 바라는 것. 값은 시간에 따라 이어지는 목표값이다 (640 좌표, 시계 방향 도) */
export interface Lean {
  head: { x: number; y: number; r: number };
  chest: { x: number; y: number; r: number };
  /** -1 처짐 … 1 으쓱 */
  shoulders: number;
  /** -1 화면 왼발 … 1 화면 오른발 */
  weight: number;
}

const HEAD = /^(face|chin|hair|hat)/;
/** 허리에서 발목까지 이어지는 바지. 앉고 일어서는 동안에는 허벅지(thigh)와 접힌 바지(tuck)가 맡는다 */
const TROUSERS = /^(leg|knee|thigh|tuck)/;
/** 선 바지(`leg`)를 둘로 나눈 그림. 자리와 크기가 같아서 옮기는 식도 같아야 바뀌는 순간에 튀지 않는다 */
const SAME_AS_LEG = /^(thigh|tuck1)(?=[LR]$)/;
/** 바닥을 디디거나 내딛는 왼쪽 신발. 앉으면 다리 그림에 들어 있어 따로 없다 */
const SHOE = /^(shoe|heel\d)L$/;
/** 바닥을 짚은 팔은 몸이 기울어도 손이 미끄러지지 않아야 한다 */
const PLANTED = /^(push|support|braceElbow)/;
const ARMS = /^(shoulder|elbow|sleeve|hand|liftElbow|up|touch|wave|bend)/;
/** 어깨가 끝까지 으쓱하거나 처질 때 오르내리는 높이 */
const SHRUG = 5;

/** 몸을 옮길 때의 축: 허리와 목 (base의 뼈 좌표에서 시작해 자세와 함께 움직인다) */
const WAIST_BELOW_COAT = 52;
/** 허리가 발보다 이만큼 높으면 다리로 서서 몸짓을 모두 받고, 이만큼 낮으면 엉덩이를 바닥에 대고 상체만 움직인다 */
const [STANDS, SITS] = [100, 45];
/** 신발 그림의 가운데(발목)는 바닥에서 이만큼 위다 */
const ANKLE_ABOVE_SOLE = 30;

/** `shift` 클립에서 몸이 가장 멀리 간 두 순간과 기본 자세의 차이 */
export function weightShifts(rig: Rig): Record<'left' | 'right', Pieces> | null {
  const frames = rig.clips.shift?.frames;
  if (!frames) return null;
  const at = (i: number) => frames[i].draw.find((p) => p.slot === 'coat')!.x;
  let left = 0;
  let right = 0;
  frames.forEach((_, i) => {
    if (at(i) < at(left)) left = i;
    if (at(i) > at(right)) right = i;
  });
  const rest = new Map(rig.clips.base.frames[0].draw.map((p) => [p.slot, p]));
  const away = (index: number): Pieces => new Map(frames[index].draw.flatMap((p) => {
    const from = rest.get(p.slot);
    return from ? [[p.slot, {
      ...p, x: p.x - from.x, y: p.y - from.y, w: p.w - from.w, h: p.h - from.h, r: p.r - from.r,
      joint: [p.joint[0] - from.joint[0], p.joint[1] - from.joint[1]],
    }] as const] : [];
  }));
  return { left: away(left), right: away(right) };
}

function turn(p: Placement, pivot: readonly [number, number], move: { x: number; y: number; r: number }): Placement {
  const a = (move.r * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const spin = (x: number, y: number) => {
    const dx = x - pivot[0];
    const dy = y - pivot[1];
    return [pivot[0] + dx * c - dy * s + move.x, pivot[1] + dx * s + dy * c + move.y];
  };
  const [x, y] = spin(p.x, p.y);
  return { ...p, x, y, r: p.r + move.r, joint: spin(p.joint[0], p.joint[1]) };
}

/** 클립이 정한 자세 위에 감정의 몸짓을 뼈 차례(허리 → 가슴 → 목 → 머리)대로 한 번 얹는다 */
export function leanInto(pieces: Pieces, lean: Lean, shifts: ReturnType<typeof weightShifts>): Pieces {
  const { head, chest, shoulders, weight } = lean;
  const moved = [head.x, head.y, head.r, chest.x, chest.y, chest.r, shoulders, weight].some((v) => Math.abs(v) > 1e-3);
  const coat = pieces.get('coat');
  const neck = pieces.get('neck');
  if (!moved || !coat || !neck) return pieces;
  const waist = [coat.x, coat.y + WAIST_BELOW_COAT] as const;
  const throat = [neck.x, neck.y] as const;
  // 앉으며 허리가 내려올수록 몸짓이 다리에 덜 닿는다. 다리 그림이 바뀌는 장에서도 이어지게 그림이 아니라 높이로 정한다
  const shoe = Array.from(pieces.values()).find(({ slot }) => SHOE.test(slot));
  // 발끝이 들린 신발은 그림마다 가운데 높이가 달라 뒤꿈치에서 잰다
  const ankle = !shoe ? waist[1] : shoe.slot.startsWith('heel') ? shoe.joint[1] - ANKLE_ABOVE_SOLE : shoe.y;
  const span = ankle - waist[1];
  const upright = Math.max(0, Math.min(1, (span - SITS) / (STANDS - SITS)));
  const side = upright > 0 && weight !== 0 ? shifts?.[weight < 0 ? 'left' : 'right'] : undefined;
  // 들어 올린 팔처럼 `shift`에 없는 슬롯은 가슴에 매달려 함께 간다
  const trunk = side?.get('coat');
  const much = Math.min(1, Math.abs(weight)) * upright;
  // 가슴이 오르내리면 무릎을 펴고 굽힌다: 바지는 허리에서 가슴만큼, 발목에서 0만큼 따라간다
  const bend = (chest.y * upright) / span;
  return new Map(Array.from(pieces, ([slot, piece]) => {
    let p = piece;
    /** 바지의 이 자리가 허리를 따라가는 정도: 허리에서 1, 발목에서 0 */
    const hold = TROUSERS.test(slot) ? (ankle - p.y) / span : 0;
    if (HEAD.test(slot)) p = turn(p, throat, head);
    if (ARMS.test(slot)) p = turn(p, throat, { x: 0, y: -SHRUG * shoulders, r: 0 });
    if (!LEGS.test(slot) && !PLANTED.test(slot)) p = turn(p, waist, chest);
    if (hold) p = { ...p, x: p.x + chest.x * upright * hold, y: p.y + chest.y * upright * hold, h: p.h * (1 - bend) };
    const by = side?.get(slot.replace(SAME_AS_LEG, 'leg'));
    if (trunk && !by) {
      p = LEGS.test(slot)
        ? { ...p, x: p.x + trunk.x * much * hold, y: p.y + trunk.y * much * hold }
        : turn(p, [coat.x, coat.y], { x: trunk.x * much, y: trunk.y * much, r: trunk.r * much });
    }
    if (by) {
      p = {
        ...p, x: p.x + by.x * much, y: p.y + by.y * much, w: p.w + by.w * much, h: p.h + by.h * much, r: p.r + by.r * much,
        joint: [p.joint[0] + by.joint[0] * much, p.joint[1] + by.joint[1] * much],
      };
    }
    return [slot, p];
  }));
}
