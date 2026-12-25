import data from '../../../assets/wardrobe/emotion/manifest.json';

/**
 * 겨울옷 캐릭터의 표정과 감정 연기 (POB-28).
 * 시계도 상태도 없다. 지난 시간을 넣으면 그 순간의 표정 부품과 몸짓이 나온다.
 * 그래서 멈추거나 다시 눌러도 중간 표정이 남지 않는다. 시간표는 emotion.rigby에서 꺼낸 값이다.
 */

export const EMOTIONS = ['tired', 'joy', 'proud', 'greet'] as const;
export type Emotion = (typeof EMOTIONS)[number];
/** WinterLook.skin의 F. 0 윤슬, 1 별핀 친구 */
export type FaceId = 0 | 1;
export type Phase = 'rest' | 'ready' | 'act' | 'settle';

/** 얼굴 PNG(305×255) 왼쪽 위 원점의 중심 좌표와 크기 */
export interface FacePart {
  slot: string;
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
}

/** 640 화면의 이동량과 시계 방향 도. y가 음수면 위로 */
export interface Lean {
  x: number;
  y: number;
  r: number;
}

/** motion이 뼈에 한 번만 더할 목표값. 쉬는 얼굴에서는 모두 0 */
export interface Gesture {
  pose: 'base' | 'heart';
  head: Lean;
  chest: Lean;
  /** -1 처짐, 1 으쓱 */
  shoulders: number;
  /** 하트 팔을 올린 정도 0~1 */
  arms: number;
  /** -1 왼발, 1 오른발 (화면 기준) */
  weight: number;
  /** 화면 오른쪽 팔을 들어 흔드는 정도 0~1 */
  wave: number;
}

/** 한 순간의 표정. 바꿀 때 직전 표정에서 이어 가는 데 쓴다 */
export interface FacePose {
  lidL: string;
  lidR: string;
  brow: string;
  mouth: string;
  cheeks: string;
  iris: number[];
  lift: number[];
  head: number[];
  chest: number[];
  limbs: number[];
}

export interface EmotionInput {
  face: FaceId;
  /** null이면 쉬는 얼굴 (깜빡임과 시선) */
  emotion: Emotion | null;
  elapsedMs: number;
  reduced: boolean;
  seed: number;
  /** true면 쉬었다가 다시 연기한다. 기본은 한 번 */
  loop?: boolean;
  from?: FacePose;
}

export interface EmotionFrame {
  /** 어느 클립 프레임이든 이 표정의 얼굴·머리카락 그림을 쓴다. 눈·입은 parts가 그린다 */
  head: 'Smile';
  parts: FacePart[];
  gesture: Gesture;
  phase: Phase;
  done: boolean;
}

export interface EmotionRun {
  emotion: Emotion | null;
  startedAt: number;
  seed: number;
  loop: boolean;
  from?: FacePose;
}

type NameKey = [ms: number, value: string];
type NumberKey = [ms: number, value: number[], bezier?: number[]];
type NameTrack = 'lidL' | 'lidR' | 'brow' | 'mouth' | 'cheeks';
type NumberTrack = 'iris' | 'lift' | 'head' | 'chest' | 'limbs';

export interface Act {
  ms: number;
  /** 준비가 끝나는 때, 주동작이 끝나는 때 */
  phases: [number, number];
  /** 동작 줄이기에서 보일 순간 */
  still: number;
  /** 되풀이할 때 쉬러 들어가는 때와 다시 시작하는 때. 두 순간의 표정은 같다 */
  lull: [number, number];
  restMs: number;
  pose: 'base' | 'heart';
  names: Record<NameTrack, NameKey[]>;
  numbers: Record<NumberTrack, NumberKey[]>;
}

export interface EmotionData {
  version: number;
  grid: { width: number; height: number };
  /** 뒤에서 앞 */
  slots: string[];
  parts: Record<string, { file: string; x: number; y: number; w: number; h: number }>;
  /** 뜬 눈꺼풀 아래에 그릴 눈동자와 흰자. 없는 눈꺼풀은 한 장에 다 들어 있다 */
  irisOf: Record<string, string>;
  eyeOf: Record<string, string>;
  blinks: Record<'light' | 'heavy', [lid: string, ms: number][]>;
  acts: Record<Emotion, Act>;
}

export const emotionData = data as unknown as EmotionData;
const { acts, blinks, eyeOf, irisOf, parts: art } = emotionData;

export const NEUTRAL: FacePose = {
  lidL: 'Open', lidR: 'Open', brow: 'Base', mouth: 'Smile', cheeks: 'Base',
  iris: [0, 0], lift: [0], head: [0, 0, 0], chest: [0, 0, 0], limbs: [0, 0, 0, 0],
};

const NUMBERS = ['iris', 'lift', 'head', 'chest', 'limbs'] as const;

/** 같은 씨앗과 번호면 늘 같은 0~1 */
function chance(seed: number, index: number, salt: number) {
  let h = (Math.trunc(seed) ^ Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(salt, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32;
}

function eased([x1, y1, x2, y2]: number[], x: number) {
  let lo = 0;
  let hi = 1;
  let t = x;
  for (let i = 0; i < 24; i++) {
    const at = 3 * (1 - t) ** 2 * t * x1 + 3 * (1 - t) * t * t * x2 + t ** 3;
    if (at < x) lo = t;
    else hi = t;
    t = (lo + hi) / 2;
  }
  return 3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t * t * y2 + t ** 3;
}

function nameAt(keys: NameKey[], ms: number) {
  let value = keys[0][1];
  for (const key of keys) {
    if (key[0] > ms) break;
    value = key[1];
  }
  return value;
}

function numbersAt(keys: NumberKey[], ms: number) {
  const next = keys.findIndex(([at]) => at > ms);
  if (next < 0) return keys[keys.length - 1][1];
  if (next === 0) return keys[0][1];
  const [start, a, bezier] = keys[next - 1];
  const [end, b] = keys[next];
  const linear = (ms - start) / (end - start);
  const t = bezier ? eased(bezier, linear) : linear;
  return a.map((v, i) => v + (b[i] - v) * t);
}

function actPose({ names, numbers }: Act, ms: number): FacePose {
  return {
    lidL: nameAt(names.lidL, ms), lidR: nameAt(names.lidR, ms), brow: nameAt(names.brow, ms),
    mouth: nameAt(names.mouth, ms), cheeks: nameAt(names.cheeks, ms),
    iris: numbersAt(numbers.iris, ms), lift: numbersAt(numbers.lift, ms),
    head: numbersAt(numbers.head, ms), chest: numbersAt(numbers.chest, ms), limbs: numbersAt(numbers.limbs, ms),
  };
}

const BLINK_WINDOW = 4300;
const GLANCE_WINDOW = 6100;
const GLANCES = [[-4, 0], [4, 0], [-3, 2], [3, 2], [0, 3]];

/** 깜빡이는 동안의 눈꺼풀. 감고 있는 길이만 extra만큼 늘인다 */
function blinkLid(ms: number, extra: number, steps: [string, number][]) {
  if (ms < 0) return null;
  let left = ms;
  for (const [lid, length] of steps) {
    const stay = lid === 'Closed' ? length + extra : length;
    if (left < stay) return lid;
    left -= stay;
  }
  return null;
}

/** 뜬 눈에만 깜빡임과 곁눈질을 더한다. 창마다 한 번이라 1.4초보다 잦지 않고 7.2초보다 뜸하지 않다 */
function alive(pose: FacePose, seed: number, ms: number): FacePose {
  const heavy = pose.lidL === 'Half';
  if (!heavy && pose.lidL !== 'Open') return pose;
  const k = Math.floor(ms / BLINK_WINDOW);
  const since = ms - k * BLINK_WINDOW - 500 - 2800 * chance(seed, k, 1);
  const extra = 50 * chance(seed, k, 2);
  const steps = heavy ? blinks.heavy : blinks.light;
  let lid = blinkLid(since, extra, steps);
  if (!lid && !heavy && chance(seed, k, 3) < 0.18) lid = blinkLid(since - 330, extra, steps);

  const g = Math.floor(ms / GLANCE_WINDOW);
  const look = ms - g * GLANCE_WINDOW - 700 - 2600 * chance(seed, g, 4);
  const stay = 600 + 1000 * chance(seed, g, 5);
  let iris = pose.iris;
  if (!heavy && chance(seed, g, 6) < 0.7 && look >= 0 && look < stay + 40) {
    const target = GLANCES[Math.floor(chance(seed, g, 7) * GLANCES.length)];
    const reach = look < 40 || look >= stay ? 0.5 : 1;
    iris = target.map((v) => v * reach);
    if (target[1] >= 3) lid ??= 'Soft';
  }
  return lid ? { ...pose, lidL: lid, lidR: lid, iris } : { ...pose, iris };
}

function phaseOf(act: Act, ms: number): Phase {
  return ms < act.phases[0] ? 'ready' : ms < act.phases[1] ? 'act' : 'settle';
}

const BRIDGE_MS = 260;

/** 직전 표정에서 눈을 한 번 감는 사이에 다음 표정으로 바꾼다. 몸짓은 차이를 0으로 줄인다 */
function bridge(from: FacePose, to: FacePose, ms: number): FacePose {
  if (ms >= BRIDGE_MS) return to;
  const t = ms / BRIDGE_MS;
  const left = 1 - t * t * (3 - 2 * t);
  const pose = { ...to };
  for (const key of NUMBERS) pose[key] = to[key].map((v, i) => v + (from[key][i] - v) * left);
  const same = from.lidL === to.lidL && from.lidR === to.lidR && from.mouth === to.mouth;
  if (same) return pose;
  if (ms < 40) return { ...pose, lidL: from.lidL, lidR: from.lidR, brow: from.brow, mouth: from.mouth, cheeks: from.cheeks };
  if (ms < 120) return { ...pose, lidL: 'Closed', lidR: 'Closed', mouth: ms < 80 ? from.mouth : to.mouth };
  return pose;
}

function perform({ emotion, elapsedMs, reduced, seed, loop, from }: Omit<EmotionInput, 'face'>) {
  const ms = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const act = emotion === null ? undefined : acts[emotion];
  const finish = (pose: FacePose, phase: Phase, done: boolean) => (
    { pose: from && !reduced ? bridge(from, pose, ms) : pose, phase, done, clip: phase === 'rest' ? 'base' as const : act!.pose }
  );
  if (!act) return finish(reduced ? NEUTRAL : alive(NEUTRAL, seed, ms), 'rest', emotion !== null);
  if (reduced) {
    if (!loop && ms >= act.ms) return finish(NEUTRAL, 'rest', true);
    return finish(actPose(act, act.still), 'act', false);
  }
  const [lull, again] = act.lull;
  if (!loop) {
    if (ms >= act.ms) return finish(alive(NEUTRAL, seed, ms - act.ms), 'rest', true);
    return finish(actPose(act, ms), phaseOf(act, ms), false);
  }
  if (ms < lull) return finish(actPose(act, ms), phaseOf(act, ms), false);
  // 쉬는 길이를 0.7~1.3배로 흔든다. 한 바퀴의 길이는 같아서 오래 켜 두어도 한 번에 계산된다
  const round = act.restMs * 1.3 + lull - again;
  const n = Math.floor((ms - lull) / round);
  const inside = ms - lull - n * round;
  const pause = act.restMs * (0.7 + 0.6 * chance(seed, n, 8));
  const resting = alive(actPose(act, lull), seed, ms);
  if (inside < pause) return finish(resting, 'rest', false);
  const at = again + inside - pause;
  if (at >= lull) return finish(resting, 'rest', false);
  return finish(actPose(act, at), phaseOf(act, at), false);
}

function partsOf(face: FaceId, pose: FacePose): FacePart[] {
  const who = face === 1 ? 'B' : 'A';
  const list: FacePart[] = [];
  const add = (slot: string, name: string, dx = 0, dy = 0) => {
    const part = art[who + '-' + name];
    if (part) list.push({ slot, id: who + '-' + name, x: part.x + dx, y: part.y + dy, w: part.w, h: part.h, r: 0 });
  };
  // 얼굴 그림의 한 칸 단위로만 움직여야 눈동자 윤곽이 뭉개지지 않는다
  const [gx, gy] = pose.iris.map(Math.round);
  const lift = Math.round(pose.lift[0]);
  add('emoSkin', 'skin');
  add('emoCheeks', 'cheeks' + pose.cheeks);
  for (const side of ['L', 'R'] as const) {
    const lid = pose[`lid${side}`];
    if (eyeOf[lid]) add('emoEye' + side, 'eye' + side + eyeOf[lid]);
    if (irisOf[lid]) add('emoIris' + side, 'iris' + side + irisOf[lid], gx, gy);
    add('emoLid' + side, 'lid' + side + lid);
  }
  // 왼눈썹은 머리카락 그림에 이어져 있어서 올리면 끝이 끊긴다
  add('emoBrowL', 'browL' + pose.brow);
  add('emoBrowR', 'browR' + pose.brow, 0, lift);
  add('emoMouth', 'mouth' + pose.mouth);
  return list;
}

const lean = ([x, y, r]: number[]): Lean => ({ x, y, r });

export function emotionAt({ face, ...input }: EmotionInput): EmotionFrame {
  const { pose, phase, done, clip } = perform(input);
  const [shoulders, arms, weight, wave] = pose.limbs;
  return {
    head: 'Smile',
    parts: partsOf(face, pose),
    gesture: { pose: clip, head: lean(pose.head), chest: lean(pose.chest), shoulders, arms, weight, wave },
    phase,
    done,
  };
}

/**
 * 누를 때마다 부른다. 취소는 null. 같은 감정이 연기 중이면 그대로 이어 가고, 여운이나 쉬는 중이면 다시 시작한다.
 * 직전 표정을 한 벌만 지니므로 아무리 빨리 눌러도 쌓이지 않는다.
 */
export function switchEmotion(prev: EmotionRun | null, emotion: Emotion | null, now: number, seed = prev?.seed ?? 0, loop = false): EmotionRun {
  if (!prev) return { emotion, startedAt: now, seed, loop };
  const { pose, phase } = perform({ ...prev, elapsedMs: now - prev.startedAt, reduced: false });
  if (prev.emotion === emotion && prev.loop === loop && (emotion === null || loop || phase === 'ready' || phase === 'act')) return prev;
  return { emotion, startedAt: now, seed, loop, from: pose };
}

/** 미리 올려 둘 그림. 표정이 바뀔 때 파일을 다시 읽지 않는다 */
export function emotionPartIds(face: FaceId) {
  return Object.keys(art).filter((id) => id.startsWith(face === 1 ? 'B-' : 'A-'));
}

/** 얼굴 로컬 부품을 640 화면으로. place는 그 프레임의 face* 슬롯 값 */
export function toStage(part: FacePart, place: { x: number; y: number; w: number; h: number; r: number }) {
  const { width, height } = emotionData.grid;
  const angle = place.r * Math.PI / 180;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const sx = place.w / width;
  const sy = place.h / height;
  const dx = (part.x - width / 2) * sx;
  const dy = (part.y - height / 2) * sy;
  return {
    ...part, x: place.x + dx * c - dy * s, y: place.y + dx * s + dy * c,
    w: part.w * sx, h: part.h * sy, r: place.r + part.r,
  };
}
