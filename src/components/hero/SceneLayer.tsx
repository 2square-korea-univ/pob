import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useId, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, Pattern, Rect } from 'react-native-svg';

import {
  SCENE_ASPECT,
  SCENE_FOOT_LINE,
  sceneLightOf,
  type LootSlot,
  type ScenePlace,
  type SceneTime,
} from '../../../packages/shared/src';
import { useF } from '@/theme/surface';
import type { ThemeLook } from '@/theme/packs';
import { sceneArtSource } from '@/theme/sceneArt';

/**
 * 살아 있는 장면 한 장 (윤슬 무대 뒤). 무대 좌표로 그린다: 발 줄(footY)이 그림 높이 82%에 오고,
 * 위로는 화면 맨 위(reachTop)까지 덮고, 아래로는 무대 끝(bottom)에서 종이색이 된다.
 *
 * 층 (아래부터): 그림 → 주운 전리품 → 때 빛(아침·저녁) → 아래 흐림.
 * 아래 흐림은 그림 맨 아래 색(낮은 테마 바탕 page — 꾸러미가 없으면 scene.json fade, 밤은 fadeNight)으로
 * 부드럽게 간 뒤, 마지막 띠에서 픽셀 점으로 바탕색(page)이 된다 — 어두운 밤 그림이 밝은 종이로 바로 흐려지면 가운데가 회색 띠가 되어서다.
 * 기기 다크 모드의 낮(밤 바탕 위 낮 그림)에는 그림을 눌러 어둡게 하고 곧장 바탕색으로 흐린다.
 */

export interface SceneLayerProps {
  look: ThemeLook;
  place: ScenePlace;
  time: SceneTime;
  /** 무대 폭 (화면 폭) */
  width: number;
  /** 무대 좌표의 발 줄 */
  footY: number;
  /** 무대 위쪽부터 화면 맨 위까지 — 장면이 거기까지 덮는다 */
  reachTop: number;
  /** 무대 아래 끝 — 여기서 종이색이 된다 */
  bottom: number;
  /** 놓을 전리품 칸 (최근 것부터, 자리 수만큼) */
  loot: readonly LootSlot[];
}

/** 아래 흐림: 발 줄 아래 이만큼부터 그림 끝 색으로 흐린다 */
const FADE_FROM_FOOT = 4;
/**
 * 마지막 픽셀 점 띠 높이와 점 크기 (pt) — 점은 장면 격자와 같은 1pt. 무대 맨 아래 이만큼은 그림이 종이색으로 흐려진
 * 자리라, 오늘 탭은 첫 화면이 좁으면 모습 글을 이 안으로 올린다 (today/moodFit.ts)
 */
export const DITHER_BAND = 36;
const DITHER_CELL = 1;
/** 전리품 아이콘 상자 (64칸 그림, 배율 1) */
const PROP_BOX = 64;

/**
 * 때 빛 — 낮 그림 위에 덧입힌다 (위 → 아래). 낮은 그대로, 밤은 밤 그림.
 * 아침은 해 뜨는 금빛이 위에서 옅게 번지고, 저녁은 노을이 위를 붉게, 아래를 보랏빛으로 눌러
 * 세 때가 한눈에 갈리게 한다.
 */
export const TIME_LIGHT: Partial<Record<SceneTime, { colors: [string, string, ...string[]]; locations: [number, number, ...number[]] }>> = {
  morning: {
    colors: ['rgba(255, 190, 92, 0.42)', 'rgba(255, 210, 130, 0.24)', 'rgba(255, 232, 186, 0.1)'],
    locations: [0, 0.45, 1],
  },
  evening: {
    colors: ['rgba(255, 140, 48, 0.5)', 'rgba(222, 78, 84, 0.4)', 'rgba(70, 40, 120, 0.46)'],
    locations: [0, 0.55, 1],
  },
};

/** 기기 다크 모드의 낮: 낮 그림을 이만큼 눌러 밤 바탕과 잇는다 */
export const SCENE_DIM = 'rgba(8, 10, 18, 0.3)';

/** 밤에 윤슬·전리품에 아주 옅게 덧입히는 푸른 빛 (그림 모양 그대로 칠한 겹을 이만큼만 비친다) */
export const NIGHT_SHADE = { color: '#1c2550', opacity: 0.18 } as const;

/** Bayer 4×4 — 점 띠의 칸마다 몇 번째로 종이색이 되는지 */
const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];

export function SceneLayer({ look, place, time, width, footY, reachTop, bottom, loot }: SceneLayerProps) {
  const { fColors, dimScene, surface } = useF();
  const scenes = look.scenes;
  const light = sceneLightOf(time);
  // 풀어 둔 그림을 한 번 잡으면 같은 장면인 동안 그대로 쓴다 (다른 테마를 풀다 밀려나도 다시 읽지 않게)
  const source = useMemo(() => sceneArtSource(look, place, light), [look, place, light]);
  if (!scenes || source === null) return null;

  const info = scenes.info[place];
  const height = Math.max(width / SCENE_ASPECT, (footY + reachTop) / SCENE_FOOT_LINE);
  const artW = height * SCENE_ASPECT;
  const artLeft = (width - artW) / 2;
  const top = footY - SCENE_FOOT_LINE * height;
  const boxH = bottom - top;
  // 낮은 테마 바탕(page)으로 끝낸다 — scene.json fade는 바탕 꾸러미가 없는 테마의 값이다.
  // 밤은 그림 맨 아래 색(fadeNight)을 거쳐 점 띠로 page가 된다
  const end = dimScene || (light === 'day' && surface) ? fColors.paper : light === 'night' ? info.fadeNight : info.fade;
  const fadeFrom = footY + FADE_FROM_FOOT - top;
  const ditherFrom = Math.max(fadeFrom, boxH - DITHER_BAND);
  const tint = TIME_LIGHT[time];

  return (
    <View
      style={[styles.box, { top, height: boxH }]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Image
        source={source}
        style={{ position: 'absolute', left: artLeft, top: 0, width: artW, height }}
        contentFit="fill"
        accessibilityIgnoresInvertColors
      />
      {info.props.slice(0, loot.length).map((spot, i) => {
        const slot = loot[i];
        const size = PROP_BOX * spot.scale;
        const gap = (look.lootFootCells[slot] / 64) * size;
        return (
          <View
            key={`${i}-${slot}`}
            style={{
              position: 'absolute',
              left: artLeft + spot.x * artW - size / 2,
              top: spot.y * height - size + gap,
              width: size,
              height: size,
            }}
          >
            <Image source={look.loot[slot]} style={StyleSheet.absoluteFill} contentFit="contain" />
            {light === 'night' ? (
              <Image
                source={look.loot[slot]}
                style={[StyleSheet.absoluteFill, { opacity: NIGHT_SHADE.opacity }]}
                tintColor={NIGHT_SHADE.color}
                contentFit="contain"
              />
            ) : null}
          </View>
        );
      })}
      {tint ? (
        <LinearGradient
          colors={tint.colors}
          locations={tint.locations}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      {dimScene ? <View style={[StyleSheet.absoluteFill, { backgroundColor: SCENE_DIM }]} /> : null}
      <LinearGradient
        colors={[`${end}00`, `${end}b3`, end]}
        locations={[0, 0.55, 1]}
        style={{ position: 'absolute', left: 0, right: 0, top: fadeFrom, height: ditherFrom - fadeFrom }}
      />
      <View style={{ position: 'absolute', left: 0, right: 0, top: ditherFrom, bottom: 0, backgroundColor: end }} />
      <DitherBand width={width} top={ditherFrom} height={boxH - ditherFrom} color={fColors.paper} />
    </View>
  );
}

/** 위는 투명, 아래로 갈수록 color 점이 늘어 맨 아래에서 꽉 찬다 */
function DitherBand({ width, top, height, color }: { width: number; top: number; height: number; color: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const rows = Math.max(1, Math.round(height / DITHER_CELL));
  const tile = DITHER_CELL * 4;
  const levels = Array.from({ length: 17 }, (_, n) => n);
  return (
    <Svg style={{ position: 'absolute', left: 0, top }} width={width} height={rows * DITHER_CELL}>
      <Defs>
        {levels.slice(1, 16).map((n) => (
          <Pattern key={n} id={`${id}d${n}`} width={tile} height={tile} patternUnits="userSpaceOnUse">
            {BAYER.flatMap((row, y) =>
              row.map((rank, x) =>
                rank < n ? (
                  <Rect key={`${x}-${y}`} x={x * DITHER_CELL} y={y * DITHER_CELL} width={DITHER_CELL} height={DITHER_CELL} fill={color} />
                ) : null,
              ),
            )}
          </Pattern>
        ))}
      </Defs>
      {Array.from({ length: rows }, (_, r) => {
        const n = Math.min(16, Math.round(((r + 1) / rows) * 16));
        if (n === 0) return null;
        return (
          <Rect
            key={r}
            x={0}
            y={r * DITHER_CELL}
            width={width}
            height={DITHER_CELL}
            fill={n >= 16 ? color : `url(#${id}d${n})`}
          />
        );
      })}
    </Svg>
  );
}

const styles = StyleSheet.create({
  box: {
    position: 'absolute',
    left: 0,
    right: 0,
    overflow: 'hidden',
    pointerEvents: 'none',
  },
});
