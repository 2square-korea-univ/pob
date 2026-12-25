import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';

import { SPARE_FACE } from '../../../src/components/wardrobe/actor';
import { geometry, resolveCostume, type Costume, type Layer, type Placement, type Rig } from '../../../src/components/wardrobe/rig';
import type { SkinId } from '../../../src/components/wardrobe/winter';

/** 실제 PNG 알파로 한 장을 맞춰 보는 검사: 얼굴이 가려지지 않고, 목·손목·다리 이음새가 벌어지지 않는지 */

export const dir = fileURLToPath(new URL('../../../assets/wardrobe/yoonseul/', import.meta.url));
export const rig: Rig = JSON.parse(readFileSync(dir + 'manifest.json', 'utf8'));
export const skins = Object.keys(rig.skins) as SkinId[];
/** 앱이 그리는 그림. 클립이 부르는 다른 표정 그림(SPARE_FACE)은 표정 모듈이 대신 그려서 저장소에 없다 */
export const images = Object.fromEntries(Object.entries(rig.parts).filter(([id]) => !SPARE_FACE.test(id)).map(([id, part]) => [
  id, PNG.sync.read(readFileSync(dir + part.file)),
]));

/** 앱처럼 얼굴과 머리는 언제나 쉬는 얼굴 그림(…Smile)으로 */
const onOneFace = (draw: Placement[]) => draw.map((p) => ({ ...p, slot: p.slot.replace(SPARE_FACE, 'Smile') }));

function sprite({ id, part, slot }: Layer, draw: Placement) {
  const g = geometry(draw, part, 0.5);
  const cx = g.x + part.width / 2;
  const cy = g.y + part.height / 2;
  const angle = g.rotation * Math.PI / 180;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const { data, width, height } = images[id];
  const rx = (Math.abs(c) * width * g.scaleX + Math.abs(s) * height * g.scaleY) / 2;
  const ry = (Math.abs(s) * width * g.scaleX + Math.abs(c) * height * g.scaleY) / 2;
  const left = Math.floor(cx - rx);
  const top = Math.floor(cy - ry);
  const right = Math.ceil(cx + rx);
  const bottom = Math.ceil(cy + ry);
  const stride = right - left;
  const alpha = new Uint8Array(stride * (bottom - top));
  const protectedPixels: number[] = [];
  const regions = Object.values(part.protect ?? {});
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const u = Math.floor((dx * c + dy * s) / g.scaleX + width / 2);
      const v = Math.floor((dy * c - dx * s) / g.scaleY + height / 2);
      if (u < 0 || v < 0 || u >= width || v >= height) continue;
      const a = data[4 * (v * width + u) + 3];
      alpha[(y - top) * stride + x - left] = a;
      if (a >= 64 && regions.some(([l, t, w, h]) => u >= Math.floor(l * width) && u < (l + w) * width &&
        v >= Math.floor(t * height) && v < (t + h) * height)) protectedPixels.push(x, y);
    }
  }
  const at = (x: number, y: number) => x >= left && x < right && y >= top && y < bottom
    ? alpha[(y - top) * stride + x - left] : 0;
  return { id, slot, part, left, top, right, bottom, at, protectedPixels };
}

export type Sprite = ReturnType<typeof sprite>;

function connected(a: Sprite, b: Sprite) {
  for (let y = Math.max(a.top, b.top); y < Math.min(a.bottom, b.bottom); y++) {
    for (let x = Math.max(a.left, b.left); x < Math.min(a.right, b.right); x++) {
      if (a.at(x, y) >= 128 && b.at(x, y) >= 128) return true;
    }
  }
  return false;
}

/** 손목이 달린 소매마다 짝이 되는 팔꿈치와 손. 한쪽 팔은 늘 한 벌이고 손도 하나다 */
const SLEEVES: Record<string, { elbow: string; hands: string[] }> = {
  sleeve: { elbow: 'elbow', hands: ['hand'] },
  bendFore: { elbow: 'bendElbow', hands: ['bendFist', 'bendHalf', 'bendOpen', 'bendPalm'] },
  up: { elbow: 'liftElbow', hands: ['touch', 'wave'] },
  support: { elbow: 'braceElbow', hands: ['push'] },
};

/** 한쪽 다리는 언제나 세 벌 가운데 하나다: 서기, 앉고 일어서는 사이, 앉기 */
function legKind(slots: string[], side: string) {
  const legs = slots.filter((slot) => slot.endsWith(side)).map((slot) => slot.slice(0, -1)).filter((name) => /^(leg|knee|shoe|thigh|tuck\d|heel\d|sit)$/.test(name)).sort();
  const worn = legs.join(' ');
  if (worn === 'knee leg shoe') return { kind: 'stand' } as const;
  if (worn === 'sit') return { kind: 'sit' } as const;
  const turning = /^(heel\d) (?:(thigh) )?(tuck\d)$/.exec(worn);
  assert(turning, `legs ${side}: ${worn || 'none'}`);
  const [, heel, thigh, tuck] = turning;
  return { kind: 'turn', heel: heel + side, thigh: thigh ? thigh + side : null, tuck: tuck + side } as const;
}

export function inspect(draw: Placement[], costume: Costume, cache = new Map<string, Sprite>(), pairs = new Set<string>()) {
  const ordered = onOneFace(draw).flatMap((placement) => {
    const layer = costume.get(placement.slot);
    if (!layer) return [];
    const key = placement.slot + ':' + layer.id;
    if (!cache.has(key)) cache.set(key, sprite(layer, placement));
    return [cache.get(key)!];
  });
  const bySlot = Object.fromEntries(ordered.map((p) => [p.slot, p]));
  const faces = ordered.filter((p) => p.part.group === 'face');
  assert.equal(faces.length, 1);
  const face = faces[0];
  const mask = face.protectedPixels;
  assert(mask.length > 100);
  const before = (a: string, b: string) => {
    assert(bySlot[a] && bySlot[b] && ordered.indexOf(bySlot[a]) < ordered.indexOf(bySlot[b]), a + ' before ' + b);
  };
  for (const cover of ordered.slice(ordered.indexOf(face) + 1)) {
    const key = face.id + ':' + cover.id;
    if (pairs.has(key)) continue;
    for (let i = 0; i < mask.length; i += 2) {
      if (cover.at(mask[i], mask[i + 1]) >= 64) throw new Error('face covered by ' + cover.slot);
    }
    pairs.add(key);
  }
  for (const back of ['scarfBack', 'scarfLining', 'capeBack', 'hatBack', 'scarfWrap', 'scarfTail']) {
    if (bySlot[back]) before(back, face.slot);
  }
  before('hairBackSmile', face.slot);
  before(face.slot, 'hairSideSmile');
  before('hairSideSmile', 'hairFrontSmile');
  if (bySlot.hatBrim) before('hairFrontSmile', 'hatBrim');
  const join = (a: string, b: string) => {
    const first = bySlot[a];
    const second = bySlot[b];
    const key = [a, b, first.id, second.id].join(':');
    if (pairs.has(key)) return;
    const attached = connected(first, second) || (b === 'coat' &&
      (connected(first, bySlot.hem) || connected(first, bySlot.collar)));
    assert(attached, 'gap at ' + a + '/' + b);
    pairs.add(key);
  };
  join(face.slot, 'neck');
  join('neck', 'coat');
  for (const side of ['L', 'R']) {
    const only = (names: string[], what: string) => {
      const here = names.filter((name) => bySlot[name + side]);
      assert.equal(here.length, 1, `${what} ${side}: ${here.join(' ') || 'none'}`);
      return here[0];
    };
    const kind = only(Object.keys(SLEEVES), 'sleeves');
    const { elbow, hands } = SLEEVES[kind];
    const held = only(Object.values(SLEEVES).flatMap((arm) => arm.hands), 'hands');
    assert(hands.includes(held), `${held} on ${kind}`);
    const [arm, hand, upper] = [kind + side, held + side, kind === 'bendFore' ? 'bendUpper' + side : null];
    const wrist = (upper ? 'bend' + side : hand) + 'Wrist';
    before(arm, hand);
    if ((kind === 'up' || upper) && bySlot.hatBrim) before('hatBrim', hand);
    join('shoulder' + side, 'coat');
    join('shoulder' + side, upper ?? arm);
    join(elbow + side, arm);
    if (upper) {
      join(elbow + side, upper);
      join(upper, arm);
    }
    join(wrist, arm);
    join(wrist, hand);
    const leg = legKind(Object.keys(bySlot), side);
    if (leg.kind === 'sit') join('sit' + side, 'coat');
    else if (leg.kind === 'stand') {
      join('leg' + side, 'coat');
      join('leg' + side, 'knee' + side);
      join('leg' + side, 'shoe' + side);
    } else {
      // 허벅지는 외투 뒤, 접힌 바지와 신발은 외투 앞
      before('coat', leg.tuck);
      before(leg.tuck, leg.heel);
      if (leg.thigh) {
        before(leg.thigh, 'coat');
        join(leg.thigh, 'coat');
        join(leg.thigh, leg.tuck);
      } else join(leg.tuck, 'coat');
      join(leg.tuck, leg.heel);
    }
    if (bySlot.capeBack) {
      before('capeBack', 'coat');
      before('coat', 'capeClasp' + side);
      join('capeClasp' + side, 'coat');
    }
  }
}

/** 다리와 신발이 놓일 수 있는 자리 (0.5배 좌표) */
const FLOOR = { left: 60, top: 180, width: 200, height: 130 };

/** 몸에 가려지고 남아 눈에 보이는 다리와 신발. 어느 그림을 쓰든 같은 자로 견준다 */
export function lowerBody(draw: Placement[], costume: Costume) {
  const seen = new Uint8Array(FLOOR.width * FLOOR.height);
  const slots: string[] = [];
  for (const placement of onOneFace(draw)) {
    const layer = costume.get(placement.slot);
    if (!layer) continue;
    const leg = layer.part.group === 'leg' || layer.part.group === 'shoe';
    if (leg) slots.push(placement.slot);
    const { left, top, right, bottom, at } = sprite(layer, placement);
    for (let y = Math.max(top, FLOOR.top); y < Math.min(bottom, FLOOR.top + FLOOR.height); y++) {
      for (let x = Math.max(left, FLOOR.left); x < Math.min(right, FLOOR.left + FLOOR.width); x++) {
        if (at(x, y) >= 128) seen[(y - FLOOR.top) * FLOOR.width + x - FLOOR.left] = leg ? 1 : 0;
      }
    }
  }
  return { seen, slots: slots.sort().join(' ') };
}

export type LowerBody = ReturnType<typeof lowerBody>;

const colors = [null, 0, 1] as const;
/** 8착장 × 목도리 3 × 망토 3 */
export const outfits = skins.flatMap((skin) => colors.flatMap((scarf) => colors.map((cape) => (
  { skin, scarf, cape, costume: resolveCostume(rig, { skin, scarf, cape })! }
))));
