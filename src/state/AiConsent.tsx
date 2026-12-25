import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState as RNAppState, Keyboard } from 'react-native';

import { aiConsentApi } from '@/api/aiConsent';
import { loadStoredAccount } from '@/api/client';
import { useAppState } from '@/state/AppState';
import type { AiConsentScope, AiConsentView } from '../../packages/shared/src';

import { askThen, type ConsentChoice, type ConsentNote, type SaveResult, type SendingConsent } from './aiConsentFlow';
import { createConsentKeeper, type KnownConsent } from './aiConsentKeeper';

/**
 * 외부 AI로 보내기 전에 묻기 (packages/shared/src/aiConsent.ts, docs/PRIVACY_AND_SAFETY.md 11절).
 *
 * 여기는 화면에 잇기만 한다 — 언제 묻는지는 aiConsentFlow.ts, 상태와 저장은 aiConsentKeeper.ts. 상태는 계정이 정해질
 * 때와 앱이 다시 앞으로 올 때 새로 받고, 받지 못했으면 묻지 않고 보낸다. 쓰는 글에는 그때의 동의를 싣고, 없으면 없는 대로
 * 간다 — 그 글은 외부로 나가지 않는다. 오프라인 대기열(기록·계획)은 여기를 거치지 않는다. 다시 보낼 때 물으면 지난 일을
 * 뜬금없이 묻게 된다. 쌓인 글은 쓸 때의 동의를 지닌 채 간다.
 */

interface AiConsentContextValue {
  /** 지금 계정의 상태. 아직 받지 못했으면 null */
  view: AiConsentView | null;
  /** 이 기기에서 거절했는데 서버에 아직 저장하지 못한 것 */
  unsaved: readonly AiConsentScope[];
  /**
   * 기록을 보내기 바로 앞에서 부른다. 물어야 하면 시트를 띄우고 답을 기다린다 (셀카는 SelfieFlow가 제 화면에서 묻는다).
   * 답하지 않고 닫았으면 null — 보내지 않는다
   */
  askBefore: (scope: 'record') => Promise<SendingConsent | null>;
  /** 이 계정이 지금 쓰는 글에 실을 동의 — 묻지 않고 쌓는 것(계획 이름)이 쓴다 */
  consentOf: (account: string | null) => string | null;
  /** 동의를 저장한다. view는 저장된 뒤에 바뀐다 */
  agree: (scope: AiConsentScope) => Promise<SaveResult>;
  /** 거절하거나 끈다 — view는 바로 거절이 되고, 저장하지 못했으면 될 때까지 다시 저장한다 */
  refuse: (scope: AiConsentScope) => Promise<SaveResult>;
  refresh: () => Promise<AiConsentView | null>;
  /** 서버에 닿지 못할 때 기기에 적힌 답으로 본 상태. 끄기만 할 수 있다 */
  onDevice: () => Promise<KnownConsent | null>;
  /** 오프라인이면 서버에 다시 닿아 본 뒤 받는다 ("다시 불러오기") */
  reload: () => Promise<AiConsentView | null>;
}

interface Question {
  scope: AiConsentScope;
  /** 답을 저장하는 중 */
  busy: boolean;
  note: ConsentNote | null;
}

interface QuestionContextValue {
  /** 지금 묻는 것 (ConsentSheet가 그린다) */
  question: Question | null;
  choose: (choice: ConsentChoice) => void;
}

const ConsentContext = createContext<AiConsentContextValue | null>(null);
const QuestionContext = createContext<QuestionContextValue | null>(null);

export function AiConsentProvider({ children }: { children: React.ReactNode }) {
  const { account: owner, mode, reconnect } = useAppState();
  const account = mode === 'online' ? owner : null;
  /** 켜자마자 보낸 첫 기록은 계정을 받기 전에 online이 된다 */
  const connecting = mode === 'connecting' || (mode === 'online' && owner === null);
  /** 받은 상태와 그 계정 — 계정이 바뀌면 앞 계정 것은 보이지 않는다 */
  const [known, setKnown] = useState<KnownConsent | null>(null);
  const [keeper] = useState(() =>
    createConsentKeeper({ api: aiConsentApi, storage: AsyncStorage, storedAccount: loadStoredAccount, onKnown: setKnown }),
  );
  useEffect(() => {
    void keeper.setAccount(account, connecting);
  }, [keeper, account, connecting]);
  useEffect(() => {
    const sub = RNAppState.addEventListener('change', (state) => {
      if (state === 'active') void keeper.refresh();
    });
    return () => sub.remove();
  }, [keeper]);
  const reload = useCallback(() => keeper.reload(reconnect), [keeper, reconnect]);

  // ── 묻기 ──
  const [question, setQuestion] = useState<Question | null>(null);
  /** 지금 답을 기다리는 한 건. 닫거나 끝나면 비운다 */
  const waiting = useRef<{ leave: () => void; pick: ((choice: ConsentChoice) => void) | null } | null>(null);

  const choose = useCallback((choice: ConsentChoice) => {
    const asked = waiting.current;
    if (!asked) return;
    if (choice === 'close') {
      asked.leave();
      waiting.current = null;
      setQuestion(null);
    }
    asked.pick?.(choice);
    asked.pick = null;
  }, []);
  // 앱이 새로 올라오면(다른 계정으로 들어감) 묻던 것은 답 없이 끝난다
  useEffect(() => () => choose('close'), [choose]);

  const askBefore = useCallback(
    async (scope: 'record'): Promise<SendingConsent | null> => {
      const { account: asker, view } = await keeper.beforeSending();
      choose('close'); // 먼저 묻던 것이 있으면 답 없이 닫는다 — 시트는 한 장이다
      let leave = () => {};
      const left = new Promise<void>((resolve) => (leave = resolve));
      const asked: NonNullable<typeof waiting.current> = { leave, pick: null };
      waiting.current = asked;
      const answer = await askThen({
        view,
        scope,
        left,
        choose: (note) => {
          Keyboard.dismiss();
          setQuestion({ scope, busy: false, note });
          return new Promise((resolve) => {
            asked.pick = resolve;
          });
        },
        agree: () => {
          setQuestion({ scope, busy: true, note: null });
          return keeper.agree(scope);
        },
        refuse: () => void keeper.refuse(scope, asker),
      });
      if (waiting.current === asked) {
        waiting.current = null;
        setQuestion(null);
      }
      return answer === 'cancel' ? null : { consent: keeper.consentOf(asker), agreedHere: answer === 'agreed' };
    },
    [keeper, choose],
  );

  const now = known && known.account === account ? known : null;
  const value = useMemo(
    () => ({
      view: now?.view ?? null,
      unsaved: now?.unsaved ?? [],
      askBefore,
      consentOf: keeper.consentOf,
      agree: keeper.agree,
      refuse: (scope: AiConsentScope) => keeper.refuse(scope),
      refresh: keeper.refresh,
      onDevice: keeper.onDevice,
      reload,
    }),
    [now, askBefore, keeper, reload],
  );
  const asking = useMemo(() => ({ question, choose }), [question, choose]);
  return (
    <ConsentContext.Provider value={value}>
      <QuestionContext.Provider value={asking}>{children}</QuestionContext.Provider>
    </ConsentContext.Provider>
  );
}

export function useAiConsent(): AiConsentContextValue {
  const value = useContext(ConsentContext);
  if (!value) throw new Error('useAiConsent는 AiConsentProvider 안에서만 쓴다');
  return value;
}

/** 지금 묻는 것 — 시트(ConsentSheet)와, 묻는 동안 "보내는 중"을 보이지 않으려는 화면이 쓴다 */
export function useConsentQuestion(): QuestionContextValue {
  const value = useContext(QuestionContext);
  if (!value) throw new Error('useConsentQuestion은 AiConsentProvider 안에서만 쓴다');
  return value;
}
