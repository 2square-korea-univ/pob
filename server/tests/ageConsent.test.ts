import { afterEach, describe, expect, it, vi } from 'vitest';

import { type AgeBand, NEW_TERMS_DAY, type NewTerms, type UserProfile } from '../../packages/shared/src/index.js';
import { NetworkError } from '../../src/api/http.js';
import { ApiError, createSession, type StoredSession } from '../../src/api/session.js';
import { answerAge, askAge, hostAgeAsk } from '../../src/state/ageAsk.js';
import {
  ageAfterProfile,
  ageForNewAccount,
  CONSENT_KEY,
  createAgeConsent,
  type DeviceAge,
  deviceAgeStep,
  isAgeDenied,
  isPlainConfirm,
  isRejected,
  noteProfileAge,
  parseDeviceAge,
  sendPickedAge,
  serverAgeStep,
  shareOrKeep,
} from '../../src/state/consent.js';
import { LAST_TERMS_KEY } from '../../src/state/lastTerms.js';
import { TERMS_START } from './helpers/terms.js';

/**
 * 앱의 나이 구간 (src/state/consent.ts, ageAsk.ts) — 첫 화면을 무엇으로 열지, 나이로 막힌 요청을 버리지 않는지.
 * 규칙과 서버가 막는 것은 age.test.ts. 따로 적지 않은 시험은 바뀐 약관이 시행된 뒤다.
 */

const AT = '2026-12-25T00:00:00.000Z';
const OLD_VALUE = JSON.stringify({ minAge: 14, at: AT });
const age = (account: string | null, band: AgeBand | null): DeviceAge => ({ account, band, at: AT });
const profile = (id: string, ageBand: AgeBand | null | undefined) => ({ id, ageBand }) as UserProfile;
const ON: NewTerms = { day: NEW_TERMS_DAY, inForce: true };
const OFF: NewTerms = { day: NEW_TERMS_DAY, inForce: false };
const denied = (code: string) => new ApiError(code, '막힘', 403);

/** 기기 저장소·세션·서버를 흉내 낸 앱 한 대 */
function device({
  stored = null,
  account = null,
  hasSession = account !== null,
  server,
  terms = ON,
  last = ON,
  now = TERMS_START,
}: {
  stored?: DeviceAge | string | null;
  account?: string | null;
  hasSession?: boolean;
  /** 이 계정에 서버가 가진 구간, 또는 던질 오류 */
  server?: AgeBand | null | 'unasked' | Error;
  /** 서버가 GET /features로 답하는 것 */
  terms?: NewTerms | Error;
  /** 이 기기가 지난 실행에서 들은 것 */
  last?: NewTerms | null;
  /** 기기 시계 */
  now?: number;
}) {
  const values = new Map<string, string>();
  if (last) values.set(LAST_TERMS_KEY, JSON.stringify(last));
  if (stored) values.set(CONSENT_KEY, typeof stored === 'string' ? stored : JSON.stringify(stored));
  const store = {
    getItem: async (key: string) => values.get(key) ?? null,
    setItem: async (key: string, value: string) => void values.set(key, value),
    removeItem: async (key: string) => void values.delete(key),
  };
  const me = vi.fn(async () => {
    if (server instanceof Error || server === undefined) throw server ?? new Error('서버에 묻지 않아야 한다');
    return { profile: profile(account ?? 'u1', server === 'unasked' ? undefined : server) };
  });
  const askTerms = vi.fn(async () => {
    if (terms instanceof Error) throw terms;
    return terms;
  });
  const setAge = vi.fn(async (band: AgeBand) => {
    if (server instanceof Error) throw server;
    return { ageBand: band };
  });
  const deps = { store, hasSession: async () => hasSession, account: async () => account, me, setAge, askTerms, now: () => now };
  const saved = () => {
    const value = parseDeviceAge(values.get(CONSENT_KEY) ?? null);
    return value && { account: value.account, band: value.band };
  };
  const raw = () => values.get(CONSENT_KEY) ?? null;
  return { deps, store, me, setAge, askTerms, saved, raw, consent: createAgeConsent(deps) };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('기기에 적은 값', () => {
  it('예전 값 { minAge, at }과 깨진 값은 고르지 않은 것으로 읽는다', () => {
    expect(parseDeviceAge(OLD_VALUE)).toBeNull();
    for (const raw of [null, '', 'null', '{', '1', '{"account":"u1","band":"kid"}']) expect(parseDeviceAge(raw)).toBeNull();
    expect(parseDeviceAge(JSON.stringify(age('u1', 'teen')))).toEqual(age('u1', 'teen'));
    expect(parseDeviceAge(JSON.stringify(age('u1', null)))).toEqual(age('u1', null));
  });

  it('세션이 없으면 고르기부터 — 계정을 만들기 전에 고른 값만 이어 간다', () => {
    expect(deviceAgeStep(null, 'none')).toBe('new');
    expect(deviceAgeStep(age(null, 'adult'), 'none')).toBe('ready');
    expect(deviceAgeStep(age(null, 'teen'), 'none')).toBe('ready');
    expect(deviceAgeStep(age(null, null), 'none')).toBe('new');
    expect(deviceAgeStep(age(null, 'under14'), 'none')).toBe('new');
    expect(deviceAgeStep(age('u1', 'adult'), 'none')).toBe('new');
  });

  it('이 계정으로 적은 값이 있으면 그대로, 없거나 다른 계정 것이면 서버에 묻는다', () => {
    const mine = { account: 'u1' };
    expect(deviceAgeStep(age('u1', 'adult'), mine)).toBe('ready');
    expect(deviceAgeStep(age('u1', 'teen'), mine)).toBe('ready');
    expect(deviceAgeStep(age('u1', null), mine)).toBe('ready');
    expect(deviceAgeStep(age('u1', 'under14'), mine)).toBe('under14');
    expect(deviceAgeStep(null, mine)).toBe('ask');
    expect(deviceAgeStep(age('u2', 'adult'), mine)).toBe('ask');
    expect(deviceAgeStep(age(null, 'adult'), mine)).toBe('ask');
    // 계정 번호를 적기 전 앱이 남긴 토큰
    expect(deviceAgeStep(age(null, 'adult'), { account: null })).toBe('ask');
  });

  it('세션을 읽지 못하면 적은 값으로만 정한다', () => {
    expect(deviceAgeStep(age('u1', 'teen'), 'unknown')).toBe('ready');
    expect(deviceAgeStep(age('u1', 'under14'), 'unknown')).toBe('under14');
    expect(deviceAgeStep(null, 'unknown')).toBe('new');
    // "나중에"를 눌러 둔 기기 — 새 사용자로 보지 않는다
    expect(deviceAgeStep(age('u1', null), 'unknown')).toBe('ready');
  });

  it('서버의 답', () => {
    expect(serverAgeStep('adult')).toBe('ready');
    expect(serverAgeStep('teen')).toBe('ready');
    expect(serverAgeStep('under14')).toBe('under14');
    expect(serverAgeStep(null)).toBe('existing');
  });

  it('서버 프로필을 받으면 그 계정 것으로 적고, 고르지 않은 계정은 다음에 묻게 비워 둔다', () => {
    expect(ageAfterProfile(age(null, 'adult'), profile('u1', 'adult'))).toEqual({ account: 'u1', band: 'adult' });
    expect(ageAfterProfile(age('u1', 'teen'), profile('u1', 'adult'))).toEqual({ account: 'u1', band: 'adult' });
    expect(ageAfterProfile(age('u1', 'adult'), profile('u1', 'adult'))).toBeNull();
    expect(ageAfterProfile(null, profile('u1', null))).toBeNull();
    expect(ageAfterProfile(age('u1', null), profile('u1', null))).toBeNull();
    // 계정을 읽지 못한 채 누른 "나중에"
    expect(ageAfterProfile(age(null, null), profile('u1', null))).toEqual({ account: 'u1', band: null });
  });
});

describe('앱을 열 때', () => {
  it('처음 설치 — 서버에 묻지 않고 고르기', async () => {
    const d = device({});
    expect(await d.consent.boot()).toBe('new');
    expect(d.me).not.toHaveBeenCalled();
  });

  it('이 계정으로 적은 값이 있으면 서버에 묻지 않는다', async () => {
    const open = device({ stored: age('u1', 'adult'), account: 'u1' });
    expect(await open.consent.boot()).toBe('ready');
    expect(open.me).not.toHaveBeenCalled();
    const kid = device({ stored: age('u1', 'under14'), account: 'u1' });
    expect(await kid.consent.boot()).toBe('under14');
  });

  it('예전 값만 있는 기존 사용자는 서버에 한 번 묻는다', async () => {
    const d = device({ stored: OLD_VALUE, account: 'u1', server: null });
    expect(await d.consent.boot()).toBe('existing');
    expect(d.me).toHaveBeenCalledTimes(1);
  });

  it('다른 계정의 값은 쓰지 않고 서버의 답으로 바꿔 적는다', async () => {
    const d = device({ stored: age('u2', 'adult'), account: 'u1', server: 'under14' });
    expect(await d.consent.boot()).toBe('under14');
    expect(d.saved()).toEqual({ account: 'u1', band: 'under14' });
  });

  it('서버에 닿지 않거나 서버가 아프면 막지 않고 연다 — 적지 않아 다음에 다시 묻는다', async () => {
    for (const error of [new NetworkError('offline'), new ApiError('http_error', '서버 오류', 500)]) {
      const d = device({ stored: OLD_VALUE, account: 'u1', server: error });
      expect(await d.consent.boot()).toBe('ready');
      expect(d.saved()).toBeNull();
    }
  });

  it('서버에 이 계정이 더 없으면 새 사용자', async () => {
    const d = device({ account: 'u1', server: new ApiError('unauthorized', '없음', 401) });
    expect(await d.consent.boot()).toBe('new');
  });

  it('서버가 답하지 않으면 3초 뒤 연다', async () => {
    vi.useFakeTimers();
    const d = device({ account: 'u1', server: 'adult' });
    const consent = createAgeConsent({ ...d.deps, me: () => new Promise(() => {}) });
    const step = consent.boot();
    await vi.advanceTimersByTimeAsync(3000);
    expect(await step).toBe('ready');
  });

  it('기기 저장소가 멈추면 0.8초 뒤 고르기 — 세션도 읽지 못한 것으로 본다', async () => {
    vi.useFakeTimers();
    const d = device({ account: 'u1' });
    const stuck = () => new Promise<never>(() => {});
    const consent = createAgeConsent({ ...d.deps, store: { ...d.store, getItem: stuck }, hasSession: stuck });
    const step = consent.boot();
    await vi.advanceTimersByTimeAsync(800);
    expect(await step).toBe('new');
  });
});

describe('바뀐 약관이 시행되기 전', () => {
  const before = { terms: OFF, last: OFF, now: TERMS_START - 7 * 86_400_000 };

  it('새 사용자는 예전처럼 만 14세 이상인지만 확인하고, 구간은 어디에도 적지 않는다', async () => {
    const d = device(before);
    expect(await d.consent.boot()).toBe('confirm');
    expect(await d.consent.confirm()).toBe('ready');
    expect(Object.keys(JSON.parse(d.raw()!)).sort()).toEqual(['at', 'minAge']);
    expect(await ageForNewAccount(d.store)).toBeUndefined();
    expect(await d.consent.boot()).toBe('ready');
    // 첫 화면을 서버의 답으로 늦추지 않는다
    expect([d.me, d.askTerms, d.setAge].map((f) => f.mock.calls.length)).toEqual([0, 0, 0]);
  });

  it('전부터 쓰던 사람은 묻지 않고 연다', async () => {
    const d = device({ ...before, stored: OLD_VALUE, account: 'u1' });
    expect(await d.consent.boot()).toBe('ready');
    expect([d.me.mock.calls.length, d.raw()]).toEqual([0, OLD_VALUE]);
  });

  it('시행 하루 앞부터는 서버에 묻지만, 서버가 아직이라고 하면 그대로다', async () => {
    const eve = { ...before, now: TERMS_START - 1 };
    expect(await device(eve).consent.boot()).toBe('confirm');
    const old = device({ ...eve, stored: OLD_VALUE, account: 'u1', server: 'unasked' });
    expect(await old.consent.boot()).toBe('ready');
    expect([old.me.mock.calls.length, old.raw()]).toEqual([1, OLD_VALUE]);
  });

  it('이어 둔 계정으로 들어가면 이 기기에도 확인으로 적는다', async () => {
    const d = device(before);
    expect(await d.consent.fromProfile(profile('u1', undefined))).toBe('ready');
    expect(isPlainConfirm(d.raw())).toBe(true);
  });
});

describe('시행되는 때', () => {
  const heardOff = { last: OFF, now: TERMS_START };

  it('첫 실행이 시행 뒤면 새 사용자는 구간부터, 전부터 쓰던 사람에게는 한 번 묻는다', async () => {
    expect(await device(heardOff).consent.boot()).toBe('new');
    expect(await device({ last: null, now: TERMS_START }).consent.boot()).toBe('new');
    expect(await device({ ...heardOff, stored: OLD_VALUE }).consent.boot()).toBe('new');
    expect(await device({ ...heardOff, stored: OLD_VALUE, account: 'u1', server: null }).consent.boot()).toBe('existing');
  });

  it('기기 시계가 앞서 가도 서버가 아직이라고 하면 예전 화면이다', async () => {
    const fast = { last: OFF, terms: OFF, now: TERMS_START + 30 * 86_400_000 };
    expect(await device(fast).consent.boot()).toBe('confirm');
    expect(await device({ ...fast, stored: OLD_VALUE, account: 'u1', server: 'unasked' }).consent.boot()).toBe('ready');
  });

  it('기기 시계가 늦으면 이번에는 예전 화면으로 열리고, 서버에게 들은 다음 실행부터 묻는다', async () => {
    const slow = { terms: ON, now: TERMS_START - 30 * 86_400_000, stored: OLD_VALUE, account: 'u1', server: null } as const;
    expect(await device({ ...slow, last: OFF }).consent.boot()).toBe('ready');
    expect(await device({ ...slow, last: ON }).consent.boot()).toBe('existing');
  });

  it('확인 화면을 켜 둔 채 시행되면 다시 정한다 — 계정이 없으면 고르기, 세션만 남은 기기면 그 계정의 구간대로', async () => {
    const slow = { last: OFF, now: TERMS_START - 30 * 86_400_000 };
    const again = async (over: Parameters<typeof device>[0]) => {
      const d = device({ ...slow, ...over });
      expect(await d.consent.boot()).toBe('confirm');
      return d.consent.boot(ON);
    };
    expect(await again({})).toBe('new');
    expect(await again({ terms: new NetworkError('offline') })).toBe('new');
    expect(await again({ account: 'u1', server: null })).toBe('existing');
    expect(await again({ account: 'u1', server: 'under14' })).toBe('under14');
    expect(await again({ account: 'u1', server: 'adult' })).toBe('ready');
  });

  it('서버에 닿지 않으면 마지막으로 들은 대로', async () => {
    const offline = new NetworkError('offline');
    const boot = (over: Parameters<typeof device>[0]) => device({ terms: offline, server: offline, ...over }).consent.boot();
    expect(await boot({ last: ON })).toBe('new');
    expect(await boot({ last: OFF })).toBe('confirm');
    expect(await boot({ last: OFF, stored: OLD_VALUE })).toBe('ready');
    expect(await boot({ last: ON, account: 'u1' })).toBe('ready');
    expect(await boot({ last: OFF, account: 'u1', stored: OLD_VALUE })).toBe('ready');
  });

  it('서버가 구간을 받지 않으면(미뤘거나 앞 버전) 고르기 화면에 가두지 않는다', async () => {
    const d = device({ account: 'u1', server: new ApiError('not_found', '없음', 404) });
    expect(await d.consent.choose('existing', 'adult')).toBe('ready');
    expect(d.saved()).toBeNull();
  });

  it('시행한 뒤에 미루면 고른 사람은 고른 대로, 새 사용자는 예전 확인으로 돌아간다', async () => {
    const postponed = { terms: { day: '2027-02-01', inForce: false }, last: { day: '2027-02-01', inForce: false } };
    expect(await device({ ...postponed, stored: age('u1', 'under14'), account: 'u1' }).consent.boot()).toBe('under14');
    expect(await device({ ...postponed, stored: age('u1', null), account: 'u1' }).consent.boot()).toBe('ready');
    expect(await device(postponed).consent.boot()).toBe('confirm');
  });
});

describe('웹 로그인에서 돌아와 그 계정으로 들어갈 때', () => {
  it.each([
    ['adult', 'ready'],
    ['teen', 'ready'],
    ['under14', 'under14'],
    [null, 'existing'],
  ] as const)('구간 %s → %s', async (band, step) => {
    // 지난 계정에서 적은 값이 남아 있어도 새 계정의 답을 따른다
    const d = device({ stored: age('u2', 'adult'), account: 'u1' });
    expect(await d.consent.fromProfile(profile('u1', band))).toBe(step);
    expect(d.me).not.toHaveBeenCalled();
    expect(d.saved()).toEqual(band ? { account: 'u1', band } : { account: 'u2', band: 'adult' });
    // 앱을 다시 열어도 같은 화면
    const again = createAgeConsent({ ...d.deps, me: async () => ({ profile: profile('u1', band) }) });
    expect(await again.boot()).toBe(step);
  });
});

describe('고르기', () => {
  it('새 사용자 — 기기에만 적고, 새 계정이 그 값으로 생긴 뒤 계정 것이 된다', async () => {
    const d = device({});
    expect(await d.consent.choose('new', 'teen')).toBe('ready');
    expect(d.setAge).not.toHaveBeenCalled();
    expect(d.saved()).toEqual({ account: null, band: 'teen' });
    expect(await ageForNewAccount(d.store)).toBe('teen');
    await noteProfileAge(d.store, profile('u1', 'teen'));
    expect(d.saved()).toEqual({ account: 'u1', band: 'teen' });
  });

  it('새 사용자인 줄 알고 골랐는데 전부터 있던 계정이면 고른 값을 서버에 보낸다', async () => {
    const d = device({ stored: age(null, 'teen'), account: 'u1', server: null });
    expect((await sendPickedAge(d.store, profile('u1', null), d.setAge)).ageBand).toBe('teen');
    expect(d.setAge).toHaveBeenCalledWith('teen');
    // 못 보내면 고르지 않은 계정으로 두고, 이미 고른 계정·"나중에"·다른 계정 값은 보내지 않는다
    const down = device({ stored: age(null, 'teen'), account: 'u1', server: new NetworkError('offline') });
    expect((await sendPickedAge(down.store, profile('u1', null), down.setAge)).ageBand).toBeNull();
    for (const [stored, band] of [[age(null, 'teen'), 'adult'], [age(null, null), null], [age('u2', 'teen'), null], [null, null]] as const) {
      const other = device({ stored, account: 'u1', server: null });
      expect((await sendPickedAge(other.store, profile('u1', band), other.setAge)).ageBand).toBe(band);
      expect(other.setAge).not.toHaveBeenCalled();
    }
  });

  it('나이 카드를 띄워 둔 사이 다른 탭이 계정을 만들었으면 그 계정으로 이어 간다', async () => {
    let stored: StoredSession | null = null;
    let made = 0;
    const store = {
      load: async () => stored,
      save: async (next: StoredSession) => void (stored = next),
      clear: async () => void (stored = null),
      archive: async () => {},
    };
    const send = async (path: string) => {
      if (path === '/auth/anonymous') made += 1;
      return { token: `t${made}`, profile: profile(`u${made}`, 'teen') };
    };
    const [first, second] = [1, 2].map(() => createSession({ store, send: send as never }));
    expect(await first!.token()).toBeNull();
    expect((await second!.ensure()).id).toBe('u1');
    expect((await first!.ensure()).id).toBe('u1');
    expect([made, stored]).toEqual([1, { token: 't1', account: 'u1' }]);
  });

  it('새 사용자가 만 14세 미만이면 서버에도 기기에도 남기지 않는다', async () => {
    const d = device({});
    expect(await d.consent.choose('new', 'under14')).toBe('new');
    expect(d.setAge).not.toHaveBeenCalled();
    expect(d.saved()).toBeNull();
    expect(await ageForNewAccount(d.store)).toBeUndefined();
  });

  it('기존 사용자 — 서버에 저장하고 다음 화면을 정한다', async () => {
    const adult = device({ account: 'u1', server: null });
    expect(await adult.consent.choose('existing', 'adult')).toBe('ready');
    expect(adult.setAge).toHaveBeenCalledWith('adult');
    expect(adult.saved()).toEqual({ account: 'u1', band: 'adult' });
    const kid = device({ account: 'u1', server: null });
    expect(await kid.consent.choose('existing', 'under14')).toBe('under14');
    expect(await kid.consent.choose('under14', 'teen')).toBe('ready');
  });

  it('저장하지 못하면 던지고 적지 않는다', async () => {
    const d = device({ account: 'u1', server: new NetworkError('offline') });
    await expect(d.consent.choose('existing', 'adult')).rejects.toBeInstanceOf(NetworkError);
    expect(d.saved()).toBeNull();
  });

  it('"나중에"는 적어 두고 다시 막아서지 않는다', async () => {
    const d = device({ stored: OLD_VALUE, account: 'u1', server: null });
    expect(await d.consent.boot()).toBe('existing');
    expect(await d.consent.later()).toBe('ready');
    expect(d.saved()).toEqual({ account: 'u1', band: null });
    expect(await d.consent.boot()).toBe('ready');
    expect(d.me).toHaveBeenCalledTimes(1);
  });
});

describe('나이로 막힌 요청', () => {
  it('쌓아 둔 기록과 계획을 버리지 않는다', () => {
    for (const code of ['age_required', 'guardian_required', 'plaza_closed']) {
      expect(isAgeDenied(denied(code))).toBe(true);
      expect(isRejected(denied(code))).toBe(false);
    }
  });

  it('다른 거절은 전처럼 버리고, 닿지 못함·세션·시간 초과·몰림·서버 오류는 남긴다', () => {
    expect(isRejected(new ApiError('invalid_input', '', 400))).toBe(true);
    expect(isRejected(new ApiError('theme_locked', '', 403))).toBe(true);
    for (const status of [401, 408, 429, 500]) expect(isRejected(new ApiError('x', '', status))).toBe(false);
    expect(isRejected(new NetworkError('offline'))).toBe(false);
    expect(isAgeDenied(new ApiError('age_required', '', 400))).toBe(false);
  });

  it('쌓인 공유는 나만 보기로 남기고, 다른 실패는 그대로 던진다', async () => {
    const save = vi.fn(async () => {});
    expect(await shareOrKeep(async () => {}, save)).toBe('shared');
    expect(save).not.toHaveBeenCalled();
    expect(await shareOrKeep(() => Promise.reject(denied('age_required')), save)).toBe('kept');
    expect(save).toHaveBeenCalledTimes(1);
    await expect(shareOrKeep(() => Promise.reject(new NetworkError('offline')), save)).rejects.toBeInstanceOf(NetworkError);
    await expect(
      shareOrKeep(() => Promise.reject(denied('plaza_closed')), () => Promise.reject(new NetworkError('offline'))),
    ).rejects.toBeInstanceOf(NetworkError);
    expect(save).toHaveBeenCalledTimes(1);
  });
});

describe('앱 안에서 묻기', () => {
  const sheet = () => {
    const calls: boolean[] = [];
    return { calls, off: hostAgeAsk((open) => calls.push(open)) };
  };

  it('시트가 떠 있는 동안 또 물어도 한 번만 띄우고 함께 답한다', async () => {
    const root = sheet();
    const answers = Promise.all([askAge(), askAge()]);
    answerAge(true);
    expect(await answers).toEqual([true, true]);
    expect(root.calls).toEqual([true, false]);
    root.off();
  });

  it('가장 나중에 붙은 시트가 받고, 그것이 사라지면 앞의 시트가 받는다', async () => {
    const root = sheet();
    const inBag = sheet();
    const first = askAge();
    answerAge(false);
    expect(await first).toBe(false);
    expect([root.calls, inBag.calls]).toEqual([[], [true, false]]);
    inBag.off();
    const second = askAge();
    answerAge(true);
    expect(await second).toBe(true);
    expect(root.calls).toEqual([true, false]);
    root.off();
  });

  it('시트보다 먼저 물으면 붙는 대로 띄우고, 묻는 중에 사라지면 고르지 않은 것으로 답한다', async () => {
    const early = askAge();
    const root = sheet();
    expect(root.calls).toEqual([true]);
    root.off();
    expect(await early).toBe(false);
  });
});
