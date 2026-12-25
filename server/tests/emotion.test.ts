import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';

import {
  emotionAt, emotionData, emotionPartIds, EMOTIONS, NEUTRAL, switchEmotion, toStage,
  type Emotion, type EmotionFrame, type EmotionRun, type FaceId, type FacePart,
} from '../../src/components/emotion/emotion';
import { SPARE_FACE } from '../../src/components/wardrobe/actor';
import { resolveCostume, type Placement, type Rig } from '../../src/components/wardrobe/rig';
import type { SkinId } from '../../src/components/wardrobe/winter';

const root = fileURLToPath(new URL('../../', import.meta.url));
const dir = root + 'assets/wardrobe/emotion/';
const rigDir = root + 'assets/wardrobe/yoonseul/';
const rig: Rig = JSON.parse(readFileSync(rigDir + 'manifest.json', 'utf8'));
const png = (file: string) => PNG.sync.read(readFileSync(file));
const images = Object.fromEntries(Object.entries(emotionData.parts).map(([id, part]) => [id, png(dir + part.file)]));
const { width: W, height: H } = emotionData.grid;
const FACES: FaceId[] = [0, 1];
/** 표정이 놓이는 얼굴 슬롯. faceUnder처럼 이름이 비슷한 밑그림은 아니다 */
const isFaceSlot = (slot: string) => /^face(Smile|Laugh|Weary)$/.test(slot);
const who = (face: FaceId) => (face ? 'B' : 'A');
const base = { reduced: false, seed: 11 };
const act = (emotion: Emotion | null, elapsedMs: number, face: FaceId = 0) => emotionAt({ ...base, face, emotion, elapsedMs });
const ids = (frame: EmotionFrame) => frame.parts.map((p) => p.id.slice(2));
const lid = (frame: EmotionFrame, side = 'L') => ids(frame).find((id) => id.startsWith('lid' + side))!.slice(4);
const still = (gesture: EmotionFrame['gesture']) => [gesture.head, gesture.chest].flatMap(({ x, y, r }) => [x, y, r])
  .concat(gesture.shoulders, gesture.arms, gesture.weight, gesture.wave);

/** 이웃한 두 순간의 가장 큰 몸짓 차이와 그 시각 */
function jump(ms: number, stepMs: number, frameAt: (t: number) => EmotionFrame) {
  let last = still(frameAt(0).gesture);
  let worst = { by: 0, at: 0 };
  for (let t = stepMs; t <= ms; t += stepMs) {
    const now = still(frameAt(t).gesture);
    const by = Math.max(...now.map((v, i) => Math.abs(v - last[i])));
    if (!(by <= worst.by)) worst = { by, at: t };
    last = now;
  }
  return worst;
}

/** 부품을 얼굴 그림 격자에 얹는다. visit(칸, 부품, 부품 안의 칸) */
function cover(parts: FacePart[], visit: (at: number, part: FacePart, from: number) => void) {
  for (const part of parts) {
    const { data, width, height } = images[part.id];
    const left = part.x - part.w / 2;
    const top = part.y - part.h / 2;
    for (let v = 0; v < height; v++) for (let u = 0; u < width; u++) {
      const from = 4 * (v * width + u);
      if (data[from + 3] >= 128) visit(4 * ((top + v) * W + left + u), part, from);
    }
  }
}

function paint(face: FaceId, parts: FacePart[]) {
  const out = png(`${rigDir}parts/${who(face)}-faceSmile.png`);
  cover(parts, (at, part, from) => images[part.id].data.copy(out.data, at, from, from + 3));
  return out;
}

const moments = EMOTIONS.flatMap((emotion) => Array.from(
  { length: Math.ceil(emotionData.acts[emotion].ms / 20) }, (_, i) => [emotion, i * 20] as const,
));

describe('겨울옷 캐릭터 표정 그림', () => {
  it('파일, 크기, 정적 등록이 데이터와 같다', () => {
    const source = readFileSync(root + 'src/components/emotion/images.ts', 'utf8');
    const listed = [...source.matchAll(/'([AB]-\w+)': require\('\.\.\/\.\.\/\.\.\/assets\/wardrobe\/emotion\/(parts\/[\w-]+\.png)'\)/g)];
    expect(listed.map(([, id, file]) => [id, file])).toEqual(Object.entries(emotionData.parts).map(([id, p]) => [id, p.file]));
    expect(readdirSync(dir + 'parts').sort()).toEqual(Object.keys(emotionData.parts).map((id) => id + '.png').sort());
    for (const [id, { x, y, w, h }] of Object.entries(emotionData.parts)) {
      expect([images[id].width, images[id].height], id).toEqual([w, h]);
      // 얼굴 그림의 칸에 딱 맞아야 최근접 확대에서 윤곽이 한 칸씩 밀리지 않는다
      expect([x - w / 2, y - h / 2].every(Number.isInteger), id).toBe(true);
    }
  });

  it('쉬는 얼굴은 원본 얼굴과 픽셀까지 같다', () => {
    for (const face of FACES) {
      const original = png(`${rigDir}parts/${who(face)}-faceSmile.png`);
      const rest = emotionAt({ face, emotion: null, elapsedMs: 0, reduced: false, seed: 1 });
      const painted = paint(face, rest.parts);
      expect(painted.data.equals(original.data), who(face)).toBe(true);
    }
  });

  it('바탕 부품이 원본의 눈·눈썹·입을 모두 지워 두 겹으로 보이지 않는다', () => {
    for (const face of FACES) {
      const id = who(face) + '-skin';
      const part = emotionData.parts[id];
      const bare = paint(face, [{ ...part, slot: 'emoSkin', id, r: 0 }]).data;
      const original = png(`${rigDir}parts/${who(face)}-faceSmile.png`).data;
      const dark = (data: Buffer, [l, t, r, b]: number[]) => {
        let n = 0;
        for (let y = t; y < b; y++) for (let x = l; x < r; x++) {
          const i = 4 * (y * W + x);
          if (data[i + 3] > 128 && 0.3 * data[i] + 0.59 * data[i + 1] + 0.11 * data[i + 2] < 120) n++;
        }
        return n;
      };
      for (const zone of [[98, 152, 136, 188], [182, 152, 218, 188], [136, 200, 182, 230]]) {
        expect(dark(original, zone)).toBeGreaterThan(50);
        expect(dark(bare, zone), who(face) + zone).toBe(0);
      }
    }
  });

  it('모든 순간에 턱선·귀·얼굴 밖을 침범하지 않고, 떠 있는 눈은 두 눈 모두 하나씩이다', () => {
    for (const face of FACES) {
      const skin = png(`${rigDir}parts/${who(face)}-faceSmile.png`).data;
      const hair = ['hairSideSmile', 'hairFrontSmile'].map((name) => png(`${rigDir}parts/${who(face)}-${name}.png`).data);
      const checked = new Set<string>();
      for (const [emotion, ms] of moments) {
        const frame = act(emotion, ms, face);
        const slots = frame.parts.map((p) => p.slot);
        expect(new Set(slots).size).toBe(slots.length);
        expect(slots).toEqual(emotionData.slots.filter((s) => slots.includes(s)));
        expect(slots).toEqual(expect.arrayContaining(['emoSkin', 'emoLidL', 'emoLidR', 'emoMouth', 'emoCheeks', 'emoBrowR']));
        for (const part of frame.parts) {
          const key = [part.id, part.x, part.y].join();
          if (checked.has(key)) continue;
          checked.add(key);
          cover([part], (at) => {
            const y = Math.floor(at / 4 / W);
            if (y >= 234 || (skin[at + 3] < 128 && hair.every((h) => h[at + 3] < 128))) throw new Error(`${emotion} ${ms}ms ${key} 얼굴 밖 ${(at / 4) % W},${y}`);
          });
        }
      }
      expect(checked.size).toBeGreaterThan(25);
    }
  });

  it('8착장의 모든 동작 프레임에서 모자·머리카락이 새 눈과 입을 가리지 않는다', () => {
    const faces = new Map<string, { mask: number[]; name: string }>();
    for (const face of FACES) for (const emotion of EMOTIONS) {
      const frame = act(emotion, emotionData.acts[emotion].still, face);
      const mask: number[] = [];
      cover(frame.parts.filter((p) => /Lid|Mouth/.test(p.slot)), (at) => mask.push((at / 4) % W, Math.floor(at / 4 / W)));
      faces.set(face + emotion, { mask, name: emotion });
    }
    const parts = new Map(Object.entries(rig.parts).filter(([id]) => !SPARE_FACE.test(id)).map(([id, part]) => [id, png(rigDir + part.file)]));
    const hit = (id: string, d: Placement, x: number, y: number) => {
      const image = parts.get(id)!;
      const a = d.r * Math.PI / 180;
      const dx = x - d.x;
      const dy = y - d.y;
      const u = Math.floor(((dx * Math.cos(a) + dy * Math.sin(a)) / d.w + 0.5) * image.width);
      const v = Math.floor(((dy * Math.cos(a) - dx * Math.sin(a)) / d.h + 0.5) * image.height);
      return u >= 0 && v >= 0 && u < image.width && v < image.height && image.data[4 * (v * image.width + u) + 3] >= 128;
    };
    let worst = 0;
    for (const skin of Object.keys(rig.skins) as SkinId[]) {
      const costume = resolveCostume(rig, { skin, scarf: 'match', cape: 0 })!;
      const face: FaceId = skin[1] === '1' ? 1 : 0;
      for (const clip of Object.values(rig.clips)) for (let i = 0; i < clip.frames.length; i += 3) {
        const { draw } = clip.frames[i];
        const at = draw.findIndex((d) => isFaceSlot(d.slot));
        const over = draw.slice(at + 1).flatMap((d) => {
          const layer = costume.get(d.slot.replace(SPARE_FACE, 'Smile'));
          return layer ? [{ d, id: layer.id }] : [];
        });
        for (const emotion of EMOTIONS) {
          const { mask } = faces.get(face + emotion)!;
          let covered = 0;
          for (let k = 0; k < mask.length; k += 14) {
            const p = toStage({ slot: '', id: '', x: mask[k] + 0.5, y: mask[k + 1] + 0.5, w: 1, h: 1, r: 0 }, draw[at]);
            if (over.some(({ d, id }) => hit(id, d, p.x, p.y))) covered++;
          }
          worst = Math.max(worst, covered / (mask.length / 14));
        }
      }
    }
    // 속눈썹 끝은 원화처럼 앞머리 밑으로 조금 들어간다
    expect(worst).toBeLessThan(0.04);
  }, 30000);
});

describe('감정 연기 시간표', () => {
  it('네 감정의 길이·준비·주동작·여운이 서로 다르고, 쉬는 얼굴에서 시작해 쉬는 얼굴로 끝난다', () => {
    const shapes = EMOTIONS.map((name) => {
      const { ms, phases: [ready, end], restMs } = emotionData.acts[name];
      expect(0 < ready && ready < end && end < ms).toBe(true);
      expect(restMs).toBeGreaterThan(ms * 1.5);
      for (const t of [0, ms - 1]) {
        const frame = act(name, t);
        const rest = emotionAt({ ...base, face: 0, emotion: null, elapsedMs: 0 });
        expect(frame.parts, name + t).toEqual(rest.parts);
        for (const v of still(frame.gesture)) expect(Math.abs(v)).toBeLessThan(0.05);
      }
      expect([act(name, 0).phase, act(name, ready).phase, act(name, end).phase]).toEqual(['ready', 'act', 'settle']);
      expect(act(name, ms)).toMatchObject({ phase: 'rest', done: true, gesture: { pose: 'base', arms: 0, wave: 0 } });
      return [ms, ready, end - ready, ms - end];
    });
    for (let i = 0; i < 4; i++) expect(new Set(shapes.map((s) => s[i])).size).toBe(4);
  });

  it('기쁨과 뿌듯함은 눈·입·눈썹과 몸짓이 모두 다르다', () => {
    const joy = act('joy', 420);
    const proud = act('proud', 1100);
    expect([lid(joy), lid(proud)]).toEqual(['Arc', 'Closed']);
    expect(ids(joy)).toContain('mouthLaugh');
    expect(ids(proud)).toEqual(expect.arrayContaining(['mouthProud', 'browRProud']));
    const heights = (name: Emotion) => {
      const [from, to] = emotionData.acts[name].phases;
      return Array.from({ length: Math.floor((to - from) / 20) }, (_, i) => act(name, from + i * 20).gesture.chest.y);
    };
    const turns = (list: number[]) => list.filter((v, i) => i > 1 && Math.sign(v - list[i - 1]) * Math.sign(list[i - 1] - list[i - 2]) < 0).length;
    expect(turns(heights('joy'))).toBeGreaterThanOrEqual(3);
    // 뿌듯함은 가슴을 편 채 머문다
    expect(turns(heights('proud'))).toBeLessThanOrEqual(1);
    expect(heights('proud').filter((y) => y < -5).length).toBeGreaterThan(60);
    expect(joy.gesture.pose).toBe('heart');
    expect(proud.gesture).toMatchObject({ pose: 'base', arms: 0 });
    // 한쪽 눈만 떠서 살핀다
    expect([lid(act('proud', 2200)), lid(act('proud', 2200), 'R')]).toEqual(['Closed', 'Half']);
  });

  it('몸짓은 이어지고 한 프레임에 튀지 않는다', () => {
    for (const name of EMOTIONS) {
      const worst = jump(emotionData.acts[name].ms + 200, 1000 / 60, (t) => act(name, t));
      expect(worst.by, `${name} ${worst.at}ms`).toBeLessThan(2.6);
    }
  });
});

describe('깜빡임과 쉬는 시간', () => {
  it('눈을 감는 간격이 불규칙하고, 길게 감거나 연달아 감지 않는다', () => {
    for (const seed of [0, 1, 7, 123456, -5]) {
      const closed: number[] = [];
      let run = 0;
      let longest = 0;
      let open = 0;
      const total = 5 * 60000;
      for (let t = 0; t < total; t += 10) {
        const now = lid(emotionAt({ face: 0, emotion: null, elapsedMs: t, reduced: false, seed }));
        if (now === 'Open') open++;
        run = now === 'Closed' ? run + 10 : 0;
        if (run === 10) closed.push(t);
        longest = Math.max(longest, run);
      }
      const gaps = closed.slice(1).map((t, i) => t - closed[i]).filter((g) => g > 400);
      expect(longest).toBeLessThanOrEqual(120);
      expect(Math.min(...gaps)).toBeGreaterThan(1000);
      expect(Math.max(...gaps)).toBeLessThan(7600);
      expect(new Set(gaps).size).toBeGreaterThan(gaps.length * 0.7);
      expect(open / (total / 10)).toBeGreaterThan(0.85);
    }
  });

  it('시선은 얼굴 그림 한 칸 단위로 네 칸 안에서만 움직인다', () => {
    const home = emotionData.parts['A-irisLOpen'];
    const seen = new Set<string>();
    for (let t = 0; t < 120000; t += 20) {
      const iris = act(null, t).parts.find((p) => p.id === 'A-irisLOpen');
      if (iris) seen.add([iris.x - home.x, iris.y - home.y].join());
    }
    expect(seen.size).toBeGreaterThan(4);
    for (const at of seen) expect(at.split(',').map(Number).every((v) => Number.isInteger(v) && Math.abs(v) <= 4), at).toBe(true);
  });

  it('되풀이할 때도 쉬는 시간이 연기보다 길고 이음새가 없다', () => {
    for (const name of EMOTIONS) {
      let rest = 0;
      let done = 0;
      const worst = jump(180000, 1000 / 60, (t) => {
        const frame = emotionAt({ ...base, face: 0, emotion: name, elapsedMs: t, loop: true });
        if (frame.phase === 'rest') rest += 1000 / 60;
        if (frame.done) done++;
        return frame;
      });
      expect(done).toBe(0);
      expect(worst.by, `${name} ${worst.at}ms`).toBeLessThan(2.6);
      expect(rest / 180000, name).toBeGreaterThan(0.5);
    }
    expect(lid(emotionAt({ ...base, face: 0, emotion: 'tired', elapsedMs: 5000, loop: true }))).toMatch(/Half|Slit|Closed/);
  });
});

describe('동작 줄이기, 연타, 취소', () => {
  it('동작 줄이기는 감정마다 정지 표정 한 장이고 끝나면 쉬는 얼굴이다', () => {
    const seen = new Set<string>();
    for (const name of EMOTIONS) {
      const at = (elapsedMs: number, seed = 1) => emotionAt({ face: 0, emotion: name, elapsedMs, reduced: true, seed, from: { ...NEUTRAL, mouth: 'Laugh' } });
      const first = at(0);
      for (const t of [1, 40, 333, 900, emotionData.acts[name].ms - 1]) expect(at(t, t)).toEqual(first);
      expect(at(emotionData.acts[name].ms)).toMatchObject({ done: true, phase: 'rest' });
      expect(ids(at(emotionData.acts[name].ms))).toContain('mouthSmile');
      seen.add(ids(first).join());
    }
    expect(seen.size).toBe(4);
    for (const t of [0, 1500, 2600, 99999]) expect(ids(emotionAt({ face: 1, emotion: null, elapsedMs: t, reduced: true, seed: 3 }))).toContain('lidLOpen');
  });

  it('아무 때나 바꾸고 취소해도 표정이 고착되지 않고 몸짓이 튀지 않는다', () => {
    let random = 20261223;
    const next = (n: number) => { random = (Math.imul(random, 1103515245) + 12345) >>> 0; return Math.floor(random / 65536) % n; };
    for (let round = 0; round < 60; round++) {
      let run: EmotionRun = switchEmotion(null, null, 0, round);
      let now = 0;
      let last = still(emotionAt({ face: 0, reduced: false, ...run, elapsedMs: 0 }).gesture);
      for (let tap = 0; tap < 25; tap++) {
        now += next(tap % 3 ? 90 : 1500);
        const before = still(emotionAt({ face: 0, reduced: false, ...run, elapsedMs: now - run.startedAt }).gesture);
        run = switchEmotion(run, [...EMOTIONS, null][next(5)], now);
        last = still(emotionAt({ face: 0, reduced: false, ...run, elapsedMs: now - run.startedAt }).gesture);
        expect(Math.max(...last.map((v, i) => Math.abs(v - before[i])))).toBeLessThan(1e-6);
      }
      expect(JSON.stringify(run).length).toBeLessThan(600);
      const end = emotionAt({ face: 0, reduced: false, ...run, elapsedMs: 9000 });
      expect(end.phase).toBe('rest');
      expect(ids(end)).toEqual(expect.arrayContaining(['mouthSmile', 'browRBase', 'cheeksBase']));
      expect(still(end.gesture).every((v) => v === 0)).toBe(true);
    }
  });

  it('같은 감정을 연타하면 이어 가고, 여운부터는 다시 시작한다', () => {
    const run = switchEmotion(null, 'joy', 1000, 5);
    expect(switchEmotion(run, 'joy', 1100)).toBe(run);
    expect(switchEmotion(run, 'joy', 2600)).toBe(run);
    const again = switchEmotion(run, 'joy', 1000 + emotionData.acts.joy.phases[1] + 50);
    expect(again.startedAt).toBeGreaterThan(run.startedAt);
    const quiet = switchEmotion(again, null, 3000);
    expect(quiet.emotion).toBeNull();
    expect(switchEmotion(quiet, null, 4000)).toBe(quiet);
  });

  it('표정을 바꾸는 사이에는 눈을 한 번 감고 0.26초 안에 끝난다', () => {
    const joy = switchEmotion(null, 'joy', 0, 5);
    const run = switchEmotion(joy, 'proud', 700);
    const at = (ms: number) => ids(emotionAt({ face: 0, reduced: false, ...run, elapsedMs: ms }));
    expect(at(0)).toEqual(expect.arrayContaining(['lidLArc', 'mouthLaugh']));
    expect(at(100)).toEqual(expect.arrayContaining(['lidLClosed', 'mouthSmile']));
    expect(at(260)).toEqual(ids(act('proud', 260)));
  });

  it('잘못된 시각도 받아들이고 같은 입력이면 결과가 같다', () => {
    const zero = act('greet', 0);
    for (const ms of [-5, Number.NaN, Number.NEGATIVE_INFINITY]) expect(act('greet', ms)).toEqual(zero);
    for (const [emotion, ms] of moments.filter((_, i) => i % 37 === 0)) expect(act(emotion, ms)).toEqual(act(emotion, ms));
    expect(emotionPartIds(0).every((id) => id.startsWith('A-'))).toBe(true);
    expect(emotionPartIds(0).length + emotionPartIds(1).length).toBe(Object.keys(emotionData.parts).length);
  });

  it('얼굴 자리의 중심·배율·각도를 그대로 따른다', () => {
    const part = { slot: 's', id: 'i', x: W / 2 + 10, y: H / 2, w: 20, h: 10, r: 0 };
    const at = toStage(part, { x: 320, y: 210, w: 244, h: 204, r: 90 });
    expect(at.x).toBeCloseTo(320);
    expect(at.y).toBeCloseTo(218);
    expect([at.w, at.h, at.r]).toEqual([16, 8, 90]);
  });
});
