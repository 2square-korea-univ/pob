/**
 * 광장 카드 — connect.css "one card recipe": 사진, 제목, 나와 맞는 이유, 사람, 버튼 하나.
 * 광고도 같은 카드 모양에 "광고" 표를 맨 앞에 단다. 광고만 다른 옷을 입지 않게 일부러 한 가지 틀이다.
 */
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { FButton, GainChip } from '@/components/f';
import {
  PLAZA_KIND_LABEL,
  PlazaAd,
  PlazaGathering,
  PlazaListing,
  PlazaRace,
  daysUntil,
  formatWhen,
  formatWon,
  raceDateParts,
} from '@/data/plazaMock';
import { LineIcon } from '@/components/f/LineIcon';
import { fFonts, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';

import {
  Avatar,
  AvatarMore,
  AvatarStack,
  HIT_40,
  KindTag,
  PhotoFrame,
} from './parts';

// ── 모임 ──

export function GatheringCard({ item, onAction }: { item: PlazaGathering; onAction: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const kind = PLAZA_KIND_LABEL[item.kind];
  const more = Math.max(0, item.total - item.people.length);
  return (
    <View style={styles.post}>
      {item.photo ? (
        <PhotoFrame photo={item.photo} aspectRatio={16 / 10} fallbackIcon="spark">
          <KindTag label={kind} />
        </PhotoFrame>
      ) : null}
      <View style={styles.body}>
        {item.photo ? null : <KindTag label={kind} inline />}
        <Text style={styles.h2} accessibilityRole="header">
          {item.title}
        </Text>
        <Text style={styles.meta}>
          {formatWhen(item.startsAt)}, {item.place}
          {item.detail ? `\n${item.detail}` : ''}
        </Text>
        <View style={styles.why}>
          <LineIcon name={item.why.icon} size={16} color={fColors.focus} />
          <Text style={styles.whyText}>{item.why.text}</Text>
        </View>
        <View style={styles.people} accessible accessibilityLabel={`${item.peopleNoun} ${item.total}명`}>
          {item.people.slice(0, 3).map((p) => (
            <View key={p.name} style={styles.person}>
              <Avatar name={p.name} stat={p.stat} />
              <Text style={styles.personName}>{p.name}</Text>
              {p.role ? <Text style={styles.personRole}>{p.role}</Text> : null}
            </View>
          ))}
          {more > 0 ? (
            <View style={styles.person}>
              <AvatarMore count={more} />
              <Text style={styles.personMore}>함께해요</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.act}>
          <View
            style={styles.gains}
            accessible
            accessibilityLabel={`참가하면 오르는 값: ${item.gains.map((g) => g.label).join(', ')}`}
          >
            {item.gains.map((g) => (
              <GainChip key={g.label} size="sm" label={g.label} stat={g.stat} />
            ))}
          </View>
          <FButton
            size="sm"
            label={item.action.label}
            tone={item.action.tone ?? 'line'}
            onPress={onAction}
            accessibilityLabel={`${item.title}, ${item.action.label}`}
            style={styles.cardBtn}
          />
        </View>
      </View>
    </View>
  );
}

// ── 광고 ──

/**
 * 광고는 "광고" 표와 광고주를 맨 앞에 두고, 왜 보이는지를 숨기지 않는다.
 * 누르거나 사는 것은 경험치·능력치와 아무 상관이 없다 — 왜 보이는지를 누르면 그렇게 적어 준다.
 */
export function AdCard({ ad, onOpen }: { ad: PlazaAd; onOpen: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const [whyOpen, setWhyOpen] = useState(false);
  return (
    <View style={[styles.post, styles.ad]}>
      <View style={styles.adWho}>
        <View style={styles.adTag}>
          <Text style={styles.adTagText}>광고</Text>
        </View>
        <Text style={styles.adWhoText}>{ad.advertiser}</Text>
      </View>
      <View style={styles.adRow}>
        <View style={styles.brand} aria-hidden>
          <Text style={styles.brandText}>{ad.brandMark}</Text>
        </View>
        <View style={styles.adInfo}>
          <Text style={styles.adTitle} accessibilityRole="header">
            {ad.title}
          </Text>
          <Text style={styles.meta}>{ad.meta}</Text>
        </View>
      </View>
      <View style={styles.adFoot}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: whyOpen }}
          accessibilityHint="이 광고가 왜 보이는지 펼쳐요"
          hitSlop={HIT_40}
          onPress={() => setWhyOpen((v) => !v)}
          style={styles.adWhy}
        >
          {({ pressed }) => <Text style={[styles.adWhyText, pressed && { color: fColors.ink }]}>{ad.why}</Text>}
        </Pressable>
        <FButton
          size="sm"
          tone="line"
          label={ad.cta}
          onPress={onOpen}
          accessibilityLabel={`광고, ${ad.advertiser} ${ad.cta}`}
          style={styles.cardBtn}
        />
      </View>
      {whyOpen ? (
        <Text style={styles.adWhyDetail} accessibilityLiveRegion="polite">
          {ad.whyDetail}
        </Text>
      ) : null}
    </View>
  );
}

// ── 대회 ──

function deadlineLabel(days: number): { before: string; figure?: string; after?: string } {
  if (days < 0) return { before: '접수가 끝났어요' };
  if (days === 0) return { before: '오늘 접수 마감이에요' };
  return { before: '접수 마감까지 ', figure: String(days), after: '일' };
}

/** 대회: 날짜 칸이 그림이다. 카드 전체를 누른다(버튼이 따로 없다). */
export function RaceCard({ item, today, onPress }: { item: PlazaRace; today: string; onPress: () => void }) {
  const styles = useFStyles(makeStyles);
  const date = raceDateParts(item.date);
  const dl = deadlineLabel(daysUntil(item.closesOn, today));
  const partyLine = item.party.length > 0 ? `파티원 ${item.party.length}명이 접수했어요` : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        `대회, ${item.title}`,
        `${date.figure.replace('.', '월 ')}일 ${date.weekday}, ${item.meta}`,
        `${dl.before}${dl.figure ?? ''}${dl.after ?? ''}`,
        partyLine,
      ]
        .filter(Boolean)
        .join(', ')}
      onPress={onPress}
      style={({ pressed }) => [styles.post, styles.race, pressed && styles.pressed]}
    >
      <View style={styles.raceRow}>
        <View style={styles.date}>
          <Text style={styles.dateFig}>{date.figure}</Text>
          <Text style={styles.dateDay}>{date.weekday}</Text>
        </View>
        <View style={styles.raceInfo}>
          <KindTag label={PLAZA_KIND_LABEL.race} inline />
          <Text style={styles.h2}>{item.title}</Text>
          <Text style={styles.meta}>{item.meta}</Text>
        </View>
      </View>
      <View style={styles.raceFoot}>
        <Text style={styles.footText}>
          {dl.before}
          {dl.figure ? <Text style={styles.ddayFig}>{dl.figure}</Text> : null}
          {dl.after}
        </Text>
        {partyLine ? (
          <View style={styles.party}>
            <AvatarStack people={item.party} />
            <Text style={styles.footText}>{partyLine}</Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

// ── 중고·과외 반쪽 카드 ──

export function ListingTile({ item, onPress }: { item: PlazaListing; onPress: () => void }) {
  const styles = useFStyles(makeStyles);
  const kind = PLAZA_KIND_LABEL[item.kind];
  const price = formatWon(item.price);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${kind}, ${item.title}, ${price}원, ${item.who.label}`}
      onPress={onPress}
      style={({ pressed }) => [styles.post, styles.tile, pressed && styles.pressed]}
    >
      <PhotoFrame photo={item.photo} aspectRatio={4 / 5} fallbackIcon={item.kind === 'used' ? 'tag' : 'cap'}>
        <KindTag label={kind} />
      </PhotoFrame>
      <View style={styles.tileBody}>
        <Text style={styles.tileTitle}>{item.title}</Text>
        <Text style={styles.price}>
          {price}
          <Text style={styles.priceUnit}>원</Text>
        </Text>
        <View style={styles.who}>
          <Avatar name={item.who.name} stat={item.who.stat} small />
          <Text style={styles.whoText} numberOfLines={1}>
            {item.who.label}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

/** 반쪽 카드 둘을 나란히 (.pair). 하나뿐이면 왼쪽 칸만 채운다. */
export function ListingPair({
  items,
  onPress,
}: {
  items: PlazaListing[];
  onPress: (item: PlazaListing) => void;
}) {
  const styles = useFStyles(makeStyles);
  return (
    <View style={styles.pair}>
      {items.map((item) => (
        <View key={item.id} style={styles.pairCell}>
          <ListingTile item={item} onPress={() => onPress(item)} />
        </View>
      ))}
      {items.length === 1 ? <View style={styles.pairCell} /> : null}
    </View>
  );
}

// 시안에만 있는 치수 (connect.css)
const TITLE_LH = Math.round(19 * 1.3);
const META_LH = 21; // 14 × 1.5
const PEOPLE_MIN_W = 48;
const ROLE_SIZE = 11;
const BLOCK = 76; // 대회 날짜 칸
const BRAND = 64;
const BLOCK_RADIUS = 14;
const AD_TAG_LINE = 22;

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  post: {
    borderRadius: fRadius.card,
    backgroundColor: fColors.card,
    borderWidth: 1,
    borderColor: fColors.rule,
    overflow: 'hidden',
  },
  pressed: {
    backgroundColor: fColors.track,
  },
  body: {
    gap: fSpace.xs,
    padding: fSpace.md,
  },
  h2: {
    ...fType.heading,
    lineHeight: TITLE_LH,
    letterSpacing: 0,
  },
  meta: {
    ...fType.label,
    lineHeight: META_LH,
    color: fColors.ink2,
  },
  why: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
  },
  whyText: {
    ...fType.caption,
    fontFamily: fFonts.bold,
    color: fColors.ink,
    flexShrink: 1,
  },
  people: {
    flexDirection: 'row',
    gap: fSpace.md,
    marginTop: fSpace['2xs'],
  },
  person: {
    alignItems: 'center',
    gap: fSpace['3xs'],
    minWidth: PEOPLE_MIN_W,
  },
  personName: {
    fontFamily: fFonts.bold,
    fontSize: 13,
    lineHeight: Math.round(13 * 1.3),
    color: fColors.ink,
  },
  personRole: {
    fontFamily: fFonts.body,
    fontSize: ROLE_SIZE,
    lineHeight: Math.round(ROLE_SIZE * 1.3),
    color: fColors.muted,
  },
  personMore: {
    fontFamily: fFonts.body,
    fontSize: 13,
    lineHeight: Math.round(13 * 1.3),
    color: fColors.muted,
  },
  act: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: fSpace.xs,
    marginTop: fSpace['2xs'],
    paddingTop: fSpace.sm,
    borderTopWidth: 1,
    borderTopColor: fColors.rule,
  },
  gains: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    flexShrink: 1,
    gap: fSpace['2xs'],
  },
  cardBtn: {
    flexShrink: 0,
  },
  // 광고
  ad: {
    gap: fSpace.sm,
    padding: fSpace.md,
  },
  adWho: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  adTag: {
    paddingHorizontal: fSpace.xs,
    borderRadius: fRadius.pill,
    borderWidth: 1,
    borderColor: fColors.muted,
  },
  adTagText: {
    fontFamily: fFonts.bold,
    fontSize: 12,
    lineHeight: AD_TAG_LINE,
    color: fColors.ink,
  },
  adWhoText: {
    ...fType.caption,
    color: fColors.ink2,
  },
  adRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.sm,
  },
  brand: {
    width: BRAND,
    height: BRAND,
    borderRadius: BLOCK_RADIUS,
    backgroundColor: fColors.solid,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandText: {
    fontFamily: fFonts.bold,
    fontSize: 14,
    color: fColors.onSolid,
  },
  adInfo: {
    flex: 1,
    minWidth: 0,
  },
  adTitle: {
    ...fType.subheading,
    lineHeight: Math.round(17 * 1.3),
  },
  adFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: fSpace.sm,
  },
  adWhy: {
    minHeight: 40,
    justifyContent: 'center',
    flexShrink: 1,
  },
  adWhyText: {
    ...fType.caption,
    textDecorationLine: 'underline',
  },
  adWhyDetail: {
    ...fType.caption,
    color: fColors.ink2,
  },
  // 대회
  race: {
    gap: fSpace.sm,
    padding: fSpace.md,
  },
  raceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.sm,
  },
  raceInfo: {
    flex: 1,
    minWidth: 0,
    alignItems: 'flex-start',
    gap: fSpace['3xs'],
  },
  date: {
    width: BLOCK,
    height: BLOCK,
    borderRadius: BLOCK_RADIUS,
    backgroundColor: fColors.solid,
    alignItems: 'center',
    justifyContent: 'center',
    gap: fSpace['3xs'],
  },
  dateFig: {
    ...fType.figure,
    fontSize: 24,
    lineHeight: 24,
    color: fColors.onSolid,
  },
  dateDay: {
    fontFamily: fFonts.body,
    fontSize: 12,
    lineHeight: Math.round(12 * 1.45),
    color: fColors.accentOnSolid,
  },
  raceFoot: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: fSpace.xs,
    paddingTop: fSpace.sm,
    borderTopWidth: 1,
    borderTopColor: fColors.rule,
  },
  footText: {
    ...fType.caption,
    color: fColors.ink2,
  },
  ddayFig: {
    ...fType.figure,
    fontSize: 17,
  },
  party: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace.xs,
  },
  // 반쪽 카드
  pair: {
    flexDirection: 'row',
    gap: fSpace.sm,
  },
  pairCell: {
    flex: 1,
    minWidth: 0,
  },
  tile: {
    flex: 1,
  },
  tileBody: {
    gap: fSpace['2xs'],
    padding: fSpace.sm,
  },
  tileTitle: {
    fontFamily: fFonts.bold,
    fontSize: 15,
    lineHeight: Math.round(15 * 1.35),
    color: fColors.ink,
  },
  price: {
    ...fType.figure,
    fontSize: 17,
    lineHeight: Math.round(17 * 1.45),
  },
  priceUnit: {
    fontFamily: fFonts.bold,
  },
  who: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
    marginTop: fSpace['2xs'],
  },
  whoText: {
    ...fType.micro,
    color: fColors.ink2,
    flexShrink: 1,
  },
});
