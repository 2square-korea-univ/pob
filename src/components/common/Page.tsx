import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import { Image, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useF, useFStyles, type FLook } from '@/theme/surface';

/** 바탕이 page에서 pageDeep으로 짙어지기 시작하는 높이 (화면 비율) — 장면 아래 흐림이 끝나는 자리보다 아래 */
const DEEP_FROM = 0.58;

/**
 * 화면 바탕 (테마 바탕): page 색, 아래로 갈수록 pageDeep, 그 위에 아주 옅은 무늬.
 * 화면의 맨 바깥 상자로 쓴다. 바탕은 화면에 붙어 있고 글은 그 위로 스크롤된다.
 * 무늬는 테마 그림 한 장을 반복한다 (한 번 읽어 GPU가 되풀이해 그린다).
 */
export function Page({
  style,
  children,
  tile = true,
}: {
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
  /** 무늬 (시트처럼 작은 바탕은 끈다) */
  tile?: boolean;
}) {
  const styles = useFStyles(makeStyles);
  return (
    <View style={[styles.page, style]}>
      <PageBackdrop tile={tile} />
      {children}
    </View>
  );
}

/** 바탕 겹만 (이미 바깥 상자가 있는 자리 — 시트, 스택 화면 뒤) */
export function PageBackdrop({ tile = true }: { tile?: boolean }) {
  const styles = useFStyles(makeStyles);
  const { fColors, surface, mode } = useF();
  const pattern = tile ? surface?.tile : null;
  return (
    <View style={styles.backdrop} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {fColors.pageDeep !== fColors.paper ? (
        <LinearGradient
          colors={[fColors.paper, fColors.paper, fColors.pageDeep]}
          locations={[0, DEEP_FROM, 1]}
          style={StyleSheet.absoluteFill}
        />
      ) : null}
      {pattern ? (
        <Image
          source={pattern[mode]}
          resizeMode="repeat"
          style={[styles.tile, { opacity: pattern.opacity }]}
          fadeDuration={0}
        />
      ) : null}
    </View>
  );
}

const makeStyles = ({ fColors }: FLook) =>
  StyleSheet.create({
    page: {
      flex: 1,
      backgroundColor: fColors.paper,
    },
    backdrop: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      pointerEvents: 'none',
    },
    // 웹 Image는 그림 크기(64)를 width·height로 먼저 달아서 네 변 0만으로는 늘어나지 않는다
    tile: {
      position: 'absolute',
      top: 0,
      left: 0,
      width: '100%',
      height: '100%',
    },
  });
