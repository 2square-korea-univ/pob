/**
 * 시트의 스크롤되는 글. 단추가 늘 아래에 붙어 있어 글이 다 보인 줄 알기 쉽다 — 아래에 글이 더 남아 있으면 끝에 가는 줄과 흐림이 보인다.
 */
import { LinearGradient } from 'expo-linear-gradient';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

/** 이만큼(pt) 넘게 남아야 더 있는 것이다 — 맨 아래 여백만 남은 때는 아니다 */
const SLACK = 12;

export function MoreScroll({
  fill,
  contentContainerStyle,
  children,
}: {
  /** 남은 자리를 다 쓴다 (화면 전체를 쓰는 자리) */
  fill?: boolean;
  contentContainerStyle?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const [box, setBox] = useState(0);
  const [content, setContent] = useState(0);
  const [y, setY] = useState(0);
  const more = box > 0 && content - box - y > SLACK;
  return (
    <View style={fill ? styles.fill : styles.list}>
      <ScrollView
        style={fill ? styles.fill : styles.list}
        contentContainerStyle={contentContainerStyle}
        onLayout={(e) => setBox(e.nativeEvent.layout.height)}
        onContentSizeChange={(_w, h) => setContent(h)}
        onScroll={(e) => setY(e.nativeEvent.contentOffset.y)}
        scrollEventThrottle={32}
        persistentScrollbar
      >
        {children}
      </ScrollView>
      {more ? <LinearGradient colors={[`${fColors.rule}00`, fColors.rule]} style={styles.more} /> : null}
    </View>
  );
}

const makeStyles = ({ fColors }: FLook) =>
  StyleSheet.create({
    fill: {
      flex: 1,
    },
    list: {
      flexGrow: 0,
      flexShrink: 1,
    },
    more: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      height: fSpace.md,
      borderBottomWidth: 1,
      borderBottomColor: fColors.ink2,
      pointerEvents: 'none',
    },
  });
