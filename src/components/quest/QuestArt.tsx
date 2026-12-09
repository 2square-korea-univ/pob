/**
 * 퀘스트 그림 조각 (docs/GAME_SYSTEM.md 19절 "의뢰서 종이") — 핀(표식)·보상 줄·도장.
 * 표식과 재화 그림은 그 퀘스트를 받은 때의 테마(assets/themes/<테마>/quest), 경험치 그림은 모든 테마가 같다.
 * 표식은 64칸 그림을 32·64pt, 작은 표식·작은 보상은 16칸 그림을 16pt에 그린다 (픽셀이 고르게 남는 크기).
 */
import { Image } from 'expo-image';
import React from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { LineIcon } from '@/components/f/LineIcon';
import { getThemePack } from '@/theme/packs';
import { questPaperKind, type QuestPaperKind } from '@/theme/questPaper';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import type { Quest, ThemeId } from '../../../packages/shared/src';

const XP = {
  big: require('../../../assets/images/xp.png'),
  small: require('../../../assets/images/xp-small.png'),
};

/** 퀘스트 표식 (그 테마의 핀). done이면 모서리에 강조색 체크 (오늘 얻은 것) */
export function QuestToken({ themeId, size, done = false, style }: { themeId: ThemeId; size: 16 | 32 | 64; done?: boolean; style?: StyleProp<ViewStyle> }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const art = getThemePack(themeId).look.quest;
  const check = size === 16 ? 10 : 16;
  return (
    <View style={[{ width: size, height: size }, style]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Image source={size === 16 ? art.tokenSmall : art.token} style={{ width: size, height: size }} contentFit="contain" />
      {done ? (
        <View style={[styles.check, { width: check + 4, height: check + 4, borderRadius: (check + 4) / 2 }]}>
          <LineIcon name="check" size={check} color={fColors.accentInk} />
        </View>
      ) : null}
    </View>
  );
}

/** 보상 줄: 경험치 그림 + 숫자, 재화 그림 + 숫자. md는 종이 위(32pt), sm은 줄·칩 안(16pt, "+20") */
export function QuestReward({
  quest,
  size,
  color,
  stacked = false,
  signed,
}: {
  quest: Pick<Quest, 'bonus' | 'themeId'>;
  size: 'sm' | 'md';
  /** 숫자 색 (기본 잉크) */
  color?: string;
  /** 두 줄로 (좁은 줄 끝) */
  stacked?: boolean;
  /** 숫자 앞 "+" (기본: sm만) — 기록 결과처럼 방금 얻은 것 */
  signed?: boolean;
}) {
  const styles = useFStyles(makeStyles);
  const pack = getThemePack(quest.themeId);
  const md = size === 'md';
  const coin = md ? pack.look.currency.stardust : pack.look.quest.stardustSmall;
  const icon = md ? 32 : 16;
  const num = [styles.num, md ? styles.numMd : styles.numSm, color ? { color } : null];
  const plus = (signed ?? !md) ? '+' : '';
  const label = `경험치 ${quest.bonus.xp}, ${pack.text.words.currency.stardust} ${quest.bonus.stardust}`;
  return (
    <View style={[styles.reward, stacked && styles.rewardStacked, md && styles.rewardMd]} accessible accessibilityLabel={label}>
      <View style={styles.rewardOne}>
        <Image source={md ? XP.big : XP.small} style={{ width: icon, height: icon }} contentFit="contain" />
        <Text style={num}>{`${plus}${quest.bonus.xp}`}</Text>
      </View>
      <View style={styles.rewardOne}>
        <Image source={coin} style={{ width: icon, height: icon }} contentFit="contain" />
        <Text style={num}>{`${plus}${quest.bonus.stardust}`}</Text>
      </View>
    </View>
  );
}

/** 계획 도장 ("목 19시 출발") — 종이 모양(바탕 테마)마다 각도·테두리가 다르다 */
export function QuestStamp({ text }: { text: string }) {
  const styles = useFStyles(makeStyles);
  const { fColors, themeId } = useF();
  const kind = questPaperKind(themeId);
  const body = (
    <View style={[styles.stamp, STAMP_SHAPE[kind]]}>
      <LineIcon name="calendar" size={13} color={fColors.ink2} />
      <Text style={[styles.stampText, kind === 'window' && styles.stampPixel]} numberOfLines={1}>
        {text}
      </Text>
    </View>
  );
  // 하루강호 도장은 두 겹 테두리 (낙관)
  return kind === 'scroll' ? <View style={[styles.stampOuter, { transform: [{ rotate: '-2deg' }] }]}>{body}</View> : body;
}

const STAMP_SHAPE: Record<QuestPaperKind, ViewStyle> = {
  parchment: { borderRadius: fRadius.chip, borderWidth: 1.5, transform: [{ rotate: '-3deg' }] },
  window: { borderRadius: 4, borderWidth: 1 },
  scroll: { borderRadius: 2, borderWidth: 1 },
};

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  check: {
    position: 'absolute',
    right: -4,
    bottom: -4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: fColors.accent,
  },
  reward: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  rewardMd: {
    gap: fSpace.sm,
  },
  rewardStacked: {
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: fSpace['3xs'],
  },
  rewardOne: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['3xs'],
  },
  num: {
    ...fType.figure,
    color: fColors.ink,
  },
  numMd: {
    fontSize: 15,
    color: fColors.noteInk,
  },
  numSm: {
    fontSize: 13,
  },
  stamp: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
    paddingHorizontal: fSpace.xs,
    paddingVertical: 5,
    borderColor: fColors.ink2,
    backgroundColor: fColors.note,
  },
  stampOuter: {
    padding: 2,
    borderWidth: 1,
    borderRadius: 3,
    borderColor: fColors.ink2,
    backgroundColor: fColors.note,
  },
  stampText: {
    ...fType.labelBold,
    fontSize: 13,
    lineHeight: 16,
    color: fColors.ink2,
  },
  stampPixel: {
    fontFamily: fFonts.pixel,
    fontSize: 12,
  },
});
