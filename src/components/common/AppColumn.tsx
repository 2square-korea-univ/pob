/**
 * 넓은 화면의 웹에서 앱 전체를 폰 폭 한 줄로 가운데에 둔다 (규칙 src/theme/appColumn.ts). 앱(iOS·안드로이드)은 그대로.
 *
 * - 화면·알림·아래 고정 단추는 이 한 줄 안에서 그려진다 (루트 _layout이 감싼다).
 * - 시트(Modal)는 웹에서 페이지 맨 위에 따로 뜨므로, 시트 판에 MODAL_COLUMN을 더해 같은 한 줄에 맞춘다. 가림막은 화면 전체.
 * - 화면 폭으로 그림 크기를 정하는 자리는 useWindowDimensions 대신 useAppWidth를 쓴다.
 */
import React from 'react';
import { Platform, StyleSheet, useWindowDimensions, View, type ViewStyle } from 'react-native';

import { APP_COLUMN_MAX, appColumnWidth, COLUMN_EDGE, columnFramed } from '@/theme/appColumn';
import { useFStyles, type FLook } from '@/theme/surface';

const WEB = Platform.OS === 'web';

/** 그림·장면 크기를 정할 폭 (웹은 한 줄 폭까지) */
export function useAppWidth(): number {
  return appColumnWidth(useWindowDimensions().width, WEB);
}

/** 시트 판에 더하는 한 줄 맞춤 (웹만). 바깥 상자가 세로로 쌓는 상자일 때 가운데에 놓인다 */
export const MODAL_COLUMN: ViewStyle | null = WEB ? { width: '100%', maxWidth: APP_COLUMN_MAX, alignSelf: 'center' } : null;

export function AppColumn({ children }: { children: React.ReactNode }) {
  const styles = useFStyles(makeStyles);
  const framed = columnFramed(useWindowDimensions().width, WEB);
  if (!WEB) return <>{children}</>;
  return (
    <View style={styles.outside}>
      <View style={[styles.frame, framed && styles.framed]}>
        <View style={styles.column}>{children}</View>
      </View>
    </View>
  );
}

const makeStyles = ({ fColors }: FLook) => StyleSheet.create({
  outside: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: fColors.pageDeep,
  },
  frame: {
    flex: 1,
    width: '100%',
    maxWidth: APP_COLUMN_MAX + 2 * COLUMN_EDGE,
  },
  framed: {
    borderLeftWidth: COLUMN_EDGE,
    borderRightWidth: COLUMN_EDGE,
    borderColor: fColors.rule,
  },
  column: {
    flex: 1,
    overflow: 'hidden',
    backgroundColor: fColors.paper,
  },
});
