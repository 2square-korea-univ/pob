import type { AiConsentScope, AiConsentView } from '../../packages/shared/src';

import {
  parseRefusals,
  refusalOf,
  refusalsAfter,
  saveFailure,
  viewHere,
  withRefusal,
  type Refusal,
  type SaveResult,
} from './aiConsentFlow';

/**
 * 이 기기가 아는 동의 상태 — 서버에서 받고, 누른 답을 저장하고, 거절을 기억한다 (docs/PRIVACY_AND_SAFETY.md 11절).
 * 화면과 상관없는 것만 둔다. React Native에 기대지 않아 서버 시험(server/tests/aiConsentApp.test.ts)이 그대로 돌려 본다.
 *
 * 정본은 서버고 막는 것도 서버다. 기기에는 거절만 적는다 — 저장이 닿지 못한 거절은 닿을 때까지 다시 저장하고 그동안 이
 * 기기에서는 거절로 본다. 서버의 답을 볼 수 없는 오프라인에서 쓴 글에도 거절하고 쓴 표시(stayHome)가 붙는다.
 */

export const REFUSED_KEY = 'haru.ai.refused';

/** 앱을 켜자마자 보낸 첫 한 줄 — 계정과 상태를 받는 중이면 모두 더해 이만큼만 기다린다 */
const LOAD_WAIT_MS = 2500;

export interface KnownConsent {
  account: string;
  view: AiConsentView;
}

export interface ConsentKeeperDeps {
  api: {
    get: () => Promise<{ consent: AiConsentView }>;
    decide: (scope: AiConsentScope, granted: boolean) => Promise<{ consent: AiConsentView }>;
  };
  storage: {
    getItem: (key: string) => Promise<string | null>;
    setItem: (key: string, value: string) => Promise<unknown>;
  };
  /** 기기에 적힌 지금 토큰의 계정 — 오프라인에서도 안다 */
  storedAccount: () => Promise<string | null>;
  /** 이 기기에서 볼 상태가 바뀔 때마다 */
  onKnown: (known: KnownConsent) => void;
}

/** 보내려는 글을 쓴 사람에 대해 지금 아는 것 */
export interface BeforeSending {
  account: string | null;
  /** 이 기기에서 볼 상태. 서버에서 받지 못했으면 null */
  view: AiConsentView | null;
  /** 상태를 받지 못했지만 기기에 기록 거절이 적혀 있다 */
  refusedBefore: boolean;
}

export function createConsentKeeper({ api, storage, storedAccount, onKnown }: ConsentKeeperDeps) {
  /** 서버에 붙어 있는 계정. 연결 중이거나 오프라인이면 null */
  let account: string | null = null;
  let connecting = true;
  let waitingForAccount: (() => void)[] = [];
  const accountSettled = () => new Promise<void>((go) => waitingForAccount.push(go));

  // ── 거절 기억과 서버의 상태 ──
  let refusals: Refusal[] = [];
  /** 서버가 말한 그대로. 화면에는 여기에 저장하지 못한 거절을 얹어 보인다 (viewHere) */
  let known: KnownConsent | null = null;
  const viewOf = (owner: string | null) => (known && known.account === owner ? viewHere(known.view, refusals, known.account) : null);

  let reading: Promise<void> | null = null;
  const readRefusals = () =>
    (reading ??= storage
      .getItem(REFUSED_KEY)
      .catch(() => null)
      .then((raw) => {
        // 읽는 사이 누른 것이 기기에 적힌 것보다 새것이다
        refusals = refusals.reduce(withRefusal, parseRefusals(raw));
      }));
  const keepRefusals = (next: Refusal[]) => {
    const changed = JSON.stringify(next) !== JSON.stringify(refusals);
    refusals = next;
    const view = viewOf(account);
    if (account && view) onKnown({ account, view });
    // 읽기 전에 적으면 다른 계정의 거절이 지워진다
    if (changed) void readRefusals().then(() => storage.setItem(REFUSED_KEY, JSON.stringify(refusals))).catch(() => {});
  };

  // ── 받기 ──
  /** 답을 저장할 때마다 하나 는다 — 그 전에 떠난 GET이 늦게 와서 새 답을 덮지 않게 */
  let revision = 0;
  let loading: { account: string; revision: number; work: Promise<AiConsentView | null> } | null = null;

  const accept = async (owner: string, view: AiConsentView) => {
    await readRefusals();
    if (account !== owner) return;
    known = { account: owner, view };
    keepRefusals(refusalsAfter(refusals, owner, view));
  };

  function load(): Promise<AiConsentView | null> {
    const owner = account;
    if (!owner) return Promise.resolve(null);
    const mine = revision;
    if (loading?.account === owner && loading.revision === mine) return loading.work;
    const work = api.get().then(
      async ({ consent }) => {
        // 답을 저장하는 사이에 온 것은 옛 상태일 수 있다. 그래도 아무것도 모르는 것보다는 낫다 (저장이 끝나면 바뀐다)
        if (revision === mine || known?.account !== owner) await accept(owner, consent);
        return viewOf(owner) ?? viewHere(consent, refusals, owner);
      },
      () => null, // 닿지 못하면 지금 그대로 (다음 기회에)
    );
    const flight = { account: owner, revision: mine, work };
    loading = flight;
    void work.then(() => {
      if (loading === flight) loading = null;
    });
    return work;
  }

  // ── 저장 ──
  /** 누른 차례대로 하나씩 저장한다. 동의를 저장하다 닫고 거절했을 때 늦게 닿은 동의가 마지막 답이 되지 않게 */
  let saving: Promise<unknown> = Promise.resolve();
  const taps: Record<AiConsentScope, { last: number; unfinished: number }> = {
    record: { last: 0, unfinished: 0 },
    selfie: { last: 0, unfinished: 0 },
  };

  async function save(owner: string | null, scope: AiConsentScope, granted: boolean, tap: number): Promise<SaveResult> {
    if (!owner || account !== owner) return 'failed';
    const mine = ++revision;
    try {
      const { consent } = await api.decide(scope, granted);
      await readRefusals();
      if (taps[scope].last === tap) keepRefusals(withRefusal(refusals, { account: owner, scope, saved: granted ? null : true }));
      if (revision === mine) await accept(owner, consent);
      return 'saved';
    } catch (error) {
      const result = saveFailure(error);
      // 저장됐는데 답만 못 받았을 수도 있다 — 화면이 서버와 어긋나지 않게 다시 받는다. 닿지 못한 것이면 기다리지 않는다
      const again = load();
      if (result !== 'failed') await again;
      return result;
    }
  }

  function decide(scope: AiConsentScope, granted: boolean): Promise<SaveResult> {
    const owner = account;
    const tap = ++taps[scope].last;
    taps[scope].unfinished += 1;
    const work = saving.then(() => save(owner, scope, granted, tap)).finally(() => (taps[scope].unfinished -= 1));
    saving = work;
    return work;
  }

  /** 저장하지 못한 거절을 다시 저장해 본다. 저장하는 중인 답이 있으면 그것이 더 새것이라 끼어들지 않는다 */
  const saveRefusalsAgain = () => {
    for (const { account: owner, scope, saved } of refusals) {
      if (!saved && owner === account && taps[scope].unfinished === 0) void decide(scope, false);
    }
  };

  return {
    decide,

    refresh(): Promise<AiConsentView | null> {
      saveRefusalsAgain();
      return load();
    },

    /** 붙은 계정이 바뀔 때마다. 연결 중이면 connecting */
    async setAccount(next: string | null, isConnecting: boolean) {
      const changed = next !== account;
      account = next;
      connecting = isConnecting;
      if (!connecting) {
        const go = waitingForAccount;
        waitingForAccount = [];
        for (const wake of go) wake();
      }
      if (!next || !changed) return;
      await readRefusals();
      saveRefusalsAgain();
      await load();
    },

    /** "다시 불러오기" — 오프라인이면 서버에 다시 닿아 본 뒤 받는다 */
    async reload(reconnect: () => Promise<boolean>): Promise<AiConsentView | null> {
      if (!account && (await reconnect()) && !account) await Promise.race([accountSettled(), after(LOAD_WAIT_MS)]);
      return load();
    },

    async beforeSending(): Promise<BeforeSending> {
      const late = after(LOAD_WAIT_MS);
      if (connecting) await Promise.race([accountSettled(), late]);
      await readRefusals();
      const view = viewOf(account) ?? (await Promise.race([load(), late]));
      const owner = account ?? (await storedAccount().catch(() => null));
      saveRefusalsAgain();
      return { account: owner, view, refusedBefore: view === null && refusalOf(refusals, owner, 'record') !== undefined };
    },

    /**
     * 묻는 글에서 거절을 눌렀다 — 저장을 기다리지 않고 지금부터 거절이다. owner는 그 글을 물은 계정이고, 생략하면 지금 계정
     * (묻는 사이 끊겼으면 기기에 적힌 토큰의 계정)
     */
    refuse(scope: AiConsentScope, owner: string | null = account): Promise<SaveResult> {
      const keep = (who: string | null) => {
        if (who) keepRefusals(withRefusal(refusals, { account: who, scope, saved: false }));
      };
      if (owner) keep(owner);
      else void storedAccount().then(keep, () => {});
      return decide(scope, false);
    },
  };
}

/**
 * 이 계정에 아직 저장하지 못한 기록 거절이 있는지. 쌓인 것을 보내는 쪽(기록·계획 대기열)이 하나 보낼 때마다 본다 — 거절보다
 * 먼저 닿으면 서버는 그 앞의 동의로 보낸다
 */
export const refusalUnsaved = async (storage: Pick<ConsentKeeperDeps['storage'], 'getItem'>, account: string): Promise<boolean> =>
  refusalOf(parseRefusals(await storage.getItem(REFUSED_KEY).catch(() => null)), account, 'record')?.saved === false;

export type ConsentKeeper = ReturnType<typeof createConsentKeeper>;

const after = (ms: number) => new Promise<null>((resolve) => setTimeout(() => resolve(null), ms));
