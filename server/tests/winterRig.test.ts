import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { poseAt } from '../../src/components/wardrobe/player';
import { resolveCostume, stillIndex, type ClipName, type Placement } from '../../src/components/wardrobe/rig';
import { FIRST_LOOK, type SkinId } from '../../src/components/wardrobe/winter';
import { images, inspect, outfits, rig, skins, type Sprite } from './helpers/winterParts';

describe('겨울옷 앱 조합, 실제 PNG와 동작', () => {
  it('Metro 파일, 격자와 피벗 일치', () => {
    const sources = readFileSync(new URL('../../src/components/wardrobe/partImages.ts', import.meta.url), 'utf8');
    expect(skins).toHaveLength(8);
    expect(sources.match(/require\(/g)).toHaveLength(Object.keys(images).length);
    for (const [id, part] of Object.entries(rig.parts).filter(([key]) => images[key])) {
      expect(sources).toContain(`'${id}': require('../../../assets/wardrobe/yoonseul/${part.file}')`);
      expect(part.origin).toEqual([0, 0]);
      expect(part.pivot).toEqual([0.5, 0.5]);
      expect([images[id].width, images[id].height]).toEqual([part.width, part.height]);
      if (part.group === 'face') expect(Object.keys(part.protect ?? {}).sort()).toEqual(['chin', 'eyes', 'mouth']);
    }
  });

  const clips = Object.keys(rig.clips) as ClipName[];
  it.each(clips)('8착장 × 목도리 3 × 망토 3, %s의 모든 프레임과 그 사이의 보호 영역과 이음새', (name) => {
    for (const { skin, scarf, cape, costume } of outfits) {
      expect(costume.has('hatBrim')).toBe(skin.endsWith('H1'));
      for (const [slot, color] of [['scarfWrap', scarf], ['capeBack', cape]] as const) {
        expect(costume.get(slot)?.id).toBe(color === null ? undefined : rig.skins[skin.replace(/J./, 'J' + color) as SkinId][slot]);
      }
    }
    const { frames, durationMs } = rig.clips[name]!;
    const step = durationMs / frames.length;
    // 표정 그림은 두 프레임의 한가운데서, 팔과 다리 그림은 다음 프레임에서 바뀐다. 바뀌기 바로 앞과 바뀐 뒤를 모두 본다
    const between = frames.length > 1 ? frames.flatMap((_, i) => [0.49, 0.5, 0.99].map((w) => [...poseAt(rig, name, (i + w) * step).values()])) : [];
    let count = 0;
    for (const draw of [...frames.map((f): Placement[] => f.draw), ...between]) {
      const cache = new Map<string, Sprite>();
      const pairs = new Set<string>();
      for (const { costume } of outfits) {
        inspect(draw, costume, cache, pairs);
        count++;
      }
    }
    expect(count).toBe(72 * (frames.length + between.length));
  }, 60000);

  it('뒤 목도리를 얼굴 위에 두거나 손을 떼면 검사 실패', () => {
    const costume = resolveCostume(rig, FIRST_LOOK)!;
    const frame = structuredClone(rig.clips.base.frames[0]);
    const scarf = frame.draw.find((p) => p.slot === 'scarfBack')!;
    frame.draw = [...frame.draw.filter((p) => p !== scarf), scarf];
    expect(() => inspect(frame.draw, costume)).toThrow(/face covered by scarfBack|scarfBack before/);
    const detached = structuredClone(rig.clips.base.frames[0]);
    detached.draw.find((p) => p.slot === 'handR')!.x += 140;
    expect(() => inspect(detached.draw, costume)).toThrow(/gap at handRWrist/);
  });

  it('잘못된 키, 숨겨진 필수 파츠, 누락된 동작이면 기존 모습으로', () => {
    const broken = structuredClone(rig);
    broken.skins.F0J0H0.faceSmile = 'not-a-part';
    expect(resolveCostume(broken, FIRST_LOOK)).toBeNull();
    broken.skins.F0J0H0.faceSmile = null;
    expect(resolveCostume(broken, FIRST_LOOK)).toBeNull();
    expect(resolveCostume({ ...rig, parts: {} }, FIRST_LOOK)).toBeNull();
    expect(resolveCostume({ ...rig, clips: { ...rig.clips, heart: { durationMs: 0, frames: [] } } }, FIRST_LOOK)).toBeNull();
    expect(resolveCostume({ ...rig, clips: { ...rig.clips, idle: { durationMs: 4000, frames: [] } } }, FIRST_LOOK)).toBeNull();
  });

  it('유지 구간 가운데를 정지 자세로 쓰고, 이웃한 프레임의 관절이 튀지 않는다', () => {
    const base = rig.clips.base.frames[0];
    for (const pose of ['heart', 'sit'] as const) expect(rig.clips[pose].frames[stillIndex(rig, pose)].phase).toBe('hold');
    for (const name of clips.filter((clip) => clip !== 'base')) {
      const { frames, loop } = rig.clips[name]!;
      for (const [index, frame] of frames.entries()) {
        const prev = frames[index - 1] ?? (loop ? frames[frames.length - 1] : null);
        for (const draw of frame.draw) {
          const previous = prev?.draw.find((p) => p.slot === draw.slot);
          if (!previous) continue;
          const delta = Math.hypot(draw.joint[0] - previous.joint[0], draw.joint[1] - previous.joint[1]);
          const hand = /^(hand|push|touch|wave|bend(Fist|Half|Open|Palm|[LR]Wrist))/.test(draw.slot);
          // 굽는 팔의 이음매는 어깨가 아니라 팔꿈치라 더 멀리 간다
          const elbow = /^bend(Fore|Elbow)/.test(draw.slot);
          expect(delta, `${name} ${index} ${draw.slot}`).toBeLessThan(hand ? 100 : elbow ? 52 : 40);
        }
      }
    }
    for (const pose of ['heart', 'sit'] as const) {
      for (const draw of rig.clips[pose].frames.at(-1)!.draw) {
        const rest = base.draw.find((p) => p.slot === draw.slot)!;
        expect(Math.hypot(draw.x - rest.x, draw.y - rest.y), draw.slot).toBeLessThan(4);
      }
    }
  });
});
