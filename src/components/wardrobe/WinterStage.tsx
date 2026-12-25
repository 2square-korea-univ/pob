import React, { memo, useMemo, useRef } from 'react';
import { StyleSheet } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, type SharedValue } from 'react-native-reanimated';

import { emotionData } from '../emotion/emotion';
import { emotionImages } from '../emotion/images';
import type { Shot } from './actor';
import { CELL, FACE_CELL, faceCode, faceSlotOf, pack, packFace } from './cells';
import { partImages } from './partImages';
import type { Layer } from './rig';

/**
 * 한 장의 자세를 실제 그림으로 옮기는 무대. iOS와 Android는 숫자 줄을 공유값에 싣고 UI 스레드가 조각을 옮긴다.
 * 웹에는 UI 스레드가 없어 `WinterStage.web.tsx`가 따로 그린다. 두 파일은 같은 이름을 내보낸다.
 */

export interface Stage {
  show: (shot: Shot) => void;
  cells: SharedValue<number[]>;
  faceCells: SharedValue<number[]>;
}

export interface StageProps<S = Stage> {
  stage: S;
  /** 몸의 조각. layer는 앞뒤 차례이자 숫자 줄의 자리다. shown이 아니면 그림만 풀어 두고 보이지 않는다 */
  body: (Layer & { layer: number; shown: boolean })[];
  faceLayer: number;
  features: string[];
  /** 한 벌이 모두 풀려 표정까지 보여도 되는지 */
  dressed: boolean;
  /** 화면에 그릴 한 변 */
  size: number;
  /** 리그 격자의 한 변 */
  grid: number;
  onLoad: (id: string) => void;
  onError: (id: string) => void;
  onLoadFace: (id: string) => void;
  onErrorFace: (id: string) => void;
  /** 화면 밖으로 밀려나거나 돌아왔을 때. 웹만 알린다 */
  onSeen: (seen: boolean) => void;
}

const { grid, parts: faceParts } = emotionData;

export function useStage(first: Shot | null, order: ReadonlyMap<string, number> | null): Stage {
  const cells = useSharedValue<number[]>(first ? pack(first.pieces, order!) : []);
  const faceCells = useSharedValue<number[]>(first ? packFace(first.face) : []);
  const drawnFace = useRef<number[]>([]);
  return useMemo(() => ({
    cells,
    faceCells,
    show: ({ pieces, face }) => {
      cells.set(pack(pieces, order!));
      // 표정은 가끔만 바뀐다. 그대로면 얼굴 부품을 다시 그리게 하지 않는다
      const next = packFace(face);
      if (next.some((v, i) => v !== drawnFace.current[i])) faceCells.set(drawnFace.current = next);
    },
  }), [cells, faceCells, order]);
}

/** 다음 장을 부탁한다. 화면 주사율에 맞춰 도는 고리라 얼마나 뒤에 필요한지는 보지 않는다 */
export function schedule(tick: (now: number) => void, wait: number) {
  void wait;
  const id = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(id);
}

interface ImageProps {
  id: string;
  shown: boolean;
  onLoad: (id: string) => void;
  onError: (id: string) => void;
}

const Piece = memo(function Piece({
  id, part, layer, cells, scale, shown, onLoad, onError,
}: ImageProps & Pick<Layer, 'part'> & { layer: number; cells: SharedValue<number[]>; scale: number }) {
  const { width, height } = part;
  // 파츠마다 따로 반올림하면 손목과 소매의 경계가 벌어진다. 중심 좌표를 그대로 한 번에 옮긴다.
  const style = useAnimatedStyle(() => {
    const f = cells.get();
    const at = layer * CELL;
    return {
      opacity: f[at] ? 1 : 0,
      transform: [
        { translateX: f[at + 1] * scale - width / 2 },
        { translateY: f[at + 2] * scale - height / 2 },
        { rotate: `${f[at + 5] ?? 0}deg` },
        { scaleX: ((f[at + 3] || width) * scale) / width },
        { scaleY: ((f[at + 4] || height) * scale) / height },
      ],
    };
  }, [cells, layer, scale, width, height]);
  return (
    <Animated.Image
      source={partImages[id]}
      resizeMode="stretch"
      fadeDuration={0}
      accessibilityIgnoresInvertColors
      onLoad={() => onLoad(id)}
      onError={() => onError(id)}
      style={[styles.part, { width, height, zIndex: layer * 2 }, shown ? null : styles.offstage, style]}
    />
  );
});

const Feature = memo(function Feature({ id, faceCells, shown, onLoad, onError }: ImageProps & { faceCells: SharedValue<number[]> }) {
  const { w, h } = faceParts[id];
  const slot = faceSlotOf(id);
  const code = faceCode.get(id)!;
  const style = useAnimatedStyle(() => {
    const f = faceCells.get();
    const at = slot * FACE_CELL;
    return {
      opacity: f[at] === code ? 1 : 0,
      transform: [{ translateX: f[at + 1] - w / 2 }, { translateY: f[at + 2] - h / 2 }],
    };
  }, [faceCells, slot, code, w, h]);
  return (
    <Animated.Image
      source={emotionImages[id]}
      resizeMode="stretch"
      fadeDuration={0}
      accessibilityIgnoresInvertColors
      onLoad={() => onLoad(id)}
      onError={() => onError(id)}
      style={[styles.part, { width: w, height: h, zIndex: slot }, shown ? null : styles.offstage, style]}
    />
  );
});

/** 표정 부품 한 벌. 얼굴 그림과 함께 한 번만 돌리므로 눈과 입 사이가 벌어지지 않는다 */
function Face({ cells, layer, scale, children }: {
  cells: SharedValue<number[]>; layer: number; scale: number; children: React.ReactNode;
}) {
  const style = useAnimatedStyle(() => {
    const f = cells.get();
    const at = layer * CELL;
    return {
      transform: [
        { translateX: f[at + 1] * scale - grid.width / 2 },
        { translateY: f[at + 2] * scale - grid.height / 2 },
        { rotate: `${f[at + 5]}deg` },
        { scaleX: (f[at + 3] * scale) / grid.width },
        { scaleY: (f[at + 4] * scale) / grid.height },
      ],
    };
  }, [cells, layer, scale]);
  return <Animated.View style={[styles.part, grid, { zIndex: layer * 2 + 1 }, style]}>{children}</Animated.View>;
}

export function WinterStage({
  stage, body, faceLayer, features, dressed, size, grid: side, onLoad, onError, onLoadFace, onErrorFace,
}: StageProps) {
  const scale = size / side;
  return (
    <>
      {body.map(({ slot, id, part, layer, shown }) => (
        <Piece
          key={`${slot}:${id}`}
          id={id}
          part={part}
          layer={layer}
          cells={stage.cells}
          scale={scale}
          shown={shown}
          onLoad={onLoad}
          onError={onError}
        />
      ))}
      <Face cells={stage.cells} layer={faceLayer} scale={scale}>
        {features.map((id) => (
          <Feature key={id} id={id} faceCells={stage.faceCells} shown={dressed} onLoad={onLoadFace} onError={onErrorFace} />
        ))}
      </Face>
    </>
  );
}

const styles = StyleSheet.create({
  part: { position: 'absolute', top: 0, left: 0 },
  offstage: { left: -4096 },
});
