/**
 * 머리·옷 색 고르기 — 셀카를 건너뛰었거나 못 그렸을 때. 고를 때마다 서버가 칠한 그 색 윤슬(미리보기)을 보여 준다.
 * 기본 색(갈색 머리·파란 옷)은 윤슬 그대로라 기기 그림을 쓴다.
 */
import React, { useEffect, useState } from 'react';
import { Image, PixelRatio, Pressable, StyleSheet, View } from 'react-native';

import { avatarPreviewUrl } from '@/api/avatar';
import { Text } from '@/components/common/ScaledText';
import { getThemePack } from '@/theme/packs';
import { fRadius, fSpace } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';
import {
  AVATAR_HAIR,
  AVATAR_OUTFIT,
  isDefaultPicks,
  type AvatarPicks,
} from '../../../packages/shared/src';

const STOCK = getThemePack('normal').look.hero.lively;
const SWATCH = 40;

export function AvatarPicker({
  picks,
  onChange,
  size,
}: {
  picks: AvatarPicks;
  onChange: (picks: AvatarPicks) => void;
  /** 미리보기 그림 상자 (pt) */
  size: number;
}) {
  const styles = useFStyles(makeStyles);
  const scale: 2 | 3 = PixelRatio.get() >= 2.5 ? 3 : 2;
  // 새 색 그림을 받은 뒤에 바꾼다 — 받는 동안 빈칸이 비치지 않게 (기본 색은 기기 그림이라 바로)
  const [loaded, setLoaded] = useState<AvatarPicks | null>(null);
  useEffect(() => {
    if (isDefaultPicks(picks)) return;
    let live = true;
    Image.prefetch(avatarPreviewUrl(picks, 'lively', scale))
      .then((done) => {
        // 웹은 값 없이 끝난다 — false만 못 받은 것
        if (live && done !== false) setLoaded(picks);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [picks, scale]);

  const shown = isDefaultPicks(picks) ? null : loaded;
  const source = shown ? { uri: avatarPreviewUrl(shown, 'lively', scale) } : STOCK;
  const label = `${AVATAR_HAIR.find((h) => h.id === picks.hair)?.label ?? ''}, ${AVATAR_OUTFIT.find((o) => o.id === picks.outfit)?.label ?? ''}`;

  return (
    <View style={styles.root}>
      <Image
        source={source}
        style={{ width: size, height: size }}
        resizeMode="contain"
        fadeDuration={0}
        accessible
        accessibilityLabel={label}
        accessibilityIgnoresInvertColors
      />
      <SwatchRow
        title="머리"
        options={AVATAR_HAIR}
        selected={picks.hair}
        onSelect={(hair) => onChange({ ...picks, hair })}
      />
      <SwatchRow
        title="옷"
        options={AVATAR_OUTFIT}
        selected={picks.outfit}
        onSelect={(outfit) => onChange({ ...picks, outfit })}
      />
    </View>
  );
}

function SwatchRow<Id extends string>({
  title,
  options,
  selected,
  onSelect,
}: {
  title: string;
  options: readonly { id: Id; hex: string; label: string }[];
  selected: Id;
  onSelect: (id: Id) => void;
}) {
  const styles = useFStyles(makeStyles);
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={title}>
      <Text style={styles.rowTitle}>{title}</Text>
      <View style={styles.swatches}>
        {options.map((option) => {
          const on = option.id === selected;
          return (
            <Pressable
              key={option.id}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={option.label}
              onPress={() => onSelect(option.id)}
              hitSlop={2}
              style={({ pressed }) => [styles.swatchRing, on && styles.swatchRingOn, pressed && styles.pressed]}
            >
              <View style={[styles.swatch, { backgroundColor: option.hex }]} />
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const makeStyles = ({ fColors, fType }: FLook) =>
  StyleSheet.create({
    root: {
      alignItems: 'center',
      gap: fSpace.sm,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: fSpace.sm,
    },
    rowTitle: {
      ...fType.labelBold,
      width: 32,
    },
    swatches: {
      flexDirection: 'row',
      gap: fSpace.xs,
    },
    swatchRing: {
      width: SWATCH + 8,
      height: SWATCH + 8,
      borderRadius: fRadius.pill,
      borderWidth: 2,
      borderColor: 'transparent',
      alignItems: 'center',
      justifyContent: 'center',
    },
    swatchRingOn: {
      borderColor: fColors.ink,
    },
    swatch: {
      width: SWATCH,
      height: SWATCH,
      borderRadius: fRadius.pill,
      borderWidth: 1,
      borderColor: fColors.rule,
    },
    pressed: {
      opacity: 0.7,
    },
  });
