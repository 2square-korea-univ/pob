import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { HeroScene } from '@/components/adventure/HeroScene';
import { colors } from '@/theme/colors';
import { radius, shadows } from '@/theme/spacing';
import { HeroTheme } from '@/types';

interface Props {
  theme: HeroTheme;
  title: string;
  ribbon?: string;
}

/** 결과 화면 상단의 히어로 일러스트 카드 (리본 + 제목 오버레이) */
export function AdventureHeroCard({ theme, title, ribbon = '오늘의 이야기' }: Props) {
  return (
    <View style={styles.card}>
      <HeroScene theme={theme} height={210} />
      <View style={styles.ribbon}>
        <Text style={styles.ribbonText}>{ribbon}</Text>
      </View>
      <View style={styles.titleOverlay}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.titleDeco}>─ ✦ ─</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radius.xl,
    overflow: 'hidden',
    borderWidth: 3,
    borderColor: colors.card,
    ...shadows.card,
  },
  ribbon: {
    position: 'absolute',
    top: 14,
    left: 14,
    backgroundColor: colors.primary,
    borderRadius: radius.pill,
    paddingHorizontal: 14,
    paddingVertical: 6,
    ...shadows.soft,
  },
  ribbonText: {
    color: '#FFF9EC',
    fontSize: 12.5,
    fontWeight: '800',
  },
  titleOverlay: {
    position: 'absolute',
    left: 18,
    right: 18,
    bottom: 16,
  },
  title: {
    color: '#FFFDF4',
    fontSize: 23,
    fontWeight: '900',
    lineHeight: 32,
    textShadowColor: 'rgba(20,25,60,0.55)',
    textShadowOffset: { width: 0, height: 2 },
    textShadowRadius: 6,
  },
  titleDeco: {
    color: 'rgba(255,250,230,0.85)',
    fontSize: 11,
    marginTop: 6,
  },
});
