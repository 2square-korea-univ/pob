import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState as RNAppState } from 'react-native';

import { api, type ApiError, loadStoredAccount } from '@/api/client';
import { useAiConsent } from '@/state/AiConsent';
import { refusalUnsaved } from '@/state/aiConsentKeeper';
import { useAppState } from '@/state/AppState';
import { isRejected } from '@/state/consent';
import type { AdventureResult } from '@/types';
import {
  applyPlanOps,
  parsePendingPlanOps,
  pendingPlanOpsFor,
  planRecordLine,
  planRecordTags,
  queuePlanOp,
  type NewPlan,
  type PendingPlanOp,
  type Plan,
  type PlanCheckResult,
  type PlanOp,
  type PlanPatch,
  type QuestTouch,
} from '../../packages/shared/src';

import { type PlansStatus, shownPlansStatus } from './planStatus';

/**
 * 계획 탭의 계획 (docs/API_SPEC.md "계획", packages/shared/src/plan.ts).
 *
 * 정본은 서버(GET /me/plans)다. 저장·바꾸기·지우기는 화면에 바로 보이고 서버로 보낸다. 서버에 닿지 못한 것은
 * 기기에 쌓아 두었다가(OUTBOX_KEY) 다시 보낸다 — 튜토리얼 대기열(Tutorial.tsx)과 같게 그때의 계정을 적고,
 * 그 계정으로 로그인해 있을 때만 보낸다: 하나 더 쌓을 때, 서버에 닿았을 때, 앱이 다시 앞으로 올 때, 다음 실행 때.
 * 묻기 답도 같다 — 결과 화면 없이 다시 보낼 때는 서버가 바로 나만 보기로 저장한다(autoSave, 떠나면 저장과 같다).
 * 마지막으로 받은 목록은 계정별로 기기에 적어 두고(CACHE_KEY) 서버에 닿지 못할 때 보여 준다.
 */

const OUTBOX_KEY = 'haru.plan.outbox';
const CACHE_KEY = 'haru.plan.cache';

/**
 * loading: 처음 받는 중 · ready · error: 받지 못함(적어 둔 목록이 있으면 그것)
 * · offline: 오프라인 (적어 둔 목록), 또는 불러온 뒤 보내려다 닿지 못해 못 보낸 것이 남음
 */
export type { PlansStatus };

export type CheckOutcome =
  | { kind: 'generated'; adventure: AdventureResult }
  /** 이미 남긴 기록에 이었다 — 계획에 걸린 퀘스트가 움직였으면 그것 */
  | { kind: 'linked'; quests: QuestTouch[]; bonusXp: number }
  | { kind: 'skipped' }
  | { kind: 'queued' }
  | { kind: 'already' }
  /** 외부 AI로 보내도 되는지 묻는 시트를 답 없이 닫았다 — 아무것도 보내지 않았고 계획은 묻기 전 그대로 */
  | { kind: 'cancelled' }
  | { kind: 'failed'; message: string };

interface Plans {
  status: PlansStatus;
  /** 서버 목록 + 아직 못 보낸 것 (날짜·시작 순) */
  plans: Plan[];
  /** 아직 서버에 못 보낸 것이 있는 계획 */
  unsent: ReadonlySet<string>;
  /** from~to 계획을 받는다 (탭에 올 때마다) */
  load: (from: string, to: string) => Promise<void>;
  add: (input: Omit<NewPlan, 'id'>) => Plan;
  update: (id: string, patch: PlanPatch) => void;
  remove: (id: string) => void;
  /** 끝난 계획 묻기 답. 그대로 했어·바꿔서 했어로 새 기록이 생기면 결과 화면에 띄울 결과를 돌려준다 */
  check: (id: string, result: PlanCheckResult, text?: string) => Promise<CheckOutcome>;
}

const PlansContext = createContext<Plans | null>(null);

interface Cache {
  account: string;
  plans: Plan[];
}

/** 앱이 정하는 계획 id (UUID v4 모양 — 서버가 uuid로 검사한다) */
function newPlanId(): string {
  const hex = (n: number) => Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${'89ab'[Math.floor(Math.random() * 4)]}${hex(3)}-${hex(12)}`;
}

function upsert(list: readonly Plan[], plan: Plan): Plan[] {
  return list.some((p) => p.id === plan.id) ? list.map((p) => (p.id === plan.id ? plan : p)) : [...list, plan];
}

function opPlanId(op: PlanOp): string {
  return op.kind === 'create' ? op.plan.id : op.id;
}

export function PlansProvider({ children }: { children: React.ReactNode }) {
  const { mode, profile, openServerResult, refresh } = useAppState();
  const { askBefore, consentOf } = useAiConsent();
  /** 기기에 적힌 계정 (서버에 닿기 전·오프라인) */
  const [storedAccount, setStoredAccount] = useState<string | null>(null);
  /** 지금 화면의 계정 — 서버에 닿은 프로필, 아직 모르면 기기에 적힌 계정 */
  const account = mode === 'online' ? profile.id : storedAccount;
  const accountRef = useRef(account);
  useEffect(() => {
    accountRef.current = account;
  }, [account]);

  /** 서버 목록과 그것이 어느 계정 것인지 — 계정이 바뀌면 앞 계정 것은 보이지 않는다 (그 계정 대기열은 그대로) */
  const [server, setServer] = useState<{ account: string | null; plans: Plan[]; status: PlansStatus }>({
    account: null,
    plans: [],
    status: 'loading',
  });
  /** 못 보낸 것 — 화면용 상태와 보내기용 ref를 함께 고친다 */
  const [queue, setQueue] = useState<PendingPlanOp[]>([]);
  const outbox = useRef<PendingPlanOp[]>([]);
  const [loaded, setLoaded] = useState(false);
  const range = useRef<{ from: string; to: string } | null>(null);
  /** 보내려다 서버에 닿지 못했다 — 불러온 뒤 연결이 끊겨도 계획 탭이 오프라인 안내를 띄우게 (planStatus) */
  const [unreached, setUnreached] = useState(false);

  const setOutbox = useCallback((next: PendingPlanOp[]) => {
    outbox.current = next;
    setQueue(next);
    AsyncStorage.setItem(OUTBOX_KEY, JSON.stringify(next)).catch(() => {});
  }, []);

  const saveCache = useCallback((owner: string | null, plans: Plan[]) => {
    if (!owner) return;
    const cache: Cache = { account: owner, plans };
    AsyncStorage.setItem(CACHE_KEY, JSON.stringify(cache)).catch(() => {});
  }, []);

  const readCache = useCallback(async (owner: string | null): Promise<Plan[] | null> => {
    if (!owner) return null;
    try {
      const raw = await AsyncStorage.getItem(CACHE_KEY);
      const cache = raw ? (JSON.parse(raw) as Cache) : null;
      return cache?.account === owner && Array.isArray(cache.plans) ? cache.plans : null;
    } catch {
      return null;
    }
  }, []);

  /** 서버 응답을 그 계정 목록에 붙인다 (지운 것은 뺀다) */
  const applySent = useCallback(
    (owner: string | null, op: PlanOp, plan: Plan | null) => {
      setServer((prev) => {
        if (prev.account !== owner) return prev;
        const plans = op.kind === 'delete' ? prev.plans.filter((p) => p.id !== op.id) : plan ? upsert(prev.plans, plan) : prev.plans;
        saveCache(owner, plans);
        return { ...prev, plans };
      });
    },
    [saveCache],
  );

  const send = useCallback(async (op: PlanOp, owner: string): Promise<{ plan: Plan | null; recorded: boolean }> => {
    switch (op.kind) {
      case 'create':
        return { plan: (await api.createPlan(op.plan)).plan, recorded: false };
      case 'update':
        return { plan: (await api.updatePlan(op.id, op.patch)).plan, recorded: false };
      case 'delete':
        await api.deletePlan(op.id);
        return { plan: null, recorded: false };
      case 'check': {
        const consent = (await refusalUnsaved(AsyncStorage, owner)) ? null : (op.consent ?? null);
        const res = await api.checkPlan(op.id, { result: op.result, text: op.text, autoSave: true, consent, agreedHere: op.agreedHere });
        return { plan: res.plan, recorded: !!res.generated };
      }
    }
  }, []);

  /** 지금 토큰 계정의 못 보낸 것을 차례로 보낸다. 보내는 중에 쌓인 것도 이어서 보낸다 */
  const sendAll = useCallback(async () => {
    let recorded = false;
    try {
      for (;;) {
        const signedIn = await loadStoredAccount().catch(() => null);
        if (!signedIn) return;
        const next = pendingPlanOpsFor(outbox.current, signedIn)[0];
        if (!next) return;
        try {
          const sent = await send(next.op, signedIn);
          applySent(signedIn, next.op, sent.plan);
          setUnreached(false);
          recorded ||= sent.recorded;
        } catch (error) {
          if (!isRejected(error)) {
            setUnreached(true); // 닿지 못했다 — 다음 기회에
            return;
          }
        }
        setOutbox(outbox.current.filter((p) => p !== next));
      }
    } finally {
      // 대기열의 답이 기록을 남겼다 — 일지·모습·프로필을 서버 값으로
      if (recorded) void refresh();
    }
  }, [send, applySent, setOutbox, refresh]);

  /** 보내는 중이면 그 보내기가 끝날 때까지 기다린다 (같은 것을 두 번 보내지 않게) */
  const flushing = useRef<Promise<void> | null>(null);
  const flush = useCallback((): Promise<void> => {
    if (outbox.current.length === 0) return Promise.resolve();
    if (!flushing.current) {
      flushing.current = sendAll().finally(() => {
        flushing.current = null;
      });
    }
    return flushing.current;
  }, [sendAll]);

  const enqueue = useCallback(
    (op: PlanOp) => {
      setOutbox(queuePlanOp(outbox.current, accountRef.current, op));
      void flush();
    },
    [flush, setOutbox],
  );

  // 기기에 쌓인 대기열과 계정 읽기
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [raw, stored] = await Promise.all([
        AsyncStorage.getItem(OUTBOX_KEY).catch(() => null),
        loadStoredAccount().catch(() => null),
      ]);
      if (cancelled) return;
      let parsed: PendingPlanOp[] = [];
      try {
        parsed = parsePendingPlanOps(raw ? JSON.parse(raw) : []);
      } catch {
        parsed = [];
      }
      // 읽는 사이 쌓인 것은 뒤에
      setOutbox(outbox.current.reduce((q, p) => queuePlanOp(q, p.account, p.op), parsed));
      setStoredAccount(stored);
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [setOutbox]);

  // 서버에 다시 닿을 만한 때 — 연결이 정해졌을 때, 앱이 앞으로 왔을 때
  useEffect(() => {
    if (loaded && mode !== 'connecting') void flush();
  }, [loaded, mode, flush]);
  useEffect(() => {
    const sub = RNAppState.addEventListener('change', (next) => {
      if (next === 'active') void flush();
    });
    return () => sub.remove();
  }, [flush]);

  const load = useCallback(
    async (from: string, to: string) => {
      range.current = { from, to };
      if (mode === 'connecting') return; // 연결이 정해지면 화면이 다시 부른다
      const owner = account;
      if (mode === 'offline') {
        const cached = await readCache(owner);
        setServer({ account: owner, plans: cached ?? [], status: 'offline' });
        return;
      }
      setServer((prev) =>
        prev.account === owner ? { ...prev, status: prev.status === 'ready' ? 'ready' : 'loading' } : { account: owner, plans: [], status: 'loading' },
      );
      try {
        await flush(); // 못 보낸 것부터 — 받은 목록이 그것을 담고 있게
        const res = await api.listPlans(from, to);
        if (range.current?.from !== from || range.current?.to !== to) return;
        setServer({ account: owner, plans: res.plans, status: 'ready' });
        setUnreached(false);
        saveCache(owner, res.plans);
      } catch {
        const cached = await readCache(owner);
        setServer((prev) => ({
          account: owner,
          plans: prev.account === owner && prev.plans.length ? prev.plans : (cached ?? []),
          status: 'error',
        }));
      }
    },
    [mode, account, flush, readCache, saveCache],
  );

  const mine = server.account === account;
  const serverPlans = useMemo(() => (mine ? server.plans : []), [mine, server.plans]);
  const ops = useMemo(() => pendingPlanOpsFor(queue, account).map((p) => p.op), [queue, account]);
  const status: PlansStatus = mine ? shownPlansStatus(server.status, unreached, ops.length) : 'loading';
  const plans = useMemo(() => applyPlanOps(serverPlans, ops, new Date().toISOString()), [serverPlans, ops]);
  const unsent = useMemo(() => new Set(ops.map(opPlanId)), [ops]);

  const add = useCallback(
    (input: Omit<NewPlan, 'id'>) => {
      // 옮긴 계획은 이름을 쓸 때의 동의를 이미 지니고 온다 (movedPlan)
      const plan: NewPlan = { consent: consentOf(accountRef.current), ...input, id: newPlanId() };
      enqueue({ kind: 'create', plan });
      return applyPlanOps([], [{ kind: 'create', plan }], new Date().toISOString())[0];
    },
    [enqueue, consentOf],
  );

  const update = useCallback(
    (id: string, patch: PlanPatch) =>
      enqueue({ kind: 'update', id, patch: patch.title === undefined ? patch : { ...patch, consent: consentOf(accountRef.current) } }),
    [enqueue, consentOf],
  );
  const remove = useCallback((id: string) => enqueue({ kind: 'delete', id }), [enqueue]);

  const check = useCallback(
    async (id: string, result: PlanCheckResult, text?: string): Promise<CheckOutcome> => {
      const plan = plans.find((p) => p.id === id);
      if (!plan) return { kind: 'failed', message: '계획을 찾을 수 없어요.' };
      // 못 했어는 기록을 만들지 않는다. 대기열(sendAll)이 나중에 보낼 때는 묻지 않고, 지금의 답이 그대로 따라간다
      const sending = result === 'skipped' ? { consent: null, agreedHere: false } : await askBefore('record');
      if (!sending) return { kind: 'cancelled' };
      const { consent, agreedHere } = sending;
      const queueIt = (): CheckOutcome => {
        enqueue({ kind: 'check', id, result, ...(text ? { text } : {}), ...(consent ? { consent } : {}), ...(agreedHere ? { agreedHere } : {}) });
        return result === 'skipped' ? { kind: 'skipped' } : { kind: 'queued' };
      };
      if (mode === 'offline') return queueIt();
      // 이 계획의 못 보낸 것(오프라인에서 만든 계획 등)부터 보낸다 — 못 보내면 답도 대기열로
      await flush();
      if (pendingPlanOpsFor(outbox.current, accountRef.current).some((p) => opPlanId(p.op) === id)) return queueIt();
      try {
        const res = await api.checkPlan(id, { result, text, early: true, consent, agreedHere });
        applySent(accountRef.current, { kind: 'check', id, result }, res.plan);
        if (res.alreadyChecked) return { kind: 'already' };
        if (res.linked) return { kind: 'linked', quests: res.quests ?? [], bonusXp: res.plan.bonusXp ?? 0 };
        if (res.generated) {
          const rawText = result === 'kept' ? planRecordLine(plan) : (text ?? '');
          openServerResult(res.generated.adventure, rawText, planRecordTags(plan.act, result === 'kept' ? 'kept' : 'changed', plan.questId));
          return { kind: 'generated', adventure: res.generated.adventure };
        }
        return { kind: 'skipped' };
      } catch (error) {
        if (isRejected(error)) return { kind: 'failed', message: (error as ApiError).message };
        setUnreached(true);
        return queueIt();
      }
    },
    [plans, mode, askBefore, flush, enqueue, applySent, openServerResult],
  );

  const value = useMemo<Plans>(
    () => ({ status, plans, unsent, load, add, update, remove, check }),
    [status, plans, unsent, load, add, update, remove, check],
  );
  return <PlansContext.Provider value={value}>{children}</PlansContext.Provider>;
}

export function usePlans(): Plans {
  const ctx = useContext(PlansContext);
  if (!ctx) throw new Error('usePlans must be used within PlansProvider');
  return ctx;
}
