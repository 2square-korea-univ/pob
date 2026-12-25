import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Linking,
  NativeScrollEvent,
  NativeSyntheticEvent,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { loadStoredAccount } from '@/api/client';
import { plazaApi } from '@/api/plaza';
import { Page } from '@/components/common/Page';
import { Text } from '@/components/common/ScaledText';
import { FButton } from '@/components/f';
import { LineIcon } from '@/components/f/LineIcon';
import { sceneBandHeight, SceneStatusBar, useBanded } from '@/components/hero';
import { KindChips } from '@/components/plaza/KindChips';
import { AdCard, ListingPair, MeetupCard, RaceCard } from '@/components/plaza/PlazaCards';
import { PlazaDoor } from '@/components/plaza/PlazaDoor';
import { PlazaHeader } from '@/components/plaza/PlazaHeader';
import { ConfirmSheet, HobbySheet, RegionSheet, ReportSheet } from '@/components/plaza/PlazaSheets';
import { isTooFast } from '@/components/plaza/plazaMessage';
import { PlazaEmpty, PlazaError, PlazaLoading } from '@/components/plaza/PlazaStates';
import { StoryCard } from '@/components/plaza/StoryCard';
import { PLAZA_VIEWS, type PlazaView, plazaBasisLine, plazaViewLine } from '@/components/plaza/plazaText';
import { REPORT_RECEIVED } from '@/components/plaza/reportForm';
import {
  type PlazaFilter,
  type PlazaRow,
  buildRows,
  countByKind,
  rowQuip,
  usePlazaFeed,
  viewOf,
} from '@/components/plaza/usePlazaFeed';
import { useAppState } from '@/state/AppState';
import { fSpace } from '@/theme/f';
import { useF, useFStyles, type FLook } from '@/theme/surface';
import { useAppTheme } from '@/theme/ThemeContext';
import { todayIso } from '@/utils/date';
import { type HobbyId, type PlazaPost, type PlazaReportReason, type RegionKey, regionName } from '../../../packages/shared/src';

/** 화면 위에서 40% 줄을 지나는 카드가 윤슬의 말을 가져간다 (시안 connect.html) */
const QUIP_LINE = 0.4;
/** 이보다 위로 올라오면 첫마디로 돌아간다 */
const TOP_SLACK = 24;

/**
 * 동네를 한 번 물었던 계정 — "나중에"로 닫으면 앱을 다시 열어도 또 묻지 않는다 (PRODUCT_SPEC 6.4 "처음 열 때 한 번").
 * 다른 계정이면 다시 묻는다. 동네는 제목 줄의 "동네 고르기"로 언제든 고른다.
 */
const REGION_ASKED_KEY = 'haru.plaza.regionAsked';

async function regionAskedBefore(): Promise<boolean> {
  const [asked, account] = await Promise.all([
    AsyncStorage.getItem(REGION_ASKED_KEY).catch(() => null),
    loadStoredAccount().catch(() => null),
  ]);
  return !!account && asked === account;
}

function rememberRegionAsked() {
  loadStoredAccount()
    .then((account) => (account ? AsyncStorage.setItem(REGION_ASKED_KEY, account) : undefined))
    .catch(() => undefined);
}

function isView(v: unknown): v is PlazaView {
  return typeof v === 'string' && (PLAZA_VIEWS as readonly string[]).includes(v);
}

/**
 * 광장 — 사람들이 직접 올린 모임·대회·중고·과외 글 (GET /plaza/feed). 내 동네와 내 기록의 취미에 맞는 글이 먼저 온다.
 * 기록 결과에서 "공유 카드 만들기"로 올린 내 이야기(판타지 요약)는 "전체" 맨 위에 보인다.
 * 제목 줄 오른쪽의 작은 윤슬이 화면 가운데를 지나는 카드마다 한마디씩 한다. 광고에는 말을 붙이지 않는다.
 * 처음 열면 내 동네(시·구)를 한 번 고른다. 개발 때는 `/plaza?view=loading|empty|error`나 제목 길게 누르기로 목록 상태를 본다.
 */
export default function PlazaScreen() {
  return (
    <PlazaDoor>
      <Plaza />
    </PlazaDoor>
  );
}

function Plaza() {
  const styles = useFStyles(makeStyles);
  const { fColors } = useF();
  const { heroMood, feedPosts, skills, showToast, unshareRecord } = useAppState();
  // 튜토리얼: 윤슬이 카드 하나 눌러 보라고 청하고, 광고가 아닌 카드를 누르면 "광장" 단계 끝
  const router = useRouter();
  const params = useLocalSearchParams<{ view?: string }>();
  const forced = __DEV__ && isView(params.view) ? params.view : null;
  const { state, reload } = usePlazaFeed(forced);
  const view = viewOf(state);
  const feed = state.status === 'ready' ? state.feed : null;
  const me = state.feed?.me ?? null;

  // 처음 광장을 열고 동네가 없으면 한 번 묻는다 ("나중에"로 닫을 수 있다)
  const [regionOpen, setRegionOpen] = useState(false);
  const [hobbyOpen, setHobbyOpen] = useState(false);
  // null: 기기에 적어 둔 것을 읽는 중 (그동안은 묻지 않는다)
  const [askedRegion, setAskedRegion] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    void regionAskedBefore().then((asked) => {
      if (alive) setAskedRegion((now) => now ?? asked);
    });
    return () => {
      alive = false;
    };
  }, []);
  if (me && !me.region && askedRegion === false && !forced) {
    setAskedRegion(true);
    setRegionOpen(true);
  }

  // 내 이야기 카드에서 광장에서 내리기 (기록은 일지에 나만 보기로 남는다)
  const [unsharing, setUnsharing] = useState<string | null>(null);
  const [unshareBusy, setUnshareBusy] = useState(false);
  const unshare = async () => {
    if (!unsharing) return;
    setUnshareBusy(true);
    await unshareRecord(unsharing);
    setUnshareBusy(false);
    setUnsharing(null);
  };

  // 광고 신고 — 보내면 서버가 그 광고를 이 사람에게 더 내보내지 않아 목록을 다시 받는다
  const { text: theme } = useAppTheme();
  const [reportingAd, setReportingAd] = useState<string | null>(null);
  const [reportBusy, setReportBusy] = useState(false);
  const [reportProblem, setReportProblem] = useState<string | null>(null);
  const reportAd = (reason: PlazaReportReason) => {
    if (!reportingAd) return;
    setReportBusy(true);
    setReportProblem(null);
    plazaApi.report('ad', reportingAd, reason).then(
      () => {
        setReportBusy(false);
        setReportingAd(null);
        showToast(REPORT_RECEIVED);
        reload();
      },
      (e: unknown) => {
        setReportBusy(false);
        setReportProblem(isTooFast(e) ? theme.plaza.tooFast : '신고를 보내지 못했어요. 잠시 뒤 다시 해 주세요.');
      },
    );
  };

  const [filter, setFilter] = useState<PlazaFilter>('all');
  // 내가 광장에 올린 이야기 (서버가 sanitize한 요약) — 최근 셋
  const myStories = useMemo(() => feedPosts.filter((p) => p.isMine).slice(0, 3), [feedPosts]);
  const rows = useMemo(
    () => (feed ? buildRows(feed.posts, feed.ad, filter, myStories) : []),
    [feed, filter, myStories],
  );
  const counts = feed && feed.posts.length > 0 ? countByKind(feed.posts) : null;
  const area = me?.region ? `${regionName(me.region)} 근처` : '동네 고르기';
  const areaName = me?.region ? regionName(me.region) : '우리 동네';
  const basis = me ? plazaBasisLine(me, skills) : null;
  const today = todayIso();

  // ── 윤슬의 말 ──
  const mood = heroMood.mood;
  const baseLine = plazaViewLine(view, heroMood);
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
  // 장면 띠는 제목 줄보다 길어 목록 맨 위를 덮는다 — 처음 자리에서는 띠 아래부터 보이게 그만큼 띄운다
  const insets = useSafeAreaInsets();
  const banded = useBanded();
  const [bandOverlap, setBandOverlap] = useState(0);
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

  const openPost = (post: PlazaPost) => {
    router.push({ pathname: '/plaza/[id]', params: { id: post.id } });
  };

  const saveRegion = (region: RegionKey) => {
    setRegionOpen(false);
    plazaApi.setMe({ region }).then(reload, () => showToast('동네를 저장하지 못했어요. 다시 골라 주세요.'));
  };
  const saveHobbies = (hobbies: HobbyId[]) => {
    setHobbyOpen(false);
    plazaApi.setMe({ hobbies }).then(reload, () => showToast('취미를 저장하지 못했어요. 다시 골라 주세요.'));
  };

  const renderRow = (row: PlazaRow) => {
    switch (row.type) {
      case 'story':
        return (
          <StoryCard
            post={row.post}
            onUnshare={row.post.adventureId ? () => setUnsharing(row.post.adventureId ?? null) : undefined}
          />
        );
      case 'ad':
        return (
          <AdCard
            ad={row.ad}
            onOpen={() => void Linking.openURL(row.ad.url)}
            onReport={() => setReportingAd(row.ad.id)}
          />
        );
      case 'pair':
        return <ListingPair posts={row.posts} onOpen={openPost} />;
      case 'item':
        return row.post.kind === 'race' ? (
          <RaceCard post={row.post} today={today} onOpen={() => openPost(row.post)} />
        ) : (
          <MeetupCard post={row.post} me={me!} onOpen={() => openPost(row.post)} />
        );
    }
  };

  const cycleView = () => {
    const next = PLAZA_VIEWS[(PLAZA_VIEWS.indexOf(view) + 1) % PLAZA_VIEWS.length];
    router.setParams({ view: next });
  };

  const write = () => router.push('/plaza/write');
  const addHobby = () => setHobbyOpen(true);

  return (
    <Page>
      <PlazaHeader
        area={area}
        mood={mood}
        line={line}
        hopKey={hopKey}
        onGreet={(hi) => say(hi, false)}
        onLocation={() => setRegionOpen(true)}
        onLayout={(e) => {
          headerH.current = e.nativeEvent.layout.height;
          setBandOverlap(Math.max(0, sceneBandHeight(insets.top) - e.nativeEvent.layout.height));
        }}
        onDevCycle={__DEV__ ? cycleView : undefined}
      />
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, banded && { paddingTop: bandOverlap }]}
        onScroll={onScroll}
        scrollEventThrottle={32}
      >
        {basis ? (
          <View style={styles.basis}>
            <LineIcon name="spark" size={16} color={fColors.focus} />
            <Text style={styles.basisText}>{basis}</Text>
          </View>
        ) : null}
        {me?.suspended ? (
          <Text style={styles.suspended}>운영 정책에 따라 지금은 광장에 글을 올릴 수 없어요.</Text>
        ) : (
          <View style={styles.actions}>
            <FButton size="sm" label="글 올리기" icon={<LineIcon name="pen" size={16} color={fColors.onSolid} />} onPress={write} />
            <FButton size="sm" tone="line" label="내 글" onPress={() => router.push('/plaza/mine')} />
          </View>
        )}
        <KindChips value={filter} counts={counts} onChange={setFilter} />

        {view === 'loading' ? <PlazaLoading /> : null}
        {/* 동네 소식이 없어도 내가 올린 이야기는 보인다 (내리기도 여기서) */}
        {view === 'empty' && filter === 'all' && myStories.length > 0 ? (
          <View style={styles.feed}>
            {myStories.map((post) => (
              <StoryCard
                key={post.id}
                post={post}
                onUnshare={post.adventureId ? () => setUnsharing(post.adventureId ?? null) : undefined}
              />
            ))}
          </View>
        ) : null}
        {view === 'empty' || (view === 'full' && rows.length === 0) ? (
          <PlazaEmpty areaName={areaName} onAddHobby={addHobby} onWrite={me?.suspended ? undefined : write} />
        ) : null}
        {view === 'error' ? <PlazaError onRetry={reload} /> : null}
        {view === 'full' && rows.length > 0 ? (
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
        ) : null}
      </ScrollView>
      <SceneStatusBar />
      {me ? (
        <>
          <RegionSheet
            key={`region-${me.region ?? 'none'}-${regionOpen}`}
            visible={regionOpen}
            initial={me.region}
            onDone={saveRegion}
            onClose={() => {
              setRegionOpen(false);
              rememberRegionAsked();
            }}
          />
          <HobbySheet
            key={`hobby-${hobbyOpen}`}
            visible={hobbyOpen}
            record={me.recordHobbies}
            initial={me.hobbies}
            onDone={saveHobbies}
            onClose={() => setHobbyOpen(false)}
          />
        </>
      ) : null}
      <ConfirmSheet
        visible={unsharing !== null}
        title="광장에서 내릴까요?"
        message="광장 카드와 받은 응원이 내려가요. 기록은 일지에 나만 보기로 남고, 경험치는 그대로예요."
        confirmLabel="내리기"
        busy={unshareBusy}
        onConfirm={unshare}
        onClose={() => setUnsharing(null)}
      />
      <ReportSheet
        key={`ad-report-${reportingAd ?? 'none'}`}
        about="ad"
        visible={reportingAd !== null}
        busy={reportBusy}
        problem={reportProblem}
        onSubmit={({ reason }) => reason && reportAd(reason)}
        onClose={() => {
          setReportingAd(null);
          setReportProblem(null);
        }}
      />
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
  suspended: {
    ...fType.caption,
    color: fColors.ink2,
    marginTop: fSpace.sm,
  },
  actions: {
    flexDirection: 'row',
    gap: fSpace.xs,
    marginTop: fSpace.sm,
  },
  feed: {
    gap: fSpace.md,
    marginTop: fSpace.md,
  },
});
