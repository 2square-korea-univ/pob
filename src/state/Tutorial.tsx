import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState as RNAppState } from 'react-native';

import { api, ApiError, loadStoredAccount } from '@/api/client';
import { useAppState } from '@/state/AppState';
import {
  applyTutorialMark,
  EMPTY_TUTORIAL,
  isTutorialComplete,
  isTutorialStepOpen,
  mergeTutorial,
  parsePendingTutorialMarks,
  parseTutorial,
  pendingTutorialMarksFor,
  queueTutorialMark,
  type PendingTutorialMark,
  type TutorialMark,
  type TutorialState,
  type TutorialStep,
} from '../../packages/shared/src';

/**
 * 튜토리얼 "윤슬과 첫 하루" (packages/shared/src/tutorial.ts, docs/GAME_SYSTEM.md 16절).
 *
 * 진행의 정본은 서버 프로필(profile.tutorial)이다. 앱이 판정한 단계는 이 기기에서 바로 끝낸 것으로 보이고,
 * POST /me/tutorial로 보낸다. 못 보낸 것은 기기에 쌓아 두었다가(OUTBOX_KEY) 서버에 다시 닿을 때 보낸다:
 * 단계를 하나 더 끝낼 때, 프로필을 새로 받을 때, 앱이 다시 앞으로 올 때, 다음 실행 때.
 * 쌓아 둔 표시에는 그때의 계정을 적고, 그 계정으로 로그인해 있을 때만 보낸다(PendingTutorialMark) —
 * 로그아웃하거나 다른 계정으로 바꿔도 앞 계정이 한 일이 새 계정으로 가지 않는다. 화면의 진행도 계정이 바뀌면 새 계정 것만 남긴다.
 * "나중에"로 접은 것은 이 기기의 설정이다.
 */

const OUTBOX_KEY = 'haru.tutorial.outbox';
const FOLDED_KEY = 'haru.tutorial.folded';

interface Tutorial {
  /** 서버 값 + 이 기기에서 한 것 */
  state: TutorialState;
  /** 프로필과 기기 기록을 다 읽었는지 — 그 전에는 카드·안내를 띄우지 않는다 (끝낸 사람에게 카드가 비치지 않게) */
  ready: boolean;
  /** 세 단계를 다 끝냈다 — 레벨이 오르고 옷장이 열린다 */
  completed: boolean;
  /** "나중에"로 접었다 — 첫 하루 화면을 저절로 띄우지 않고 안내(말풍선)를 멈춘다. 오늘 탭 한 줄로 다시 연다 */
  folded: boolean;
  /** 이 단계를 지금 안내하는지 (말풍선). 차례인 단계 하나뿐이고, 접었거나 다 끝냈으면 늘 false */
  hint: (step: TutorialStep) => boolean;
  /** 이 단계를 끝냈다. 이미 끝낸 단계면 아무것도 안 한다 */
  complete: (step: TutorialStep) => void;
  /** 옷장이 열리는 연출을 봤다 (3단계 옷장이 부른다) */
  seeUnlock: () => void;
  fold: () => void;
  unfold: () => void;
}

const TutorialContext = createContext<Tutorial | null>(null);

function parseOutbox(raw: string | null): PendingTutorialMark[] {
  try {
    return parsePendingTutorialMarks(raw ? JSON.parse(raw) : []);
  } catch {
    return [];
  }
}

/** 쌓아 둔 표시를 진행에 얹는다 (화면에 바로 보이게) */
const applyPending = (state: TutorialState, pending: readonly PendingTutorialMark[], at: string) =>
  pending.reduce((s, p) => applyTutorialMark(s, p.mark, at), state);

/**
 * Provider가 다시 올라와도(웹 뒤로 가기, AppState의 세션 스냅숏과 같은 까닭) 이번 실행에서 안 것을 잃지 않게.
 * account는 그 진행이 어느 계정 것인지 (아직 모르면 null)
 */
let remembered: { account: string | null; state: TutorialState } = { account: null, state: EMPTY_TUTORIAL };

/** 계정을 지운 뒤 — 지운 계정의 진행을 새 계정이 이어받지 않게 */
export function forgetTutorialMemory() {
  remembered = { account: null, state: EMPTY_TUTORIAL };
}

export function TutorialProvider({ children }: { children: React.ReactNode }) {
  const { profile, mode, refresh } = useAppState();
  /** 이 기기에서 한 것과 서버가 POST에 돌려준 값 — owner 계정의 것 */
  const [local, setLocal] = useState<TutorialState>(remembered.state);
  /** local이 어느 계정 것인지. 서버에 닿은 프로필로 정하고, 아직 모르면 null (처음 닿는 계정이 이어받는다) */
  const owner = useRef<string | null>(remembered.account);
  const [folded, setFolded] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const outbox = useRef<PendingTutorialMark[]>([]);
  const sending = useRef(false);
  // 서버가 첫 하루를 마친 것으로 적는 순간 경험치를 넣는다(레벨업) — 그때 프로필을 새로 받는다
  const serverDone = useRef(false);
  const refreshRef = useRef(refresh);
  useEffect(() => {
    serverDone.current = !!profile.tutorial?.completedAt;
    refreshRef.current = refresh;
  }, [profile.tutorial, refresh]);

  // 옛 서버는 profile.tutorial을 보내지 않는다 — 경계에서 한 번 읽는다
  const server = useMemo(() => parseTutorial(profile.tutorial), [profile.tutorial]);
  const state = useMemo(() => mergeTutorial(server, local), [server, local]);
  const completed = isTutorialComplete(state);
  // 서버에 닿은 프로필이 다른 계정이면, 앞 계정이 이 기기에서 한 것을 화면에서 내린다 (그 계정 대기열은 그대로 둔다)
  const account = mode === 'online' ? profile.id : null;
  useEffect(() => {
    if (!account || owner.current === account) return;
    if (owner.current !== null) {
      setLocal(applyPending(EMPTY_TUTORIAL, pendingTutorialMarksFor(outbox.current, account), new Date().toISOString()));
    }
    owner.current = account;
  }, [account]);
  useEffect(() => {
    remembered = { account: owner.current, state: local };
  }, [local, account]);

  const saveOutbox = useCallback(() => {
    AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify(outbox.current)).catch(() => {});
  }, []);

  const flush = useCallback(async () => {
    if (sending.current || outbox.current.length === 0) return;
    sending.current = true;
    try {
      for (;;) {
        // 지금 토큰의 계정 것(과 계정이 생기기 전에 한 것)만 보낸다. 보내는 사이 계정이 바뀌면 다음 기회에 그 계정 것을
        const signedIn = await loadStoredAccount();
        if (!signedIn) return;
        const next = pendingTutorialMarksFor(outbox.current, signedIn)[0];
        if (!next) return;
        try {
          const res = await api.tutorial(next.mark);
          if (owner.current === null || owner.current === signedIn) {
            setLocal((prev) => mergeTutorial(prev, parseTutorial(res.tutorial)));
            if (res.tutorial.completedAt && !serverDone.current) {
              serverDone.current = true;
              void refreshRef.current();
            }
          }
        } catch (error) {
          // 서버가 받지 않는 표시(옛 서버 등)는 버리고, 닿지 못했으면 다음 기회에
          if (!(error instanceof ApiError && error.status === 400)) return;
        }
        outbox.current = outbox.current.filter((p) => p !== next);
        saveOutbox();
      }
    } finally {
      sending.current = false;
    }
  }, [saveOutbox]);

  // 기기에 쌓인 것 읽기
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [rawOutbox, rawFolded, storedAccount] = await Promise.all([
        AsyncStorage.getItem(OUTBOX_KEY).catch(() => null),
        AsyncStorage.getItem(FOLDED_KEY).catch(() => null),
        loadStoredAccount().catch(() => null),
      ]);
      if (cancelled) return;
      const stored = parseOutbox(rawOutbox);
      outbox.current = outbox.current.reduce((q, p) => queueTutorialMark(q, p.account, p.mark), stored);
      // 화면에는 이 기기의 지금 계정이 쌓아 둔 것만 (다른 계정 것은 그 계정이 돌아올 때까지 그대로 둔다)
      if (owner.current === null) owner.current = storedAccount;
      const mine = pendingTutorialMarksFor(stored, owner.current);
      setLocal((prev) => applyPending(prev, mine, new Date().toISOString()));
      setFolded(rawFolded === '1');
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // 서버에 다시 닿을 만한 때 — 연결이 정해졌을 때, 프로필을 새로 받았을 때, 앱이 앞으로 왔을 때
  useEffect(() => {
    if (loaded && mode !== 'connecting') void flush();
  }, [loaded, mode, profile, flush]);
  useEffect(() => {
    const sub = RNAppState.addEventListener('change', (next) => {
      if (next === 'active') void flush();
    });
    return () => sub.remove();
  }, [flush]);

  const mark = useCallback(
    (next: TutorialMark) => {
      setLocal((prev) => applyTutorialMark(prev, next, new Date().toISOString()));
      // 표시에는 지금 토큰의 계정을 적는다 (아직 계정이 없으면 null — 처음 닿는 계정이 받는다)
      void loadStoredAccount()
        .catch(() => null)
        .then((signedIn) => {
          outbox.current = queueTutorialMark(outbox.current, signedIn, next);
          saveOutbox();
          void flush();
        });
    },
    [flush, saveOutbox],
  );

  const complete = useCallback(
    (step: TutorialStep) => {
      if (state.steps[step]) return;
      mark({ step });
    },
    [state, mark],
  );

  const seeUnlock = useCallback(() => {
    if (!completed || state.unlockSeenAt) return;
    mark({ unlockSeen: true });
  }, [completed, state.unlockSeenAt, mark]);

  // 다 끝낸 순간의 레벨업은 첫 하루 화면, 옷장이 열리는 연출은 오늘 탭의 몫이다
  const ready = loaded && mode !== 'connecting';

  const setFold = useCallback((value: boolean) => {
    setFolded(value);
    (value ? AsyncStorage.setItem(FOLDED_KEY, '1') : AsyncStorage.removeItem(FOLDED_KEY)).catch(() => {});
  }, []);
  const fold = useCallback(() => setFold(true), [setFold]);
  const unfold = useCallback(() => setFold(false), [setFold]);

  const guiding = ready && !folded && !completed;
  const hint = useCallback((step: TutorialStep) => guiding && isTutorialStepOpen(state, step), [guiding, state]);

  const value = useMemo<Tutorial>(
    () => ({ state, ready, completed, folded, hint, complete, seeUnlock, fold, unfold }),
    [state, ready, completed, folded, hint, complete, seeUnlock, fold, unfold],
  );
  return <TutorialContext.Provider value={value}>{children}</TutorialContext.Provider>;
}

export function useTutorial(): Tutorial {
  const ctx = useContext(TutorialContext);
  if (!ctx) throw new Error('useTutorial must be used within TutorialProvider');
  return ctx;
}
