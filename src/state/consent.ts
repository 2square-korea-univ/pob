import { ApiError } from '../api/session';
import { type AgeBand, isAgeBand, needsGuardianConsent, type UserProfile } from '../../packages/shared/src';
import type { KeyValueStore } from './unsavedResults';

/**
 * 나이 구간 — 첫 화면을 무엇으로 열지 (규칙은 packages/shared/src/age.ts, 막는 것은 서버).
 *
 * 첫 화면은 이 기기에 적어 둔 값으로 바로 정하고, 서버에는 업데이트 뒤 첫 실행처럼 이 계정으로 적은 값이 없을 때만
 * 한 번 묻는다. 새 사용자는 고른 값을 적어 두기만 한다 — 계정은 앱이 뜬 뒤 ensureSession이 그 값으로 만든다(AppState).
 * 만 14세 미만을 고른 새 사용자는 계정도 기기 값도 남기지 않는다.
 *
 * React Native에 기대지 않는다 — 저장소와 서버를 받아서, 서버 시험(server/tests/ageConsent.test.ts)이 바꿔 끼운다.
 */

export const CONSENT_KEY = 'haru.consent';

/** 기기 저장소를 기다리는 최대 시간 — 넘으면 다시 묻는다 */
const READ_LIMIT_MS = 800;
/** 적은 값이 없을 때 서버의 답을 기다리는 최대 시간 — 넘으면 막지 않고 앱을 연다 */
const ASK_LIMIT_MS = 3000;

export type OpenBand = Exclude<AgeBand, 'under14'>;

export interface DeviceAge {
  /** 이 값을 고른 계정. null이면 계정을 만들기 전에 골랐다 */
  account: string | null;
  /** null이면 한 번 물었고 "나중에"를 눌렀다 */
  band: AgeBand | null;
  at: string;
}

/**
 * new: 계정이 없어 고르기부터 · existing: 구간이 없는 계정이라 한 번 묻기 · under14: 멈춤 화면(계정 있음) · ready: 앱
 */
export type AgeStep = 'new' | 'existing' | 'under14' | 'ready';

/** 이 기기의 세션. unknown은 저장소를 읽지 못함 */
export type SeenSession = { account: string | null } | 'none' | 'unknown';

const isOpen = (band: AgeBand | null | undefined): band is OpenBand => !!band && !needsGuardianConsent(band);

/** 예전 값 { minAge, at }은 만 14세 이상이라고만 확인한 것이라 구간이 아니다 — 고르지 않은 것으로 읽는다 */
export function parseDeviceAge(raw: string | null): DeviceAge | null {
  try {
    const value = raw ? (JSON.parse(raw) as Partial<DeviceAge> | null) : null;
    if (!value || typeof value !== 'object' || (value.band !== null && !isAgeBand(value.band))) return null;
    return {
      account: typeof value.account === 'string' && value.account ? value.account : null,
      band: value.band,
      at: typeof value.at === 'string' ? value.at : '',
    };
  } catch {
    return null;
  }
}

/** 기기 값만으로 정한다. 'ask'면 서버에 한 번 묻는다 */
export function deviceAgeStep(stored: DeviceAge | null, session: SeenSession): AgeStep | 'ask' {
  if (session === 'none') return stored && stored.account === null && isOpen(stored.band) ? 'ready' : 'new';
  if (session !== 'unknown') {
    if (!stored?.account || stored.account !== session.account) return 'ask';
    return needsGuardianConsent(stored.band) ? 'under14' : 'ready';
  }
  if (stored?.band) return isOpen(stored.band) ? 'ready' : 'under14';
  // 구간 없이 계정만 적혀 있으면 "나중에"를 눌러 둔 기기다
  return stored?.account ? 'ready' : 'new';
}

/** 서버의 답으로 정한다. gone은 서버에 이 계정이 더 없음(401), unreached는 닿지 않음 */
export function serverAgeStep(answer: AgeBand | null | 'gone' | 'unreached'): AgeStep {
  if (answer === 'gone') return 'new';
  if (answer === 'unreached') return 'ready';
  if (answer === null) return 'existing';
  return isOpen(answer) ? 'ready' : 'under14';
}

/**
 * 서버 프로필을 받았을 때 기기에 새로 적을 값 (바꿀 것이 없으면 null). 계정이 생기기 전에 고른 값은 그 계정 것이 된다.
 * 아직 고르지 않은 계정은 적지 않는다 — 다음 실행 때 한 번 묻게
 */
export function ageAfterProfile(
  stored: DeviceAge | null,
  profile: Pick<UserProfile, 'id' | 'ageBand'>,
): Pick<DeviceAge, 'account' | 'band'> | null {
  const band = profile.ageBand ?? null;
  if (band === null) return stored && stored.account === null && stored.band === null ? { account: profile.id, band } : null;
  return stored?.account === profile.id && stored.band === band ? null : { account: profile.id, band };
}

const readAge = (store: KeyValueStore) => store.getItem(CONSENT_KEY).then(parseDeviceAge, () => null);

export async function saveAge(store: KeyValueStore, account: string | null, band: AgeBand | null): Promise<void> {
  await store.setItem(CONSENT_KEY, JSON.stringify({ account, band, at: new Date().toISOString() } satisfies DeviceAge)).catch(() => {});
}

/** 새 익명 계정에 실을 구간 — 이 기기에서 고른 값 */
export async function ageForNewAccount(store: KeyValueStore): Promise<OpenBand | undefined> {
  const band = (await readAge(store))?.band;
  return isOpen(band) ? band : undefined;
}

/**
 * 계정이 없는 줄 알고 고른 구간이 전부터 있던 계정을 만나면(다른 탭이 만들었거나 세션을 늦게 읽음) 서버에 보낸다.
 * 못 보내면 고르지 않은 계정으로 두고 다음 실행 때 다시 묻는다
 */
export async function sendPickedAge(
  store: KeyValueStore,
  profile: UserProfile,
  setAge: (band: AgeBand) => Promise<{ ageBand: AgeBand }>,
): Promise<UserProfile> {
  const stored = await readAge(store);
  if (profile.ageBand !== null || stored?.account !== null || !isOpen(stored.band)) return profile;
  return setAge(stored.band).then(
    ({ ageBand }) => ({ ...profile, ageBand }),
    () => profile,
  );
}

export async function noteProfileAge(store: KeyValueStore, profile: Pick<UserProfile, 'id' | 'ageBand'>): Promise<void> {
  const next = ageAfterProfile(await readAge(store), profile);
  if (next) await saveAge(store, next.account, next.band);
}

function within<T, F>(work: Promise<T>, ms: number, late: F): Promise<T | F> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<F>((resolve) => (timer = setTimeout(() => resolve(late), ms)));
  return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

export interface AgeConsentDeps {
  store: KeyValueStore;
  hasSession: () => Promise<boolean>;
  account: () => Promise<string | null>;
  me: () => Promise<{ profile: UserProfile }>;
  setAge: (band: AgeBand) => Promise<{ ageBand: AgeBand }>;
}

/** 앱 맨 바깥(_layout.tsx)과 나이 카드(AgeGate)가 쓴다 */
export function createAgeConsent({ store, hasSession, account, me, setAge }: AgeConsentDeps) {
  /** 지금 계정의 프로필을 이미 받았을 때 (웹 로그인에서 돌아와 그 계정으로 들어감) */
  async function fromProfile(profile: UserProfile): Promise<AgeStep> {
    await noteProfileAge(store, profile);
    return serverAgeStep(profile.ageBand ?? null);
  }

  /** 앱을 열 때 */
  async function boot(): Promise<AgeStep> {
    const session = hasSession().then(async (has): Promise<SeenSession> => (has ? { account: await account() } : 'none'));
    const [stored, seen] = await Promise.all([
      within(readAge(store), READ_LIMIT_MS, null),
      within(session.catch((): SeenSession => 'unknown'), READ_LIMIT_MS, 'unknown' as const),
    ]);
    const step = deviceAgeStep(stored, seen);
    if (step !== 'ask') return step;
    const asked = me().then(
      ({ profile }) => fromProfile(profile),
      (error: unknown) => serverAgeStep(error instanceof ApiError && error.status === 401 ? 'gone' : 'unreached'),
    );
    return within(asked, ASK_LIMIT_MS, serverAgeStep('unreached'));
  }

  /** 고른 구간으로 다음 화면을 정한다. 저장하지 못하면 던진다 */
  async function choose(step: AgeStep, band: AgeBand): Promise<AgeStep> {
    if (step !== 'new') {
      try {
        const { ageBand } = await setAge(band);
        await saveAge(store, await account(), ageBand);
        return serverAgeStep(ageBand);
      } catch (error) {
        // 서버에 이 계정이 더 없다 — 새 사용자처럼 이어 간다
        if (!(error instanceof ApiError && error.status === 401)) throw error;
      }
    }
    if (!isOpen(band)) return 'new';
    await saveAge(store, null, band);
    return 'ready';
  }

  /** 기존 사용자의 "나중에" — 적어 두고 다시 막아서지 않는다 */
  async function later(): Promise<AgeStep> {
    await saveAge(store, await account().catch(() => null), null);
    return 'ready';
  }

  return { boot, fromProfile, choose, later };
}

export type AgeConsent = ReturnType<typeof createAgeConsent>;

// ── 거절된 요청 ───────────────────────────────────────────────

/** 서버가 나이로 막는 403 (server/src/middleware/ageGate.ts) */
const AGE_DENIALS = ['age_required', 'guardian_required', 'plaza_closed'];

export function isAgeDenied(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403 && AGE_DENIALS.includes(error.code);
}

/**
 * 서버가 받지 않는 요청 — 쌓아 둔 기록·계획도 다시 보내지 않고 버린다. 닿지 못함·세션·시간 초과·몰림은 남긴다.
 * 나이 거절도 남긴다: 구간을 고르거나 보호자가 동의하면 풀린다
 */
export function isRejected(error: unknown): boolean {
  if (!(error instanceof ApiError) || isAgeDenied(error)) return false;
  return error.status >= 400 && error.status < 500 && ![401, 408, 429].includes(error.status);
}

/** 쌓인 공유를 보낸다. 나이로 막히면 나만 보기로 남긴다 — 기록을 잃지 않고, 뒤늦게 저절로 공개되지도 않게 */
export async function shareOrKeep(share: () => Promise<unknown>, save: () => Promise<unknown>): Promise<'shared' | 'kept'> {
  try {
    await share();
    return 'shared';
  } catch (error) {
    if (!isAgeDenied(error)) throw error;
    await save();
    return 'kept';
  }
}
