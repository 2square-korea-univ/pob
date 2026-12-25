import type { AgeBand, UserProfile } from '../../packages/shared/src';

/**
 * 익명 세션 지키기. 익명 계정은 토큰이 곧 계정 열쇠라서, 토큰이 끝나거나(30일) 갱신으로 바뀌어도 같은 계정으로
 * 다시 받는다 (POST /auth/refresh — 끝난 토큰도 그 세션의 마지막 토큰이면 기한 없이 받는다).
 *
 * 새 익명 계정은 둘일 때만 만든다: 기기에 토큰이 없을 때(처음 설치), 서버가 갱신을 401로 거절했을 때(계정이
 * 없어졌거나 다른 기기가 이 계정을 이어 쓰고 있다). 서버에 닿지 않거나 서버가 아플 때(네트워크·5xx·429)는
 * 토큰을 그대로 두고 던진다 — 앱은 오프라인으로 이어 가고, 다시 닿으면 같은 계정이다.
 *
 * 거절된 토큰은 지우지 않고 저장소의 다른 자리에 남긴다(archive) — 계정 연결이 생기면 전 계정을 되찾는 데 쓴다.
 * 다른 기기가 이어 쓰고 있다는 거절(token_replaced — 백업으로 옮긴 기기가 대개 이렇다)이면 새 계정을 만들기 전에
 * 화면에 알린다(confirmFreshStart, 화면이 "새로 시작"을 누르면 풀린다).
 *
 * React Native에 기대지 않는다 — 저장소와 보내기를 받아서, 서버 시험이 시계를 당겨 한 달 뒤를 돌려 본다.
 */

export class ApiError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

/** 기기에 적은 세션 — 토큰과 그 계정(서버 사용자 id). 계정은 적기 전 앱이 남긴 토큰이면 null */
export interface StoredSession {
  token: string;
  account: string | null;
}

export interface SessionStore {
  /** 읽지 못하면(키체인이 잠김 등) 던진다 — 없다고 보고 새 계정을 만들면 안 된다 */
  load(): Promise<StoredSession | null>;
  save(session: StoredSession): Promise<void>;
  clear(): Promise<void>;
  /**
   * 서버가 다시 받지 않는 세션을 지우지 않고 다른 자리에 남긴다 (계정 연결이 생기면 전 계정을 되찾는 데 쓴다).
   * 남기지 못하면 던진다 — 그러면 새 계정을 만들지 않는다(옛 토큰을 잃지 않게)
   */
  archive(session: StoredSession): Promise<void>;
}

export interface SendInit {
  method?: string;
  body?: unknown;
  token?: string | null;
  timeoutMs?: number;
}

/** 서버에 한 번 보낸다. 2xx면 본문을, 아니면 ApiError를 던진다. 닿지 않으면 그 오류를 그대로 던진다 */
export type Send = (path: string, init: SendInit) => Promise<unknown>;

/** 이만큼 묵은 토큰은 앱을 열 때 미리 새로 받는다 (끝나는 30일보다 훨씬 앞) */
export const RENEW_AFTER_MS = 24 * 60 * 60 * 1000;

const isUnauthorized = (error: unknown) => error instanceof ApiError && error.status === 401;

/** 토큰을 받은 때(ms). 서명은 서버가 본다 — 여기서는 미리 갱신할지만 정한다. 읽지 못하면 null */
export function tokenIssuedAt(token: string): number | null {
  try {
    const part = token.split('.')[1];
    if (!part) return null;
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=');
    const iat = (JSON.parse(atob(base64)) as { iat?: unknown }).iat;
    return typeof iat === 'number' && Number.isFinite(iat) ? iat * 1000 : null;
  } catch {
    return null;
  }
}

type Renewal = 'renewed' | 'gone';

export interface SessionOptions {
  store: SessionStore;
  send: Send;
  now?: () => number;
  /**
   * 다른 기기가 이 계정을 이어 쓰고 있어 갱신이 거절됐을 때(token_replaced), 새 계정을 만들기 전에 기다린다 —
   * 화면이 "전 기록을 찾지 못해 새로 시작" 안내를 띄우고, 누르면 풀린다. 없으면 기다리지 않는다
   */
  confirmFreshStart?: () => Promise<void>;
}

export function createSession({ store, send, now = () => Date.now(), confirmFreshStart }: SessionOptions) {
  let cached: StoredSession | null | undefined;
  let renewing: Promise<Renewal> | null = null;
  let ensuring: Promise<UserProfile> | null = null;
  /** 마지막 갱신 거절의 까닭 (서버 오류 코드) — 새 계정을 만들기 전에 알릴지 정한다 */
  let refusal: string | null = null;

  /** fresh면 저장소에서 다시 읽는다 — 웹의 다른 탭이 그새 새 토큰을 받아 적었을 수 있다 */
  async function load(fresh = false): Promise<StoredSession | null> {
    // 없다고 읽은 것은 붙잡지 않는다 — 나이 카드를 띄워 둔 사이 다른 탭이 계정을 만들었을 수 있다
    if (fresh || !cached) cached = await store.load();
    return cached;
  }

  /** 먼저 기기에 적고 쓴다 — 받은 토큰을 적지 못한 채 쓰면 다음 실행 때 옛 토큰만 남는다 */
  async function keep(next: StoredSession) {
    await store.save(next);
    cached = next;
  }

  async function forget() {
    await store.clear();
    cached = null;
  }

  /** 같은 계정의 새 토큰을 받는다 (한 번에 하나). 서버가 401로 거절하면 'gone' */
  function renew(): Promise<Renewal> {
    if (!renewing) {
      renewing = (async (): Promise<Renewal> => {
        const sent = await load(true);
        if (!sent) return 'gone';
        try {
          const res = (await send('/auth/refresh', { method: 'POST', token: sent.token })) as { token: string; userId: string };
          await keep({ token: res.token, account: res.userId });
          refusal = null;
          return 'renewed';
        } catch (error) {
          if (!isUnauthorized(error)) throw error;
          // 그새 다른 탭이 새 토큰을 받아 적었으면 그것으로 이어 간다
          const latest = await load(true);
          if (latest && latest.token !== sent.token) return 'renewed';
          refusal = (error as ApiError).code;
          return 'gone';
        }
      })().finally(() => {
        renewing = null;
      });
    }
    return renewing;
  }

  /**
   * 인증 요청. 401이면 같은 계정으로 새 토큰을 받아 한 번 더 보낸다 — 그새 다른 요청이 받아 왔으면 그 토큰으로.
   * 그래도 401이면(갱신 거절) 그 401을 던진다.
   */
  async function call<T>(path: string, init: Omit<SendInit, 'token'> & { auth?: boolean } = {}): Promise<T> {
    const { auth, ...rest } = init;
    if (auth === false) return (await send(path, rest)) as T;
    const sent = await load();
    try {
      return (await send(path, { ...rest, token: sent?.token })) as T;
    } catch (error) {
      if (!isUnauthorized(error) || !sent) throw error;
      const latest = await load(true);
      if (latest?.token === sent.token && (await renew()) !== 'renewed') throw error;
      return (await send(path, { ...rest, token: (await load())?.token })) as T;
    }
  }

  /**
   * 앱을 열 때 — 기기의 토큰으로 이어 가고(하루 넘게 묵었으면 미리 새로 받는다), 토큰이 없거나 서버가 다시 받지
   * 않는다고 할 때만 새 익명 계정을 만든다. 한 번에 하나(동시에 불러도 계정은 하나).
   */
  function ensure(deviceName?: string, ageBand?: Exclude<AgeBand, 'under14'>): Promise<UserProfile> {
    if (!ensuring) {
      ensuring = (async () => {
        const stored = await load();
        if (stored) {
          const issuedAt = tokenIssuedAt(stored.token);
          let renewal: Renewal | 'kept' = 'kept';
          if (issuedAt !== null && now() - issuedAt > RENEW_AFTER_MS) {
            // 닿지 않으면 지금 토큰으로 이어 간다 — 끝난 토큰이어도 다음에 다시 받는다
            renewal = await renew().catch((): 'kept' => 'kept');
          }
          if (renewal !== 'gone') {
            try {
              const me = await call<{ profile: UserProfile }>('/me');
              const kept = await load();
              // 계정을 적기 전 앱이 남긴 토큰이면 여기서 채운다
              if (kept && kept.account !== me.profile.id) await keep({ ...kept, account: me.profile.id });
              return me.profile;
            } catch (error) {
              if (!isUnauthorized(error)) throw error;
            }
          }
          // 서버가 이 토큰을 다시 받지 않는다 (계정이 없어졌거나 다른 기기가 이어 쓰고 있다) — 이때만 새 계정.
          // 옛 토큰은 지우기 전에 다른 자리에 남긴다(남기지 못하면 던진다). 다른 기기가 이어 쓰는 계정이면 먼저 알린다
          const lost = await load();
          if (lost) await store.archive(lost);
          if (refusal === 'token_replaced') await confirmFreshStart?.();
          await forget();
        }
        const created = (await send('/auth/anonymous', { method: 'POST', body: { deviceName, ageBand } })) as {
          token: string;
          profile: UserProfile;
        };
        await keep({ token: created.token, account: created.profile.id });
        refusal = null;
        return created.profile;
      })().finally(() => {
        ensuring = null;
      });
    }
    return ensuring;
  }

  /**
   * 다른 계정의 세션으로 바꾼다 — 이은 로그인으로 들어갔을 때(POST /auth/signin). 지금 세션이 다른 계정이면 지우지 않고
   * 다른 자리에 남긴다(archive — 남기지 못하면 던지고 바꾸지 않는다). 같은 계정이면 새 토큰만 쓴다
   */
  async function adopt(next: StoredSession): Promise<void> {
    const current = await load(true);
    if (current && current.token !== next.token && current.account !== next.account) await store.archive(current);
    await keep(next);
    refusal = null;
  }

  return {
    ensure,
    call,
    renew,
    adopt,
    /** 지금 토큰의 계정. 아직 계정이 없거나 계정을 적기 전 앱이 남긴 토큰이면 null */
    account: async () => (await load())?.account ?? null,
    token: async () => (await load())?.token ?? null,
    /**
     * 이 기기의 세션을 지운다 — 계정을 지운 뒤(DELETE /me). 옛 토큰을 남기지 않는다(archive 안 함, 지운 계정이라).
     * 다음 ensure()가 새 익명 계정을 만든다
     */
    signOut: forget,
  };
}

export type Session = ReturnType<typeof createSession>;
