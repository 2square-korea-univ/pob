import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { fColors, fFonts, fLayout, fRadius, fSpace, fType } from '@/theme/f';

/**
 * 캐릭터 시트 맨 위 (시안 .sheet-top): 이름 + Lv·직업, 오른쪽에 대표 칭호 칩과 가방 버튼.
 * 가방은 시안 F에 자리가 없어 여기서 들어간다 (자리는 승현 님 결정 대기).
 */
export function SheetTop({
  name,
  level,
  className,
  title,
  onTitlePress,
  onBagPress,
}: {
  name: string;
  level: number;
  className: string;
  title?: string;
  onTitlePress: () => void;
  onBagPress: () => void;
}) {
  return (
    <View style={styles.top}>
      <View style={styles.who} accessible accessibilityRole="header" accessibilityLabel={`${name}, 레벨 ${level} ${className}`}>
        <Text style={fType.name}>{name}</Text>
        <Text style={styles.cls}>
          <Text style={[fType.figure, styles.lv]}>Lv {level}</Text> {className}
        </Text>
      </View>
      <View style={styles.right}>
        {title ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`대표 칭호 ${title}, 바꾸기`}
            hitSlop={(fLayout.hit - 36) / 2}
            onPress={onTitlePress}
            style={({ pressed }) => [styles.titleChip, pressed && styles.pressed]}
          >
            <Ionicons name="flag-outline" size={16} color={fColors.ink} />
            <Text style={styles.titleText} numberOfLines={1}>
              {title}
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="가방, 모은 전리품과 칭호 보기"
          onPress={onBagPress}
          style={({ pressed }) => [styles.bag, pressed && styles.bagPressed]}
        >
          <Ionicons name="bag-handle-outline" size={22} color={fColors.ink} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  top: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: fSpace.sm,
    minHeight: 52,
  },
  who: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: fSpace.xs,
    flexShrink: 0,
  },
  cls: {
    ...fType.label,
    color: fColors.ink2,
  },
  lv: {
    fontSize: 14,
  },
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
    flexShrink: 1,
  },
  titleChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
    minHeight: 36,
    paddingHorizontal: fSpace.sm,
    borderRadius: fRadius.pill,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
    flexShrink: 1,
  },
  pressed: {
    backgroundColor: fColors.track,
    transform: [{ translateY: 1 }],
  },
  titleText: {
    fontFamily: fFonts.bold,
    fontSize: 13,
    color: fColors.ink,
    flexShrink: 1,
  },
  bag: {
    width: fLayout.hit,
    height: fLayout.hit,
    borderRadius: fLayout.hit / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bagPressed: {
    backgroundColor: fColors.track,
  },
});
