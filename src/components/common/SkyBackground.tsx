import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { SparkleDecor } from '@/components/common/SparkleDecor';
import { colors } from '@/theme/colors';

/**
 * 화면 상단의 부드러운 하늘 배경.
 * 스카이블루 → 크림으로 잦아들며, 구름과 스파클이 잔잔하게 떠 있다.
 */
export function SkyBackground({ height = 260 }: { height?: number }) {
  return (
    <View pointerEvents="none" style={[styles.container, { height }]}>
      <LinearGradient
        colors={[colors.skyTop, colors.skyMid, colors.background]}
        style={StyleSheet.absoluteFill}
      />
      {/* 구름 — 겹친 원으로 만든 몽글몽글한 실루엣 */}
      <View style={[styles.cloud, { top: 40, left: -30, opacity: 0.85 }]}>
        <View style={[styles.puff, { width: 70, height: 70 }]} />
        <View style={[styles.puff, { width: 90, height: 90, marginLeft: -30, marginTop: -12 }]} />
        <View style={[styles.puff, { width: 60, height: 60, marginLeft: -26, marginTop: 8 }]} />
      </View>
      <View style={[styles.cloud, { top: 90, right: -40, opacity: 0.7 }]}>
        <View style={[styles.puff, { width: 60, height: 60 }]} />
        <View style={[styles.puff, { width: 84, height: 84, marginLeft: -24, marginTop: -8 }]} />
        <View style={[styles.puff, { width: 52, height: 52, marginLeft: -22, marginTop: 10 }]} />
      </View>
      <SparkleDecor style={{ top: 60, left: 60 }} size={12} />
      <SparkleDecor style={{ top: 110, right: 90 }} size={9} delay={600} />
      <SparkleDecor style={{ top: 30, right: 40 }} size={11} delay={1200} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
  },
  cloud: {
    position: 'absolute',
    flexDirection: 'row',
    alignItems: 'center',
  },
  puff: {
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
  },
});
