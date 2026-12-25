import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { emotionData, emotionPartIds } from '../../src/components/emotion/emotion';
import { createActor, FACE, SPARE_FACE, type Shot } from '../../src/components/wardrobe/actor';
import { pack, packFace } from '../../src/components/wardrobe/cells';
import { FEELINGS } from '../../src/components/wardrobe/director';
import { layerOrder } from '../../src/components/wardrobe/player';
import { resolveCostume } from '../../src/components/wardrobe/rig';
import { paint, schedule, type Brush, type Cast } from '../../src/components/wardrobe/webStage';
import { outfits, rig } from './helpers/winterParts';

const order = layerOrder(rig)!;
const SIDE = 960;
const K = SIDE / 640;
type Drawn = { image: string; corners: number[][] };

/** 캔버스 대신 그림 이름과 네 꼭짓점을 받아 적는 붓 */
function recorder() {
  const drawn: Drawn[] = [];
  const smooth: boolean[] = [];
  let m = [1, 0, 0, 1, 0, 0];
  let cleared = 0;
  const brush: Brush<string> = {
    imageSmoothingEnabled: true,
    setTransform: (...next) => { m = next; },
    clearRect: (x, y, w, h) => { if (x === 0 && y === 0 && w === SIDE && h === SIDE && m.join() === '1,0,0,1,0,0') cleared++; },
    drawImage: (image, x, y, w, h) => {
      smooth.push(brush.imageSmoothingEnabled);
      drawn.push({ image, corners: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([px, py]) => [m[0] * px + m[2] * py + m[4], m[1] * px + m[3] * py + m[5]]) });
    },
  };
  return { brush, drawn, smooth, cleared: () => cleared };
}

function castOf(look: (typeof outfits)[number]): Cast<string> {
  const costume = resolveCostume(rig, look)!;
  const face = look.skin.includes('F1') ? 1 : 0;
  return {
    // 일부러 뒤섞어 건넨다. 앞뒤는 층의 번호가 정한다
    body: [...costume.values()].filter(({ slot }) => !SPARE_FACE.test(slot)).map(({ slot }) => ({ layer: order.get(slot)!, image: slot })).reverse(),
    faceLayer: order.get(FACE)!,
    features: emotionPartIds(face).map((id) => ({ id, image: id })).reverse(),
  };
}

const turn = ([x, y]: number[], r: number) => {
  const [c, s] = [Math.cos((r * Math.PI) / 180), Math.sin((r * Math.PI) / 180)];
  return [c * x - s * y, s * x + c * y];
};

/** 네이티브 무대와 같은 계산: 중심으로 옮기고 돌린 뒤 크기를 맞춘다 */
function expected(shot: Shot, image: string): number[][] {
  const { grid, parts } = emotionData;
  const feature = shot.face.find(({ id }) => id === image);
  const p = shot.pieces.get(feature ? FACE : image)!;
  const box = feature
    ? [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [
      ((feature.x + (a * parts[image].w) / 2 - grid.width / 2) * p.w) / grid.width,
      ((feature.y + (b * parts[image].h) / 2 - grid.height / 2) * p.h) / grid.height,
    ])
    : [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [(a * p.w) / 2, (b * p.h) / 2]);
  return box.map((corner) => { const [x, y] = turn(corner, p.r); return [(p.x + x) * K, (p.y + y) * K]; });
}

describe('웹 무대: 한 장을 캔버스 하나에', () => {
  it('72착장의 모든 조각을 네이티브와 같은 자리에 층의 차례대로 한 번씩 그린다', () => {
    let checked = 0;
    outfits.forEach((look, i) => {
      const cast = castOf(look);
      const face = look.skin.includes('F1') ? 1 : 0;
      const actor = createActor(rig, i);
      actor.advance(0, face);
      actor.feel(FEELINGS[i % FEELINGS.length]);
      if (i % 3) actor.aim(i % 3 === 1 ? 'heart' : 'sit');
      for (let n = 0; n < 24; n++) {
        const shot = actor.advance(97, face);
        const { brush, drawn, smooth, cleared } = recorder();
        paint(brush, cast, pack(shot.pieces, order), packFace(shot.face), K, SIDE);
        expect(cleared()).toBe(1);
        expect(smooth).not.toContain(true);

        const worn = cast.body.map(({ image }) => image).filter((slot) => shot.pieces.has(slot)).sort((a, b) => order.get(a)! - order.get(b)!);
        worn.splice(worn.indexOf(FACE) + 1, 0, ...shot.face.map(({ id }) => id));
        expect(drawn.map(({ image }) => image)).toEqual(worn);
        for (const { image, corners } of drawn) {
          expected(shot, image).forEach(([x, y], c) => {
            expect(Math.hypot(corners[c][0] - x, corners[c][1] - y), `${image} ${c}`).toBeLessThan(1e-6);
          });
          checked++;
        }
      }
    });
    expect(checked).toBeGreaterThan(72 * 24 * 30);
  }, 60000);

  it('아직 옷이 없으면 지우기만 한다', () => {
    const { brush, drawn, cleared } = recorder();
    paint(brush, { body: [], faceLayer: order.get(FACE)!, features: [] }, [], [], K, SIDE);
    expect([drawn.length, cleared()]).toEqual([0, 1]);
  });
});

describe('웹 무대: 다음 장 기다리기', () => {
  let frames: Map<number, (now: number) => void>;
  beforeEach(() => {
    vi.useFakeTimers();
    frames = new Map();
    let id = 0;
    vi.stubGlobal('requestAnimationFrame', (f: (now: number) => void) => { frames.set(++id, f); return id; });
    vi.stubGlobal('cancelAnimationFrame', (n: number) => frames.delete(n));
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('움직이는 동안은 바로, 쉬는 동안은 다음 장이 필요할 때쯤 화면 차례를 부탁한다', () => {
    const tick = vi.fn();
    schedule(tick, 0);
    expect(frames.size).toBe(1);
    frames.clear();
    schedule(tick, 30);
    vi.advanceTimersByTime(15);
    expect(frames.size).toBe(0);
    // 60Hz 화면의 두 번째 차례(33.3ms)보다 넉넉히 앞서 부탁해야 초당 서른 장이 유지된다
    vi.advanceTimersByTime(10);
    expect(frames.size).toBe(1);
    [...frames.values()][0](33);
    expect(tick).toHaveBeenCalledWith(33);
  });

  it('기다리는 중이든 부탁한 뒤든 그만두면 다시 부르지 않는다', () => {
    const tick = vi.fn();
    schedule(tick, 30)();
    vi.advanceTimersByTime(100);
    expect(frames.size).toBe(0);
    const stop = schedule(tick, 30);
    vi.advanceTimersByTime(25);
    expect(frames.size).toBe(1);
    stop();
    expect(frames.size).toBe(0);
    expect(tick).not.toHaveBeenCalled();
  });
});
