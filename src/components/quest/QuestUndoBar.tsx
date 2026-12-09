import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { fLayout, fRadius, fSpace } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';
import type { Quest } from '../../../packages/shared/src';

import { undoText } from './questUndo';

/**
 * 내려 둔 뒤 시트 아래에 몇 초 뜨는 알림 — 잉크 알약(전역 토스트와 같은 모양)에 되돌리기 단추.
 * 움직이지 않고 바로 놓인다(움직임 줄이기와 상관없이 같다). 언제 닫는지는 시트가 정한다 (questUndo.ts).
 */
export function QuestUndoBar({
  quest,
  busy,
  onUndo,
}: {
  quest: Pick<Quest, 'slot' | 'themeId'>;
  /** 되돌리는 중 — 두 번 보내지 않게 단추를 잠근다 */
  busy: boolean;
  onUndo: () => void;
}) {
  const styles = useFStyles(makeStyles);
  const { line, button } = undoText(quest);
  return (
    <View style={styles.bar} accessibilityLiveRegion="polite">
      <Text style={styles.line} numberOfLines={2}>
        {line}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${line}, ${button}`}
        accessibilityState={{ busy, disabled: busy }}
        disabled={busy}
        onPress={onUndo}
        hitSlop={(fLayout.hit - 36) / 2}
        style={({ pressed }) => [styles.button, (pressed || busy) && styles.pressed]}
      >
        <Text style={styles.buttonText}>{button}</Text>
      </Pressable>
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.sm,
    paddingVertical: fSpace.xs,
    paddingLeft: fSpace.md,
    paddingRight: fSpace.xs,
    borderRadius: fRadius.card,
    backgroundColor: fColors.solid,
  },
  line: {
    ...fType.labelBold,
    color: fColors.onSolid,
    flex: 1,
  },
  button: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: fSpace.sm,
    borderRadius: fRadius.pill,
    borderWidth: 1,
    borderColor: fColors.onSolid,
  },
  pressed: {
    opacity: 0.7,
  },
  buttonText: {
    ...fType.labelBold,
    color: fColors.onSolid,
  },
});
