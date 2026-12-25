/**
 * 캐릭터 화면 "최근 전리품" 선반 — 윤슬 아래, 최근에 주운 전리품 몇 개와 별가루·기억석.
 * 선반이나 "가방 열기"를 누르면 가방 전체가 아래에서 시트로 올라온다(BagSheet).
 * 막 들어온 전리품에는 연두 점(연두는 오늘 얻은 것에만 쓴다).
 */
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { useAppWidth } from '@/components/common/AppColumn';
import { Text } from '@/components/common/ScaledText';
import type { LootItem } from '@/types';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useTheme } from '@/theme/ThemeContext';
import { josa, lootInTheme } from '../../../packages/shared/src';

import { formatCount, rarityLabel } from './bagData';
import { CurrencyIcon, LOOT_ICON_SIZE, LootIcon } from './LootIcon';

const COIN = 32;

/** 화면 여백·카드 안쪽·테두리를 뺀 폭에 그림이 몇 개 놓이는지 — 좁은 화면에서 끝 그림이 카드 밖으로 나가지 않게 */
const shelfRoom = (width: number) => Math.floor((width - 4 * fSpace.md - 2) / LOOT_ICON_SIZE);

export function CurrencyRow({ stardust, memoryStones }: { stardust: number; memoryStones: number }) {
  const styles = useFStyles(makeStyles);
  const { currency } = useTheme().text.words;
  return (
    <View
      style={styles.coins}
      accessible
      accessibilityLabel={`${currency.stardust} ${formatCount(stardust)}, ${currency.memoryStones} ${formatCount(memoryStones)}`}
    >
      <View style={styles.coin}>
        <CurrencyIcon kind="stardust" size={COIN} />
        <Text style={styles.coinFig}>{formatCount(stardust)}</Text>
      </View>
      <View style={styles.coin}>
        <CurrencyIcon kind="memoryStones" size={COIN} />
        <Text style={styles.coinFig}>{formatCount(memoryStones)}</Text>
      </View>
    </View>
  );
}

export function LootShelf({
  items: recent,
  freshIds,
  stardust,
  memoryStones,
  onOpen,
}: {
  items: LootItem[];
  freshIds: readonly string[];
  stardust: number;
  memoryStones: number;
  onOpen: () => void;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const { text } = useTheme();
  const w = text.words;
  const items = recent.slice(0, shelfRoom(useAppWidth()));
  const fresh = items.filter((i) => freshIds.includes(i.id)).length;
  const names = items.map((i) => lootInTheme(i, text).name + rarityLabel(i));
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[`최근 ${w.loot}`, ...names, ...(fresh > 0 ? [`새로 들어온 것 ${fresh}개`] : [])].join('. ')}
      accessibilityHint={`${josa(w.bag, '을', '를')} 열어 모은 ${josa(w.loot, '과', '와')} ${josa(w.title, '을', '를')} 모두 봐요`}
      onPress={onOpen}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
    >
      <View style={styles.head}>
        <Text style={fType.section}>최근 {w.loot}</Text>
        <View style={styles.open}>
          <Text style={styles.openText}>{w.bag} 열기</Text>
          <Ionicons name="chevron-forward" size={16} color={fColors.muted} />
        </View>
      </View>
      {items.length > 0 ? (
        <View>
          <View style={styles.items}>
            {items.map((item) => (
              <View key={item.id} style={styles.slot}>
                <LootIcon item={item} size={LOOT_ICON_SIZE} tile={false} />
                {freshIds.includes(item.id) ? <View style={styles.freshDot} /> : null}
              </View>
            ))}
          </View>
          <View style={styles.board} />
        </View>
      ) : (
        <Text style={styles.empty}>한 줄을 남기면 {josa(w.loot, '이', '가')} 하나씩 놓여요</Text>
      )}
      <CurrencyRow stardust={stardust} memoryStones={memoryStones} />
    </Pressable>
  );
}

// 선반 판자 (시안 opt-a-shelf: 칸 아래 얇은 판)
const BOARD_H = 8;

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  card: {
    padding: fSpace.md,
    gap: fSpace.sm,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  pressed: {
    backgroundColor: fColors.track,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  open: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['3xs'],
  },
  openText: {
    ...fType.label,
    color: fColors.muted,
  },
  items: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'flex-end',
  },
  slot: {
    alignItems: 'center',
  },
  freshDot: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: fColors.accent,
    borderWidth: 2,
    borderColor: fColors.card,
  },
  board: {
    height: BOARD_H,
    marginTop: -fSpace['2xs'],
    borderRadius: fRadius.chip,
    backgroundColor: fColors.desk,
  },
  empty: {
    ...fType.caption,
    textAlign: 'center',
    paddingVertical: fSpace.md,
  },
  coins: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: fSpace.lg,
  },
  coin: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['3xs'],
  },
  coinFig: {
    fontFamily: fFonts.figure,
    fontSize: 16,
    color: fColors.ink,
  },
});
