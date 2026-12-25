/**
 * 옷장 — 테마 고르기 시트. 캐릭터 화면 이름 줄 옆 옷장 버튼과, 튜토리얼 뒤 오늘 화면에 놓인 옷장에서 올라온다.
 * 테마 카드(그 테마 옷의 윤슬, 이름)를 누르면 아래에서 미리 입어 본다: 지금 모습의 윤슬과 무대,
 * 한 줄 소개, 내 직업·능력치·가방이 어떤 이름이 되는지. 미리보기는 잠긴 테마도 된다.
 * 갈아입으면 시트가 내려간 뒤 윤슬이 깜박이며 옷을 바꾼다. 숫자(레벨·능력치·개수)는 그대로다.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Animated, Image, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { CurrencyIcon, LootIcon } from '@/components/bag/LootIcon';
import { MODAL_COLUMN } from '@/components/common/AppColumn';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { Ornament } from '@/components/common/Ornament';
import { LineIcon } from '@/components/f/LineIcon';
import { Hero } from '@/components/hero';
import { SheetGrab, useSheetDrag } from '@/components/sheet/SheetGrab';
import type { LootItem } from '@/types';
import { useAppState } from '@/state/AppState';
import { useWinter } from '@/state/Winter';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { getThemePack, THEME_LOOKS, type ThemePack } from '@/theme/packs';
import { preloadScenes } from '@/theme/sceneArt';
import { sceneTimeNow } from '@/theme/sceneClock';
import { ThemePreview, useAppTheme, useAvatarPack } from '@/theme/ThemeContext';
import {
  classNameFor,
  isThemeReady,
  lootInTheme,
  type LootSlot,
  sceneLightOf,
  type StatKey,
  THEME_ACCESS,
  THEME_IDS,
  themedLoot,
  type ThemeId,
} from '../../../packages/shared/src';

import { useWardrobeGate } from './useWardrobeGate';
import { ChoiceRow, WinterEditor } from './WinterEditor';
import { callWinterSprite } from './WinterFigure';

const SECTIONS = [['winter', '겨울옷'], ['themes', '테마']] as const;

/** 시트가 다 내려간 뒤에 갈아입는다 — 윤슬이 옷을 바꾸는 깜박임이 화면에서 보이게 */
const SHEET_OUT_MS = 320;
/** 미리 볼 능력치 이름 */
const STAT_SAMPLE: readonly StatKey[] = ['health', 'intellect', 'emotion'];
/** 가방이 비었을 때 미리 볼 칸 */
const EMPTY_BAG_SAMPLE: readonly LootSlot[] = ['rain', 'meal', 'rest'];
/** 카드 윤슬: 640을 나누어떨어지는 크기 */
const CARD_HERO = 64;

/** 앱에서 고를 수 있는 테마: 글·그림 묶음이 다 있는 것 (THEME_IDS 차례) */
const THEMES: readonly ThemeId[] = THEME_IDS.filter((id) => isThemeReady(id) && !!THEME_LOOKS[id]);

export function WardrobeSheet({
  visible,
  onClose,
  intro,
}: {
  visible: boolean;
  onClose: () => void;
  /** 튜토리얼 뒤 처음 여는 옷장 — 닫기가 "지금은 ○○ 그대로"가 된다 */
  intro?: boolean;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors, fType } = useF();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const { ready, scope, worn, saving } = useWinter();
  const close = () => { if (!saving) onClose(); };
  const drag = useSheetDrag({ visible, onClose: close, reduced });
  const { profile, heroMood, changeTheme, showToast } = useAppState();
  const { open, owned: ownedIds } = useWardrobeGate();
  const current = useAppTheme();

  const [selected, setSelected] = useState<ThemeId>(profile.themeId);
  const [section, setSection] = useState<'winter' | 'themes'>(intro ? 'themes' : 'winter');
  // 열 때마다 지금 입은 옷부터 보여 준다
  const [wasVisible, setWasVisible] = useState(visible);
  const [opened, setOpened] = useState(0);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      setOpened((n) => n + 1);
      setSelected(profile.themeId);
      setSection(intro ? 'themes' : 'winter');
    }
  }

  useEffect(() => { if (visible) callWinterSprite(); }, [visible]);

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // 입은 옷(첫 레벨업 코트)은 테마를 바꿔 입어 봐도 그대로
  const preview = getThemePack(selected, current.outfit);
  const wearing = selected === profile.themeId;
  const owned = ownedIds.includes(selected);
  // 입을 수 있는 옷을 고르면 그 테마 장면을 미리 풀어 둔다 — 갈아입는 순간 장면이 윤슬과 같이 바뀌게
  useEffect(() => {
    if (visible && owned && !wearing) void preloadScenes(preview.look, sceneLightOf(sceneTimeNow()));
  }, [visible, owned, wearing, preview]);

  const wear = () => {
    onClose();
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void changeTheme(preview.id).then((ok) => {
        if (ok) {
          showToast(`${preview.text.name} 옷으로 갈아입었어요. 모은 ${preview.text.words.loot}도 새 이름으로 보여요`);
        }
      });
    }, SHEET_OUT_MS);
  };

  const lockedLabel = THEME_ACCESS[selected] === 'paid' ? '준비 중인 옷이에요' : '튜토리얼을 마치면 열려요';

  return (
    <Modal visible={visible} transparent animationType={reduced ? 'none' : 'slide'} onRequestClose={close}>
      <View style={styles.root}>
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityRole="button" accessibilityLabel="옷장 닫기">
          <View style={styles.backdrop} />
        </Pressable>
        <Animated.View testID="wardrobe-sheet" style={[styles.sheet, MODAL_COLUMN, { paddingBottom: Math.max(insets.bottom, fSpace.md) }, drag.sheetStyle]} accessibilityViewIsModal>
          <SheetGrab drag={drag}>
            <View style={styles.head}>
              <Text style={fType.screenTitle} accessibilityRole="header">
                옷장
              </Text>
              <View style={styles.sections}>
                <ChoiceRow tabs label="옷장" options={SECTIONS} selected={section} onChange={(s) => { if (!saving) setSection(s); }} />
              </View>
            </View>
          </SheetGrab>

          {ready ? (
            <WinterEditor
              key={`${scope}/${opened}`}
              shown={section === 'winter'}
              // 오프라인으로 켜면 첫 하루를 마쳤는지 모른다. 이미 입고 있으면 마친 사람이다
              unlocked={open || !!worn}
              onClose={onClose}
            />
          ) : section === 'winter' ? <FButton label="닫기" onPress={close} tone="line" /> : null}
          {section === 'winter' ? null : (
            <>
              <ScrollView style={styles.list} contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
                <Text style={styles.headNote}>레벨과 능력치, 모은 개수는 그대로예요. 이름과 그림만 바뀌어요.</Text>
                {open ? null : (
                  <View style={styles.locked}>
                    <LineIcon name="lock" size={16} color={fColors.ink2} />
                    <View style={styles.lockedBody}>
                      <Text style={styles.lockedTitle}>튜토리얼을 마치면 열려요</Text>
                      <Text style={styles.lockedText}>미리 입어 보기는 지금도 돼요</Text>
                    </View>
                  </View>
                )}

                <View style={styles.cards} accessibilityRole="radiogroup">
                  {THEMES.map((id) => (
                    <ThemeCard
                      key={id}
                      pack={getThemePack(id, current.outfit)}
                      on={id === selected}
                      wearing={id === profile.themeId}
                      locked={!ownedIds.includes(id)}
                      onPress={() => setSelected(id)}
                    />
                  ))}
                </View>

                <ThemePreview themeId={selected}>
                  <Preview
                    preview={preview}
                    current={current}
                    wearing={wearing}
                    mood={heroMood.mood}
                    level={profile.level}
                    inventory={profile.inventory}
                  />
                </ThemePreview>
              </ScrollView>

              <View style={styles.actions}>
                {wearing ? (
                  <FButton label="지금 입은 옷이에요" tone="line" disabled />
                ) : owned ? (
                  <FButton label={`${preview.text.name} 옷으로 갈아입기`} onPress={wear} />
                ) : (
                  <FButton label={lockedLabel} tone="line" disabled />
                )}
                <FButton
                  label={intro ? `지금은 ${current.text.name} 그대로` : '닫기'}
                  tone="line"
                  size="sm"
                  onPress={onClose}
                />
              </View>
            </>
          )}
        </Animated.View>
      </View>
    </Modal>
  );
}

function ThemeCard({
  pack,
  on,
  wearing,
  locked,
  onPress,
}: {
  pack: ThemePack;
  on: boolean;
  wearing: boolean;
  locked: boolean;
  onPress: () => void;
}) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const { look } = useAvatarPack(pack);
  const state = wearing ? '입는 중' : locked ? '잠김' : null;
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      accessibilityLabel={`${pack.text.name}${state ? `, ${state}` : ''}`}
      accessibilityHint="미리 입어 봐요"
      onPress={onPress}
      style={({ pressed }) => [styles.card, on && styles.cardOn, pressed && styles.cardPressed]}
    >
      <Image
        source={look.hero.lively}
        style={styles.cardHero}
        resizeMode="contain"
        fadeDuration={0}
        accessibilityIgnoresInvertColors
      />
      <Text style={styles.cardName} numberOfLines={1}>
        {pack.text.name}
      </Text>
      <View style={styles.cardState}>
        {wearing ? (
          <Text style={styles.wearing}>입는 중</Text>
        ) : locked ? (
          <LineIcon name="lock" size={14} color={fColors.muted} />
        ) : null}
      </View>
    </Pressable>
  );
}

/** 미리 입어 보기 — ThemePreview 안이라 윤슬·전리품·재화 그림이 그 테마다 */
function Preview({
  preview,
  current,
  wearing,
  mood,
  level,
  inventory,
}: {
  preview: ThemePack;
  current: ThemePack;
  wearing: boolean;
  mood: Parameters<typeof Hero>[0]['mood'];
  level: number;
  inventory: LootItem[];
}) {
  const styles = useFStyles(makeStyles);
  const { fType } = useF();
  const now = current.text;
  const next = preview.text;
  /** 지금 이름 → 이 옷의 이름 (지금 입은 옷이면 이름만) */
  const swap = (from: string, to: string) => (wearing || from === to ? to : `${from} → ${to}`);
  const sample: LootItem[] =
    inventory.length > 0
      ? [...inventory].sort((a, b) => b.quantity - a.quantity).slice(0, 3)
      : EMPTY_BAG_SAMPLE.map((slot) => themedLoot(slot, 0, next));

  return (
    <View style={styles.preview} accessibilityLiveRegion="polite">
      <Hero mood={mood} size={160} stageHeight={184} />
      <View style={styles.previewHead}>
        <Text style={fType.heading} accessibilityRole="header">
          {next.name}
        </Text>
        <Text style={styles.blurb}>{next.blurb}</Text>
        <Ornament style={styles.previewOrnament} />
      </View>

      <View style={styles.rows}>
        <Text style={styles.rowLabel}>{wearing ? '지금 옷' : '이 옷을 입으면'}</Text>
        <Text style={styles.rowValue}>
          <Text style={styles.lv}>Lv {level}</Text> {swap(classNameFor(now, level), classNameFor(next, level))}
        </Text>
        <View style={styles.chips}>
          {STAT_SAMPLE.map((key) => (
            <View key={key} style={styles.chip}>
              <Text style={styles.chipText}>{swap(now.stats[key], next.stats[key])}</Text>
            </View>
          ))}
        </View>
        <View style={styles.loot}>
          {sample.map((item) => {
            const named = lootInTheme(item, next);
            return (
              <View key={item.id} style={styles.lootCell} accessible accessibilityLabel={named.name}>
                <LootIcon item={item} size={64} />
                <Text style={styles.lootName} numberOfLines={2}>
                  {named.name}
                </Text>
                {item.quantity > 0 ? <Text style={styles.qty}>×{item.quantity}</Text> : null}
              </View>
            );
          })}
        </View>
        <View style={styles.chips}>
          <View style={styles.chip}>
            <CurrencyIcon kind="stardust" size={20} />
            <Text style={styles.chipText}>{swap(now.words.currency.stardust, next.words.currency.stardust)}</Text>
          </View>
          <View style={styles.chip}>
            <CurrencyIcon kind="memoryStones" size={20} />
            <Text style={styles.chipText}>
              {swap(now.words.currency.memoryStones, next.words.currency.memoryStones)}
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
}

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
    maxHeight: '92%',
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
    gap: fSpace.sm,
  },
  sections: { width: '60%' },
  headNote: {
    ...fType.caption,
  },
  list: {
    flexGrow: 0,
  },
  listContent: {
    gap: fSpace.sm,
    paddingBottom: fSpace['2xs'],
  },
  locked: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
    paddingVertical: fSpace.xs,
    paddingHorizontal: fSpace.sm,
    borderRadius: fRadius.chip,
    backgroundColor: fColors.track,
  },
  lockedBody: {
    flexShrink: 1,
  },
  lockedTitle: {
    ...fType.labelBold,
  },
  lockedText: {
    ...fType.label,
    color: fColors.ink2,
  },
  cards: {
    flexDirection: 'row',
    gap: fSpace.xs,
  },
  card: {
    flex: 1,
    alignItems: 'center',
    gap: fSpace['2xs'],
    paddingTop: fSpace.sm,
    paddingBottom: fSpace.xs,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  cardOn: {
    borderWidth: 2,
    borderColor: fColors.ink,
  },
  cardPressed: {
    backgroundColor: fColors.track,
  },
  cardHero: {
    width: CARD_HERO,
    height: CARD_HERO,
  },
  cardName: {
    ...fType.labelBold,
  },
  cardState: {
    height: 20,
    justifyContent: 'center',
  },
  wearing: {
    ...fType.micro,
    color: fColors.ink,
    fontFamily: fFonts.bold,
  },
  preview: {
    gap: fSpace.sm,
    paddingBottom: fSpace.sm,
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
    overflow: 'hidden',
  },
  previewOrnament: {
    marginTop: fSpace['2xs'],
  },
  previewHead: {
    alignItems: 'center',
    gap: fSpace['2xs'],
    paddingHorizontal: fSpace.md,
  },
  blurb: {
    ...fType.bodySm,
    color: fColors.ink2,
    textAlign: 'center',
  },
  rows: {
    gap: fSpace.xs,
    paddingHorizontal: fSpace.md,
  },
  rowLabel: {
    ...fType.caption,
  },
  rowValue: {
    ...fType.bodyBold,
  },
  lv: {
    fontFamily: fFonts.figure,
    fontSize: 14,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: fSpace.xs,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
    minHeight: 32,
    paddingHorizontal: fSpace.sm,
    borderRadius: fRadius.pill,
    backgroundColor: fColors.paper,
    borderWidth: 1,
    borderColor: fColors.rule,
  },
  chipText: {
    ...fType.label,
    color: fColors.ink,
  },
  loot: {
    flexDirection: 'row',
    gap: fSpace.xs,
  },
  lootCell: {
    flex: 1,
    alignItems: 'center',
    gap: fSpace['2xs'],
  },
  lootName: {
    ...fType.label,
    fontFamily: fFonts.bold,
    textAlign: 'center',
  },
  qty: {
    fontFamily: fFonts.figure,
    fontSize: 12,
    color: fColors.ink2,
  },
  actions: {
    gap: fSpace.xs,
  },
});
