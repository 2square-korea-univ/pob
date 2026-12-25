import { emotionData } from '../emotion/emotion';
import { CELL, FACE_CELL, faceCode, faceSlotOf } from './cells';

/**
 * 웹 무대가 한 장을 그리는 법과 다음 장을 기다리는 법. 숨만 쉬어도 조각 마흔 개가 모두 조금씩 움직여서, 조각마다 요소를 두면
 * 브라우저가 매 장 그만큼 스타일을 다시 계산한다. 캔버스 한 장에 그리면 그 계산이 없다.
 */

const { grid, parts: faceParts } = emotionData;

/** 캔버스의 2D 문맥에서 쓰는 것 */
export type Brush<I> = {
  imageSmoothingEnabled: boolean;
  setTransform: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
  clearRect: (x: number, y: number, w: number, h: number) => void;
  drawImage: (image: I, x: number, y: number, w: number, h: number) => void;
};

export interface Cast<I> {
  /** 입고 있는 몸의 조각. 층의 차례대로 그린다 */
  body: { layer: number; image: I }[];
  /** 얼굴 그림의 층. 표정 부품은 바로 그 위에 놓인다 */
  faceLayer: number;
  features: { id: string; image: I }[];
}

/**
 * 숫자 줄 하나를 그대로 그린다. k는 리그 격자 한 칸이 캔버스 몇 점인지다.
 * 파츠마다 점에 맞춰 반올림하면 손목과 소매 사이가 벌어지므로 중심 좌표를 소수 그대로 옮긴다.
 */
export function paint<I>(
  brush: Brush<I>, { body, faceLayer, features }: Cast<I>, cells: readonly number[], face: readonly number[], k: number, side: number,
) {
  /** 층의 중심으로 붓을 옮기고, 그 층의 1칸을 sx·sy점으로 맞춘다 */
  const stand = (layer: number, sx: number, sy: number) => {
    const at = layer * CELL;
    const turn = (cells[at + 5] * Math.PI) / 180;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    brush.setTransform(c * sx, s * sx, -s * sy, c * sy, cells[at + 1] * k, cells[at + 2] * k);
  };
  brush.setTransform(1, 0, 0, 1, 0, 0);
  brush.clearRect(0, 0, side, side);
  // 픽셀 그림이라 번지게 늘리지 않는다. 캔버스 크기를 바꾸면 이 값이 처음으로 돌아가 매번 적는다
  brush.imageSmoothingEnabled = false;
  for (const { layer, image } of [...body].sort((a, b) => a.layer - b.layer)) {
    const at = layer * CELL;
    if (!cells[at]) continue;
    const [w, h] = [cells[at + 3], cells[at + 4]];
    stand(layer, k, k);
    brush.drawImage(image, -w / 2, -h / 2, w, h);
    if (layer !== faceLayer) continue;
    // 눈과 입은 얼굴 그림의 자리·각도·크기를 한 번에 물려받는다
    stand(layer, (w * k) / grid.width, (h * k) / grid.height);
    const worn = features.filter(({ id }) => face[faceSlotOf(id) * FACE_CELL] === faceCode.get(id));
    for (const { id, image: feature } of worn.sort((a, b) => faceSlotOf(a.id) - faceSlotOf(b.id))) {
      const spot = faceSlotOf(id) * FACE_CELL;
      const part = faceParts[id];
      brush.drawImage(feature, face[spot + 1] - grid.width / 2 - part.w / 2, face[spot + 2] - grid.height / 2 - part.h / 2, part.w, part.h);
    }
  }
}

/** 이 파일은 서버 시험에서도 읽어서 문서의 타입이 없다. 화면 차례를 부탁하는 두 함수만 적어 둔다 */
const screen = globalThis as unknown as {
  requestAnimationFrame: (tick: (now: number) => void) => number;
  cancelAnimationFrame: (id: number) => void;
};

/** 쉬는 동안 다음 장보다 이만큼 먼저 깨어 화면 차례를 기다린다. 타이머가 조금 늦어도 장을 놓치지 않는다 */
const EARLY_MS = 8;

/** wait(ms) 뒤에 필요한 다음 장을 부탁한다. 그동안은 화면 주사율마다 깨지 않는다 */
export function schedule(tick: (now: number) => void, wait: number) {
  let id = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ask = () => { id = screen.requestAnimationFrame(tick); };
  if (wait > EARLY_MS) timer = setTimeout(ask, wait - EARLY_MS);
  else ask();
  return () => {
    clearTimeout(timer);
    screen.cancelAnimationFrame(id);
  };
}
