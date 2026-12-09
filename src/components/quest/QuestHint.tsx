/**
 * 퀘스트 행동 설명 펼치기 (docs/GAME_SYSTEM.md 19절 "행동 설명은 접어 둔다") — "따뜻한 밥 한 끼를 챙겨 먹어요" 같은
 * 현실 행동은 기본으로 접어 두고, 뭘 하면 될지 모르겠을 때 작은 단추로 그 자리에서 펼친다. 다시 누르면 접힌다.
 * 휴대폰에는 올려 두는 툴팁이 없어서 펼치기다. 펼친 상태는 기억하지 않는다 — 다시 그리면(시트를 다시 열면) 접혀 있다.
 * 단추 글과 한 줄은 받은 때의 테마(questHint). 동작 줄이기면 움직임 없이 바로 펼친다.
 * trailing을 주면 단추 줄 오른쪽에 붙인다 (의뢰서 종이 아래 "다른 의뢰·내려 두기") — 펼친 한 줄은 그 아래 온 폭으로.
 */
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import { Text } from '@/components/common/ScaledText';
import { LineIcon } from '@/components/f/LineIcon';
import { fMotion, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { getThemeText, questHint, questText, type Quest } from '../../../packages/shared/src';

export function QuestHint({
  quest,
  trailing,
  style,
}: {
  quest: Pick<Quest, 'slot' | 'themeId'>;
  trailing?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const [open, setOpen] = useState(false);
  const theme = getThemeText(quest.themeId);
  const { name } = questText(quest.slot, theme);
  const hint = questHint(quest.slot, theme, open);

  const toggle = (
    <Pressable
      accessibilityRole="button"
      // aria-expanded: 네이티브는 펼침 상태로, 웹(react-native-web)은 DOM aria-expanded로 간다 (accessibilityState는 웹에서 빠진다)
      aria-expanded={open}
      accessibilityLabel={`${name}, ${hint.label}`}
      accessibilityHint={open ? '다시 누르면 접혀요' : '어떻게 하면 되는지 이 자리에서 펼쳐요'}
      onPress={() => setOpen((v) => !v)}
      hitSlop={{ top: 6, bottom: 6, left: 4, right: 8 }}
      style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}
    >
      <Text style={styles.toggleText}>{hint.label}</Text>
      <View style={open ? styles.chevUp : styles.chevDown}>
        <LineIcon name="chev" size={14} color={fColors.ink2} />
      </View>
    </Pressable>
  );
  return (
    <View style={[styles.root, style]}>
      {trailing ? (
        <View style={styles.bar}>
          {toggle}
          <View style={styles.trailing}>{trailing}</View>
        </View>
      ) : (
        toggle
      )}
      {hint.line ? <HintLine line={hint.line} /> : null}
    </View>
  );
}

/** 펼친 한 줄 — 살짝 내려오며 나타난다 (동작 줄이기면 바로) */
function HintLine({ line }: { line: string }) {
  const styles = useFStyles(makeStyles);
  const reduced = useReducedMotion();
  const p = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (!reduced) p.set(withTiming(1, { duration: fMotion.short, easing: fMotion.easeOut }));
  }, [p, reduced]);
  const anim = useAnimatedStyle(() => ({
    opacity: p.get(),
    transform: [{ translateY: (1 - p.get()) * -4 }],
  }));
  return (
    <Animated.View style={[styles.body, anim]} accessibilityLiveRegion="polite">
      <Text style={styles.line}>{line}</Text>
    </Animated.View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  root: {
    alignItems: 'flex-start',
    gap: fSpace['2xs'],
  },
  bar: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: fSpace.xs,
  },
  trailing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
  },
  toggle: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['3xs'],
    paddingHorizontal: fSpace['2xs'],
    marginLeft: -fSpace['2xs'],
    borderRadius: fRadius.pill,
  },
  pressed: {
    backgroundColor: fColors.track,
  },
  toggleText: {
    ...fType.label,
    color: fColors.ink2,
    textDecorationLine: 'underline',
    textDecorationColor: fColors.rule,
  },
  chevDown: {
    transform: [{ rotate: '90deg' }],
  },
  chevUp: {
    transform: [{ rotate: '-90deg' }],
  },
  body: {
    alignSelf: 'stretch',
    paddingLeft: fSpace.xs,
    borderLeftWidth: 2,
    borderLeftColor: fColors.rule,
  },
  line: {
    ...fType.bodySm,
    color: fColors.ink2,
  },
});
