import { describe, expect, it } from 'vitest';

import { createActor, type Actor } from '../../src/components/wardrobe/actor';
import { leanInto, weightShifts } from '../../src/components/wardrobe/gesture';
import { createPlayer, poseAt, type Pieces, type Player } from '../../src/components/wardrobe/player';
import type { ClipName, Placement } from '../../src/components/wardrobe/rig';
import { lowerBody, outfits, rig, type LowerBody } from './helpers/winterParts';

const FRAME = 1000 / 60;
/** 두 얼굴과 두 외투. 망토는 다리를 가리므로 벗긴다 */
const LOOKS = outfits.filter(({ skin, scarf, cape }) => (skin === 'F1J0H0' || skin === 'F0J1H1') && scarf === null && cape === null);

/** 앞 장과 어긋난 다리 실루엣의 넓이 ÷ 두 장을 합친 넓이. 다른 그림으로 바뀌는 장까지 같은 자로 잰다 */
function changed(a: LowerBody, b: LowerBody) {
  let either = 0;
  let off = 0;
  for (let i = 0; i < a.seen.length; i++) {
    if (!a.seen[i] && !b.seen[i]) continue;
    either++;
    if (!a.seen[i] !== !b.seen[i]) off++;
  }
  return off / either;
}

/** 60Hz로 이어지는 자세에서 다리 그림이 바뀌는 장과 바뀌지 않는 장의 가장 큰 변화 */
function worst(poses: Pieces[], costume: (typeof LOOKS)[number]['costume']) {
  const shots = poses.map((pose) => lowerBody([...pose.values()], costume));
  const most = { swap: 0, move: 0, at: 0, swaps: 0 };
  for (let i = 1; i < shots.length; i++) {
    const part = changed(shots[i - 1], shots[i]);
    if (shots[i].slots === shots[i - 1].slots) most.move = Math.max(most.move, part);
    else {
      most.swaps++;
      if (part > most.swap) Object.assign(most, { swap: part, at: Math.round(i * FRAME) });
    }
  }
  return most;
}

const clip = (name: ClipName) => Array.from({ length: Math.floor(rig.clips[name]!.durationMs / FRAME) + 1 }, (_, i) => poseAt(rig, name, i * FRAME));
/** 앱처럼 표정과 몸짓까지 얹어, 정한 때에 단추를 누른다 */
function act(ms: number, presses: [number, (actor: Actor) => void][]) {
  const actor = createActor(rig, 3);
  actor.advance(300, 0);
  const left = [...presses];
  return Array.from({ length: Math.ceil(ms / FRAME) }, (_, i) => {
    while (left.length && left[0][0] <= i * FRAME) left.shift()![1](actor);
    return actor.advance(FRAME, 0).pieces;
  });
}

type Side = 'L' | 'R';
type Point = readonly [number, number];
const SIDES: Side[] = ['L', 'R'];
/** 뒤꿈치가 바닥에 닿는 자리. 서 있을 때는 신발 바닥 가운데 (640 좌표) */
const STANDING: Record<Side, Point> = { L: [287, 616], R: [353, 616] };
const SEATED: Record<Side, Point> = { L: [260, 620], R: [380, 620] };
/** 디딘 발이 이만큼까지는 같은 자리에 있다고 본다 */
const STILL = 0.5;

const footOf = (pose: Pieces, side: Side) => [...pose.values()].find(({ slot }) => /^(shoe|heel\d|sit)[LR]$/.test(slot) && slot.endsWith(side))!;

/** 뒤꿈치 바닥 끝점. `joint`는 전환용 신발에서만 뒤꿈치고, 앉은 그림에서는 엉덩이라 그림에서 잰 자리로 셈한다 */
function heelOf({ slot, x, y, w, h, r, joint }: Placement): Point {
  if (slot.startsWith('heel')) return [joint[0], joint[1]];
  const [dx, dy] = slot.startsWith('sit') ? [(slot === 'sitL' ? -6 : 6) * w / 109, 61 * h / 124] : [0, 30 * h / 60];
  const a = r * Math.PI / 180;
  return [x + dx * Math.cos(a) - dy * Math.sin(a), y + dx * Math.sin(a) + dy * Math.cos(a)];
}

const apart = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** 선 자리에서 앉은 자리로 얼마나 나갔는지(0~1)와, 그 자리의 바닥에서 떠 있는 높이 */
function reach([x, y]: Point, side: Side) {
  const [from, to] = [STANDING[side], SEATED[side]];
  const out = (x - from[0]) / (to[0] - from[0]);
  const floor = from[1] + (to[1] - from[1]) * Math.max(0, Math.min(1, out));
  return { out, lift: floor - y };
}

/** 앉아 쉬는 클립에서 오른발이 엉덩이를 축으로 까딱이는 사이 (ms) */
const WIGGLE = { from: 1800, to: 3000 };
const HIP = rig.clips.sitIdle!.frames[0].draw.find(({ slot }) => slot === 'sitR')!.joint;

interface Step {
  pose: Pieces;
  /** 앉아 쉬는 클립에서 지금 읽는 시각. 다른 동작이면 null */
  idle: number | null;
}

/** 앱의 재생기로 60Hz 장면을 만든다. 발은 몸짓을 받지 않아 표정 없이도 같다 */
function press(ms: number, presses: [number, (player: Player) => void][]): Step[] {
  const player = createPlayer(rig, 3);
  player.advance(300);
  const left = [...presses];
  const { durationMs } = rig.clips.sitIdle!;
  return Array.from({ length: Math.ceil(ms / FRAME) }, (_, i) => {
    while (left.length && left[0][0] <= i * FRAME) left.shift()![1](player);
    const pose = player.advance(FRAME);
    const mode = player.mode();
    return { pose, idle: mode.kind === 'rest' && mode.pose === 'sit' ? mode.held % durationMs : null };
  });
}

/** 발이 바닥에 닿은 채 끌려간 가장 먼 거리. 들어서 내딛거나 거두는 발은 세지 않고, 까딱이는 발은 엉덩이가 고정됐는지만 본다 */
function slid(steps: Step[], side: Side) {
  let from: Point | null = null;
  let most = { far: 0, at: 0 };
  steps.forEach(({ pose, idle }, i) => {
    const foot = footOf(pose, side);
    // `held`는 클립 시각보다 한 화면까지 늦다
    if (side === 'R' && idle !== null && idle > WIGGLE.from - FRAME && idle < WIGGLE.to) {
      const hip: Point = [foot.joint[0], foot.joint[1]];
      const off = apart(hip, [HIP[0], HIP[1]]);
      if (off > most.far) most = { far: off, at: Math.round(i * FRAME) };
      return; // `from`은 그대로 두어, 까딱인 뒤 떠난 자리로 돌아오는지 본다
    }
    const heel = heelOf(foot);
    if (reach(heel, side).lift >= STILL) from = null;
    else if (!from) from = heel;
    else if (apart(from, heel) > most.far) most = { far: apart(from, heel), at: Math.round(i * FRAME) };
  });
  return most;
}

describe('겨울옷 다리: 앉고 일어서는 사이', () => {
  const SCENES: Record<string, () => Pieces[]> = {
    '앉기': () => clip('sitDown'),
    '일어서기': () => clip('stand'),
    '앉았다 일어서기 한 클립': () => clip('sit'),
    '앉다가 취소': () => act(1800, [[0, (p) => p.aim('sit')], [350, (p) => p.aim('base')]]),
    '일어서다 다시 앉기': () => act(3600, [[0, (p) => p.aim('sit')], [1500, (p) => p.aim('base')], [1950, (p) => p.aim('sit')]]),
    '하트 도중 앉기': () => act(3000, [[0, (p) => p.aim('heart')], [500, (p) => p.aim('sit')]]),
    '인사 도중 앉기': () => act(3500, [[0, (p) => p.feel('greet')], [1300, (p) => p.aim('sit')]]),
    '앉는 도중 기뻐하기': () => act(2500, [[0, (p) => p.aim('sit')], [120, (p) => p.feel('joy')]]),
    '뿌듯해하다 앉기': () => act(3000, [[0, (p) => p.feel('proud')], [700, (p) => p.aim('sit')]]),
  };

  it.each(Object.keys(SCENES))('%s: 다리 그림이 바뀌는 장도 다른 장만큼만 달라진다', (name) => {
    const poses = SCENES[name]();
    for (const { skin, costume } of LOOKS) {
      const { swap, move, at, swaps } = worst(poses, costume);
      expect(swaps, skin).toBeGreaterThan(0);
      expect(swap / move, `${skin} ${at}ms: 바뀌는 장 ${(swap * 100).toFixed(1)}%, 그 밖의 가장 큰 장 ${(move * 100).toFixed(1)}%`).toBeLessThan(1.5);
    }
  }, 30_000);

  it('선 다리가 앉는 도중의 다리로 바뀌는 순간, 몸짓을 얹어도 보이는 모양이 그대로다', () => {
    const shifts = weightShifts(rig);
    const none = { x: 0, y: 0, r: 0 };
    const leans = [
      { head: none, chest: none, shoulders: 0, weight: 0 },
      { head: none, chest: { x: 3, y: -8, r: 0 }, shoulders: 0, weight: 0.4 },
      { head: none, chest: { x: -2, y: 6, r: 2 }, shoulders: 0, weight: -0.6 },
    ];
    for (const { skin, costume } of LOOKS) {
      for (const [name, at] of [['sitDown', 200], ['stand', 600], ['sit', 1200]] as const) {
        const [before, after] = [at - 0.01, at].map((t) => poseAt(rig, name, t));
        const [early, late] = name === 'sitDown' ? [before, after] : [after, before];
        expect(['legL', 'kneeL', 'shoeL'].every((slot) => early.has(slot)), `${name} 선 다리`).toBe(true);
        expect(['thighL', 'tuck1L', 'heel1L'].every((slot) => late.has(slot)), `${name} 앉는 도중의 다리`).toBe(true);
        for (const lean of leans) {
          const [a, b] = [before, after].map((pose) => lowerBody([...leanInto(pose, lean, shifts).values()], costume));
          expect(changed(a, b), `${skin} ${name} ${at}ms, 가슴 ${lean.chest.y}`).toBeLessThan(0.03);
        }
      }
    }
  });

  /**
   * 클립마다 두 발이 무엇을 하는지 (초, 끝 시각은 다음 구간). 디딘 발은 고정이고, 뜬 발은 한쪽으로만 간다.
   * flat 평발, out 내딛기, heel 뒤꿈치만 바닥, in 거두기, toe 뒤꿈치를 선 자리에 대고 발끝을 내리기
   */
  const STEPS: Partial<Record<ClipName, [kind: 'flat' | 'out' | 'heel' | 'in' | 'toe', from: number, to: number][]>> = {
    sitDown: [['flat', 0, 0.25], ['out', 0.25, 0.4], ['heel', 0.4, 0.8]],
    stand: [['heel', 0, 0.1], ['in', 0.1, 0.35], ['toe', 0.35, 0.4], ['flat', 0.4, 1.2]],
    sit: [['flat', 0, 0.25], ['out', 0.25, 0.4], ['heel', 0.4, 0.85], ['in', 0.85, 1.05], ['toe', 1.05, 1.15], ['flat', 1.15, 1.6]],
  };

  it.each(Object.keys(STEPS) as (keyof typeof STEPS)[])('%s: 디딘 발은 그 자리에 있고, 옮기는 발은 들어서 옮긴다', (name) => {
    for (const side of SIDES) {
      for (const [kind, from, to] of STEPS[name]!) {
        const count = Math.round((to - from) * 240);
        const feet = Array.from({ length: count + 1 }, (_, i) => footOf(poseAt(rig, name, Math.min(from * 1000 + i * 1000 / 240, to * 1000 - 0.01)), side));
        const heels = feet.map(heelOf);
        const where = `${name} ${side} ${kind} ${from}~${to}초`;
        if (kind === 'out' || kind === 'in') {
          const way = heels.map((heel) => reach(heel, side));
          const sign = kind === 'out' ? 1 : -1;
          const back = Math.max(...way.slice(1).map(({ out }, i) => sign * (way[i].out - out)));
          expect(back, `${where}: 가던 길을 되돌아온다`).toBeLessThan(0.01);
          expect(sign * (way.at(-1)!.out - way[0].out), `${where}: 끝까지 옮긴다`).toBeGreaterThan(0.95);
          expect(Math.max(...way.map(({ lift }) => lift)), `${where}: 발을 든다`).toBeGreaterThan(3);
          continue;
        }
        const spot = (kind === 'heel' ? SEATED : STANDING)[side];
        expect(Math.max(...heels.map((heel) => apart(heel, spot))), where).toBeLessThanOrEqual(STILL);
        if (kind !== 'flat') continue;
        expect(feet.every(({ slot }) => /^(shoe|heel1)[LR]$/.test(slot)), `${where}: 바닥에 댄 신발`).toBe(true);
        expect(Math.max(...feet.map(({ r }) => Math.abs(r))), `${where}: 기울기`).toBeLessThan(0.5);
      }
    }
  });

  it('앉아 쉴 때 왼발은 내내, 오른발은 까딱이는 사이 말고는 그 자리에 있다', () => {
    const { durationMs } = rig.clips.sitIdle!;
    let far = 0;
    for (let t = 0; t <= durationMs; t += 1000 / 240) {
      const pose = poseAt(rig, 'sitIdle', t);
      expect(apart(heelOf(footOf(pose, 'L')), SEATED.L), `왼발 ${t}ms`).toBeLessThanOrEqual(STILL);
      const right = footOf(pose, 'R');
      const off = apart(heelOf(right), SEATED.R);
      if (t <= WIGGLE.from || t >= WIGGLE.to) expect(off, `오른발 ${t}ms`).toBeLessThanOrEqual(STILL);
      else {
        far = Math.max(far, off);
        // 까딱임은 엉덩이를 축으로 돈다. 다리가 통째로 밀리면 엉덩이도 움직인다
        const [x, y] = right.joint;
        expect(apart([x, y], [HIP[0], HIP[1]]), `오른쪽 엉덩이 ${t}ms`).toBeLessThanOrEqual(STILL);
      }
    }
    expect(far).toBeGreaterThan(2);
    expect(far).toBeLessThan(7);
  });

  it('도중에 되돌리거나 연달아 눌러도 디딘 발은 끌리지 않는다', () => {
    const scenes: [name: string, steps: Step[]][] = [];
    for (let at = 50; at <= 850; at += 50) {
      scenes.push([`앉다가 ${at}ms에 취소`, press(2600, [[0, (p) => p.aim('sit')], [at, (p) => p.aim('base')]])]);
      scenes.push([`일어서다 ${at}ms에 다시 앉기`, press(6000, [[0, (p) => p.aim('sit')], [1500, (p) => p.aim('base')], [1500 + at, (p) => p.aim('sit')]])]);
    }
    for (const gap of [90, 170, 260]) {
      scenes.push([`${gap}ms마다 연달아 누르기`, press(6000, Array.from({ length: 7 }, (_, i) => [i * gap, (p: Player) => p.aim(i % 2 ? 'base' : 'sit')] as [number, (p: Player) => void]))]);
    }
    scenes.push(['하트 도중 앉기', press(6000, [[0, (p) => p.aim('heart')], [500, (p) => p.aim('sit')]])]);
    scenes.push(['인사 도중 앉기', press(6000, [[0, (p) => p.play('wave')], [900, (p) => p.aim('sit')]])]);
    for (const [name, steps] of scenes) {
      for (const side of SIDES) {
        const { far, at } = slid(steps, side);
        expect(far, `${name}: ${side} 발이 ${at}ms에 끌린다`).toBeLessThanOrEqual(2 * STILL);
      }
    }
    // 다시 앉은 뒤 쉬는 클립의 까딱임까지 지나는 장면이 있어야 위 구분이 뜻을 가진다
    expect(scenes.filter(([, steps]) => steps.some(({ idle }) => idle !== null && idle > WIGGLE.to)).length).toBeGreaterThan(17);
  });

  it('오른발을 까딱이는 도중에 일어서도, 튀지 않고 디딘 자리로 돌아온 뒤에 발을 거둔다', () => {
    for (let at = WIGGLE.from; at < WIGGLE.to; at += 100) {
      // 앉는 데 0.8초
      const leaving = 800 + at;
      const steps = press(leaving + 1500, [[0, (p) => p.aim('sit')], [leaving, (p) => p.aim('base')]]);
      const lifted = steps.findIndex(({ pose }, i) => i * FRAME >= leaving && !pose.has('sitR'));
      const heels = steps.map(({ pose }) => heelOf(footOf(pose, 'R')));
      expect(apart(heels[lifted], SEATED.R), `${at}ms에 일어서기`).toBeLessThanOrEqual(STILL);
      // 그림이 바뀌는 0.05초까지 화면 세 장에 나눠 돌아온다. 덜 돌아온 채 바뀌면 그 한 장에 튄다
      const off = apart(heels[Math.ceil(leaving / FRAME) - 1], SEATED.R);
      for (let i = Math.ceil(leaving / FRAME); i <= lifted; i++) {
        expect(apart(heels[i - 1], heels[i]), `${at}ms에 일어선 뒤 ${Math.round(i * FRAME - leaving)}ms`).toBeLessThan(off / 2 + STILL);
      }
      expect(slid(steps.slice(lifted), 'R').far, `${at}ms에 일어선 뒤`).toBeLessThanOrEqual(2 * STILL);
    }
  });
});
