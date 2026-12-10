import React, { useMemo, useState } from 'react';
import { Modal, Pressable, type StyleProp, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';

import { MODAL_COLUMN } from '@/components/common/AppColumn';
import { type Track, useTrackStyle } from '@/components/hero/motion';
import { useAppState } from '@/state/AppState';
import { useFirstReward } from '@/state/FirstReward';
import { fSpace } from '@/theme/f';
import { useAppTheme } from '@/theme/ThemeContext';

import { FirstLevelReward } from './FirstLevelReward';
import { KeepsakeIcon } from './KeepsakeIcon';

/**
 * 오늘 탭 윤슬 옆 선물 — 첫 레벨업을 했는데 선물을 아직 열지 않았으면(첫 하루 흐름을 건너뛴 사람, 흐름 전에 레벨이 오른 사람)
 * 주머니가 툭 떨어져 있고, 누르면 선물 화면이 뜬다. 열면 사라진다.
 * 선물 화면은 열고 나서도(due가 풀려도) 닫을 때까지 떠 있다 — 이 부품은 늘 그려 두고 hidden으로 주머니만 감춘다.
 */
export function GiftProp({ hidden, style }: { hidden?: boolean; style?: StyleProp<ViewStyle> }) {
  const gift = useFirstReward();
  const { profile } = useAppState();
  const { text } = useAppTheme();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const track = useMemo(() => dropTrack(300), []);
  const drop = useTrackStyle(track, !reduced);

  return (
    <>
      {gift.due && !hidden ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${text.keepsakes.pouch.name} 열기. 첫 레벨업 선물`}
          onPress={() => setOpen(true)}
          style={({ pressed }) => [styles.prop, style, pressed && styles.pressed]}
        >
          <Animated.View style={reduced ? null : drop}>
            <KeepsakeIcon item="pouch" size={64} />
          </Animated.View>
        </Pressable>
      ) : null}
      <Modal visible={open} animationType={reduced ? 'none' : 'slide'} onRequestClose={() => setOpen(false)}>
        <View style={[styles.sheet, MODAL_COLUMN, styles.full]}>
          <FirstLevelReward level={profile.level} onDone={() => setOpen(false)} />
        </View>
      </Modal>
    </>
  );
}

/** 위에서 툭 떨어져 한 번 통통 (옷장과 같은 2px 계단) */
function dropTrack(delay: number): Track {
  return {
    duration: 560,
    delay,
    loop: false,
    y: [[0, -64], [0.14, -48], [0.28, -28], [0.42, -8], [0.52, 0], [0.64, -8], [0.76, 0], [1, 0]],
    opacity: [[0, 0], [0.08, 1], [1, 1]],
  };
}

const styles = StyleSheet.create({
  prop: {
    padding: fSpace['2xs'],
  },
  pressed: {
    transform: [{ translateY: 2 }],
  },
  // 선물 화면은 화면을 꽉 채운다 (시트가 아니라 이름만 시트 — 넓은 웹에서 폰 폭 한 줄)
  sheet: {
    flex: 1,
  },
  full: {
    width: '100%',
  },
});
