/**
 * 광장 카드 — connect.css "one card recipe": 사진, 제목, 나와 맞는 이유, 쓴 사람, 버튼 하나.
 * 광고도 같은 카드 모양에 "광고" 표를 맨 앞에 단다. 광고만 다른 옷을 입지 않게 일부러 한 가지 틀이다.
 * 글 내용(제목·본문)은 쓴 사람 글 그대로다. 참가 인원·조회수 같은 비교 숫자는 없다.
 */
import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { LineIcon } from '@/components/f/LineIcon';
import { fFonts, fLayout, fRadius, fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import {
  PLAZA_KIND_LABEL,
  type PlazaAd,
  type PlazaMe,
  type PlazaPost,
  hobbyOf,
  plazaArt,
  startsAtOf,
} from '../../../packages/shared/src';

import { HIT_40, KindTag, PhotoFrame, StatePill } from './parts';
import {
  authorLabel,
  daysUntil,
  formatTime,
  formatWhen,
  photoPillLabel,
  placeLabel,
  plazaWhy,
  priceLabel,
  raceDateParts,
  stateLabel,
} from './plazaText';

function photoAlt(post: PlazaPost) {
  return `${post.title} 사진`;
}

function PhotoPill({ post }: { post: PlazaPost }) {
  const label = photoPillLabel(post);
  return label ? <StatePill label={label} onPhoto /> : null;
}

// ── 모임 ──

export function MeetupCard({ post, me, onOpen }: { post: PlazaPost; me: PlazaMe; onOpen: () => void }) {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const kind = PLAZA_KIND_LABEL[post.kind];
  const why = plazaWhy(post, me);
  const when = startsAtOf(post.detail);
  const photo = post.photos[0];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[`${kind}, ${post.title}`, when ? formatWhen(when) : null, placeLabel(post), authorLabel(post), photoPillLabel(post)].filter(Boolean).join(', ')}
      onPress={onOpen}
      style={({ pressed }) => [styles.post, pressed && styles.pressed]}
    >
      <PhotoFrame photo={photo} alt={photoAlt(post)} aspectRatio={photo ? 16 / 10 : 16 / 7} art={plazaArt(post.kind, post.hobbyId)}>
        <KindTag label={`${kind} · ${hobbyOf(post.hobbyId).name}`} />
        <PhotoPill post={post} />
      </PhotoFrame>
      <View style={styles.body}>
        <Text style={styles.h2} accessibilityRole="header">
          {post.title}
        </Text>
        <Text style={styles.meta}>{[when ? formatWhen(when) : null, placeLabel(post)].filter(Boolean).join(', ')}</Text>
        <Text style={styles.excerpt} numberOfLines={2}>
          {post.body}
        </Text>
        {why ? (
          <View style={styles.why}>
            <LineIcon name={why.icon} size={16} color={fColors.focus} />
            <Text style={styles.whyText}>{why.text}</Text>
          </View>
        ) : null}
        <View style={styles.act}>
          <Text style={styles.footText} numberOfLines={1}>
            {post.author.isMine ? '내가 올린 글' : authorLabel(post)}
          </Text>
          <View style={styles.more} importantForAccessibility="no-hide-descendants">
            <Text style={styles.moreText}>자세히 보기</Text>
            <LineIcon name="chev" size={16} color={fColors.ink} />
          </View>
        </View>
      </View>
    </Pressable>
  );
}

// ── 광고 ──

/**
 * 광고는 "광고" 표와 광고주를 맨 앞에 두고, 왜 보이는지를 숨기지 않는다.
 * 누르거나 사는 것은 경험치·능력치와 아무 상관이 없다 — 왜 보이는지를 누르면 그렇게 적어 준다.
 */
export function AdCard({ ad, onOpen, onReport }: { ad: PlazaAd; onOpen: () => void; onReport: () => void }) {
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
        <Pressable accessibilityRole="button" accessibilityLabel="이 광고 신고하기" onPress={onReport} style={styles.adReport}>
          {({ pressed }) => <Text style={[styles.adWhyText, pressed && { color: fColors.ink }]}>신고</Text>}
        </Pressable>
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

function ddayLabel(days: number): { before: string; figure?: string; after?: string } {
  if (days <= 0) return { before: '오늘이에요' };
  return { before: '', figure: String(days), after: '일 남았어요' };
}

/** 대회: 날짜 칸이 그림이다. 카드 전체를 누른다(버튼이 따로 없다). */
export function RaceCard({ post, today, onOpen }: { post: PlazaPost; today: string; onOpen: () => void }) {
  const styles = useFStyles(makeStyles);
  const when = startsAtOf(post.detail) ?? today;
  const date = raceDateParts(when);
  const dd = ddayLabel(daysUntil(when, today));
  const meta = [formatTime(when), placeLabel(post)].filter(Boolean).join(', ');
  const state = stateLabel(post);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[
        `대회, ${post.title}`,
        `${date.figure.replace('.', '월 ')}일 ${date.weekday}, ${meta}`,
        `${dd.before}${dd.figure ?? ''}${dd.after ?? ''}`,
        authorLabel(post),
      ].join(', ')}
      onPress={onOpen}
      style={({ pressed }) => [styles.post, styles.race, pressed && styles.pressed]}
    >
      <View style={styles.raceRow}>
        <View style={styles.date}>
          <Text style={styles.dateFig}>{date.figure}</Text>
          <Text style={styles.dateDay}>{date.weekday}</Text>
        </View>
        <View style={styles.raceInfo}>
          <View style={styles.tags}>
            <KindTag label={`${PLAZA_KIND_LABEL.race} · ${hobbyOf(post.hobbyId).name}`} inline />
            {state ? <StatePill label={state} /> : null}
          </View>
          <Text style={styles.h2}>{post.title}</Text>
          <Text style={styles.meta}>{meta}</Text>
        </View>
      </View>
      <View style={styles.raceFoot}>
        <Text style={styles.footText}>
          {dd.before}
          {dd.figure ? <Text style={styles.ddayFig}>{dd.figure}</Text> : null}
          {dd.after}
        </Text>
        <Text style={styles.footText} numberOfLines={1}>
          {post.author.isMine ? '내가 올린 글' : authorLabel(post)}
        </Text>
      </View>
    </Pressable>
  );
}

// ── 중고·과외 반쪽 카드 ──

export function ListingTile({ post, onOpen }: { post: PlazaPost; onOpen: () => void }) {
  const styles = useFStyles(makeStyles);
  const kind = PLAZA_KIND_LABEL[post.kind];
  const price = priceLabel(post.detail);
  const sub = post.detail.kind === 'lesson' ? post.detail.subject : null;
  const who = post.author.isMine ? '내 글' : authorLabel(post);
  const place = placeLabel(post);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[`${kind}, ${post.title}`, sub, price ? `${price.figure}${price.unit}` : null, who, place, photoPillLabel(post)].filter(Boolean).join(', ')}
      onPress={onOpen}
      style={({ pressed }) => [styles.post, styles.tile, pressed && styles.pressed]}
    >
      <PhotoFrame photo={post.photos[0]} alt={photoAlt(post)} aspectRatio={4 / 5} art={plazaArt(post.kind, post.hobbyId)}>
        <KindTag label={kind} />
        <PhotoPill post={post} />
      </PhotoFrame>
      <View style={styles.tileBody}>
        <Text style={styles.tileTitle} numberOfLines={2}>
          {post.title}
        </Text>
        {sub ? (
          <Text style={styles.tileSub} numberOfLines={1}>
            {sub}
            {post.detail.kind === 'lesson' && post.detail.online ? ' · 온라인' : ''}
          </Text>
        ) : null}
        {price ? (
          <Text style={styles.price}>
            {price.figure}
            {price.unit ? <Text style={styles.priceUnit}>{price.unit}</Text> : null}
          </Text>
        ) : null}
        <View style={styles.whoRow}>
          <Text style={[styles.whoText, styles.whoName]} numberOfLines={1}>
            {who}
          </Text>
          {place ? (
            <Text style={[styles.whoText, styles.whoPlace]} numberOfLines={1}>
              · {place}
            </Text>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

/** 반쪽 카드 둘을 나란히 (.pair). 하나뿐이면 왼쪽 칸만 채운다. */
export function ListingPair({ posts, onOpen }: { posts: PlazaPost[]; onOpen: (post: PlazaPost) => void }) {
  const styles = useFStyles(makeStyles);
  return (
    <View style={styles.pair}>
      {posts.map((post) => (
        <View key={post.id} style={styles.pairCell}>
          <ListingTile post={post} onOpen={() => onOpen(post)} />
        </View>
      ))}
      {posts.length === 1 ? <View style={styles.pairCell} /> : null}
    </View>
  );
}

// 시안에만 있는 치수 (connect.css)
const TITLE_LH = Math.round(19 * 1.3);
const META_LH = 21; // 14 × 1.5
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
  excerpt: {
    ...fType.label,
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
  cardBtn: {
    flexShrink: 0,
  },
  more: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    flexShrink: 0,
  },
  moreText: {
    ...fType.labelBold,
    color: fColors.ink,
  },
  tags: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: fSpace['2xs'],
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
  // 광고주는 줄이지 않고 줄을 바꾼다 — 누구 광고인지는 다 보여야 한다
  adWhoText: {
    ...fType.caption,
    color: fColors.ink2,
    flex: 1,
    minWidth: 0,
  },
  // 누르는 자리는 44인데 줄 높이는 "광고" 표만큼만 차지한다
  adReport: {
    minWidth: fLayout.hit,
    minHeight: fLayout.hit,
    marginVertical: (AD_TAG_LINE - fLayout.hit) / 2,
    alignItems: 'flex-end',
    justifyContent: 'center',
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
    flexShrink: 1,
  },
  ddayFig: {
    ...fType.figure,
    fontSize: 17,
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
  tileSub: {
    ...fType.caption,
    color: fColors.ink2,
  },
  price: {
    ...fType.figure,
    fontSize: 17,
    lineHeight: Math.round(17 * 1.45),
  },
  priceUnit: {
    fontFamily: fFonts.bold,
  },
  // 닉네임이 길면 닉네임을 줄이고 동네는 다 보인다
  whoRow: {
    flexDirection: 'row',
    gap: fSpace['3xs'],
    marginTop: fSpace['2xs'],
  },
  whoText: {
    ...fType.micro,
    color: fColors.ink2,
  },
  whoName: {
    flexShrink: 1,
  },
  whoPlace: {
    flexShrink: 0, // 웹의 기본값은 1
  },
});
