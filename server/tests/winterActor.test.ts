import { describe, expect, it } from 'vitest';

import { emotionAt, emotionData, emotionPartIds, EMOTIONS, NEUTRAL } from '../../src/components/emotion/emotion';
import { createActor, FACE, SPARE_FACE, stillShot, type Actor, type Shot } from '../../src/components/wardrobe/actor';
import { CELL, FACE_CELL, faceCode, faceSlotOf, pack, packFace } from '../../src/components/wardrobe/cells';
import { FEELINGS } from '../../src/components/wardrobe/director';
import { leanInto, weightShifts } from '../../src/components/wardrobe/gesture';
import { layerOrder, poseAt, type Pieces } from '../../src/components/wardrobe/player';
import { POSES, type Pose } from '../../src/components/wardrobe/rig';
import { inspect, outfits, rig, type Sprite } from './helpers/winterParts';

const FRAME = 1000 / 60;
const FACES = [0, 1] as const;

function play(actor: Actor, ms: number, each?: (shot: Shot, at: number) => void) {
  let shot = actor.advance(0, 0);
  for (let at = FRAME; at <= ms; at += FRAME) {
    shot = actor.advance(FRAME, 0);
    each?.(shot, at);
  }
  return shot;
}

const far = (a: Pieces, b: Pieces, only = /./) => Math.max(...Array.from(b.values(), (p) => {
  const from = only.test(p.slot) ? a.get(p.slot) : undefined;
  return from ? Math.hypot(p.x - from.x, p.y - from.y) : 0;
}));
/** 양쪽 손목의 자리. 그림이 바뀌어도 손목은 이어져야 한다 */
const wrists = (pieces: Pieces) => new Map([...pieces.values()].filter((p) => p.slot.endsWith('Wrist')).map((p) => [/([LR])Wrist$/.exec(p.slot)![1], p.joint]));
const reach = (a: Pieces, b: Pieces) => {
  const from = wrists(a);
  return Math.max(...Array.from(wrists(b), ([side, [x, y]]) => Math.hypot(x - from.get(side)![0], y - from.get(side)![1])));
};
const armsUp = ({ pieces }: Shot) => pieces.has('touchL') && pieces.has('touchR');
const waving = ({ pieces }: Shot) => pieces.has('waveR') && !pieces.has('touchL');
const lids = ({ face }: Shot) => face.filter((p) => p.slot.startsWith('emoLid')).map((p) => p.id.slice(2)).join();
const neutral = (shot: Shot) => face(shot, 'emoMouth') === 'mouthSmile' && face(shot, 'emoCheeks') === 'cheeksBase';
const face = (shot: Shot, slot: string) => shot.face.find((p) => p.slot === slot)?.id.slice(2);

const random = (seed: number) => () => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};

describe('겨울옷 연출: 몸과 표정을 한 시계로', () => {
  it('네 감정이 저마다 다른 표정과 몸으로 한 번 연기하고 쉬는 얼굴로 돌아온다', () => {
    expect([...FEELINGS].sort()).toEqual([...EMOTIONS].sort());
    const seen: Record<string, { up: boolean; wave: boolean }> = {};
    for (const feeling of FEELINGS) {
      const actor = createActor(rig, 5);
      play(actor, 300);
      actor.feel(feeling);
      const did = { up: false, wave: false, face: false };
      const last = play(actor, emotionData.acts[feeling].ms + 1500, (shot) => {
        did.up ||= armsUp(shot);
        did.wave ||= waving(shot);
        did.face ||= !neutral(shot);
      });
      expect(did.face, feeling).toBe(true);
      expect(neutral(last), feeling).toBe(true);
      expect(actor.resting(), feeling).toBe(true);
      seen[feeling] = did;
    }
    expect(seen).toMatchObject({
      joy: { up: true, wave: false }, proud: { up: false, wave: false }, tired: { up: false, wave: false },
      greet: { up: false, wave: !!rig.clips.wave },
    });
  });

  it('단추를 마구 눌러도 한 화면에 튀지 않고, 마지막에는 군더더기 없이 쉰다', () => {
    // 가장 빠른 클립의 한 화면 이동에 감정 몸짓(한 화면 2.6칸)과 중심 이동을 더한 값
    const quickest = (measure: typeof far) => Math.max(...Object.keys(rig.clips).map((name) => {
      const { durationMs } = rig.clips[name as Pose];
      return Math.max(0, ...Array.from({ length: Math.floor(durationMs / FRAME) }, (_, i) => (
        measure(poseAt(rig, name as Pose, i * FRAME), poseAt(rig, name as Pose, (i + 1) * FRAME)))));
    }));
    const [piece, hand] = [quickest(far), quickest(reach)];
    const standing = [...stillShot(rig, 0, 'base', null, null).pieces.keys()];
    for (let seed = 1; seed <= 40; seed++) {
      const next = random(seed);
      const actor = createActor(rig, seed);
      let before = actor.advance(0, 0);
      let press = 80;
      let worst = 0;
      for (let at = 0; at < 6000; at += FRAME) {
        if (at >= press) {
          const pick = Math.floor(next() * 7);
          if (pick < 4) actor.feel(FEELINGS[pick]);
          else actor.aim(POSES[pick - 4]);
          press = at + next() * 600;
        }
        const after = actor.advance(FRAME, 0);
        worst = Math.max(worst, far(before.pieces, after.pieces));
        // 팔 그림이 바뀌는 화면까지 센다. 섞던 자세가 남은 채 그림이 바뀌면 여기서 걸린다
        expect(reach(before.pieces, after.pieces), `seed ${seed} ${Math.round(at)}ms`).toBeLessThan(hand * 1.15 + 3);
        const held = [...after.pieces.keys()].filter((slot) => /^(hand|touch|wave|push|bend(Fist|Half|Open|Palm))[LR]$/.test(slot));
        expect(held.map((slot) => slot.at(-1)).sort(), held.join()).toEqual(['L', 'R']);
        expect(after.face.map((p) => p.slot)).toEqual([...new Set(after.face.map((p) => p.slot))]);
        expect([...after.pieces.keys()].filter((slot) => SPARE_FACE.test(slot))).toEqual([]);
        before = after;
      }
      expect(worst, `seed ${seed}`).toBeLessThan(piece * 1.15 + 6);
      actor.aim('base');
      const last = play(actor, 9000);
      expect(neutral(last), `seed ${seed}`).toBe(true);
      expect([...last.pieces.keys()], `seed ${seed}`).toEqual(standing);
      // 쉬다가 가끔 발을 바꿔 선다. 한 번 다 하고 나면 다시 쉰다
      for (let ms = 0; ms < 6000 && !actor.resting(); ms += FRAME) actor.advance(FRAME, 0);
      expect(actor.resting(), `seed ${seed}`).toBe(true);
    }
  }, 60_000);

  it('한 번 보여 주는 자세는 표정과 함께 끝나고 다시 시작하지 않는다', () => {
    for (const pose of ['heart', 'sit'] as const) {
      const actor = createActor(rig, 2);
      actor.aim(pose, true);
      let left = false;
      let rounds = 0;
      play(actor, 12_000, () => {
        if (left && actor.resting()) { rounds++; left = false; actor.aim('base'); } else if (!actor.resting()) left = true;
      });
      expect(rounds, pose).toBe(1);
    }
  });

  it('기뻐서 팔을 올린 도중에 하트를 불러도 잠시 뒤 돌아온다', () => {
    for (const delay of [200, 600, 1200, 1800]) {
      const actor = createActor(rig, 2);
      actor.feel('joy');
      play(actor, delay);
      actor.aim('heart', true);
      let ms = 0;
      do { actor.advance(FRAME, 0); ms += FRAME; } while (!actor.resting() && ms < 8000);
      expect(ms, `${delay}ms`).toBeLessThan(6000);
    }
  });

  it('앉아 있을 때 부른 감정은 엉덩이와 짚은 손을 그대로 두고 표정과 상체만 움직인다', () => {
    for (const feeling of FEELINGS) {
      const actor = createActor(rig, 4);
      actor.aim('sit');
      const seated = play(actor, 3000);
      actor.feel(feeling);
      play(actor, emotionData.acts[feeling].ms, (shot) => {
        expect(armsUp(shot) || waving(shot)).toBe(false);
        expect(shot.pieces.has('sitL')).toBe(true);
        expect(far(seated.pieces, shot.pieces, /^(sit|push|support)/)).toBeLessThan(6);
      });
    }
  });

  it('감정 몸짓을 얹어도 어깨에서 손까지 한 덩어리로 움직인다', () => {
    const lean = { head: { x: 3, y: -2, r: 4 }, chest: { x: 2, y: -3, r: 3 }, shoulders: 1, weight: 0.6 };
    const arm = /^(shoulder|elbow|sleeve|hand|bend|liftElbow|up|touch|wave)/;
    const kinds = new Set<string>();
    for (const name of ['wave', 'heart'] as const) {
      for (const { draw } of rig.clips[name]!.frames) {
        const plain: Pieces = new Map(draw.map((p) => [p.slot, p]));
        const leant = leanInto(plain, lean, null);
        const turned = leant.get('shoulderL')!.r - plain.get('shoulderL')!.r;
        for (const side of ['L', 'R']) {
          const [s0, s1] = [plain, leant].map((pose) => pose.get('shoulder' + side)!);
          for (const p of draw) {
            if (!arm.test(p.slot) || !new RegExp(side + '(Wrist)?$').test(p.slot)) continue;
            const q = leant.get(p.slot)!;
            kinds.add(p.slot);
            expect(Math.abs(Math.hypot(q.x - s1.x, q.y - s1.y) - Math.hypot(p.x - s0.x, p.y - s0.y)), `${name} ${p.slot}`).toBeLessThan(1e-6);
            expect(q.r - p.r, `${name} ${p.slot}`).toBeCloseTo(turned, 6);
          }
        }
      }
    }
    for (const slot of ['bendUpperL', 'bendForeR', 'bendRWrist', 'bendFistL', 'bendHalfL', 'bendOpenR', 'bendPalmR']) expect(kinds).toContain(slot);
  });

  it('앉으며 허리가 내려올수록 감정 몸짓이 다리에서 서서히 빠지고, 신발은 어느 높이에서도 그대로다', () => {
    const lean = { head: { x: 0, y: 0, r: 0 }, chest: { x: 3, y: -8, r: 0 }, shoulders: 0, weight: 1 };
    const shifts = weightShifts(rig);
    const base = rig.clips.base.frames[0].draw;
    let before: number | null = null;
    const pulls: number[] = [];
    for (let down = 0; down <= 110; down++) {
      const pose: Pieces = new Map(base.map((p) => [p.slot, p.slot === 'coat' ? { ...p, y: p.y + down } : p]));
      const leant = leanInto(pose, lean, shifts);
      for (const slot of ['shoeL', 'shoeR']) expect(far(pose, leant, new RegExp(`^${slot}$`)), `${slot} ${down}`).toBeLessThan(1);
      const pull = Math.hypot(leant.get('kneeL')!.x - pose.get('kneeL')!.x, leant.get('kneeL')!.y - pose.get('kneeL')!.y);
      if (before !== null) expect(Math.abs(pull - before), `${down}칸`).toBeLessThan(0.3);
      pulls.push(before = pull);
    }
    expect(pulls[0]).toBeGreaterThan(3);
    expect(pulls.at(-1)).toBe(0);
  });

  it('선 다리 그림이 앉는 도중의 그림으로 바뀌어도 감정 몸짓이 이어진다', () => {
    const lean = { head: { x: 0, y: 0, r: 0 }, chest: { x: 3, y: -8, r: 0 }, shoulders: 0, weight: 0.4 };
    const shifts = weightShifts(rig);
    // 아직 선 다리인 자세의 바지와 신발을 같은 자리에서 이름만 바꾼다. 신발 이름이 달라져도 발목 높이를 알아야 한다.
    // 실제 그림이 바뀌는 순간은 winterLegs가 본다
    for (const at of [0, 100, 150, 199]) {
      const standing = poseAt(rig, 'sitDown', at);
      const names: Record<string, string> = { leg: 'thigh', knee: 'tuck1', shoe: 'heel1' };
      const turning: Pieces = new Map(Array.from(standing.values(), (p) => {
        const slot = p.slot.replace(/^(leg|knee|shoe)(?=[LR]$)/, (name) => names[name]);
        // 신발의 joint는 발목, 내딛는 신발의 joint는 뒤꿈치 바닥이다
        return [slot, slot.startsWith('heel') ? { ...p, slot, joint: [p.x, p.y + p.h / 2] } : { ...p, slot }];
      }));
      const [a, b] = [standing, turning].map((pose) => leanInto(pose, lean, shifts));
      for (const side of ['L', 'R']) {
        for (const [from, to] of Object.entries(names)) {
          const [p, q] = [a.get(from + side)!, b.get(to + side)!];
          expect(Math.hypot(p.x - q.x, p.y - q.y), `${at}ms ${from}→${to}${side}`).toBeLessThan(1);
        }
      }
      const rest = (pose: Pieces) => [...pose.values()].filter((p) => !/^(leg|knee|shoe|thigh|tuck1|heel1)[LR]$/.test(p.slot));
      expect(rest(b)).toEqual(rest(a));
    }
  });

  it('서서 연기하는 동안 두 신발은 제자리', () => {
    const base = poseAt(rig, 'base', 0);
    for (const feeling of FEELINGS) {
      const actor = createActor(rig, 6);
      actor.feel(feeling);
      play(actor, emotionData.acts[feeling].ms + 500, (shot) => expect(far(base, shot.pieces, /^shoe/), feeling).toBeLessThan(1.5));
    }
  });

  it('지침처럼 평소 감정은 되풀이하고, 신호가 오면 그것을 먼저 한 뒤 돌아간다', () => {
    const actor = createActor(rig, 8);
    actor.dwell('tired');
    play(actor, 7000);
    expect(neutral(actor.advance(0, 0))).toBe(false);
    actor.feel('joy');
    let up = false;
    const last = play(actor, 5000, (shot) => { up ||= armsUp(shot); });
    expect(up).toBe(true);
    expect(face(last, 'emoMouth')).not.toBe('mouthSmile');
    actor.dwell(null);
    expect(neutral(play(actor, 1000))).toBe(true);
  });

  it('흐른 시간이 없으면 그대로이고, 화면이 느려도 같은 때에 같은 표정', () => {
    const at = (fps: number, ms: number) => {
      const actor = createActor(rig, 3);
      actor.feel('greet');
      let shot = actor.advance(0, 1);
      for (let i = 0; i < Math.round((ms * fps) / 1000); i++) shot = actor.advance(1000 / fps, 1);
      expect(actor.advance(0, 1)).toEqual(shot);
      return shot;
    };
    for (const ms of [1000, 2000, 3000]) expect(lids(at(10, ms))).toBe(lids(at(60, ms)));
  });

  it('동작 줄이기는 감정마다 다른 한 장이고 시간이 지나도 같다', () => {
    const shots = [null, ...FEELINGS].map((feeling) => stillShot(rig, 0, 'base', feeling, null));
    expect(new Set(shots.map((s) => JSON.stringify([...s.pieces.keys(), ...s.face.map((p) => p.id)]))).size).toBe(5);
    expect(armsUp(stillShot(rig, 0, 'base', 'joy', null))).toBe(true);
    expect(stillShot(rig, 0, 'base', 'proud', 'tired')).toEqual(shots[1 + FEELINGS.indexOf('proud')]);
    expect(face(stillShot(rig, 0, 'base', null, 'tired'), 'emoMouth')).not.toBe('mouthSmile');
  });

  it('표정 그림은 모두 제 자리를 찾고, 숫자 줄로 옮겨도 값이 같다', () => {
    for (const who of FACES) {
      for (const id of emotionPartIds(who)) expect(emotionData.slots[faceSlotOf(id)], id).toBeDefined();
      for (const feeling of EMOTIONS) {
        for (let ms = 0; ms < emotionData.acts[feeling].ms; ms += 30) {
          const { parts } = emotionAt({ face: who, emotion: feeling, elapsedMs: ms, reduced: false, seed: 1 });
          const cells = packFace(parts);
          for (const p of parts) {
            const slot = faceSlotOf(p.id);
            expect(emotionData.slots[slot]).toBe(p.slot);
            expect(cells.slice(slot * FACE_CELL, (slot + 1) * FACE_CELL)).toEqual([faceCode.get(p.id), p.x, p.y]);
          }
        }
      }
    }
    expect(NEUTRAL.mouth).toBe('Smile');
    const order = layerOrder(rig)!;
    const { pieces } = stillShot(rig, 0, 'sit', null, null);
    const cells = pack(pieces, order);
    expect(cells.filter((_, i) => i % CELL === 0).reduce((a, b) => a + b)).toBe(pieces.size);
    const { x, y, w, h, r } = pieces.get(FACE)!;
    expect(cells.slice(order.get(FACE)! * CELL, (order.get(FACE)! + 1) * CELL)).toEqual([1, x, y, w, h, r]);
  });

  it.each(FEELINGS)('72착장에서 %s 몸짓을 얹은 뒤에도 얼굴이 가려지거나 이음새가 벌어지지 않는다', (feeling) => {
    for (const pose of POSES) {
      const actor = createActor(rig, 9);
      actor.aim(pose);
      play(actor, 2600);
      actor.feel(feeling);
      let n = 0;
      play(actor, emotionData.acts[feeling].ms, ({ pieces }, at) => {
        if (n++ % 6) return;
        const cache = new Map<string, Sprite>();
        const pairs = new Set<string>();
        for (const { skin, costume } of outfits) {
          try {
            inspect([...pieces.values()], costume, cache, pairs);
          } catch (e) {
            throw new Error(`${feeling} ${pose} ${Math.round(at)}ms ${skin}: ${(e as Error).message}`);
          }
        }
      });
    }
  }, 60_000);
});
