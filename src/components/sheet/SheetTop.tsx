import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { useAppWidth } from '@/components/common/AppColumn';
import { Text } from '@/components/common/ScaledText';
import { LineIcon } from '@/components/f/LineIcon';
import { WardrobeProp } from '@/components/wardrobe/WardrobeProp';
import { fFonts, fLayout, fRadius, fSpace } from '@/theme/f';
import { FONT_SCALE_MAX } from '@/theme/fontScale';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useTheme } from '@/theme/ThemeContext';

/** 글자 크기 1배로 친 화면 폭이 이보다 좁으면 이름과 직업을 두 줄로 쌓는다. 한 줄이면 옷장 단추가 화면 밖으로 밀린다 */
const STACK_BELOW = 375;

/** 캐릭터 시트 맨 위 (시안 .sheet-top): 이름 + Lv·직업, 오른쪽에 옷장 버튼과 대표 칭호 칩. */
export function SheetTop({
  name,
  level,
  className,
  title,
  onTitlePress,
  wardrobeLocked,
  onWardrobe,
  onScene = false,
}: {
  name: string;
  level: number;
  className: string;
  title?: string;
  onTitlePress: () => void;
  /** 튜토리얼 전 — 옷장은 열리지만(미리보기) 잠금 표시를 단다 */
  wardrobeLocked: boolean;
  onWardrobe: () => void;
  /** 장면 위에 뜬다 — 이름과 옷장에 반투명 종이 알약을 깐다 */
  onScene?: boolean;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const { words } = useTheme().text;
  const stacked = useAppWidth() / Math.min(useWindowDimensions().fontScale, FONT_SCALE_MAX) < STACK_BELOW;
  return (
    <View style={styles.top}>
      <View style={[styles.who, onScene && styles.whoPill, stacked && styles.whoStacked]} accessible accessibilityRole="header" accessibilityLabel={`${name}, 레벨 ${level} ${className}`}>
        <Text style={fType.name}>{name}</Text>
        <Text style={styles.cls}>
          <Text style={[fType.figure, styles.lv]}>Lv {level}</Text> {className}
        </Text>
      </View>
      <View style={styles.right}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={wardrobeLocked ? '옷장, 튜토리얼을 마치면 열려요' : '옷장'}
          accessibilityHint="겨울옷과 테마를 미리 입어 보고 갈아입어요"
          onPress={onWardrobe}
          style={({ pressed }) => [styles.wardrobe, onScene && styles.glass, pressed && styles.pressed]}
        >
          <WardrobeProp cell={2} />
          {wardrobeLocked ? (
            <View style={styles.lock}>
              <LineIcon name="lock" size={14} color={fColors.ink} />
            </View>
          ) : null}
        </Pressable>
        {title ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`대표 ${words.title} ${title}, 바꾸기`}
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
      </View>
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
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
  whoStacked: {
    flexDirection: 'column',
    alignItems: 'flex-start',
    gap: 0,
    borderRadius: fRadius.card,
  },
  // 장면 위: 종이색 알약 (장면이 비쳐도 글이 읽히게)
  whoPill: {
    paddingHorizontal: fSpace.sm,
    paddingVertical: fSpace['2xs'],
    borderRadius: fRadius.pill,
    backgroundColor: fColors.glass,
  },
  glass: {
    backgroundColor: fColors.glass,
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
  wardrobe: {
    width: fLayout.hit,
    height: fLayout.hit,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: fRadius.chip,
  },
  lock: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    padding: 1,
    borderRadius: fRadius.chip,
    backgroundColor: fColors.paper,
  },
  titleText: {
    fontFamily: fFonts.bold,
    fontSize: 13,
    color: fColors.ink,
    flexShrink: 1,
  },
});
