import { emotionData, type FacePart } from '../emotion/emotion';
import type { Pieces } from './player';

/**
 * 한 장의 자세를 공유값에 실을 숫자 줄로. 640 격자 그대로라 착장과 화면 크기에 매이지 않는다.
 * 층과 자리는 번호가 고정이라 갈아입는 도중에도 다른 조각의 숫자를 읽지 않는다.
 */

/** 층 하나의 칸: 보임, 중심 x·y, 크기 w·h, 각도 */
export const CELL = 6;
/** 표정 자리 하나의 칸: 어느 그림인지(0은 없음), 중심 x·y */
export const FACE_CELL = 3;

const { slots, parts } = emotionData;
export const faceCode: ReadonlyMap<string, number> = new Map(Object.keys(parts).map((id, index) => [id, index + 1]));
/** 그림이 들어갈 자리의 번호. A-lidLOpen은 emoLidL 자리다 */
export const faceSlotOf = (id: string) => slots.findIndex((slot) => id.slice(2).toLowerCase().startsWith(slot.slice(3).toLowerCase()));

export function pack(pieces: Pieces, order: ReadonlyMap<string, number>): number[] {
  const cells = new Array<number>(order.size * CELL).fill(0);
  for (const { slot, x, y, w, h, r } of pieces.values()) {
    const at = order.get(slot)! * CELL;
    cells[at] = 1;
    cells[at + 1] = x;
    cells[at + 2] = y;
    cells[at + 3] = w;
    cells[at + 4] = h;
    cells[at + 5] = r;
  }
  return cells;
}

export function packFace(face: FacePart[]): number[] {
  const cells = new Array<number>(slots.length * FACE_CELL).fill(0);
  for (const { slot, id, x, y } of face) {
    const at = slots.indexOf(slot) * FACE_CELL;
    cells[at] = faceCode.get(id)!;
    cells[at + 1] = x;
    cells[at + 2] = y;
  }
  return cells;
}
