/**
 * 광장 목록 불러오기 (GET /plaza/feed). 화면을 다시 볼 때마다 새로 받는다 — 다른 사람이 막 올린 글, 내가 막 신고·차단한 글.
 * 개발 때는 목록 상태를 억지로 고를 수 있다(forced: ?view=loading|empty|error).
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { type PlazaFeedResponse, plazaApi } from '@/api/plaza';
import type { FeedPost } from '@/types';
import {
  PLAZA_KINDS,
  type PlazaAd,
  type PlazaKind,
  type PlazaPost,
} from '../../../packages/shared/src';

import { type PlazaView, plazaQuip } from './plazaText';

export type PlazaFeedState =
  | { status: 'loading'; feed: PlazaFeedResponse | null }
  | { status: 'error'; feed: PlazaFeedResponse | null }
  | { status: 'ready'; feed: PlazaFeedResponse };

export function usePlazaFeed(forced: PlazaView | null) {
  const [state, setState] = useState<PlazaFeedState>({ status: 'loading', feed: null });
  const request = useRef(0);

  const reload = useCallback(() => {
    const id = ++request.current;
    // 이미 본 목록이 있으면 그대로 두고 뒤에서 새로 받는다 (깜박이지 않게)
    setState((s) => (s.feed ? s : { status: 'loading', feed: null }));
    plazaApi.feed().then(
      (feed) => {
        if (id === request.current) setState({ status: 'ready', feed });
      },
      () => {
        if (id === request.current) setState((s) => ({ status: 'error', feed: s.feed }));
      },
    );
  }, []);

  useFocusEffect(reload);

  useEffect(
    () => () => {
      request.current += 1; // 화면을 떠나면 늦게 온 응답은 버린다
    },
    [],
  );

  const shown: PlazaFeedState =
    forced === 'loading'
      ? { status: 'loading', feed: null }
      : forced === 'error'
        ? { status: 'error', feed: null }
        : forced === 'empty' && state.feed
          ? { status: 'ready', feed: { ...state.feed, posts: [], ad: null } }
          : state;

  return { state: shown, reload };
}

/** 지금 보이는 목록 상태 (윤슬의 말) */
export function viewOf(state: PlazaFeedState): PlazaView {
  if (state.status !== 'ready') return state.status;
  return state.feed.posts.length === 0 ? 'empty' : 'full';
}

export type PlazaFilter = 'all' | PlazaKind;

export function countByKind(posts: readonly PlazaPost[]): Record<PlazaFilter, number> {
  const counts = { all: posts.length } as Record<PlazaFilter, number>;
  for (const k of PLAZA_KINDS) counts[k] = posts.filter((p) => p.kind === k).length;
  return counts;
}

/** 화면에 한 줄로 놓이는 것: 내 이야기, 카드 한 장, 반쪽 카드 둘, 광고 */
export type PlazaRow =
  | { key: string; type: 'story'; post: FeedPost }
  | { key: string; type: 'item'; post: PlazaPost }
  | { key: string; type: 'pair'; posts: PlazaPost[] }
  | { key: string; type: 'ad'; ad: PlazaAd };

const isTile = (p: PlazaPost) => p.kind === 'used' || p.kind === 'lesson';

/**
 * 고른 분류로 거르고, 이어진 중고·과외는 둘씩 나란히 묶는다. 차례는 서버가 정한 그대로.
 * 광장에 올린 내 이야기(stories, 최근순)는 "전체" 맨 위에.
 * 광고는 "전체"에서만 첫 소식 카드 다음에 한 번 — 분류를 고른 사람에게 끼워 넣지 않는다.
 */
export function buildRows(
  posts: readonly PlazaPost[],
  ad: PlazaAd | null,
  filter: PlazaFilter,
  stories: readonly FeedPost[] = [],
): PlazaRow[] {
  const shown = filter === 'all' ? posts : posts.filter((p) => p.kind === filter);
  const rows: PlazaRow[] = [];
  let pending: PlazaPost[] = [];
  const flush = () => {
    if (pending.length > 0) rows.push({ key: pending.map((p) => p.id).join('+'), type: 'pair', posts: pending });
    pending = [];
  };
  for (const post of shown) {
    if (isTile(post)) {
      pending.push(post);
      if (pending.length === 2) flush();
      continue;
    }
    flush();
    rows.push({ key: post.id, type: 'item', post });
  }
  flush();
  if (filter === 'all' && ad && rows.length > 0) rows.splice(1, 0, { key: ad.id, type: 'ad', ad });
  if (filter !== 'all') return rows;
  return [...stories.map((post): PlazaRow => ({ key: `story-${post.id}`, type: 'story', post })), ...rows];
}

/** 내 이야기 카드가 화면 가운데를 지날 때 윤슬의 말 */
const STORY_QUIP = '내 이야기도 광장에 걸렸어!';

/** 이 줄이 화면 가운데를 지날 때 윤슬이 할 말. 나란한 둘은 왼쪽 것(먼저 걸리는 카드). 광고는 없음 — 윤슬은 광고를 거들지 않는다. */
export function rowQuip(row: PlazaRow): string | undefined {
  if (row.type === 'ad') return undefined;
  if (row.type === 'story') return STORY_QUIP;
  return plazaQuip(row.type === 'pair' ? row.posts[0] : row.post);
}
