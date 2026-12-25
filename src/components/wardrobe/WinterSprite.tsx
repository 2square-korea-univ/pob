import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { emotionData, emotionPartIds, type FaceId } from '../emotion/emotion';
import { emotionImages } from '../emotion/images';
import { createActor, FACE, SPARE_FACE, stillShot } from './actor';
import type { Cue, Feeling } from './director';
import { partImages } from './partImages';
import { layerOrder } from './player';
import { resolveCostume, type Costume, type Pose, type Rig } from './rig';
import { pieces as piecesOf, type WinterLook } from './winter';
import { schedule, useStage, WinterStage } from './WinterStage';

const rig: Rig = require('../../../assets/wardrobe/yoonseul/manifest.json');
const order = layerOrder(rig);

/** 숨만 쉬는 동안은 초당 서른 장이면 충분하다. 자세나 표정이 바뀌는 동안만 화면 주사율대로 그린다 */
const CALM_FRAME_MS = 30;
/** 화면이 밀렸을 때 한 장에 흐르는 가장 긴 시간. 화면을 떠났다 돌아오면 0부터 다시 잰다 */
const MAX_FRAME_MS = 250;

/** coming: 첫 옷을 받고 있다. changing: 입던 옷 그대로 새 옷을 받고 있다. failed: 받지 못해 fallback이다 */
export type Dressing = 'coming' | 'changing' | 'on' | 'failed';

export interface WinterSpriteProps {
  look: WinterLook;
  pose: Pose;
  size: number;
  reduced: boolean;
  /** 다른 화면이 덮고 있거나 앱이 뒤에 있어 멈춰 둔다. 풀리면 그 자리에서 이어진다 */
  paused?: boolean;
  /** 있으면 자세를 잠시 보여 주고 기본으로 돌아온 뒤 부른다. 없으면 자세를 유지한다 */
  onRest?: (pose: 'base') => void;
  /** key가 바뀔 때마다 한 번 연기한다. 처음 나타날 때 이미 있던 신호는 지난 일이다 */
  cue?: Cue | null;
  /** 다른 신호가 없는 동안 되풀이하는 감정 */
  habit?: Feeling | null;
  fallback: React.ReactNode;
  /** 첫 옷이 늦어 그동안 fallback을 대신 세운다 */
  standIn: boolean;
  onDressing: (dressing: Dressing) => void;
}

/** 한 벌: 몸의 층과 얼굴 */
interface Outfit {
  layers: Costume;
  face: FaceId;
}

function outfitOf(look: WinterLook): Outfit | null {
  const costume = order && resolveCostume(rig, look);
  if (!costume) return null;
  return { layers: new Map([...costume].filter(([slot]) => !SPARE_FACE.test(slot))), face: piecesOf(look.skin).face };
}

type Playback = Pick<WinterSpriteProps, 'pose' | 'reduced' | 'onRest' | 'cue' | 'habit'> & { face: FaceId; on: boolean };

function usePlayback({ pose, reduced, onRest, cue = null, habit = null, face, on }: Playback) {
  const [first] = useState(() => (order ? stillShot(rig, face, 'base', null, null) : null));
  const stage = useStage(first, order);
  const [actor] = useState(() => (order ? createActor(rig, Date.now()) : null));
  const once = !!onRest;
  const rest = useRef(onRest);
  const played = useRef(cue?.key);
  useEffect(() => { rest.current = onRest; }, [onRest]);

  // 얼굴이 바뀌면 화면에 칠하기 전에 새 얼굴로 한 장 그린다. 다음 장을 기다리면 눈과 입이 없는 얼굴이 보인다.
  // 아래 tick도 이 값을 읽는다. 이미 잡아 둔 장이 옛 얼굴로 덮지 않게
  const drawnFace = useRef(face);
  useLayoutEffect(() => {
    if (!actor || drawnFace.current === face) return;
    drawnFace.current = face;
    stage.show(reduced ? stillShot(rig, face, pose, null, habit) : actor.advance(0, face));
  }, [actor, stage, face, reduced, pose, habit]);

  useEffect(() => { actor?.aim(pose, once); }, [actor, pose, once]);
  useEffect(() => { actor?.dwell(habit); }, [actor, habit]);

  useEffect(() => {
    if (!actor || !on) return;
    const fresh = cue && cue.key !== played.current ? cue : null;

    if (reduced) {
      const timers: ReturnType<typeof setTimeout>[] = [];
      stage.show(stillShot(rig, face, pose, fresh?.feeling ?? null, habit));
      if (fresh) {
        timers.push(setTimeout(() => {
          played.current = fresh.key;
          stage.show(stillShot(rig, face, pose, null, habit));
        }, emotionData.acts[fresh.feeling].ms));
      }
      if (pose !== 'base' && once) timers.push(setTimeout(() => rest.current?.('base'), rig.clips[pose].durationMs));
      return () => timers.forEach(clearTimeout);
    }

    if (fresh) {
      played.current = fresh.key;
      actor.feel(fresh.feeling);
    }
    let drawn: number | null = null;
    let told = false;
    let stop = () => {};
    const tick = (now: number) => {
      const passed = drawn === null ? 0 : now - drawn;
      if (drawn !== null && actor.calm() && passed < CALM_FRAME_MS) {
        stop = schedule(tick, 0);
        return;
      }
      drawn = now;
      stage.show(actor.advance(Math.min(MAX_FRAME_MS, passed), drawnFace.current));
      if (!told && once && pose !== 'base' && actor.resting()) {
        told = true;
        rest.current?.('base');
      }
      stop = schedule(tick, actor.calm() ? CALM_FRAME_MS : 0);
    };
    stop = schedule(tick, 0);
    return () => stop();
  }, [actor, stage, pose, reduced, once, cue, habit, face, on]);

  return stage;
}

/** 몸과 표정 그림의 이름이 겹치지 않게 */
const faceKey = (id: string) => `face/${id}`;

/** 화면에서는 `WinterFigure`로 쓴다. 여기서 바로 가져다 쓰면 1MB 자료가 모두의 첫 화면에 실린다 */
export function WinterSprite({
  look, pose, size, reduced, paused = false, onRest, cue, habit, fallback, standIn, onDressing,
}: WinterSpriteProps) {
  const outfit = useMemo(() => outfitOf(look), [look]);
  const [loaded, setLoaded] = useState<ReadonlySet<string>>(() => new Set());
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set());
  // 새 옷은 모든 조각이 풀린 다음 한 번에 갈아입는다. 그 전까지는 입고 있던 옷 그대로다
  const [worn, setWorn] = useState<Outfit | null>(null);
  const layers = outfit ? Array.from(outfit.layers.values()) : [];
  const features = outfit ? emotionPartIds(outfit.face) : [];
  const available = !!outfit
    && layers.every(({ id }) => partImages[id] && !failed.has(id))
    && features.every((id) => emotionImages[id] && !failed.has(faceKey(id)));
  const complete = available && layers.every(({ id }) => loaded.has(id)) && features.every((id) => loaded.has(faceKey(id)));
  if (complete && worn !== outfit) setWorn(outfit);

  const [seen, setSeen] = useState(true);
  const stage = usePlayback({
    pose, reduced, onRest, cue, habit, face: worn?.face ?? outfit?.face ?? 0, on: available && !!worn && seen && !paused,
  });
  const dressing: Dressing = !available ? 'failed' : worn === outfit ? 'on' : worn ? 'changing' : 'coming';
  useEffect(() => { onDressing(dressing); }, [dressing, onDressing]);

  const [mark] = useState(() => {
    const add = (id: string) => (prev: ReadonlySet<string>) => (prev.has(id) ? prev : new Set(prev).add(id));
    const load = (id: string) => setLoaded(add(id));
    const error = (id: string) => setFailed(add(id));
    return { load, error, loadFace: (id: string) => load(faceKey(id)), errorFace: (id: string) => error(faceKey(id)) };
  });

  if (!available) return <>{fallback}</>;
  const body = [
    ...Array.from(worn?.layers.values() ?? [], (layer) => ({ ...layer, shown: true })),
    ...(worn === outfit ? [] : layers.map((layer) => ({ ...layer, shown: false })).filter(({ slot, id }) => worn?.layers.get(slot)?.id !== id)),
  ];
  const faces = worn && worn.face !== outfit.face ? [worn.face, outfit.face] : [outfit.face];
  return (
    <View
      testID="winter-sprite"
      pointerEvents="none"
      style={[styles.canvas, { width: size, height: size }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <WinterStage
        stage={stage}
        body={body.map((piece) => ({ ...piece, layer: order!.get(piece.slot)! }))}
        faceLayer={order!.get(FACE)!}
        features={faces.flatMap((face) => emotionPartIds(face))}
        dressed={!!worn}
        size={size}
        grid={rig.canvas.width}
        onLoad={mark.load}
        onError={mark.error}
        onLoadFace={mark.loadFace}
        onErrorFace={mark.errorFace}
        onSeen={setSeen}
      />
      {standIn && !worn ? <View style={StyleSheet.absoluteFill}>{fallback}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  canvas: { overflow: Platform.OS === 'web' ? 'hidden' : 'visible' },
});
