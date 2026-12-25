import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Image,
  Pressable,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import type { HeroMood, LootSlot, ScenePlace, SceneTime } from '../../../packages/shared/src';
import { HERO_MOOD_COPY, SCENE_ASPECT, SCENE_FOOT_LINE, scenePlaceFor } from '../../../packages/shared/src';
import { useAppWidth } from '@/components/common/AppColumn';
import { Text } from '@/components/common/ScaledText';
import { feelingOfMood, feelingOnTap, type Cue, type Feeling } from '@/components/wardrobe/director';
import { WinterFigure, type Trouble } from '@/components/wardrobe/WinterFigure';
import type { Pose } from '@/components/wardrobe/rig';
import { lookName, pieces, type WinterLook } from '@/components/wardrobe/winter';
import { fFonts, mix, moodTheme, statColors } from '@/theme/f';
import { F_DAY, nightHalo, type FPalette } from '@/theme/palette';
import { useF } from '@/theme/surface';
import type { ThemeLook } from '@/theme/packs';
import { useAppTheme } from '@/theme/ThemeContext';

import {
  FLICK_LEAD_MS,
  FLICK_MS,
  FxSpec,
  SPRAY,
  flickTracks,
  hopTrack,
  moodMotion,
  sprayTrack,
  useTrackStyle,
} from './motion';
import { PixelBubble, PixelSprite } from './PixelParts';
import { NIGHT_SHADE, SceneLayer } from './SceneLayer';
import { drop, floor, haloInner, haloOuter, puff, spark } from './sprites';

export type HeroVariant = 'stage' | 'mini' | 'tile';

/** 장면 무대 (오늘·캐릭터) — 테마에 장면이 있으면 빛 무대 대신 장면이 위쪽을 채운다 */
export interface HeroScene {
  /** 하루의 때 (useSceneTime) */
  time: SceneTime;
  /** 장면에 놓을 최근 주운 전리품 칸 (최근 것부터) */
  loot: readonly LootSlot[];
  /** 무대 위쪽부터 화면 맨 위까지 (pt) — 장면이 거기까지 덮는다 */
  reachTop: number;
  /**
   * 윤슬을 숨기고 장면만 이 장소로 그린다 (기록을 받는 중 — 첫 그림부터 장면이 있게).
   * 숨김이 풀리면 깜박임 없이 그때의 모습으로 나타난다.
   */
  hiddenPlace?: ScenePlace;
}

/** 장면 무대: 발 줄에서 무대 아래 끝(종이색)까지 — 아래 흐림이 이 안에서 끝난다 */
export const SCENE_FADE_ROOM = 84;
/** 윤슬 상자 아래 끝에서 발 줄까지 */
const FOOT_IN_BOX = 8;
/** 장면 무대에서 윤슬 상자 아래 끝 높이 (옷장처럼 발 줄에 놓는 것도 이 높이) */
export const SCENE_WALKER_BOTTOM = SCENE_FADE_ROOM - FOOT_IN_BOX;
/** 넓은 화면에서도 장면 높이는 이 폭 기준으로 잡는다 (넘치는 위쪽은 잘린다) */
const SCENE_MAX_WIDTH = 440;

/**
 * 장면 무대 높이 — 장면이 화면 맨 위에서 시작할 때 발 줄이 장면 높이 82%에 오게.
 * reachTop은 무대 위쪽이 화면 맨 위에서 떨어진 거리(머리말 높이)다.
 */
export function sceneStageHeight(width: number, reachTop: number): number {
  const height = Math.min(width, SCENE_MAX_WIDTH) / SCENE_ASPECT;
  return Math.max(320 + SCENE_WALKER_BOTTOM, Math.round(SCENE_FOOT_LINE * height - reachTop + SCENE_FADE_ROOM));
}

interface Flick {
  from: HeroMood;
  to: HeroMood;
  /** 옛 모습의 옷 (옷장에서 갈아입을 때는 옛 테마, 아니면 지금 테마) */
  fromLook: ThemeLook;
  /** 만든 뒤 몇 ms에 새 모습으로 바뀌는지 */
  at: number;
  id: number;
}

export interface HeroProps {
  mood: HeroMood;
  winter?: WinterLook | null;
  pose?: Pose;
  onRest?: (pose: 'base') => void;
  /** 겨울옷이 늦거나 받지 못해 원래 그림이 대신 서 있는지. 이름과 자세 단추를 보이는 캐릭터에 맞출 때 쓴다 */
  onStandIn?: (standing: boolean) => void;
  /** 옷장처럼 위를 덮는 시트가 열려 있으면 겨울옷 동작을 그 자리에 멈춰 둔다 */
  paused?: boolean;
  /** 겨울옷 캐릭터가 key가 바뀔 때마다 한 번 연기할 감정 (기록을 남김, 레벨업). 누르면 하는 인사가 더 나중이면 그것을 따른다 */
  cue?: Cue | null;
  /**
   * stage: 빛·바닥·말풍선이 있는 큰 윤슬 (오늘·결과·캐릭터·계획)
   * mini: 빛 없이 작게, 누르면 폴짝 (광장 제목 줄)
   * tile: 누르기 없이 몸만 움직이는 네모 타일 (캐릭터의 이유, 일지)
   */
  variant?: HeroVariant;
  /**
   * 상자 크기(pt). stage 기본 320, mini 80, tile 64.
   * 160 이상은 160 단위로 내린다(2배 화면에서 그림 한 점 = 화면 한 점). 160 아래는 640을 나누어떨어지는 80·64·40을 쓴다.
   */
  size?: number;
  /** stage 높이 — 오늘 412, 캐릭터 360, 기록 결과 340, 계획 184 */
  stageHeight?: number;
  /** 움직임 크기 (--u). 기본: stage 320↑ 1, stage 160 0.5, mini 0.3, tile 0.5 */
  u?: number;
  /** 모습 바뀜 연출 (기록 결과): from 모습으로 시작해 at(ms, 기본 1500) 순간 mood로 바뀐다 */
  change?: { from: HeroMood; at?: number };
  /** 바뀌는 순간 한 번 */
  onChanged?: () => void;
  /** mood가 바뀌면 깜박이며 바꾼다 (계획 칸 미리보기). 기본 true. 테마(옷)가 바뀔 때는 늘 깜박인다 */
  flickOnChange?: boolean;
  /** 누르면 인사. stage·mini 기본 true, tile은 항상 false */
  interactive?: boolean;
  onGreet?: (line: string) => void;
  /**
   * 밖에서 말 걸기 (계획 칸, 광장 카드): key가 바뀔 때마다 한 번 폴짝, stage면 text를 말풍선으로.
   * 말풍선은 이 값이 null이 될 때까지 떠 있다. 누르면 하는 인사가 이것보다 먼저 보인다.
   */
  say?: { text: string; key: number } | null;
  /** key가 바뀔 때마다 말풍선 없이 한 번 폴짝 (0은 안 뜀) */
  hopKey?: number;
  /** 움직임 끄기. 기본은 시스템 '동작 줄이기' 설정을 따른다 */
  still?: boolean;
  /** stage에서 빛 무대 대신 테마 장면 (테마에 장면이 없으면 빛 무대) */
  scene?: HeroScene | null;
  /** 빛 무대의 둥근 빛. 뒤에 장면 띠가 깔린 자리(계획)에서는 끈다. 기본 true */
  halo?: boolean;
  style?: StyleProp<ViewStyle>;
}

/** 시안의 --box: 160 이상은 160 단위로 내림 */
export function snapHeroBox(size: number): number {
  return size >= 160 ? Math.floor(size / 160) * 160 : size;
}

interface StageMetrics {
  haloCell: number;
  haloBottom: number;
  walkerBottom: number;
  floorW: number;
  floorH: number;
  fxScale: number;
  u: number;
}

function stageMetrics(box: number): StageMetrics {
  // 320: 오늘·결과·캐릭터 (style.css), 160: 계획 위쪽 (planner.css .plan-hero)
  return box >= 320
    ? { haloCell: 8, haloBottom: 16, walkerBottom: 24, floorW: 168, floorH: 20, fxScale: 1, u: 1 }
    : { haloCell: 4, haloBottom: 0, walkerBottom: 8, floorW: 84, floorH: 10, fxScale: 0.5, u: 0.5 };
}

const SAY_MS = 1800;

/**
 * 윤슬 — 시안 F의 주인공.
 * 모습(6가지)마다 그림과 움직임이 다르고, 누르면 인사하고, 모습이 바뀔 때 깜박이며 바뀐다.
 * 모습은 그림과 제안만 바꾼다 — 경험치·능력치와는 상관이 없다.
 */
export function Hero({
  mood,
  winter,
  pose = 'base',
  onRest,
  onStandIn,
  paused,
  cue,
  variant = 'stage',
  size,
  stageHeight = 412,
  u: uProp,
  change,
  onChanged,
  flickOnChange = true,
  interactive,
  onGreet,
  say: sayProp,
  hopKey = 0,
  still,
  scene,
  halo: haloOn = true,
  style,
}: HeroProps) {
  const { fColors } = useF();
  const { look, text } = useAppTheme();
  const reduced = useReducedMotion();
  const moving = !(still ?? reduced);
  const screenW = useAppWidth();
  const hidden = variant === 'stage' && !!scene?.hiddenPlace;

  const box = variant === 'stage' ? snapHeroBox(size ?? 320) : (size ?? (variant === 'mini' ? 80 : 64));
  const metrics = stageMetrics(box);
  const u = uProp ?? (variant === 'stage' ? metrics.u : variant === 'mini' ? 0.3 : 0.5);
  const canTap = variant !== 'tile' && (interactive ?? true);

  // ── 겨울옷 ──
  // 겨울옷 캐릭터는 뼈마다 움직인다. 그림을 통째로 들썩이거나 옮기는 모습별 움직임은 한 장짜리 그림에만 쓴다
  const [trouble, setTrouble] = useState<Trouble>(null);
  const standing = !!winter && (trouble === 'standIn' || trouble === 'failed');
  const jointed = !!winter && !standing;
  useEffect(() => { onStandIn?.(standing); }, [standing, onStandIn]);
  const [wasJointed, setWasJointed] = useState(jointed);

  // ── 모습 바뀜 ──
  // flick: 옛 모습(from)과 새 모습(to)이 통째로 깜박이다가, 만든 뒤 at(ms)에 새 모습으로 바뀐다.
  // 옷장에서 갈아입으면(테마가 바뀌면) 같은 깜박임으로 옛 옷에서 새 옷으로 바뀐다.
  const [flick, setFlick] = useState<Flick | null>(() =>
    change && moving ? { from: change.from, to: mood, fromLook: look, at: change.at ?? 1500, id: 1 } : null,
  );
  const [shown, setShown] = useState<HeroMood>(flick ? flick.from : mood);
  const [target, setTarget] = useState<HeroMood>(mood);
  /** 지금 그려진 옷 — 깜박임 중에는 바뀌기 전까지 옛 옷 (무대 빛·배경도 이것을 따른다) */
  const [shownLook, setShownLook] = useState<ThemeLook>(look);
  const [targetLook, setTargetLook] = useState<ThemeLook>(look);
  const [fxHidden, setFxHidden] = useState(false);
  const [burst, setBurst] = useState(0);
  const [hop, setHop] = useState(0);
  // 겨울옷 차림에서 누른 횟수가 남아 있으면 벗는 순간 저절로 뛴다
  if (jointed !== wasJointed) {
    setWasJointed(jointed);
    setHop(0);
  }
  const onChangedRef = useRef(onChanged);
  useEffect(() => {
    onChangedRef.current = onChanged;
  }, [onChanged]);

  // 숨김(기록을 받는 중)에서 막 나왔으면 깜박이지 않고 그때 모습으로 나타난다
  const [wasHidden, setWasHidden] = useState(hidden);
  if (hidden !== wasHidden) setWasHidden(hidden);

  // mood prop이나 테마가 바뀌면 (계획 칸 미리보기, 옷장) — 렌더 중에 다음 상태를 정한다
  const lookChanged = look !== targetLook;
  if (mood !== target || lookChanged) {
    setTarget(mood);
    setTargetLook(look);
    // 겨울옷이 서 있던 자리에서 테마를 바꾸면 깜박이지 않는다. 보이지도 않던 옛 테마의 원래 그림이 튀어나온다
    if (moving && variant !== 'tile' && !hidden && !wasHidden && (lookChanged ? !jointed && !wasJointed : flickOnChange)) {
      setFlick({ from: shown, to: mood, fromLook: shownLook, at: FLICK_LEAD_MS, id: (flick?.id ?? 0) + 1 });
    } else {
      setFlick(null);
      setShown(mood);
      setShownLook(look);
    }
  }

  // 깜박임 시각표: 효과 숨김 → 바뀜(+반짝이, onChanged) → 폴짝 → 끝
  useEffect(() => {
    if (!flick) return;
    const ts: ReturnType<typeof setTimeout>[] = [];
    const later = (ms: number, fn: () => void) => ts.push(setTimeout(fn, ms));
    const flickAt = Math.max(0, flick.at - FLICK_LEAD_MS);
    later(flickAt, () => setFxHidden(true));
    later(flick.at, () => {
      setShown(flick.to);
      setShownLook(look);
      setFxHidden(false);
      if (variant === 'stage') setBurst((n) => n + 1);
      onChangedRef.current?.();
    });
    later(flick.at + 260, () => setHop((n) => n + 1));
    later(Math.max(flickAt + FLICK_MS, flick.at + 300), () => setFlick((f) => (f?.id === flick.id ? null : f)));
    return () => ts.forEach(clearTimeout);
    // look은 깜박임을 만들 때 targetLook으로 함께 정해진다 — look만 바뀌면 새 깜박임이 생긴다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flick, variant]);

  // 동작 줄이기: 연출 없이 바로 새 모습, 바뀜 알림만 한 번
  useEffect(() => {
    if (change && !moving) onChangedRef.current?.();
    // 처음 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── 밖에서 말 걸기·폴짝: key가 바뀌면 렌더 중에 한 번 뛴다 ──
  const [seenSayKey, setSeenSayKey] = useState(sayProp?.key);
  const [seenHopKey, setSeenHopKey] = useState(hopKey);
  if (sayProp && sayProp.key !== seenSayKey) {
    setSeenSayKey(sayProp.key);
    setHop((n) => n + 1);
  }
  if (hopKey !== seenHopKey) {
    setSeenHopKey(hopKey);
    if (hopKey > 0) setHop((n) => n + 1);
  }

  // ── 누르면 인사 ──
  const [say, setSay] = useState<string | null>(null);
  const [sayKey, setSayKey] = useState(0);
  const sayTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (sayTimer.current) clearTimeout(sayTimer.current);
  }, []);

  // 겨울옷 캐릭터의 감정 신호: 밖에서 온 것과 누른 것 가운데 나중 것 하나
  const [acting, setActing] = useState<Cue | null>(null);
  const [seenCueKey, setSeenCueKey] = useState(cue?.key);
  const act = (feeling: Feeling) => setActing((prev) => ({ feeling, key: (prev?.key ?? 0) + 1 }));
  if (cue && cue.key !== seenCueKey) {
    setSeenCueKey(cue.key);
    act(cue.feeling);
  }

  const greet = () => {
    const line = (jointed && shown === 'rest' ? text.restAwake : text.mood[shown]).hi;
    setHop((n) => n + 1);
    if (jointed) act(feelingOnTap(pieces(winter.skin).face));
    if (variant === 'stage') {
      setSay(line);
      setSayKey((n) => n + 1);
      if (sayTimer.current) clearTimeout(sayTimer.current);
      sayTimer.current = setTimeout(() => setSay(null), SAY_MS);
    }
    AccessibilityInfo.announceForAccessibility(line);
    onGreet?.(line);
  };

  // ── 움직임 ──
  const motion = useMemo(() => moodMotion(shown, u), [shown, u]);
  const hopT = useMemo(() => hopTrack(u), [u]);
  const flickT = useMemo(() => (flick ? flickTracks(Math.max(0, flick.at - FLICK_LEAD_MS)) : null), [flick]);

  const bodyStyle = useTrackStyle(jointed ? null : (motion.body ?? null), moving);
  const floorStyle = useTrackStyle(jointed ? null : (motion.floor ?? null), moving);
  const walkerStyle = useTrackStyle(jointed || variant === 'tile' ? null : (motion.walker ?? null), moving);
  const turnStyle = useTrackStyle(jointed ? null : (motion.turn ?? null), moving);
  const hopStyle = useTrackStyle(hop > 0 && !jointed ? hopT : null, moving, hop);
  const fromStyle = useTrackStyle(flickT?.from ?? null, moving, flick?.id);
  const toStyle = useTrackStyle(flickT?.to ?? null, moving, flick?.id);

  const copy = HERO_MOOD_COPY[shown];
  const theme = moodTheme[shown];
  // 장면 (무대에서, 지금 그려진 옷의 테마에 장면이 있을 때). 장소는 지금 그려진 모습이 고른다 —
  // 모습·옷이 바뀌는 순간(깜박임의 바뀜 순간)에 장면도 같이 바뀐다
  const sceneOn = variant === 'stage' && !!scene && !!shownLook.scenes;
  const shade = sceneOn && scene?.time === 'night';
  // 윤슬 그림·말·무대 빛·배경은 지금 테마 (기록 결과 화면에서도 — 윤슬은 "지금의 나")
  const dayHalo = shownLook.halo?.[shown] ?? theme;
  // 밤 바탕에서는 빛을 바탕에 풀어 옅은 달빛처럼 (낮 빛 그대로면 어두운 바탕에 밝은 원이 뜬다)
  const halo = fColors.mode === 'night' ? nightHalo(dayHalo, fColors.paper) : dayHalo;

  const original = flick ? (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, fromStyle]}>
        <HeroArt mood={flick.from} box={box} look={flick.fromLook} shade={shade} />
      </Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, toStyle]}>
        <HeroArt mood={flick.to} box={box} look={look} shade={shade} />
      </Animated.View>
    </>
  ) : (
    <HeroArt mood={shown} box={box} look={shownLook} shade={shade} />
  );

  const art = winter ? (
    <WinterFigure
      look={winter}
      pose={pose}
      onRest={onRest}
      size={box}
      reduced={!moving}
      paused={paused}
      cue={acting}
      habit={feelingOfMood(shown)}
      fallback={original}
      onTrouble={setTrouble}
    />
  ) : original;

  const body = (
    <Animated.View style={[StyleSheet.absoluteFill, turnStyle]}>
      <Animated.View style={[StyleSheet.absoluteFill, bodyStyle]}>{art}</Animated.View>
    </Animated.View>
  );

  // ── 타일: 몸만 ──
  if (variant === 'tile') {
    return (
      <View
        style={[{ width: box, height: box, backgroundColor: heroTileColor(shown, fColors), overflow: 'hidden' }, style]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {body}
      </View>
    );
  }

  const fxScale = variant === 'mini' ? 0.5 : metrics.fxScale;
  const floorW = variant === 'mini' ? box * 0.52 : metrics.floorW;
  const floorH = variant === 'mini' ? box * 0.08 : metrics.floorH;

  const walker = (
    <Animated.View style={[{ width: box, height: box }, walkerStyle]}>
      <Animated.View
        style={[
          styles.floor,
          {
            width: floorW,
            height: floorH,
            bottom: variant === 'mini' ? 2 : 4,
            left: box / 2 - floorW / 2 + (jointed ? 0 : (shownLook.heroFootX[shown] / 100) * box),
          },
          floorStyle,
        ]}
      >
        <PixelSprite sprite={floor} color={fColors.floor} cellW={floorW / floor.cols} cellH={floorH / floor.rows} />
      </Animated.View>
      <Pressable
        onPress={canTap ? greet : undefined}
        disabled={!canTap}
        accessibilityRole={canTap ? 'button' : 'image'}
        accessibilityLabel={jointed ? lookName(winter) : text.mood[shown].alt}
        accessibilityHint={canTap ? '누르면 인사해요' : undefined}
        style={StyleSheet.absoluteFill}
      >
        <Animated.View style={[StyleSheet.absoluteFill, hopStyle]}>
          {body}
          {fxHidden || !moving ? null : (
            <View style={[StyleSheet.absoluteFill, styles.passThrough]}>
              {/* 잠꼬대 z, 땀방울, 한숨은 원래 그림의 머리 자리에 맞춘 것이다. 겨울옷 캐릭터는 표정과 몸짓으로 보여 준다 */}
              {motion.fx.filter((fx) => !jointed || fx.kind === 'spark').map((fx, i) => (
                <Fx key={`${shown}-${i}`} spec={fx} box={box} scale={fxScale} />
              ))}
            </View>
          )}
        </Animated.View>
      </Pressable>
      {variant === 'stage' && (say ?? sayProp) ? (
        <View style={styles.sayRow}>
          {say ? (
            <SayBubble key={`hi-${sayKey}`} text={say} />
          ) : sayProp ? (
            <SayBubble key={`say-${sayProp.key}`} text={sayProp.text} />
          ) : null}
        </View>
      ) : null}
    </Animated.View>
  );

  if (variant === 'mini') {
    return (
      <View style={[{ width: box, height: box }, style]} accessibilityLabel={`윤슬, ${copy.name}`}>
        {walker}
      </View>
    );
  }

  // ── 무대 ──
  if (sceneOn && scene) {
    const footY = stageHeight - SCENE_FADE_ROOM;
    return (
      <View style={[styles.stage, styles.sceneStage, { height: stageHeight }, style]}>
        <SceneLayer
          look={shownLook}
          place={scene.hiddenPlace ?? scenePlaceFor(shown)}
          time={scene.time}
          width={screenW}
          footY={footY}
          reachTop={scene.reachTop}
          bottom={stageHeight}
          loot={scene.loot}
        />
        {burst > 0 && moving ? (
          <View style={[styles.spray, styles.passThrough, { top: stageHeight * 0.56 }]}>
            {SPRAY.map((s, i) => (
              <SprayBit key={`${burst}-${i}`} x={s.x * u} y={s.y * u} color={s.color} />
            ))}
          </View>
        ) : null}
        {hidden ? null : <View style={[styles.center, { bottom: SCENE_WALKER_BOTTOM }]}>{walker}</View>}
      </View>
    );
  }

  // 테마에 무대 배경 그림이 있으면 빛 대신 그것을 윤슬 상자 크기로, 빛과 같은 가운데에 둔다 (배경 안쪽이 불투명해서 빛을 덮는다)
  const haloSize = haloOuter.cols * metrics.haloCell;
  return (
    <View style={[styles.stage, { height: stageHeight }, style]}>
      {haloOn ? (
        <View style={[styles.center, styles.passThrough, { bottom: metrics.haloBottom }]}>
          {shownLook.backdrop ? (
            // 밤 바탕에서는 밝은 무대 그림을 바탕에 풀어 옅게
            <View style={[styles.backdropBox, { width: haloSize, height: haloSize }]}>
              <Image
                source={shownLook.backdrop}
                style={{ width: box, height: box, opacity: fColors.mode === 'night' ? NIGHT_BACKDROP_OPACITY : 1 }}
                fadeDuration={0}
                accessibilityIgnoresInvertColors
              />
            </View>
          ) : (
            <View style={{ width: haloSize, height: haloSize }}>
              <PixelSprite sprite={haloOuter} color={halo.haloB} cellW={metrics.haloCell} style={StyleSheet.absoluteFill} />
              <PixelSprite sprite={haloInner} color={halo.haloA} cellW={metrics.haloCell} style={StyleSheet.absoluteFill} />
            </View>
          )}
        </View>
      ) : null}
      {burst > 0 && moving ? (
        <View style={[styles.spray, styles.passThrough, { top: stageHeight * 0.56 }]}>
          {SPRAY.map((s, i) => (
            <SprayBit key={`${burst}-${i}`} x={s.x * u} y={s.y * u} color={s.color} />
          ))}
        </View>
      ) : null}
      <View style={[styles.center, { bottom: metrics.walkerBottom }]}>{walker}</View>
    </View>
  );
}

/**
 * 640×640 투명 PNG. @2x는 원본(320pt 상자에서 1:1), @3x는 최근접 확대본(960).
 * shade(밤 장면): 같은 그림을 푸른색 한 빛으로 칠한 겹을 옅게 얹는다 — 윤슬이 밤빛 안에 선 것처럼.
 */
function HeroArt({ mood, box, look, shade }: { mood: HeroMood; box: number; look: ThemeLook; shade?: boolean }) {
  return (
    <View style={{ width: box, height: box }}>
      <Image
        source={look.hero[mood]}
        style={{ width: box, height: box }}
        resizeMode="contain"
        fadeDuration={0}
        accessibilityIgnoresInvertColors
      />
      {shade ? (
        <Image
          source={look.hero[mood]}
          style={[StyleSheet.absoluteFill, { opacity: NIGHT_SHADE.opacity }]}
          tintColor={NIGHT_SHADE.color}
          resizeMode="contain"
          fadeDuration={0}
        />
      ) : null}
    </View>
  );
}

function Fx({ spec, box, scale }: { spec: FxSpec; box: number; scale: number }) {
  const { fColors } = useF();
  const anim = useTrackStyle(spec.track, true);
  const pos: ViewStyle = {
    position: 'absolute',
    top: (spec.top / 100) * box,
    ...(spec.left !== undefined ? { left: (spec.left / 100) * box } : { right: ((spec.right ?? 0) / 100) * box }),
  };
  const cell = Math.max(1, spec.size * scale);
  let content: React.ReactNode;
  switch (spec.kind) {
    case 'zed':
      content = <Text style={[styles.zed, { fontSize: spec.size * scale, lineHeight: spec.size * scale }]}>z</Text>;
      break;
    case 'drop':
      content = <PixelSprite sprite={drop} color={fColors.sweat} cellW={cell} />;
      break;
    case 'puff':
      content = <PixelSprite sprite={puff} color={fColors.cloud} cellW={cell} style={styles.puff} />;
      break;
    case 'spark':
      content = <PixelSprite sprite={spark} color={fColors.spark} cellW={cell} />;
      break;
  }
  return <Animated.View style={[pos, anim]}>{content}</Animated.View>;
}

function SayBubble({ text }: { text: string }) {
  return <PixelBubble popKey={0}>{text}</PixelBubble>;
}

/** 밤 바탕 위 무대 그림(backdrop) 비침 */
const NIGHT_BACKDROP_OPACITY = 0.35;

/** 모습이 바뀔 때 튀는 반짝 — 그림 색이라 바탕과 상관없다 */
const SPRAY_COLOR = { spark: F_DAY.spark, recovery: statColors.recovery, accent: F_DAY.accent } as const;

/** 타일 바탕: 막대 바탕색, 개운한 회복만 회복색을 카드에 풀어 (시안 .hero--tile) */
function heroTileColor(mood: HeroMood, c: FPalette): string {
  return mood === 'recover' ? mix(c.stats.recovery, 16, c.card) : c.track;
}

function SprayBit({ x, y, color }: { x: number; y: number; color: keyof typeof SPRAY_COLOR }) {
  const track = useMemo(() => sprayTrack(x, y), [x, y]);
  const anim = useTrackStyle(track, true);
  return (
    <Animated.View style={[styles.sprayBit, anim]}>
      <PixelSprite sprite={spark} color={SPRAY_COLOR[color]} cellW={2} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  stage: {
    alignSelf: 'stretch',
    overflow: 'hidden',
  },
  // 장면은 무대 위로 화면 맨 위까지 올라간다 (머리말은 무대보다 위 층에 둔다)
  sceneStage: {
    overflow: 'visible',
  },
  center: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  floor: {
    position: 'absolute',
  },
  backdropBox: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  passThrough: {
    pointerEvents: 'none',
  },
  sayRow: {
    pointerEvents: 'none',
    position: 'absolute',
    top: 2,
    left: -80,
    right: -80,
    alignItems: 'center',
    zIndex: 10,
  },
  zed: {
    fontFamily: fFonts.pixel,
    color: statColors.intellect,
  },
  puff: {
    opacity: 0.95,
  },
  spray: {
    position: 'absolute',
    left: '50%',
    width: 0,
    height: 0,
  },
  sprayBit: {
    position: 'absolute',
    left: -7,
    top: -7,
  },
});
