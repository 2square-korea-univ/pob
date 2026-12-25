import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { emotionImages } from '../emotion/images';
import type { Shot } from './actor';
import { pack, packFace } from './cells';
import { partImages } from './partImages';
import { paint } from './webStage';
import type { StageProps } from './WinterStage';

export { schedule } from './webStage';

/** 웹 무대. 문서에는 캔버스 하나만 두고 한 장마다 모든 조각을 그 위에 다시 그린다 */

type Draw = (cells: readonly number[], face: readonly number[]) => void;

interface Pictures {
  body: Map<string, HTMLImageElement>;
  face: Map<string, HTMLImageElement>;
}

interface Stage {
  /** 한 번 푼 그림은 들고 있는다. 벗었다 다시 입을 때 빈 조각이 보이지 않는다 */
  pictures: Pictures;
  show: (shot: Shot) => void;
  /** 그리는 법을 맡기고 지금 자세를 곧바로 그린다. 새로 맡기면 앞의 것은 쓰지 않는다 */
  hang: (draw: Draw) => void;
  /** 자세는 그대로 두고 다시 그린다 */
  redraw: () => void;
}

export function useStage(first: Shot | null, order: ReadonlyMap<string, number> | null): Stage {
  const [stage] = useState(() => {
    let cells = first ? pack(first.pieces, order!) : [];
    let face = first ? packFace(first.face) : [];
    let draw: Draw = () => {};
    const redraw = () => draw(cells, face);
    return {
      pictures: { body: new Map(), face: new Map() },
      redraw,
      show(shot: Shot) {
        cells = pack(shot.pieces, order!);
        face = packFace(shot.face);
        redraw();
      },
      hang(next: Draw) {
        draw = next;
        redraw();
      },
    };
  });
  return stage;
}

type Report = (id: string) => void;

/** 한 벌이 백 장쯤이라 하나만 끊겨도 옷이 통째로 안 나온다. 잠깐 끊긴 것이면 다시 받아 넘긴다 */
const RETRY_MS = [1000, 3000];

/** 번들러가 준 그림은 웹에서 주소를 담은 객체다 */
const uriOf = (source: unknown) => (typeof source === 'string' ? source : (source as { uri: string }).uri);

function load(source: unknown, id: string, onLoad: Report, onError: Report) {
  const image = new Image();
  const again = [...RETRY_MS];
  // 다 풀린 뒤에 알려야 갈아입는 순간 빈 조각이 보이지 않는다. 풀기만 실패한 그림은 그릴 때 다시 풀린다
  const ready = () => onLoad(id);
  image.onload = () => { image.decode().then(ready, ready); };
  image.onerror = () => {
    const wait = again.shift();
    if (wait === undefined) onError(id);
    else setTimeout(() => { image.src = uriOf(source); }, wait);
  };
  image.src = uriOf(source);
  return image;
}

export function WinterStage({
  stage, body, faceLayer, features, dressed, size, grid, onLoad, onError, onLoadFace, onErrorFace, onSeen,
}: StageProps<Stage>) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { pictures } = stage;

  useEffect(() => {
    for (const { id } of body) if (!pictures.body.has(id)) pictures.body.set(id, load(partImages[id], id, onLoad, onError));
    for (const id of features) if (!pictures.face.has(id)) pictures.face.set(id, load(emotionImages[id], id, onLoadFace, onErrorFace));
  }, [pictures, body, features, onLoad, onError, onLoadFace, onErrorFace]);

  useLayoutEffect(() => {
    const canvas = ref.current!;
    const brush = canvas.getContext('2d');
    if (!brush) return;
    const cast = {
      body: dressed ? body.filter(({ shown }) => shown).map(({ layer, id }) => ({ layer, image: pictures.body.get(id)! })) : [],
      faceLayer,
      features: dressed ? features.flatMap((id) => { const image = pictures.face.get(id); return image ? [{ id, image }] : []; }) : [],
    };
    stage.hang((cells, face) => {
      const side = Math.round(size * window.devicePixelRatio);
      if (canvas.width !== side) canvas.width = canvas.height = side;
      paint(brush, cast, cells, face, side / grid, side);
    });
    return () => stage.hang(() => {});
  }, [stage, pictures, body, faceLayer, features, dressed, size, grid]);

  // 멈춰 있는 동안 화면 배율이 바뀌거나 그림판을 잃었다 되찾으면 스스로 다시 그린다
  useEffect(() => {
    const canvas = ref.current!;
    window.addEventListener('resize', stage.redraw);
    canvas.addEventListener('contextrestored', stage.redraw);
    return () => {
      window.removeEventListener('resize', stage.redraw);
      canvas.removeEventListener('contextrestored', stage.redraw);
    };
  }, [stage]);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const eye = new IntersectionObserver((seen) => onSeen(seen[seen.length - 1].isIntersecting));
    eye.observe(ref.current!);
    return () => eye.disconnect();
  }, [onSeen]);

  return <canvas ref={ref} aria-hidden="true" style={{ display: 'block', width: size, height: size, imageRendering: 'pixelated' }} />;
}
