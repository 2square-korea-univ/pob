import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useRef, useState } from 'react';
import {
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { Page } from '@/components/common/Page';
import { SceneStatusBar } from '@/components/hero';
import { KindChips } from '@/components/plaza/KindChips';
import { AdCard, GatheringCard, ListingPair, RaceCard } from '@/components/plaza/PlazaCards';
import { PlazaHeader } from '@/components/plaza/PlazaHeader';
import { StoryCard } from '@/components/plaza/StoryCard';
import { PlazaEmpty, PlazaError, PlazaLoading } from '@/components/plaza/PlazaStates';
import { LineIcon } from '@/components/f/LineIcon';
import { PhotoCredits } from '@/components/plaza/parts';
import {
  PlazaFilter,
  PlazaRow,
  buildRows,
  countByKind,
  rowQuip,
  usePlazaFeed,
  viewOf,
} from '@/components/plaza/usePlazaFeed';
import {
  PLAZA_FEED,
  PLAZA_VIEWS,
  PLAZA_VIEW_LINE,
  PlazaListing,
  PlazaView,
  plazaBasisLine,
  plazaOpeningLine,
} from '@/data/plazaMock';
import { useAppState } from '@/state/AppState';
import { useTutorial } from '@/state/Tutorial';
import { TUTORIAL_SAY } from '@/components/tutorial/tutorialCopy';
import { fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { todayIso } from '@/utils/date';

/** 화면 위에서 40% 줄을 지나는 카드가 윤슬의 말을 가져간다 (시안 connect.html) */
const QUIP_LINE = 0.4;
/** 이보다 위로 올라오면 첫마디로 돌아간다 */
const TOP_SLACK = 24;

const SOON = {
  join: '참가 신청은 곧 열려요. 지금은 둘러보기만 할 수 있어요.',
  race: '대회 접수는 곧 열려요.',
  used: '중고 거래는 곧 열려요.',
  lesson: '과외 연결은 곧 열려요.',
  ad: '광고 페이지는 아직 연결 전이에요.',
  location: '동네 바꾸기는 곧 열려요. 지금은 마포구 근처 소식이에요.',
  hobby: '취미 더하기는 곧 열려요. 기록이 쌓이면 취미도 함께 늘어요.',
} as const;

function isView(v: unknown): v is PlazaView {
  return typeof v === 'string' && (PLAZA_VIEWS as readonly string[]).includes(v);
}

/**
 * 광장 — 내 취미 기록과 이어지는 모임·대회·중고·과외 소식 (시안 F connect.html).
 * 기록 결과에서 "공유 카드 만들기"로 올린 내 이야기(판타지 요약)는 "전체" 맨 위에 보인다.
 * 제목 줄 오른쪽의 작은 윤슬이 화면 가운데를 지나는 카드마다 한마디씩 한다. 광고에는 말을 붙이지 않는다.
 * 지금은 목업이다(src/data/plazaMock.ts). 개발 때는 `/plaza?view=loading|empty|error`나 제목 길게 누르기로 목록 상태를 본다.
 */
export default function PlazaScreen() {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const { heroMood, feedPosts, showToast } = useAppState();
  // 튜토리얼: 윤슬이 카드 하나 눌러 보라고 청하고, 광고가 아닌 카드를 누르면 "광장" 단계 끝
  const tutorial = useTutorial();
  const looked = () => tutorial.complete('plaza');
  const router = useRouter();
  const params = useLocalSearchParams<{ view?: string }>();
  const forced = __DEV__ && isView(params.view) ? params.view : null;
  const { state, reload } = usePlazaFeed(forced);
  const view = viewOf(state);
  const feed = state.status === 'ready' ? state.feed : null;

  const [filter, setFilter] = useState<PlazaFilter>('all');
  // 내가 광장에 올린 이야기 (서버가 sanitize한 요약) — 최근 셋
  const myStories = useMemo(() => feedPosts.filter((p) => p.isMine).slice(0, 3), [feedPosts]);
  const rows = useMemo(() => (feed ? buildRows(feed, filter, myStories) : []), [feed, filter, myStories]);
  const counts = feed && feed.items.length > 0 ? countByKind(feed.items) : null;
  const area = (feed ?? PLAZA_FEED).area;
  const basis = plazaBasisLine((feed ?? PLAZA_FEED).skillIds);
  const today = todayIso();

  // ── 윤슬의 말 ──
  const mood = heroMood.mood;
  const baseLine =
    view !== 'full'
      ? PLAZA_VIEW_LINE[view]
      : tutorial.hint('plaza')
        ? TUTORIAL_SAY.plaza
        : plazaOpeningLine(heroMood);
  const [said, setSaid] = useState<string | null>(null);
  const [hopKey, setHopKey] = useState(0);
  const [seenView, setSeenView] = useState(view);
  if (view !== seenView) {
    setSeenView(view);
    setSaid(null);
  }
  const line = said ?? baseLine;

  /** text가 null이면 첫마디로. 같은 말이면 그대로 둔다. hop이면 윤슬이 한 번 폴짝. */
  const say = (text: string | null, hop: boolean) => {
    if ((text ?? baseLine) === line) return;
    setSaid(text);
    if (hop) setHopKey((n) => n + 1);
  };

  // ── 화면 가운데를 지나는 카드 찾기 ──
  const { height: windowH } = useWindowDimensions();
  const headerH = useRef(0);
  const feedY = useRef(0);
  const rowLayout = useRef(new Map<string, { y: number; h: number }>());

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (view !== 'full') return;
    const y = e.nativeEvent.contentOffset.y;
    if (y < TOP_SLACK) {
      say(null, true);
      return;
    }
    const mark = y + windowH * QUIP_LINE - headerH.current - feedY.current;
    const hit = rows.find((r) => {
      const l = rowLayout.current.get(r.key);
      return !!l && l.y <= mark && l.y + l.h >= mark;
    });
    const quip = hit ? rowQuip(hit) : undefined;
    if (quip) say(quip, true);
  };

  const onListing = (item: PlazaListing) => {
    if (item.quip) say(item.quip, true);
    showToast(SOON[item.kind]);
    looked();
  };

  const renderRow = (row: PlazaRow) => {
    switch (row.type) {
      case 'story':
        return <StoryCard post={row.post} />;
      case 'ad':
        return <AdCard ad={row.ad} onOpen={() => showToast(SOON.ad)} />;
      case 'pair':
        return <ListingPair items={row.items} onPress={onListing} />;
      case 'item':
        return row.item.type === 'race' ? (
          <RaceCard
            item={row.item}
            today={today}
            onPress={() => {
              if (row.item.quip) say(row.item.quip, true);
              showToast(SOON.race);
              looked();
            }}
          />
        ) : (
          <GatheringCard
            item={row.item}
            onAction={() => {
              showToast(SOON.join);
              looked();
            }}
          />
        );
    }
  };

  const cycleView = () => {
    const next = PLAZA_VIEWS[(PLAZA_VIEWS.indexOf(view) + 1) % PLAZA_VIEWS.length];
    router.setParams({ view: next });
  };

  return (
    <Page>
      <PlazaHeader
        area={area}
        mood={mood}
        line={line}
        hopKey={hopKey}
        onGreet={(hi) => say(hi, false)}
        onLocation={() => showToast(SOON.location)}
        onLayout={(e) => {
          headerH.current = e.nativeEvent.layout.height;
        }}
        onDevCycle={__DEV__ ? cycleView : undefined}
      />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.content}
        onScroll={onScroll}
        scrollEventThrottle={32}
      >
        {basis ? (
          <View style={styles.basis}>
            <LineIcon name="spark" size={16} color={fColors.focus} />
            <Text style={styles.basisText}>{basis}</Text>
          </View>
        ) : null}
        <KindChips value={filter} counts={counts} onChange={setFilter} />

        {view === 'loading' ? <PlazaLoading /> : null}
        {view === 'empty' ? (
          <PlazaEmpty areaName={(feed ?? PLAZA_FEED).areaName} onAddHobby={() => showToast(SOON.hobby)} />
        ) : null}
        {view === 'error' ? <PlazaError onRetry={reload} /> : null}
        {view === 'full' && rows.length === 0 ? (
          <PlazaEmpty areaName={(feed ?? PLAZA_FEED).areaName} onAddHobby={() => showToast(SOON.hobby)} />
        ) : null}
        {view === 'full' && rows.length > 0 ? (
          <>
            <View
              style={styles.feed}
              onLayout={(e) => {
                feedY.current = e.nativeEvent.layout.y;
              }}
            >
              {rows.map((row) => (
                <View
                  key={row.key}
                  onLayout={(e) => {
                    rowLayout.current.set(row.key, { y: e.nativeEvent.layout.y, h: e.nativeEvent.layout.height });
                  }}
                >
                  {renderRow(row)}
                </View>
              ))}
            </View>
            <PhotoCredits />
          </>
        ) : null}
      </ScrollView>
      <SceneStatusBar />
    </Page>
  );
}

const makeStyles = ({ fColors, fType }: FLook) => StyleSheet.create({
  scroll: {
    flex: 1,
  },
  content: {
    paddingHorizontal: fSpace.md,
    paddingBottom: fSpace.lg,
  },
  basis: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: fSpace['2xs'],
    marginTop: fSpace.sm,
  },
  basisText: {
    ...fType.caption,
    color: fColors.ink2,
    flexShrink: 1,
  },
  feed: {
    gap: fSpace.md,
    marginTop: fSpace.md,
  },
});
