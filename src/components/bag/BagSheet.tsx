/**
 * 가방 시트 — 캐릭터 화면 선반에서 아래로부터 올라온다.
 * 별가루·기억석, 아공간 주머니(첫 레벨업 선물), 모은 전리품(3열), 모은 칭호. 전리품을 누르면 위에 설명 카드가 열린다.
 * 같은 칸의 변형은 한 카드에 나란히 놓고(bagGroups.ts), 희귀도는 LootIcon의 고리·둘레로만 보인다. 못 모은 자리는 보이지 않는다.
 * 전리품은 기록 보상이다 — 사라지거나 깎이지 않는다.
 */
import React, { useState } from 'react';
import { Animated, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MODAL_COLUMN, useAppWidth } from '@/components/common/AppColumn';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { PouchSection } from '@/components/reward/PouchSection';
import { KEEP_WORDS } from '@/components/reward/rewardCopy';
import { SheetGrab, useSheetDrag } from '@/components/sheet/SheetGrab';
import type { LootItem } from '@/types';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useTheme } from '@/theme/ThemeContext';
import { josa, lootInTheme, lootRarity, type TitleKey, titleText, toLootId } from '../../../packages/shared/src';

import { formatCount } from './bagData';
import { BAG_COLUMNS, bagGroups, bagRows } from './bagGroups';
import { LOOT_ICON_SIZE, LootIcon } from './LootIcon';
import { CurrencyRow } from './LootShelf';

const SHEET_MAX = '88%';
/** 화면 읽기에만 — 눈으로는 고리·둘레로 본다 */
const RARITY_SPOKEN = { 1: '', 2: ', 조금 드묾', 3: ', 드묾', 4: ', 아주 드묾', 5: ', 아주 드묾' } as const;

function rarityLabel(item: LootItem): string {
  const id = toLootId(item.id);
  return RARITY_SPOKEN[id ? lootRarity(id) : 1];
}

export function BagSheet({
  visible,
  onClose,
  items: owned,
  titleKeys,
  stardust,
  memoryStones,
  freshIds,
}: {
  visible: boolean;
  onClose: () => void;
  items: LootItem[];
  /** 모은 칭호 (칸 또는 옛 칭호 문장) — 지금 테마 문구로 그린다 */
  titleKeys: readonly TitleKey[];
  stardust: number;
  memoryStones: number;
  freshIds: readonly string[];
}) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const column = (useAppWidth() - 2 * fSpace.md - (BAG_COLUMNS - 1) * CELL_GAP) / BAG_COLUMNS;
  const { text } = useTheme();
  const w = text.words;
  const items = owned.map((item) => lootInTheme(item, text));
  const titles = titleKeys.map((key) => titleText(key, text));
  const [selected, setSelected] = useState<LootItem | null>(null);
  const close = () => {
    setSelected(null);
    onClose();
  };
  const drag = useSheetDrag({ visible, onClose: close, reduced });

  return (
    <Modal visible={visible} transparent animationType={reduced ? 'none' : 'slide'} onRequestClose={close}>
      <View style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityRole="button" accessibilityLabel={`${w.bag} 닫기`}>
          <View style={styles.backdrop} />
        </Pressable>
        <Animated.View style={[styles.sheet, MODAL_COLUMN, { paddingBottom: Math.max(insets.bottom, fSpace.md) }, drag.sheetStyle]} accessibilityViewIsModal>
          <SheetGrab drag={drag}>
            <View style={styles.head}>
              <Text style={fType.screenTitle} accessibilityRole="header">
                {w.bag}
              </Text>
              <CurrencyRow stardust={stardust} memoryStones={memoryStones} />
            </View>
          </SheetGrab>

          <ScrollView style={styles.list} contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
            {/* 첫 레벨업 선물을 열었으면 맨 위에 아공간 주머니 (코트·버프권, GAME_SYSTEM 24절) */}
            <PouchSection />
            {selected ? (
              <View style={styles.detail} accessibilityLiveRegion="polite">
                <LootIcon item={selected} size={LOOT_ICON_SIZE} />
                <View style={styles.detailBody}>
                  <Text style={fType.section}>{selected.name}</Text>
                  <Text style={fType.caption} accessibilityLabel={`${selected.quantity}개${rarityLabel(selected)}`}>
                    {selected.quantity}개
                  </Text>
                  <Text style={styles.detailText}>{selected.description}</Text>
                  <Text style={styles.flavor}>{selected.flavorText}</Text>
                  <Text style={fType.caption}>얻는 길: {selected.source}</Text>
                </View>
              </View>
            ) : null}

            <View style={styles.sec}>
              <Text style={fType.section}>모은 {w.loot}</Text>
              <Text style={fType.caption}>{items.length}종</Text>
            </View>
            {items.length === 0 ? (
              <Text style={styles.empty}>
                아직 빈 {josa(w.bag, '이에요', '예요')}. 한 줄을 남기면 {josa(w.loot, '이', '가')} 하나씩 들어와요.
              </Text>
            ) : (
              <View style={styles.grid}>
                {bagRows(bagGroups(items)).map((row) => (
                  <View key={row[0].key} style={styles.row}>
                    {row.map((group) => (
                      <View key={group.key} style={[styles.group, { width: group.span * column + (group.span - 1) * CELL_GAP }]}>
                        {group.items.map((item) => {
                          const on = selected?.id === item.id;
                          return (
                            <Pressable
                              key={item.id}
                              accessibilityRole="button"
                              accessibilityState={{ selected: on }}
                              accessibilityLabel={`${item.name} ${item.quantity}개${rarityLabel(item)}${freshIds.includes(item.id) ? ', 새로 들어옴' : ''}`}
                              accessibilityHint="설명을 펼쳐요"
                              onPress={() => setSelected(on ? null : item)}
                              style={({ pressed }) => [styles.cell, { width: `${100 / group.span}%` }, on && styles.cellOn, pressed && styles.cellPressed]}
                            >
                              <Text style={styles.qty}>×{formatCount(item.quantity)}</Text>
                              {freshIds.includes(item.id) ? <View style={styles.freshDot} /> : null}
                              <LootIcon item={item} size={LOOT_ICON_SIZE} />
                              <Text style={[styles.name, KEEP_WORDS]} numberOfLines={2} lineBreakStrategyIOS="hangul-word">
                                {item.name}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    ))}
                  </View>
                ))}
              </View>
            )}

            {titles.length > 0 ? (
              <>
                <View style={styles.sec}>
                  <Text style={fType.section}>모은 {w.title}</Text>
                  <Text style={fType.caption}>{titles.length}개</Text>
                </View>
                <View style={styles.titles}>
                  {titles.map((t) => (
                    <View key={t} style={styles.title}>
                      <Text style={styles.titleText}>{t}</Text>
                    </View>
                  ))}
                </View>
              </>
            ) : null}
          </ScrollView>
          <FButton label="닫기" tone="line" onPress={close} />
        </Animated.View>
      </View>
    </Modal>
  );
}

const CELL_GAP = fSpace.xs;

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
    gap: fSpace.sm,
    backgroundColor: fColors.paper,
    borderTopLeftRadius: fRadius.card,
    borderTopRightRadius: fRadius.card,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  list: {
    flexGrow: 0,
  },
  listContent: {
    gap: fSpace.sm,
    paddingBottom: fSpace.sm,
  },
  detail: {
    flexDirection: 'row',
    gap: fSpace.sm,
    padding: fSpace.md,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  detailBody: {
    flex: 1,
    gap: fSpace['2xs'],
  },
  detailText: {
    ...fType.bodySm,
    color: fColors.ink2,
  },
  flavor: {
    ...fType.caption,
    color: fColors.ink2,
  },
  sec: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: fSpace['2xs'],
  },
  empty: {
    ...fType.caption,
    paddingVertical: fSpace.md,
  },
  grid: {
    gap: CELL_GAP,
  },
  row: {
    flexDirection: 'row',
    gap: CELL_GAP,
  },
  // 같은 칸의 변형이 함께 든 카드
  group: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    boxShadow: `inset 0 0 0 1px ${fColors.rule}`,
  },
  cell: {
    alignItems: 'center',
    gap: fSpace.xs,
    paddingTop: fSpace.lg,
    paddingBottom: fSpace.sm,
    paddingHorizontal: fSpace['2xs'],
    borderRadius: fRadius.card,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  cellOn: {
    borderColor: fColors.ink,
  },
  cellPressed: {
    backgroundColor: fColors.track,
  },
  qty: {
    position: 'absolute',
    top: fSpace.xs,
    right: fSpace.sm,
    fontFamily: fFonts.figure,
    fontSize: 12,
    color: fColors.ink2,
  },
  freshDot: {
    position: 'absolute',
    top: fSpace.xs + 2,
    left: fSpace.sm,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: fColors.accent,
  },
  name: {
    ...fType.label,
    fontFamily: fFonts.bold,
    textAlign: 'center',
  },
  titles: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: fSpace.xs,
  },
  title: {
    height: 30,
    justifyContent: 'center',
    paddingHorizontal: fSpace.sm,
    borderRadius: fRadius.pill,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  titleText: {
    ...fType.caption,
    color: fColors.ink2,
  },
});
