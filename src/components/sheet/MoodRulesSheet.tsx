import React from 'react';
import { Animated, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MODAL_COLUMN } from '@/components/common/AppColumn';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { Hero, MoodBadge } from '@/components/hero';
import { SheetGrab, useSheetDrag } from '@/components/sheet/SheetGrab';
import { HERO_MOOD_COPY } from '@/services/heroMood';
import { fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useTheme } from '@/theme/ThemeContext';
import { josa } from '../../../packages/shared/src';

import { moodConditions } from './recordText';

/** 시트가 화면을 덮는 최대 비율 */
const SHEET_MAX = '86%';

/**
 * "여섯 가지 모습과 바뀌는 조건" 안내 시트 (시안은 states.html로 갔던 링크).
 * 모습은 그림과 한 줄 제안만 바꾼다는 약속을 맨 위에 둔다. 조건 숫자는 HERO_MOOD_RULES에서 온다.
 */
export function MoodRulesSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const drag = useSheetDrag({ visible, onClose, reduced });
  const fatigueName = useTheme().text.stats.fatigue;
  return (
    <Modal visible={visible} transparent animationType={reduced ? 'none' : 'slide'} onRequestClose={onClose}>
      <View style={styles.root}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="안내 닫기"
        >
          <View style={styles.backdrop} />
        </Pressable>
        <Animated.View style={[styles.sheet, MODAL_COLUMN, { paddingBottom: Math.max(insets.bottom, fSpace.md) }, drag.sheetStyle]} accessibilityViewIsModal>
          <SheetGrab drag={drag} gap={fSpace.sm}>
            <Text style={fType.subheading} accessibilityRole="header">
              여섯 가지 모습과 바뀌는 조건
            </Text>
          </SheetGrab>
          <Text style={styles.lede}>
            모습은 윤슬의 그림과 한 줄 제안만 바꿔요. 경험치와 능력치는 그대로예요. 겹치면 위에 있는 모습이 먼저예요.{' '}
            {josa(fatigueName, '은', '는')} 애쓴 기록에 오르고, 자거나 쉬거나 시간이 지나면 내려가요.
          </Text>
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {moodConditions(fatigueName).map(({ mood, when }) => (
              <View
                key={mood}
                style={styles.item}
                accessible
                accessibilityLabel={`${HERO_MOOD_COPY[mood].name}. ${when}. 돌아오는 길, ${HERO_MOOD_COPY[mood].wayBack}`}
              >
                <Hero mood={mood} variant="tile" size={64} />
                <View style={styles.itemBody}>
                  <MoodBadge mood={mood} />
                  <Text style={styles.when}>{when}</Text>
                  <Text style={fType.caption}>{HERO_MOOD_COPY[mood].wayBack}</Text>
                </View>
              </View>
            ))}
          </ScrollView>
          <FButton label="닫기" tone="line" onPress={onClose} />
        </Animated.View>
      </View>
    </Modal>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    flex: 1,
    backgroundColor: fColors.scrim,
  },
  sheet: {
    maxHeight: SHEET_MAX,
    paddingTop: fSpace.xs,
    paddingHorizontal: fSpace.md,
    gap: fSpace.xs,
    backgroundColor: fColors.card,
    borderTopLeftRadius: fRadius.card,
    borderTopRightRadius: fRadius.card,
  },
  lede: {
    ...fType.label,
    color: fColors.ink2,
  },
  list: {
    flexGrow: 0,
  },
  listContent: {
    paddingVertical: fSpace.xs,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.sm,
    paddingVertical: fSpace.sm,
    borderTopWidth: 1,
    borderTopColor: fColors.rule,
  },
  itemBody: {
    flex: 1,
    gap: fSpace['2xs'],
  },
  when: {
    ...fType.label,
    color: fColors.ink,
  },
});
