import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState as RNAppState } from 'react-native';

import { api, ApiError } from '@/api/client';
import { useAppState } from '@/state/AppState';
import {
  applyTutorialMark,
  EMPTY_TUTORIAL,
  isTutorialComplete,
  isTutorialStep,
  isTutorialStepOpen,
  mergeTutorial,
  parseTutorial,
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
 * "나중에"로 접은 것은 이 기기의 설정이다.
 */

const OUTBOX_KEY = 'haru.tutorial.outbox';
const FOLDED_KEY = 'haru.tutorial.folded';

interface Tutorial {
  /** 서버 값 + 이 기기에서 한 것 */
  state: TutorialState;
  /** 프로필과 기기 기록을 다 읽었는지 — 그 전에는 카드·안내를 띄우지 않는다 (끝낸 사람에게 카드가 비치지 않게) */
  ready: boolean;
  /** 여섯 단계를 다 끝냈다 — 옷장이 열린다 */
  completed: boolean;
  /** "나중에"로 접었다 — 안내(말풍선·탭 점)를 멈추고 한 줄로만 보인다 */
  folded: boolean;
  /** 이 단계를 지금 안내하는지 (말풍선·탭 점). 접었거나 다 끝냈으면 늘 false */
  hint: (step: TutorialStep) => boolean;
  /** 이 단계를 끝냈다. 이미 끝낸 단계면 아무것도 안 한다 */
  complete: (step: TutorialStep) => void;
  /** 옷장이 열리는 연출을 봤다 (3단계 옷장이 부른다) */
  seeUnlock: () => void;
  fold: () => void;
  unfold: () => void;
}

const TutorialContext = createContext<Tutorial | null>(null);

function parseOutbox(raw: string | null): TutorialMark[] {
  try {
    const list: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    return list.flatMap((m): TutorialMark[] => {
      if (m?.unlockSeen === true) return [{ unlockSeen: true }];
      return isTutorialStep(m?.step) ? [{ step: m.step }] : [];
    });
  } catch {
    return [];
  }
}

const sameMark = (a: TutorialMark, b: TutorialMark) =>
  'step' in a ? 'step' in b && a.step === b.step : 'unlockSeen' in b;

/** Provider가 다시 올라와도(웹 뒤로 가기, AppState의 세션 스냅숏과 같은 까닭) 이번 실행에서 안 것을 잃지 않게 */
let remembered: TutorialState = EMPTY_TUTORIAL;

export function TutorialProvider({ children }: { children: React.ReactNode }) {
  const { profile, mode } = useAppState();
  /** 이 기기에서 한 것과 서버가 POST에 돌려준 값 */
  const [local, setLocal] = useState<TutorialState>(remembered);
  const [folded, setFolded] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const outbox = useRef<TutorialMark[]>([]);
  const sending = useRef(false);

  // 옛 서버는 profile.tutorial을 보내지 않는다 — 경계에서 한 번 읽는다
  const server = useMemo(() => parseTutorial(profile.tutorial), [profile.tutorial]);
  const state = useMemo(() => mergeTutorial(server, local), [server, local]);
  const completed = isTutorialComplete(state);
  useEffect(() => {
    remembered = state;
  }, [state]);

  const saveOutbox = useCallback(() => {
    AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify(outbox.current)).catch(() => {});
  }, []);

  const flush = useCallback(async () => {
    if (sending.current || outbox.current.length === 0) return;
    sending.current = true;
    try {
      while (outbox.current.length > 0) {
        const mark = outbox.current[0];
        try {
          const res = await api.tutorial(mark);
          setLocal((prev) => mergeTutorial(prev, res.tutorial));
        } catch (error) {
          // 서버가 받지 않는 표시(옛 서버 등)는 버리고, 닿지 못했으면 다음 기회에
          if (!(error instanceof ApiError && error.status === 400)) return;
        }
        outbox.current = outbox.current.slice(1);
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
      const [rawOutbox, rawFolded] = await Promise.all([
        AsyncStorage.getItem(OUTBOX_KEY).catch(() => null),
        AsyncStorage.getItem(FOLDED_KEY).catch(() => null),
      ]);
      if (cancelled) return;
      const stored = parseOutbox(rawOutbox);
      outbox.current = [...stored, ...outbox.current.filter((m) => !stored.some((s) => sameMark(s, m)))];
      const at = new Date().toISOString();
      setLocal((prev) => stored.reduce((s, mark) => applyTutorialMark(s, mark, at), prev));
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
      if (!outbox.current.some((m) => sameMark(m, next))) {
        outbox.current = [...outbox.current, next];
        saveOutbox();
      }
      void flush();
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

  // 다 끝낸 뒤의 축하는 옷장이 열리는 연출(3단계)의 몫이다 — 여기서는 카드만 거둔다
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
