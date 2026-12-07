/**
 * 광장 카드가 같이 쓰는 작은 부품 — connect.css의 .ic, .av, .kind, .photo, .post .btn, .credits.
 * 광장에서만 쓰는 것이라 공용(src/components/f)이 아니라 여기 둔다.
 */
import { Image } from 'expo-image';
import React from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import type { StatKey } from '../../../packages/shared/src';
import { LineIcon, LineIconName } from '@/components/f/LineIcon';
import { PLAZA_CREDITS, PlazaPhoto } from '@/data/plazaMock';
import { fFonts, fRadius, fSpace, mix, type FPalette } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

// ── 사람 동그라미 (.av) ──

/** 능력치 색 30% + 카드색 (color-mix(in oklab, var(--c) 30%, card)). 바탕마다 한 번 섞는다 */
const avatarBgs = new WeakMap<FPalette, Record<StatKey, string>>();
function avatarBg(c: FPalette, stat: StatKey): string {
  let bgs = avatarBgs.get(c);
  if (!bgs) {
    bgs = Object.fromEntries(
      (Object.keys(c.stats) as StatKey[]).map((k) => [k, mix(c.stats[k], 30, c.card)]),
    ) as Record<StatKey, string>;
    avatarBgs.set(c, bgs);
  }
  return bgs[stat];
}

export function Avatar({ name, stat, small }: { name: string; stat: StatKey; small?: boolean }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  return (
    <View style={[small ? styles.avS : styles.av, { backgroundColor: avatarBg(fColors, stat) }]}>
      <Text style={small ? styles.avSText : styles.avText}>{name.slice(0, 1)}</Text>
    </View>
  );
}

/** "+9" 동그라미 (.av--more) */
export function AvatarMore({ count }: { count: number }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  return (
    <View style={[styles.av, { backgroundColor: fColors.track }]}>
      <Text style={styles.avMoreText}>+{count}</Text>
    </View>
  );
}

/** 겹쳐 놓은 작은 동그라미 (.stack): 카드색 2px 테두리로 서로 떼어 놓는다 */
export function AvatarStack({ people }: { people: { name: string; stat: StatKey }[] }) {
  const styles = useFStyles(makeStyles);
  return (
    <View style={styles.stack}>
      {people.map((p, i) => (
        <View key={`${p.name}-${i}`} style={[styles.stackRing, i > 0 && styles.stackOverlap]}>
          <Avatar name={p.name} stat={p.stat} small />
        </View>
      ))}
    </View>
  );
}

// ── 분류 표 (.kind) ──

/** 사진 위 흰 알약, inline이면 회색 바탕으로 제목 위에 */
export function KindTag({ label, inline }: { label: string; inline?: boolean }) {
  const styles = useFStyles(makeStyles);
  return (
    <View style={inline ? styles.kindInline : styles.kindOnPhoto}>
      <Text style={styles.kindText}>{label}</Text>
    </View>
  );
}

// ── 사진 (.photo) ──

/**
 * 사진 칸. 사진이 없으면 같은 칸을 회색(.photo의 바탕)으로 두고 가운데 아이콘 하나 — 사진 없는 글도 같은 모양으로 선다.
 * children은 사진 위에 얹는다(분류 표).
 */
export function PhotoFrame({
  photo,
  aspectRatio,
  fallbackIcon,
  children,
}: {
  photo?: PlazaPhoto;
  aspectRatio: number;
  fallbackIcon: LineIconName;
  children?: React.ReactNode;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  return (
    <View style={[styles.photo, { aspectRatio }]}>
      {photo ? (
        <Image
          source={photo.source}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          contentPosition={photo.focus ? { left: `${photo.focus.x}%`, top: `${photo.focus.y}%` } : 'center'}
          transition={0}
          accessible
          accessibilityLabel={photo.alt}
          accessibilityRole="image"
        />
      ) : (
        <View style={styles.photoEmpty}>
          <LineIcon name={fallbackIcon} size={24} color={fColors.muted} />
        </View>
      )}
      {children}
    </View>
  );
}

// ── 사진 출처 (.credits) ──

export function PhotoCredits() {
  const styles = useFStyles(makeStyles);
  return (
    <Text style={styles.credits}>
      사진:{' '}
      {PLAZA_CREDITS.map((c, i) => (
        <Text key={c.url}>
          <Text
            style={styles.creditLink}
            accessibilityRole="link"
            onPress={() => {
              void Linking.openURL(c.url);
            }}
          >
            {c.author}
          </Text>{' '}
          ({c.license}){i < PLAZA_CREDITS.length - 1 ? ', ' : ', Wikimedia Commons'}
        </Text>
      ))}
    </Text>
  );
}

/** 보이는 높이 40에서 누르는 높이 44로 */
export const HIT_40 = { top: 2, bottom: 2, left: 0, right: 0 } as const;

// 시안에만 있는 치수 (connect.css)
const AV = 44;
const AV_S = 26;
const RING = 2;
const KIND_LINE = 24;
const CREDIT_SIZE = 11;

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  av: {
    width: AV,
    height: AV,
    borderRadius: AV / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avText: {
    fontFamily: fFonts.bold,
    fontSize: 15,
    color: fColors.ink,
  },
  avS: {
    width: AV_S,
    height: AV_S,
    borderRadius: AV_S / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avSText: {
    fontFamily: fFonts.bold,
    fontSize: 12,
    color: fColors.ink,
  },
  avMoreText: {
    ...fType.figure,
    fontSize: 14,
    color: fColors.ink2,
  },
  stack: {
    flexDirection: 'row',
    margin: -RING,
  },
  stackRing: {
    borderRadius: (AV_S + RING * 2) / 2,
    borderWidth: RING,
    borderColor: fColors.card,
  },
  // 시안: 26짜리 동그라미끼리 4 겹침 → 테두리 2씩 더한 30짜리 상자에서는 8
  stackOverlap: {
    marginLeft: -(fSpace['2xs'] + RING * 2),
  },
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
  credits: {
    marginTop: fSpace.lg,
    fontFamily: fFonts.body,
    fontSize: CREDIT_SIZE,
    lineHeight: Math.round(CREDIT_SIZE * 1.5),
    color: fColors.muted,
  },
  creditLink: {
    textDecorationLine: 'underline',
  },
});
