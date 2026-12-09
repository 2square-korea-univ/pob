/**
 * 광장 카드가 같이 쓰는 작은 부품 — connect.css의 .kind, .photo, .post .btn.
 * 광장에서만 쓰는 것이라 공용(src/components/f)이 아니라 여기 둔다.
 */
import { Image } from 'expo-image';
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { plazaPhotoUrl } from '@/api/plaza';
import { LootIcon } from '@/components/bag/LootIcon';
import { Text } from '@/components/common/ScaledText';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useFStyles, type FLook } from '@/theme/surface';
import type { LootSlot, PlazaPhoto } from '../../../packages/shared/src';

// ── 분류 표 (.kind) ──

/** 사진 위 카드색 알약, inline이면 막대색 바탕으로 제목 위에 */
export function KindTag({ label, inline }: { label: string; inline?: boolean }) {
  const styles = useFStyles(makeStyles);
  return (
    <View style={inline ? styles.kindInline : styles.kindOnPhoto}>
      <Text style={styles.kindText}>{label}</Text>
    </View>
  );
}

/** 마감·판매 완료·검토 중 — 잉크 알약 (경고색 없이) */
export function StatePill({ label, onPhoto }: { label: string; onPhoto?: boolean }) {
  const styles = useFStyles(makeStyles);
  return (
    <View style={[styles.state, onPhoto && styles.stateOnPhoto]}>
      <Text style={styles.stateText}>{label}</Text>
    </View>
  );
}

// ── 사진 (.photo) ──

/**
 * 사진 칸. 사진이 없으면 같은 칸을 막대색 바탕으로 두고 가운데에 테마 전리품 그림 하나(취미·종류에 맞는 칸) —
 * 사진 없는 글도 같은 모양으로 선다. 그림은 지금 테마(노말·상태창·하루강호)로 그린다. children은 위에 얹는다.
 */
export function PhotoFrame({
  photo,
  alt,
  aspectRatio,
  art,
  children,
}: {
  photo?: PlazaPhoto;
  alt: string;
  aspectRatio: number;
  art: LootSlot;
  children?: React.ReactNode;
}) {
  const styles = useFStyles(makeStyles);
  return (
    <View style={[styles.photo, { aspectRatio }]}>
      {photo ? (
        <Image
          source={{ uri: plazaPhotoUrl(photo) }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          transition={120}
          accessible
          accessibilityLabel={alt}
          accessibilityRole="image"
        />
      ) : (
        <View style={styles.photoEmpty}>
          <LootIcon item={{ id: art, icon: '' }} tile={false} />
        </View>
      )}
      {children}
    </View>
  );
}

/** 보이는 높이 40에서 누르는 높이 44로 */
export const HIT_40 = { top: 2, bottom: 2, left: 0, right: 0 } as const;

// 시안에만 있는 치수 (connect.css)
const KIND_LINE = 24;

const makeStyles = ({ fColors }: FLook) => StyleSheet.create({
  kindOnPhoto: {
    position: 'absolute',
    top: fSpace.sm,
    left: fSpace.sm,
    paddingHorizontal: fSpace.xs,
    borderRadius: fRadius.pill,
    backgroundColor: fColors.card,
  },
  kindInline: {
    alignSelf: 'flex-start',
    paddingHorizontal: fSpace.xs,
    borderRadius: fRadius.pill,
    backgroundColor: fColors.track,
  },
  kindText: {
    fontFamily: fFonts.bold,
    fontSize: 12,
    lineHeight: KIND_LINE,
    color: fColors.ink,
  },
  state: {
    alignSelf: 'flex-start',
    paddingHorizontal: fSpace.xs,
    borderRadius: fRadius.pill,
    backgroundColor: fColors.solid,
  },
  stateOnPhoto: {
    position: 'absolute',
    top: fSpace.sm,
    right: fSpace.sm,
  },
  stateText: {
    fontFamily: fFonts.bold,
    fontSize: 12,
    lineHeight: KIND_LINE,
    color: fColors.onSolid,
  },
  photo: {
    width: '100%',
    backgroundColor: fColors.track,
    overflow: 'hidden',
  },
  photoEmpty: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
