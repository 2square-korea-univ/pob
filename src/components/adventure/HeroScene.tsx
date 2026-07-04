import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { SparkleDecor } from '@/components/common/SparkleDecor';
import { HeroTheme } from '@/types';

interface ThemeDef {
  gradient: [string, string, string];
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  iconColor: string;
  accent: string;
  rain?: boolean;
  stars?: boolean;
}

/**
 * 원본 일러스트를 대신하는 경량 그라디언트 풍경.
 * 저작권 있는 이미지 대신 그라디언트 + 아이콘 실루엣으로 분위기를 만든다.
 */
const THEMES: Record<HeroTheme, ThemeDef> = {
  rain: {
    gradient: ['#8FA0CC', '#5C6BA6', '#39466F'],
    icon: 'castle',
    iconColor: '#2C3860',
    accent: '#C8D4F2',
    rain: true,
  },
  sunset: {
    gradient: ['#F6C68B', '#E58E6F', '#A05E85'],
    icon: 'image-filter-hdr',
    iconColor: '#7C4668',
    accent: '#FFE9C9',
  },
  forest: {
    gradient: ['#A8D8BB', '#67A886', '#3E7259'],
    icon: 'pine-tree',
    iconColor: '#2F5D49',
    accent: '#E3F5EA',
    stars: true,
  },
  night: {
    gradient: ['#6C6FB0', '#474A85', '#2C2F5C'],
    icon: 'castle',
    iconColor: '#1F2247',
    accent: '#C8CBF4',
    stars: true,
  },
  dawn: {
    gradient: ['#D9E6F7', '#EBDFF0', '#F7EAD6'],
    icon: 'weather-partly-cloudy',
    iconColor: '#9C8DC9',
    accent: '#FFFFFF',
  },
};

interface Props {
  theme: HeroTheme;
  height?: number;
  compact?: boolean;
}

export function HeroScene({ theme, height = 190, compact = false }: Props) {
  const def = THEMES[theme];
  const mainSize = compact ? 54 : 96;
  return (
    <View style={[styles.container, { height }]}>
      <LinearGradient colors={def.gradient} style={StyleSheet.absoluteFill} />

      {/* 달/해 */}
      <View
        style={[
          styles.orb,
          {
            backgroundColor: def.accent,
            width: compact ? 22 : 36,
            height: compact ? 22 : 36,
            top: compact ? 10 : 18,
            left: compact ? 12 : 26,
          },
        ]}
      />

      {/* 메인 실루엣 */}
      <MaterialCommunityIcons
        name={def.icon}
        size={mainSize}
        color={def.iconColor}
        style={styles.mainIcon}
      />
      {!compact && theme === 'forest' ? (
        <MaterialCommunityIcons
          name="pine-tree"
          size={56}
          color={def.iconColor}
          style={[styles.mainIcon, { marginRight: 130, opacity: 0.7 }]}
        />
      ) : null}

      {/* 모험가의 실루엣 — 밑변에 서 있는 작은 여행자 */}
      {!compact ? (
        <View style={styles.traveler}>
          <Ionicons name="person" size={22} color="rgba(255,251,238,0.92)" />
          <View style={styles.travelerGround} />
        </View>
      ) : null}

      {/* 비 내리는 줄기 */}
      {def.rain
        ? [14, 60, 120, 190, 250, 300].map((left, i) => (
            <View
              key={left}
              style={[
                styles.rainDrop,
                { left, top: 12 + (i % 3) * 34, height: compact ? 12 : 20 },
              ]}
            />
          ))
        : null}

      {/* 별/스파클 */}
      {def.stars ? (
        <>
          <SparkleDecor style={{ top: 14, right: 30 }} size={10} color={def.accent} />
          <SparkleDecor style={{ top: 44, right: 76 }} size={7} color={def.accent} delay={700} />
        </>
      ) : null}
      <SparkleDecor style={{ bottom: 18, left: 24 }} size={9} color={def.accent} delay={400} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  orb: {
    position: 'absolute',
    borderRadius: 999,
    opacity: 0.9,
  },
  mainIcon: {
    marginBottom: -6,
    opacity: 0.92,
  },
  traveler: {
    position: 'absolute',
    bottom: 10,
    right: 46,
    alignItems: 'center',
  },
  travelerGround: {
    width: 26,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(0,0,0,0.18)',
    marginTop: 1,
  },
  rainDrop: {
    position: 'absolute',
    width: 1.6,
    borderRadius: 1,
    backgroundColor: 'rgba(255,255,255,0.45)',
    transform: [{ rotate: '14deg' }],
  },
});
