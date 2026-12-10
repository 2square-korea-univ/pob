import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState as RNAppState } from 'react-native';

import { api, ApiError, loadStoredAccount } from '@/api/client';
import { useAppState } from '@/state/AppState';
import { useTutorial } from '@/state/Tutorial';
import type { Quest, QuestBoard } from '../../packages/shared/src';

/**
 * 퀘스트 판 (packages/shared/src/quests.ts, docs/GAME_SYSTEM.md 19절).
 *
 * 판의 정본은 서버다 — 부를 때 서버가 채우고, 달성도 서버가 기록을 받을 때 정한다.
 * 앱은 마지막으로 받은 판을 그 계정 것으로 기기(LAST_KEY)에 두고, 서버에 닿지 못하면 그것을 보여 준다.
 * 다른 계정의 판은 보이지 않는다(튜토리얼 대기열과 같은 원칙). 서버에 닿지 못한 동안 다른 걸로·숨기기는 잠근다.
 */

const LAST_KEY = 'haru.quests.last';

interface Quests {
  /** 보여 줄 판 (진행 중 + 오늘 달성). 튜토리얼 전이거나 아직 받은 적 없으면 빈 배열 */
  quests: Quest[];
  /** 판을 한 번이라도 받았다 (서버나 기기) — 그 전엔 표시를 띄우지 않는다 */
  ready: boolean;
  /** 서버에 닿지 못해 기기에 둔 판을 보여 주는 중 — 다른 걸로·숨기기를 잠근다 */
  stale: boolean;
  swapAvailable: boolean;
  /** 서버에서 판을 다시 받는다 (오늘·캐릭터 화면이 앞으로 올 때) */
  refresh: () => Promise<void>;
  /** 다른 걸로. 됐으면 true */
  swap: (id: string) => Promise<boolean>;
  /** 숨기기. 됐으면 true */
  hide: (id: string) => Promise<boolean>;
  /** 숨기기 되돌리기 (오늘 숨긴 것만). 됐으면 true */
  unhide: (id: string) => Promise<boolean>;
}

const QuestsContext = createContext<Quests | null>(null);

interface Stored {
  account: string;
  board: QuestBoard;
}

function parseStored(raw: string | null): Stored | null {
  try {
    const value = raw ? (JSON.parse(raw) as Partial<Stored>) : null;
    if (!value || typeof value.account !== 'string' || !Array.isArray(value.board?.quests)) return null;
    return value as Stored;
  } catch {
    return null;
  }
}

/** Provider가 다시 올라와도(웹 뒤로 가기 — AppState 세션 스냅숏과 같은 까닭) 이번 실행에서 받은 판을 잃지 않게 */
let remembered: { account: string | null; board: QuestBoard | null } = { account: null, board: null };

/** 계정을 지운 뒤 — 지운 계정의 퀘스트 판을 다음 Provider가 잠깐이라도 그리지 않게 */
export function forgetQuestMemory() {
  remembered = { account: null, board: null };
}

export function QuestsProvider({ children }: { children: React.ReactNode }) {
  const { mode, profile, showToast } = useAppState();
  const tutorial = useTutorial();
  const [board, setBoard] = useState<QuestBoard | null>(remembered.board);
  /** board가 어느 계정 것인지 */
  const owner = useRef<string | null>(remembered.account);
  const [stale, setStale] = useState(false);
  const loading = useRef(false);

  const keep = useCallback((next: QuestBoard, account: string | null) => {
    owner.current = account;
    remembered = { account, board: next };
    setBoard(next);
    setStale(false);
    if (account) AsyncStorage.setItem(LAST_KEY, JSON.stringify({ account, board: next } satisfies Stored)).catch(() => {});
  }, []);

  // 기기에 둔 마지막 판 — 지금 계정 것일 때만
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [raw, account] = await Promise.all([
        AsyncStorage.getItem(LAST_KEY).catch(() => null),
        loadStoredAccount().catch(() => null),
      ]);
      const stored = parseStored(raw);
      if (cancelled || !stored || !account || stored.account !== account || remembered.board) return;
      owner.current = account;
      setBoard(stored.board);
      setStale(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // 서버에 닿은 계정이 바뀌면 앞 계정의 판을 내린다
  const account = mode === 'online' ? profile.id : null;
  useEffect(() => {
    if (account && owner.current && owner.current !== account) {
      owner.current = null;
      remembered = { account: null, board: null };
      setBoard(null);
    }
  }, [account]);

  /** 서버에서 판을 받아 온다. 받을 때가 아니면 null, 닿지 못했으면 'unreached' */
  const load = useCallback(async (): Promise<{ board: QuestBoard; account: string | null } | 'unreached' | null> => {
    if (mode !== 'online' || !tutorial.completed || loading.current) return null;
    loading.current = true;
    try {
      const [next, account] = await Promise.all([api.quests(), loadStoredAccount().catch(() => null)]);
      return { board: next, account };
    } catch {
      return 'unreached';
    } finally {
      loading.current = false;
    }
  }, [mode, tutorial.completed]);

  const apply = useCallback(
    (got: Awaited<ReturnType<typeof load>>) => {
      if (got === 'unreached') setStale(true); // 닿지 못했으면 마지막 판 그대로
      else if (got) keep(got.board, got.account);
    },
    [keep],
  );

  const refresh = useCallback(() => load().then(apply), [load, apply]);

  // 연결이 정해졌을 때, 튜토리얼을 마쳤을 때(서버가 completedAt을 적은 뒤 프로필이 바뀐다), 앱이 앞으로 왔을 때
  const completedAt = profile.tutorial?.completedAt ?? null;
  useEffect(() => {
    void load().then(apply);
  }, [load, apply, completedAt]);
  useEffect(() => {
    const sub = RNAppState.addEventListener('change', (next) => {
      if (next === 'active') void refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  // 서버에 닿지 못한 동안(오프라인)은 기기에 둔 판이다
  const shownStale = stale || mode === 'offline';

  const act = useCallback(
    async (run: () => Promise<QuestBoard>): Promise<boolean> => {
      if (mode !== 'online' || shownStale) {
        showToast('연결되면 바꿀 수 있어요');
        return false;
      }
      try {
        const [next, signedIn] = await Promise.all([run(), loadStoredAccount().catch(() => null)]);
        keep(next, signedIn);
        return true;
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          showToast(error.message); // 서버가 다정한 안내 문구를 내려준다 (오늘은 이미 하나 바꿨어요 등)
          void refresh();
        } else {
          showToast('지금은 바꾸지 못했어요. 잠시 뒤에 다시 해 주세요');
        }
        return false;
      }
    },
    [mode, shownStale, keep, refresh, showToast],
  );

  const swap = useCallback((id: string) => act(() => api.swapQuest(id)), [act]);
  const hide = useCallback((id: string) => act(() => api.hideQuest(id)), [act]);
  const unhide = useCallback((id: string) => act(() => api.unhideQuest(id)), [act]);

  const value = useMemo<Quests>(() => {
    // 서버에 닿지 못한 채 켜지면 앱은 기기 데모 프로필이라 튜토리얼이 처음 상태로 보인다.
    // 그래도 이 계정이 서버에서 받아 둔 판(서버가 튜토리얼 뒤에만 준다)이면 보여 준다
    const open = !!board && !board.locked && (tutorial.completed || shownStale);
    return {
      quests: open ? board.quests : [],
      ready: open,
      stale: shownStale,
      swapAvailable: open && board.swapAvailable && !shownStale,
      refresh,
      swap,
      hide,
      unhide,
    };
  }, [tutorial.completed, board, shownStale, refresh, swap, hide, unhide]);

  return <QuestsContext.Provider value={value}>{children}</QuestsContext.Provider>;
}

export function useQuests(): Quests {
  const ctx = useContext(QuestsContext);
  if (!ctx) throw new Error('useQuests must be used within QuestsProvider');
  return ctx;
}
