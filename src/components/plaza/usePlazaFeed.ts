/**
 * 광장 목록 불러오기 — 지금은 목업(src/data/plazaMock.ts). API가 생기면 loadPlazaFeed만 바꾼다.
 * 개발 때는 시안처럼 목록 상태를 억지로 고를 수 있다(forced: ?view=loading|empty|error).
 */
import { useEffect, useRef, useState } from 'react';

import {
  PLAZA_FEED,
  PLAZA_KINDS,
  PlazaAd,
  PlazaFeed,
  PlazaItem,
  PlazaKind,
  PlazaListing,
  PlazaView,
  loadPlazaFeed,
} from '@/data/plazaMock';
import type { FeedPost } from '@/types';

export type PlazaFeedState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; feed: PlazaFeed };

function stateFor(forced: PlazaView | null): PlazaFeedState {
  switch (forced) {
    case 'loading':
      return { status: 'loading' };
    case 'error':
      return { status: 'error' };
    case 'empty':
      return { status: 'ready', feed: { ...PLAZA_FEED, items: [], ad: null } };
    default:
      // 목업은 바로 있으니 처음부터 보여 준다 (API가 생기면 처음은 불러오는 중)
      return { status: 'ready', feed: PLAZA_FEED };
  }
}

export function usePlazaFeed(forced: PlazaView | null) {
  const [state, setState] = useState<PlazaFeedState>(() => stateFor(forced));
  const [shownForced, setShownForced] = useState(forced);
  const request = useRef(0);

  if (forced !== shownForced) {
    setShownForced(forced);
    setState(stateFor(forced));
  }

  useEffect(
    () => () => {
      request.current += 1; // 화면을 떠나면 늦게 온 응답은 버린다
    },
    [],
  );

  const reload = () => {
    const id = ++request.current;
    setState({ status: 'loading' });
    loadPlazaFeed().then(
      (feed) => {
        if (id === request.current) setState({ status: 'ready', feed });
      },
      () => {
        if (id === request.current) setState({ status: 'error' });
      },
    );
  };

  return { state, reload };
}

/** 지금 보이는 목록 상태 (윤슬의 말, 출처 줄 보이기) */
export function viewOf(state: PlazaFeedState): PlazaView {
  if (state.status !== 'ready') return state.status;
  return state.feed.items.length === 0 ? 'empty' : 'full';
}

export type PlazaFilter = 'all' | PlazaKind;

export function countByKind(items: PlazaItem[]): Record<PlazaFilter, number> {
  const counts = { all: items.length } as Record<PlazaFilter, number>;
  for (const k of PLAZA_KINDS) counts[k] = items.filter((i) => i.kind === k).length;
  return counts;
}

/** 화면에 한 줄로 놓이는 것: 내 이야기, 카드 한 장, 반쪽 카드 둘, 광고 */
export type PlazaRow =
  | { key: string; type: 'story'; post: FeedPost }
  | { key: string; type: 'item'; item: Exclude<PlazaItem, PlazaListing> }
  | { key: string; type: 'pair'; items: PlazaListing[] }
  | { key: string; type: 'ad'; ad: PlazaAd };

/**
 * 고른 분류로 거르고, 이어진 중고·과외는 둘씩 나란히 묶는다.
 * 광장에 올린 내 이야기(stories, 최근순)는 "전체" 맨 위에.
 * 광고는 "전체"에서만 첫 소식 카드 다음에 한 번 — 분류를 고른 사람에게 끼워 넣지 않는다.
 */
export function buildRows(feed: PlazaFeed, filter: PlazaFilter, stories: readonly FeedPost[] = []): PlazaRow[] {
  const items = filter === 'all' ? feed.items : feed.items.filter((i) => i.kind === filter);
  const rows: PlazaRow[] = [];
  let pending: PlazaListing[] = [];
  const flush = () => {
    if (pending.length > 0) rows.push({ key: pending.map((p) => p.id).join('+'), type: 'pair', items: pending });
    pending = [];
  };
  for (const item of items) {
    if (item.type === 'listing') {
      pending.push(item);
      if (pending.length === 2) flush();
      continue;
    }
    flush();
    rows.push({ key: item.id, type: 'item', item });
  }
  flush();
  if (filter === 'all' && feed.ad && rows.length > 0) {
    rows.splice(1, 0, { key: feed.ad.id, type: 'ad', ad: feed.ad });
  }
  if (filter !== 'all') return rows;
  return [...stories.map((post): PlazaRow => ({ key: `story-${post.id}`, type: 'story', post })), ...rows];
}

/** 내 이야기 카드가 화면 가운데를 지날 때 윤슬의 말 */
const STORY_QUIP = '내 이야기도 광장에 걸렸어!';

/** 이 줄이 화면 가운데를 지날 때 윤슬이 할 말. 나란한 둘은 왼쪽 것(시안: 먼저 걸리는 카드). 광고는 없음. */
export function rowQuip(row: PlazaRow): string | undefined {
  if (row.type === 'ad') return undefined;
  if (row.type === 'story') return STORY_QUIP;
  if (row.type === 'pair') return row.items[0]?.quip;
  return row.item.quip;
}
