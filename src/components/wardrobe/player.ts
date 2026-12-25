import { LEGS, stillIndex, type ClipName, type Frame, type Placement, type Pose, type Rig } from './rig';

/**
 * 리그 클립을 시간으로 읽어 이어 주는 재생기. 화면도 시계도 모른다 — 부르는 쪽이 흐른 시간을 준다.
 *
 * 숨·중심 이동·옷과 머리카락의 늦은 반응은 모두 클립의 뼈 키에 있다. 여기서는 어느 클립의 어디를
 * 어느 쪽으로 읽을지만 정한다. 도중에 다른 자세를 부르면 읽는 방향을 서서히 돌리고, 쉬던 자세에서
 * 떠날 때만 두 클립을 짧게 섞는다. 그래서 언제 다시 눌러도 자세가 튀지 않는다.
 */

/** 상태를 나아가게 하는 가장 긴 걸음. 화면이 느려도 이 간격으로 나눠 걸어서 길이와 자세가 같다 */
const STEP_MS = 1000 / 60;
/** 재생 방향이 완전히 돌아서는 데 걸리는 시간 */
const TURN_MS = 180;
/** 쉬는 자세의 아무 때나 떠날 때 두 클립을 섞는 가장 긴 시간 */
export const BLEND_MS = 240;
/** 한 번만 보여 줄 때 자세를 유지하는 시간 */
const HOLD_MS: Record<Pose, number> = { base: 0, heart: 1700, sit: 3600 };

export type Extra = 'shift' | 'wave';
export type Pieces = Map<string, Placement>;

interface Segment {
  clip: ClipName;
  from: number;
  to: number;
  loop: boolean;
}

interface Track {
  seg: Segment;
  t: number;
  rate: number;
  dir: 1 | -1;
  /** 앞 트랙 위로 섞여 들어온 정도 (0~1) */
  mix: number;
  /** 다 섞이는 데 걸리는 시간. 다리 그림은 몸보다 먼저 바뀌기도 해서 따로 센다 */
  blend: number;
  legs: number;
}

type Mode =
  | { kind: 'rest'; pose: Pose; held: number }
  | { kind: 'enter' | 'exit'; pose: Exclude<Pose, 'base'> }
  | { kind: 'extra'; name: Extra };

interface Moves {
  rest: Record<Pose, Segment>;
  enter: Record<Exclude<Pose, 'base'>, Segment>;
  exit: Record<Exclude<Pose, 'base'>, Segment>;
  extra: Partial<Record<Extra, Segment>>;
}

export interface Player {
  /** 이 자세로. once면 잠시 머물다 스스로 기본으로 돌아온다 */
  aim: (pose: Pose, once?: boolean) => void;
  /** 서서 쉬는 동안 한 번 하는 동작. 자세를 바꾸면 접는다 */
  play: (name: Extra) => boolean;
  /** ms만큼 흘려보낸 자세 */
  advance: (ms: number) => Pieces;
  /** 지금 기본 자세로 쉬고 있는지 */
  resting: () => boolean;
  /** 어느 자세로든 숨만 쉬고 있는지 */
  calm: () => boolean;
  mode: () => Readonly<Mode>;
}

const stepOf = (rig: Rig, name: ClipName) => rig.clips[name]!.durationMs / rig.clips[name]!.frames.length;

export function movesOf(rig: Rig): Moves {
  const whole = (clip: ClipName, loop = false): Segment => ({ clip, from: 0, to: rig.clips[clip]!.durationMs, loop });
  const still = (clip: ClipName, at: number): Segment => ({ clip, from: at, to: at, loop: false });
  const mid = (pose: Pose) => stillIndex(rig, pose) * stepOf(rig, pose);
  const has = (clip: ClipName) => !!rig.clips[clip]?.frames.length;
  return {
    rest: {
      base: has('idle') ? whole('idle', true) : still('base', 0),
      heart: has('heartIdle') ? whole('heartIdle', true) : still('heart', mid('heart')),
      sit: has('sitIdle') ? whole('sitIdle', true) : still('sit', mid('sit')),
    },
    enter: {
      heart: { ...whole('heart'), to: mid('heart') },
      sit: has('sitDown') ? whole('sitDown') : { ...whole('sit'), to: mid('sit') },
    },
    exit: {
      heart: { ...whole('heart'), from: mid('heart') },
      sit: has('stand') ? whole('stand') : { ...whole('sit'), from: mid('sit') },
    },
    extra: {
      ...(has('shift') && { shift: whole('shift') }),
      ...(has('wave') && { wave: whole('wave') }),
    },
  };
}

const lerp = (a: number, b: number, w: number) => a + (b - a) * w;
const smooth = (w: number) => w * w * (3 - 2 * w);
const shortest = (turn: number) => (((turn % 360) + 540) % 360) - 180;

/** 표정마다 따로 있는 얼굴·머리카락 그림은 이을 때 같은 자리로 본다 */
const places = new Map<string, string>();
function place(slot: string) {
  let same = places.get(slot);
  if (same === undefined) places.set(slot, same = slot.replace(/(Smile|Laugh|Weary)$/, ''));
  return same;
}

function between(a: Placement, b: Placement, w: number, slot = b.slot): Placement {
  const turn = shortest(b.r - a.r);
  return {
    slot,
    x: lerp(a.x, b.x, w),
    y: lerp(a.y, b.y, w),
    w: lerp(a.w, b.w, w),
    h: lerp(a.h, b.h, w),
    r: a.r + turn * w,
    joint: [lerp(a.joint[0], b.joint[0], w), lerp(a.joint[1], b.joint[1], w)],
  };
}

function mixPieces(under: Pieces, over: Pieces, { mix, blend, legs }: Track): Pieces {
  if (mix >= 1) return over;
  const body = smooth(mix);
  const leg = smooth(Math.min(1, (mix * blend) / legs));
  const below = new Map<string, Placement>();
  for (const p of under.values()) below.set(place(p.slot), p);
  const mixed: Pieces = new Map();
  for (const [slot, p] of over) {
    const old = below.get(place(slot));
    mixed.set(slot, old ? between(old, p, LEGS.test(slot) ? leg : body) : p);
  }
  return mixed;
}

/**
 * t(ms)에 읽는 두 프레임과 그 사이 어디인지. 그림은 둘 가운데 가까운 쪽 것을 쓴다.
 * 다음 장이 떠나는 그림의 끝자리(`leave`)를 알려 주면 그 장에 닿을 때까지 앞 그림을 쓴다.
 */
function readAt(rig: Rig, name: ClipName, t: number) {
  const { frames } = rig.clips[name]!;
  const beat = Math.max(0, t) / stepOf(rig, name);
  const index = Math.min(Math.floor(beat), frames.length - 1);
  const w = Math.min(1, beat - index);
  const pair = [frames[index], frames[index + 1] ?? endOf(rig, name)] as const;
  return { pair, w, near: w < (pair[1].leave ? 1 : 0.5) ? 0 : 1 } as const;
}

/**
 * 클립의 t(ms) 자세. 그림이 같은 조각은 두 프레임 사이를 잇고, 표정 이름만 바뀌는 머리도 같은 자리로 본다.
 * 팔이 굽거나 다리를 접어 그림이 바뀌는 조각은 떠나는 자리까지 이은 뒤 다음 장에서 새 그림이 받는다.
 */
export function poseAt(rig: Rig, name: ClipName, t: number): Pieces {
  const { pair, w, near } = readAt(rig, name, t);
  const [shown, other] = [pair[near], pair[1 - near]];
  const pieces: Pieces = new Map();
  shown.draw.forEach((p, i) => {
    // 그림이 바뀌지 않으면 두 프레임의 차례가 같다
    const at = place(p.slot);
    const twin = other.draw[i] && place(other.draw[i].slot) === at ? other.draw[i]
      : other.draw.find((q) => place(q.slot) === at) ?? other.leave?.find((q) => q.slot === p.slot);
    pieces.set(p.slot, twin ? (near ? between(twin, p, w, p.slot) : between(p, twin, w, p.slot)) : p);
  });
  return pieces;
}

function endOf(rig: Rig, name: ClipName): Frame {
  if (rig.clips[name]!.loop) return rig.clips[name]!.frames[0];
  return (name === 'sitDown' && rig.clips['sitIdle']?.frames[0]) || rig.clips.base.frames[0];
}

/** 0 이상 1 미만. 같은 씨앗이면 늘 같은 차례 */
function chance(seed: number, n: number) {
  let x = (Math.imul(seed | 0, 374761393) + Math.imul(n, 668265263)) | 0;
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
}

export function createPlayer(rig: Rig, seed = 1): Player {
  const moves = movesOf(rig);
  const standing = shapeOf(rig.clips.base.frames[0]);
  let mode: Mode = { kind: 'rest', pose: 'base', held: 0 };
  let track: Track = start(moves.rest.base, 0);
  let under: Track[] = [];
  let goal: Pose = 'base';
  let once = false;
  let wanted: Extra | null = null;
  let breaths = 0;

  function start(seg: Segment, t: number, mix = 1, blend = BLEND_MS, legs = blend): Track {
    return { seg, t: seg.from + t, rate: 1, dir: 1, mix, blend, legs };
  }

  /** t에서 다음으로 그림이 바뀔 때까지 남은 시간. 다리만, 또는 다리 말고만 본다 */
  function untilSwap({ clip }: Segment, t: number, legs: boolean) {
    const { frames } = rig.clips[clip]!;
    const step = stepOf(rig, clip);
    const now = Math.min(Math.floor(t / step + 1e-6), frames.length - 1);
    const shape = (frame: Frame) => frame.draw.map((p) => place(p.slot)).filter((slot) => LEGS.test(slot) === legs).join(' ');
    const next = frames.findIndex((frame, i) => i > now && shape(frame) !== shape(frames[now]));
    return next < 0 ? Infinity : next * step - t;
  }

  /** 숫자까지 이어지는 곳이면 그대로, 아니면 앞 자세 위로 섞는다 */
  function go(next: Mode, seg: Segment, t = 0, blend = false) {
    if (blend) under.push(track);
    // 새 그림에는 앞 자세와 이을 짝이 없다. 그림이 바뀌기 전에 다 섞어 둬야 손과 발이 튀지 않는다.
    // 일어설 때 다리는 0.05초 만에 바뀐다. 몸까지 그 안에 섞으면 고개가 튀므로 다리만 서두른다
    const within = (legs: boolean) => Math.min(BLEND_MS, untilSwap(seg, seg.from + t, legs));
    track = blend ? start(seg, t, 0, within(false), within(true)) : start(seg, t, track.mix, track.blend, track.legs);
    mode = next;
  }

  function frameOf(target: Track) {
    const { pair, near } = readAt(rig, target.seg.clip, target.t);
    return pair[near];
  }

  function run(target: Track, dt: number) {
    const turn = (2 * dt) / TURN_MS;
    const rate = target.rate + Math.max(-turn, Math.min(turn, target.dir - target.rate));
    target.t += ((target.rate + rate) / 2) * dt;
    target.rate = rate;
  }

  function wrap(target: Track) {
    const { from, to, loop } = target.seg;
    const span = to - from;
    if (loop && span > 0 && target.t >= to) target.t = from + ((target.t - from) % span);
    else if (!loop) target.t = Math.max(from, Math.min(to, target.t));
  }

  /** 바라는 자세가 달라졌으면 지금 자리에서 떠난다 */
  function leave() {
    if (mode.kind === 'rest') {
      const { pose } = mode;
      if (once && goal === pose && pose !== 'base' && mode.held >= HOLD_MS[pose]) goal = 'base';
      if (goal !== pose) {
        if (goal !== 'base' && pose === 'base') go({ kind: 'enter', pose: goal }, moves.enter[goal], 0, true);
        else if (pose !== 'base') go({ kind: 'exit', pose }, moves.exit[pose], 0, true);
      } else if (pose === 'base' && wanted && moves.extra[wanted]) {
        go({ kind: 'extra', name: wanted }, moves.extra[wanted]!, 0, true);
        wanted = null;
      }
    } else if (mode.kind === 'extra') {
      const called = goal !== 'base' || (wanted !== null && wanted !== mode.name);
      const { phase } = frameOf(track);
      if (called && shapeOf(frameOf(track)) === standing) {
        if (goal !== 'base') go({ kind: 'enter', pose: goal }, moves.enter[goal], 0, true);
        else go({ kind: 'rest', pose: 'base', held: 0 }, moves.rest.base, 0, true);
      } else if (called && phase === 'hold') {
        // 흔들던 손은 남은 횟수를 채우지 않고 바로 내린다
        const { clip } = track.seg;
        go(mode, track.seg, rig.clips[clip]!.frames.findIndex((f) => f.phase === 'return') * stepOf(rig, clip), true);
      } else {
        track.dir = called && phase === 'enter' ? -1 : 1;
      }
    } else {
      track.dir = (goal === mode.pose) === (mode.kind === 'enter') ? 1 : -1;
    }
  }

  /** 읽던 구간의 끝에 닿았으면 다음으로 잇는다. 남은 시간은 다음 구간에서 이어 흐른다 */
  function arrive() {
    const { seg } = track;
    const over = track.t - seg.to;
    if (mode.kind === 'rest') {
      if (seg.loop && over >= 0) {
        breaths++;
        // 숨 두세 번에 한 번쯤 발을 바꿔 선다. 두 클립의 처음과 끝이 기본 자세라 섞지 않는다
        const move = mode.pose === 'base' && breaths > 1 && chance(seed, breaths) < 0.45 && moves.extra.shift;
        if (move) {
          breaths = 0;
          go({ kind: 'extra', name: 'shift' }, move, over);
        }
      }
    } else {
      const back = track.dir < 0 && track.t <= seg.from;
      if (over < 0 && !back) return;
      const pose = mode.kind === 'extra' || (mode.kind === 'enter') === back ? 'base' : mode.pose;
      go({ kind: 'rest', pose, held: 0 }, moves.rest[pose], Math.max(0, back ? seg.from - track.t : over));
    }
    wrap(track);
  }

  function walk(dt: number) {
    leave();
    run(track, dt);
    if (mode.kind === 'rest') mode.held += dt;
    for (const old of under) {
      const { t } = old;
      const shape = shapeOf(frameOf(old));
      run(old, dt);
      wrap(old);
      // 손 그림이 바뀌면 위 자세와 이을 짝을 잃고 튄다. 사라지는 동안에는 그 앞에서 멈춘다
      if (shapeOf(frameOf(old)) !== shape) old.t = t;
    }
    track.mix = Math.min(1, track.mix + dt / track.blend);
    if (track.mix >= 1) under = [];
    arrive();
  }

  return {
    aim(pose, back = false) {
      goal = pose;
      once = back;
      if (pose !== 'base') wanted = null;
    },
    play(name) {
      if (!moves.extra[name] || goal !== 'base') return false;
      wanted = name;
      return true;
    },
    advance(ms) {
      for (let left = ms; left > 1e-6; left -= STEP_MS) walk(Math.min(STEP_MS, left));
      let pieces: Pieces | null = null;
      for (const layer of [...under, track]) {
        const own = poseAt(rig, layer.seg.clip, layer.t);
        pieces = pieces ? mixPieces(pieces, own, layer) : own;
      }
      return pieces!;
    },
    resting: () => mode.kind === 'rest' && mode.pose === 'base' && goal === 'base',
    calm: () => mode.kind === 'rest' && mode.pose === goal && !under.length,
    mode: () => mode,
  };
}

function shapeOf(frame: Frame) {
  return frame.draw.map((p) => place(p.slot)).join(' ');
}

/**
 * 모든 클립에서 통하는 한 가지 앞뒤 순서. 슬롯마다 층을 하나로 정해 두면 재생 중에 층을 바꾸지 않아도 된다.
 * 클립끼리 앞뒤가 뒤집히면 null.
 */
export function layerOrder(rig: Rig): Map<string, number> | null {
  const behind = new Map<string, Set<string>>();
  for (const clip of Object.values(rig.clips)) {
    for (const { draw } of clip.frames) {
      draw.forEach(({ slot }, i) => {
        if (!behind.has(slot)) behind.set(slot, new Set());
        if (i > 0) behind.get(slot)!.add(draw[i - 1].slot);
      });
    }
  }
  const order = new Map<string, number>();
  const open = new Set<string>();
  const visit = (slot: string): boolean => {
    if (order.has(slot)) return true;
    if (open.has(slot)) return false;
    open.add(slot);
    for (const before of behind.get(slot)!) if (!visit(before)) return false;
    order.set(slot, order.size);
    return true;
  };
  for (const slot of behind.keys()) if (!visit(slot)) return null;
  return order;
}
