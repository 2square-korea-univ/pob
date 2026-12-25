import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { createPlayer, layerOrder, poseAt, type Pieces, type Player } from '../../src/components/wardrobe/player';
import { POSES, type ClipName, type Pose, type Rig } from '../../src/components/wardrobe/rig';

const rig: Rig = JSON.parse(readFileSync(new URL('../../assets/wardrobe/yoonseul/manifest.json', import.meta.url), 'utf8'));
const FRAME = 1000 / 60;
const names = Object.keys(rig.clips) as ClipName[];

/** 표정에 따라 이름만 바뀌는 그림(faceSmile, faceWeary)은 같은 자리다 */
const spot = (slot: string) => slot.replace(/(Smile|Laugh|Weary)$/, '');

/** 같은 자리의 그림 가운데 가장 많이 옮겨 간 거리와 그 슬롯 */
function moved(a: Pieces, b: Pieces) {
  const were = new Map(Array.from(a.values(), (p) => [spot(p.slot), p]));
  let far = { slot: '', px: 0 };
  for (const [slot, to] of b) {
    const from = were.get(spot(slot));
    const px = from ? Math.hypot(to.x - from.x, to.y - from.y) : 0;
    if (px > far.px) far = { slot, px };
  }
  return far;
}

/** 클립을 제 속도로 읽을 때 한 화면 동안 가장 빨리 움직이는 거리 */
const fastest = Math.max(...names.flatMap((name) => {
  const { durationMs } = rig.clips[name]!;
  const steps = Math.max(1, Math.floor(durationMs / FRAME));
  return Array.from({ length: steps }, (_, i) => moved(poseAt(rig, name, i * FRAME), poseAt(rig, name, (i + 1) * FRAME)).px);
}));

function settle(player: Player, ms: number) {
  for (let now = 0; now < ms; now += FRAME) player.advance(FRAME);
}

const random = (seed: number) => () => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};

describe('겨울옷 재생기', () => {
  it('모든 클립에 통하는 앞뒤 순서가 하나 있다', () => {
    const order = layerOrder(rig)!;
    expect(order).not.toBeNull();
    for (const name of names) {
      for (const { draw } of rig.clips[name]!.frames) {
        const layers = draw.map((p) => order.get(p.slot)!);
        expect(layers).toEqual([...layers].sort((a, b) => a - b));
      }
    }
    const flipped = structuredClone(rig);
    flipped.clips.heart.frames[0].draw.reverse();
    expect(layerOrder(flipped)).toBeNull();
  });

  it('클립을 읽는 동안 표정 그림이 바뀌어도 머리가 멈췄다 튀지 않고 몸과 함께 간다', () => {
    for (const name of names) {
      const { durationMs } = rig.clips[name]!;
      // 머리가 외투에서 떨어진 거리가 한 화면 동안 바뀐 양. 멈췄다 따라붙으면 목이 벌어졌다 닫힌다
      const gap = (at: number) => {
        const pose = poseAt(rig, name, at);
        const face = [...pose.values()].find((p) => /^face(Smile|Laugh|Weary)$/.test(p.slot))!;
        return face.y - pose.get('coat')!.y;
      };
      for (let at = 0; at + FRAME <= durationMs; at += FRAME) {
        expect(Math.abs(gap(at + FRAME) - gap(at)), `${name} ${Math.round(at)}ms`).toBeLessThan(5);
      }
    }
  });

  it('팔 그림이 바뀌는 순간에도 어깨는 몸에 달려 있고, 손은 다른 순간과 똑같이 이어진다', () => {
    const wrists = (pose: Pieces) => new Map([...pose.values()].filter((p) => p.slot.endsWith('Wrist')).map((p) => [/([LR])Wrist$/.exec(p.slot)![1], p]));
    let swaps = 0;
    for (const name of names) {
      const { durationMs } = rig.clips[name]!;
      for (let at = 0; at + 5 <= durationMs; at += 5) {
        const [from, to] = [poseAt(rig, name, at), poseAt(rig, name, at + 5)];
        const fell = to.get('coat')!.y - from.get('coat')!.y;
        for (const side of ['shoulderL', 'shoulderR']) {
          expect(Math.abs(to.get(side)!.y - from.get(side)!.y - fell), `${name} ${at} ${side}`).toBeLessThan(3);
        }
        const hands = wrists(from);
        expect(hands.size).toBe(2);
        for (const [side, p] of wrists(to)) {
          const was = hands.get(side)!;
          if (p.slot !== was.slot) swaps++;
          expect(Math.hypot(p.joint[0] - was.joint[0], p.joint[1] - was.joint[1]), `${name} ${at} ${was.slot}→${p.slot}`).toBeLessThan(16);
        }
      }
    }
    // 하트는 두 팔이 네 번씩, 인사는 한 팔이 네 번, 앉고 서기는 두 팔이 네 번
    expect(swaps).toBe(20);
  });

  it('떠나는 그림의 끝자리가 있으면 그 장에 닿을 때까지 앞 그림을 잇고, 닿는 순간 새 그림으로 바꾼다', () => {
    const made = structuredClone(rig);
    const { durationMs, frames } = made.clips.heart;
    const step = durationMs / frames.length;
    const has = (i: number, slot: string) => frames[i].draw.some((p) => p.slot === slot);
    const swap = frames.findIndex((_, i) => i > 0 && has(i - 1, 'sleeveL') && !has(i, 'sleeveL'));
    const gone = frames[swap - 1].draw.filter((p) => !frames[swap].draw.some((q) => spot(q.slot) === spot(p.slot)));
    expect(gone.map((p) => p.slot)).toContain('handL');
    frames[swap].leave = gone.map((p) => ({ ...p, x: p.x + 20, y: p.y - 12, r: p.r + 30 }));
    const at = (w: number) => poseAt(made, 'heart', (swap - 1 + w) * step);
    for (const w of [0, 0.25, 0.5, 0.75, 0.999]) {
      const pose = at(w);
      expect([...pose.keys()].map(spot)).toEqual(frames[swap - 1].draw.map((p) => spot(p.slot)));
      for (const p of gone) {
        const now = pose.get(p.slot)!;
        expect([now.x, now.y, now.r].map((v, i) => v - [p.x + 20 * w, p.y - 12 * w, p.r + 30 * w][i]).every((d) => Math.abs(d) < 1e-9), `${p.slot} ${w}`).toBe(true);
      }
    }
    expect([...at(1).values()].map(({ slot, x, y }) => [slot, x, y])).toEqual(frames[swap].draw.map(({ slot, x, y }) => [slot, x, y]));
  });

  it('아무 때나 다시 눌러도 원래 동작보다 빨리 움직이지 않고, 마지막에 누른 자세로 간다', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const next = random(seed);
      const player = createPlayer(rig, seed);
      let now = 0;
      let goal: Pose = 'base';
      let before = player.advance(0);
      let press = 100;
      let worst = { slot: '', px: 0, at: 0 };
      while (now < 7000) {
        now += FRAME;
        if (now >= press) {
          goal = POSES[Math.floor(next() * 3)];
          player.aim(goal);
          press = now + next() * 700;
        }
        const after = player.advance(FRAME);
        const far = moved(before, after);
        if (far.px > worst.px) worst = { ...far, at: Math.round(now) };
        before = after;
      }
      expect(worst.px, `seed ${seed} ${JSON.stringify(worst)}`).toBeLessThanOrEqual(fastest * 1.15);
      player.aim(goal);
      settle(player, 4000);
      expect(player.mode()).toMatchObject({ kind: 'rest', pose: goal });
    }
  }, 30_000);

  it('앉아 쉬다 아무 때나 일어서도 다리 그림이 먼저 바뀐다고 고개와 몸까지 서두르지 않는다', () => {
    const clip = rig.clips.sitIdle!;
    for (let at = 0; at < clip.durationMs; at += 100) {
      const player = createPlayer(rig);
      player.aim('sit');
      player.advance(rig.clips.sitDown!.durationMs + at);
      player.aim('base');
      const upper = (pose: Pieces): Pieces => new Map([...pose].filter(([slot]) => /^(face|coat|neck|shoulder)/.test(slot)));
      const [from, to] = [upper(player.advance(0)), upper(poseAt(rig, 'stand', 0))];
      // 떠나는 자세와 일어서는 첫 자세의 차이를 0.24초에 나눠 간다. 가장 빠른 가운데가 평균의 1.5배다
      const share = moved(from, to).px * 1.5 * (FRAME / 240);
      const own = Math.max(...Array.from({ length: 6 }, (_, i) => moved(upper(poseAt(rig, 'stand', i * FRAME)), upper(poseAt(rig, 'stand', (i + 1) * FRAME))).px));
      let before = from;
      for (let i = 0; i < 6; i++) {
        const now = upper(player.advance(FRAME));
        const far = moved(before, now);
        expect(far.px, `${at}ms에 떠나 ${Math.round((i + 1) * FRAME)}ms, ${far.slot}`).toBeLessThan(share + own + 0.1);
        before = now;
      }
    }
  });

  it('한 번 보여 주는 자세는 머문 뒤 기본으로 돌아오고, 기다리지 않고 취소해도 돌아온다', () => {
    for (const pose of ['heart', 'sit'] as const) {
      const player = createPlayer(rig);
      player.aim(pose, true);
      const seen = new Set<string>();
      for (let now = 0; now < 9000 && !(seen.has(pose) && player.resting()); now += FRAME) {
        player.advance(FRAME);
        const mode = player.mode();
        if (mode.kind === 'rest') seen.add(mode.pose);
      }
      expect(seen).toContain(pose);
      expect(player.resting()).toBe(true);
      player.aim(pose);
      settle(player, 250);
      player.aim('base');
      settle(player, 2500);
      expect(player.resting()).toBe(true);
    }
  });

  it('초당 그리는 장수가 달라도 같은 시각에는 같은 자세', () => {
    for (const ms of [200, 400, 1200, 3000]) {
      const poses = [5, 20, 60, 120].map((fps) => {
        const player = createPlayer(rig, 7);
        player.aim('heart');
        let pose = player.advance(0);
        for (let i = 0; i < Math.round((ms * fps) / 1000); i++) pose = player.advance(1000 / fps);
        return pose;
      });
      for (const pose of poses) expect(moved(poses[2], pose).px).toBeLessThan(1.5);
    }
  });

  it('흐른 시간이 없으면 자세도 그대로라 멈췄다 이어도 튀지 않는다', () => {
    for (const at of [120, 300, 460, 900, 2100]) {
      const player = createPlayer(rig);
      player.aim('sit');
      settle(player, at);
      const left = player.advance(0);
      expect(player.advance(0)).toEqual(left);
      expect(moved(left, player.advance(FRAME)).px).toBeLessThanOrEqual(fastest * 1.15);
    }
  });

  it('서서 쉬고 중심을 옮기는 동안 두 신발은 제자리', () => {
    const base = poseAt(rig, 'base', 0);
    const player = createPlayer(rig, 3);
    for (let now = 0; now < 30_000; now += 40) {
      const pose = player.advance(40);
      for (const shoe of ['shoeL', 'shoeR']) {
        const [is, was] = [pose.get(shoe)!, base.get(shoe)!];
        expect(Math.hypot(is.x - was.x, is.y - was.y)).toBeLessThan(1);
      }
    }
  });

  it('이어 붙이는 클립은 끝과 처음의 자세가 같다', () => {
    const start = (name: ClipName) => poseAt(rig, name, 0);
    const end = (name: ClipName) => poseAt(rig, name, rig.clips[name]!.durationMs);
    const same = (a: Pieces, b: Pieces) => {
      expect([...a.keys()]).toEqual([...b.keys()]);
      expect(moved(a, b).px).toBeLessThan(0.01);
    };
    for (const name of ['idle', 'shift', 'wave', 'sitDown'] as const) if (rig.clips[name]) same(start(name), start('base'));
    for (const name of ['idle', 'shift', 'wave', 'stand', 'heart', 'sit'] as const) if (rig.clips[name]) same(end(name), start('base'));
    if (rig.clips.sitIdle) {
      same(end('sitDown'), start('sitIdle'));
      same(start('stand'), start('sitIdle'));
      same(end('sitIdle'), start('sitIdle'));
    }
  });
});
