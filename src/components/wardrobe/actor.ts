import { emotionAt, switchEmotion, type EmotionFrame, type EmotionRun, type FaceId, type FacePart } from '../emotion/emotion';
import type { Feeling } from './director';
import { leanInto, weightShifts } from './gesture';
import { createPlayer, poseAt, type Pieces, type Player } from './player';
import { stillIndex, type Pose, type Rig } from './rig';

/**
 * 몸(player)과 표정(emotion)을 시계 하나로 연기시킨다. 화면이 멈추면 둘이 같이 멈추고, 다시 켜면 같이 이어진다.
 *
 * 팔을 올리거나 흔드는 큰 동작은 리그 클립이 하고, 감정은 그것을 언제 부를지만 정한다.
 * 고개·가슴·어깨처럼 클립에 없는 몸짓만 그 위에 한 번 얹는다.
 */

/** 표정은 감정 모듈이 그린다. 클립이 얼굴을 통째로 바꾸는 프레임에서도 쉬는 얼굴 그림을 쓴다 */
export const SPARE_FACE = /(Laugh|Weary)$/;
export const FACE = 'faceSmile';

export interface Shot {
  pieces: Pieces;
  /** 얼굴 PNG 좌표의 표정 부품, 뒤에서 앞으로 */
  face: FacePart[];
}

export interface Actor {
  /** 이 자세로. once면 잠시 머물다 스스로 돌아온다 */
  aim: (pose: Pose, once?: boolean) => void;
  /** 한 번 연기한다. 연기 중에 다시 부르면 지금 자세와 표정에서 이어 간다 */
  feel: (feeling: Feeling) => void;
  /** 다른 신호가 없는 동안 되풀이하는 감정 */
  dwell: (feeling: Feeling | null) => void;
  /** ms만큼 흘려보낸 한 장. 얼굴은 언제든 바꿔 입을 수 있다 */
  advance: (ms: number, face: FaceId) => Shot;
  /** 기본 자세로 돌아와 쉬고 있는지 */
  resting: () => boolean;
  /** 숨만 쉬고 있어 천천히 그려도 되는지 */
  calm: () => boolean;
}

/** 자세 단추로 부른 자세에 어울리는 표정. 하트는 웃고, 털썩 앉으면 지친다 */
const FEELING_OF: Record<Pose, Feeling | null> = { base: null, heart: 'joy', sit: 'tired' };

function onOneFace(pieces: Pieces): Pieces {
  return new Map(Array.from(pieces.values(), (p) => {
    const slot = p.slot.replace(SPARE_FACE, 'Smile');
    return [slot, slot === p.slot ? p : { ...p, slot }];
  }));
}

export function createActor(rig: Rig, seed = 1): Actor {
  const player: Player = createPlayer(rig, seed);
  const shifts = weightShifts(rig);
  let now = 0;
  let run: EmotionRun = switchEmotion(null, null, now, seed);
  let frame: EmotionFrame = emotionAt({ ...run, face: 0, reduced: false, elapsedMs: 0 });
  let pose: Pose = 'base';
  let once = false;
  let habit: Feeling | null = null;
  let cued = false;
  let raised = false;
  let asked: Pose = 'base';
  let brief = false;

  const play = (feeling: Feeling | null, loop: boolean) => {
    run = switchEmotion(run, feeling, now, seed, loop);
  };
  /** 신호가 끝난 뒤의 표정: 붙들고 있는 자세의 표정, 없으면 평소 감정 */
  const settle = () => {
    cued = false;
    const feeling = FEELING_OF[pose] ?? habit;
    play(feeling, feeling !== null);
  };

  return {
    aim(next, back = false) {
      once = back;
      if (next === pose) return;
      pose = next;
      settle();
    },
    feel(feeling) {
      cued = true;
      play(feeling, false);
    },
    dwell(feeling) {
      if (feeling === habit) return;
      habit = feeling;
      if (!cued) settle();
    },
    advance(ms, face) {
      now += ms;
      const before = frame.gesture;
      frame = emotionAt({ ...run, face, reduced: false, elapsedMs: now - run.startedAt });
      if (cued && frame.done) settle();
      const { gesture } = frame;
      if (gesture.arms !== before.arms) raised = gesture.arms > before.arms;
      if (before.wave === 0 && gesture.wave > 0) player.play('wave');
      // 바뀔 때만 부른다. 잠시 머무는 자세는 player가 스스로 접는다
      const goal = pose === 'base' && raised ? 'heart' : pose;
      const back = pose !== 'base' && once;
      // 기뻐서 이미 팔을 올린 채로 하트를 부르면 자세는 그대로고 "잠시 머물기"만 새로 생긴다
      if (goal !== asked || (back && !brief)) player.aim(goal, back);
      asked = goal;
      brief = back;
      return { pieces: leanInto(onOneFace(player.advance(ms)), gesture, shifts), face: frame.parts };
    },
    resting: () => player.resting(),
    calm: () => player.calm() && frame.phase === 'rest',
  };
}

/** 동작 줄이기: 그 자세와 감정을 대표하는 한 장. 신호 → 자세의 표정 → 평소 감정 차례로 고른다 */
export function stillShot(rig: Rig, face: FaceId, pose: Pose, cue: Feeling | null, habit: Feeling | null): Shot {
  const emotion = cue ?? FEELING_OF[pose] ?? habit;
  const { gesture, parts } = emotionAt({ face, emotion, elapsedMs: 0, reduced: true, seed: 1 });
  const clip = pose !== 'base' ? pose : gesture.arms > 0 ? 'heart' : gesture.wave > 0 && rig.clips.wave ? 'wave' : 'base';
  const { durationMs, frames } = rig.clips[clip]!;
  const pieces = poseAt(rig, clip, (stillIndex(rig, clip) * durationMs) / frames.length);
  return { pieces: leanInto(onOneFace(pieces), gesture, weightShifts(rig)), face: parts };
}
