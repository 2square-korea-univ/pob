import type { AiConsentScope, AiConsentView } from '../../packages/shared/src';

import {
  answerOf,
  answersAfter,
  parseAnswers,
  saveFailure,
  unsavedOf,
  viewHere,
  viewOffline,
  withAnswer,
  type KeptAnswer,
  type SaveResult,
} from './aiConsentFlow';
import { newRecordId } from './recordQueue';

/**
 * 이 기기가 아는 동의 상태 — 서버에서 받고, 누른 답을 저장하고, 마지막 답을 기억한다 (docs/PRIVACY_AND_SAFETY.md 11절).
 * 화면과 상관없는 것만 둔다. React Native에 기대지 않아 서버 시험(server/tests/aiConsentApp.test.ts)이 그대로 돌려 본다.
 *
 * 정본은 서버고 막는 것도 서버다. 기기에는 자료마다 마지막 답 하나를 적는다. 동의면 그 id를 쓰는 글에 싣고(오프라인에서도
 * 안다), 거절이면 서버에 저장될 때까지 다시 저장하고 그동안 이 기기에서는 거절로 본다.
 */

export const ANSWERS_KEY = 'haru.ai.answers';

/** 앱을 켜자마자 보낸 첫 한 줄 — 계정과 상태를 받는 중이면 모두 더해 이만큼만 기다린다 */
const LOAD_WAIT_MS = 2500;
/** 저장하지 못한 거절을 다시 저장해 보는 사이 (서버에 붙어 있는 동안) */
const RETRY_MS = 15_000;

export interface KnownConsent {
  account: string;
  view: AiConsentView;
  /** 이 기기에서 거절했는데 서버에 아직 저장하지 못한 것 */
  unsaved: AiConsentScope[];
}

export interface ConsentKeeperDeps {
  api: {
    get: () => Promise<{ consent: AiConsentView }>;
    decide: (answer: { scope: AiConsentScope; granted: boolean; id: string; after: string | null }) => Promise<{ consent: AiConsentView }>;
  };
  storage: {
    getItem: (key: string) => Promise<string | null>;
    setItem: (key: string, value: string) => Promise<unknown>;
  };
  /** 기기에 적힌 지금 토큰의 계정 — 오프라인에서도 안다 */
  storedAccount: () => Promise<string | null>;
  /** 이 기기에서 볼 상태가 바뀔 때마다 */
  onKnown: (known: KnownConsent) => void;
  /** 조금 뒤에 한 번 */
  later?: (run: () => void) => void;
}

export function createConsentKeeper({ api, storage, storedAccount, onKnown, later = (run) => void setTimeout(run, RETRY_MS) }: ConsentKeeperDeps) {
  /** 서버에 붙어 있는 계정. 연결 중이거나 오프라인이면 null */
  let account: string | null = null;
  let connecting = true;
  let waitingForAccount: (() => void)[] = [];
  const accountSettled = () => new Promise<void>((go) => waitingForAccount.push(go));

  // ── 기기에 적은 답과 서버의 상태 ──
  let kept: KeptAnswer[] = [];
  /** 서버가 말한 그대로. 화면에는 여기에 저장하지 못한 거절을 얹어 보인다 (viewHere) */
  let known: { account: string; view: AiConsentView } | null = null;
  const viewOf = (owner: string | null) => (known && known.account === owner ? viewHere(known.view, kept, known.account) : null);

  let reading: Promise<void> | null = null;
  const readKept = () =>
    (reading ??= storage
      .getItem(ANSWERS_KEY)
      .catch(() => null)
      .then((raw) => {
        // 읽는 사이 누른 것이 기기에 적힌 것보다 새것이다
        kept = kept.reduce(withAnswer, parseAnswers(raw));
      }));
  const keep = (next: KeptAnswer[]) => {
    const changed = JSON.stringify(next) !== JSON.stringify(kept);
    kept = next;
    const view = viewOf(account);
    if (account && view) onKnown({ account, view, unsaved: unsavedOf(kept, account) });
    // 읽기 전에 적으면 다른 계정의 답이 지워진다
    if (changed) void readKept().then(() => storage.setItem(ANSWERS_KEY, JSON.stringify(kept))).catch(() => {});
  };

  // ── 받기 ──
  /** 답을 저장할 때마다 하나 는다 — 그 전에 떠난 GET이 늦게 와서 새 답을 덮지 않게 */
  let revision = 0;
  let loading: { account: string; revision: number; work: Promise<AiConsentView | null> } | null = null;

  /** settled는 서버가 방금 받은 답 — 그것이 거절이었으면 그 뒤에 다른 기기가 바꿨어도 저장은 끝났다 */
  const accept = async (owner: string, view: AiConsentView, settled?: string) => {
    await readKept();
    if (account === owner) known = { account: owner, view };
    keep(answersAfter(kept.map((r) => (r.id === settled ? { ...r, saved: true } : r)), owner, view));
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
        return viewOf(owner) ?? viewHere(consent, kept, owner);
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
  /** 누른 차례대로 하나씩 저장한다 */
  let saving: Promise<unknown> = Promise.resolve();
  const inTurn = (work: () => Promise<SaveResult>): Promise<SaveResult> => {
    const turn = saving.then(work);
    saving = turn;
    return turn;
  };
  /** 자료마다 몇 번째로 누른 것인지 — 뒤에 또 눌렀으면 앞의 동의는 보내지 않는다 */
  const taps: Record<AiConsentScope, number> = { record: 0, selfie: 0 };
  /** 이 기기에서 누른 답들. 서버의 마지막 답이 이 가운데 하나면 그사이 다른 기기가 답한 것이 아니다 */
  const mine = new Set<string>();

  async function save(owner: string | null, answer: { scope: AiConsentScope; granted: boolean; id: string; after: string | null }): Promise<SaveResult> {
    if (!owner || account !== owner) return 'failed';
    mine.add(answer.id);
    revision += 1;
    try {
      const { consent } = await api.decide(answer);
      await accept(owner, consent, answer.id);
      return 'saved';
    } catch (error) {
      const result = saveFailure(error);
      // 저장됐는데 답만 못 받았을 수도 있다 — 화면이 서버와 어긋나지 않게 다시 받는다. 닿지 못한 것이면 기다리지 않는다
      const again = load();
      if (result !== 'failed') await again;
      return result;
    }
  }

  let retrying = false;
  /** 저장하지 못한 거절이 있으면 저장한다. 같은 id로 보내므로 앞의 요청이 늦게 닿아도 답은 하나다 */
  async function settleRefusal(owner: string | null, scope: AiConsentScope): Promise<SaveResult> {
    await readKept();
    const owed = answerOf(kept, owner, scope);
    if (!owed || owed.saved) return 'saved';
    const result = await save(owner, { scope, granted: false, id: owed.id, after: null });
    if (result !== 'saved' && !retrying) {
      retrying = true;
      later(() => {
        retrying = false;
        saveRefusals();
      });
    }
    return result;
  }
  const saveRefusals = () => {
    for (const scope of unsavedOf(kept, account)) void inTurn(() => settleRefusal(account, scope));
  };

  return {
    /** 동의를 저장한다. 서버가 받은 뒤에만 동의다 */
    agree(scope: AiConsentScope): Promise<SaveResult> {
      const owner = account;
      const seen = known?.account === owner ? known.view[scope].answerId : null;
      const tap = ++taps[scope];
      return inTurn(async () => {
        // 앞의 거절이 아직이면 그것부터. 늦게 닿은 거절이 이 동의를 끄지 않게
        const settled = await settleRefusal(owner, scope);
        if (settled !== 'saved') return settled;
        if (taps[scope] !== tap) return 'failed';
        const last = known?.account === owner ? known.view[scope].answerId : null;
        return save(owner, { scope, granted: true, id: newRecordId(), after: last !== null && mine.has(last) ? last : seen });
      });
    },

    /**
     * 거절한다(묻는 글의 거절, 설정에서 끄기). 저장을 기다리지 않고 지금부터 거절이고, 저장하지 못했으면 될 때까지 다시
     * 저장한다. owner는 그 글을 물은 계정이고, 생략하면 지금 계정 (묻는 사이 끊겼으면 기기에 적힌 토큰의 계정)
     */
    async refuse(scope: AiConsentScope, owner: string | null = account): Promise<SaveResult> {
      taps[scope] += 1;
      const refusal = { scope, id: newRecordId(), granted: false, saved: false };
      if (owner) keep(withAnswer(kept, { account: owner, ...refusal }));
      const who = owner ?? (await storedAccount().catch(() => null));
      if (!owner && who) keep(withAnswer(kept, { account: who, ...refusal }));
      return inTurn(() => settleRefusal(who, scope));
    },

    refresh(): Promise<AiConsentView | null> {
      saveRefusals();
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
      await readKept();
      if (!next || !changed) return;
      saveRefusals();
      await load();
    },

    /** "다시 불러오기" — 오프라인이면 서버에 다시 닿아 본 뒤 받는다 */
    async reload(reconnect: () => Promise<boolean>): Promise<AiConsentView | null> {
      if (!account && (await reconnect()) && !account) await Promise.race([accountSettled(), after(LOAD_WAIT_MS)]);
      return load();
    },

    /** 서버에 닿지 못할 때 기기에 적힌 답으로 — 설정에서 끄는 것은 끊겨 있어도 된다. 적힌 답이 없으면 null */
    async onDevice(): Promise<KnownConsent | null> {
      await readKept();
      const owner = account ?? (await storedAccount().catch(() => null));
      if (!owner || !kept.some((r) => r.account === owner)) return null;
      return { account: owner, view: viewOffline(kept, owner), unsaved: unsavedOf(kept, owner) };
    },

    /** 보내려는 글을 쓴 사람과 이 기기에서 볼 상태. 서버에서 받지 못했으면 view는 null */
    async beforeSending(): Promise<{ account: string | null; view: AiConsentView | null }> {
      const late = after(LOAD_WAIT_MS);
      if (connecting) await Promise.race([accountSettled(), late]);
      await readKept();
      const view = viewOf(account) ?? (await Promise.race([load(), late]));
      const owner = account ?? (await storedAccount().catch(() => null));
      saveRefusals();
      return { account: owner, view };
    },

    /** 이 사람이 지금 쓰는 글에 실을 동의. 답한 적이 없거나 거절했거나 모르면 null이고, 그 글은 나중에 동의해도 나가지 않는다 */
    consentOf(owner: string | null): string | null {
      const last = answerOf(kept, owner, 'record');
      return last?.granted ? last.id : null;
    },
  };
}

/**
 * 이 계정에 아직 저장하지 못한 기록 거절이 있는지. 쌓인 것을 보내는 쪽(기록·계획 대기열)이 하나 보낼 때마다 본다 — 거절보다
 * 먼저 닿으면 서버는 그 앞의 동의로 보낸다
 */
export const refusalUnsaved = async (storage: Pick<ConsentKeeperDeps['storage'], 'getItem'>, account: string): Promise<boolean> =>
  unsavedOf(parseAnswers(await storage.getItem(ANSWERS_KEY).catch(() => null)), account).includes('record');

export type ConsentKeeper = ReturnType<typeof createConsentKeeper>;

const after = (ms: number) => new Promise<null>((resolve) => setTimeout(() => resolve(null), ms));
