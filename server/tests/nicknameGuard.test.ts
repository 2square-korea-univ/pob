import { describe, expect, it } from 'vitest';

import { createNicknameGuard } from '../../src/api/nicknameGuard.js';
import type { UserProfile } from '../../packages/shared/src/index.js';

/** 닉네임을 정하기 전에 보낸 요청이 늦게 올라가도 옛 닉네임과 고르기 카드로 돌아가지 않는다 (src/api/nicknameGuard.ts) */

const profile = (name: string, pick: 'first' | 'moved' | null, id = 'me', level = 1) =>
  ({ id, name, level, nicknameState: { pick, changedAt: null, previous: null } }) as unknown as UserProfile;

describe('늦게 온 프로필', () => {
  it('닉네임을 정하기 전에 보낸 요청이면 닉네임 칸만 새 값으로 바꾼다', () => {
    const guard = createNicknameGuard();
    const slow = guard.send();
    guard.send(); // 닉네임 정하기
    guard.learn(profile('별빛', null));
    const late = guard.receive({ profile: profile('모험가384920', 'moved', 'me', 7) }, slow);
    expect(guard.latest(late.profile)).toEqual(profile('별빛', null, 'me', 7));
  });

  it('답은 먼저 왔지만 다른 답을 기다리느라 늦게 올라가도 같다', () => {
    const guard = createNicknameGuard();
    const me = guard.receive({ profile: profile('모험가384920', 'moved') }, guard.send());
    guard.send();
    guard.learn(profile('별빛', null));
    expect(guard.latest(me.profile)).toEqual(profile('별빛', null));
  });

  it('정한 뒤에 보낸 요청은 서버 값 그대로다 — 다른 기기에서 또 바꿨을 수 있다', () => {
    const guard = createNicknameGuard();
    guard.send();
    guard.learn(profile('별빛', null));
    const fresh = guard.receive({ profile: profile('달빛', null) }, guard.send());
    expect(guard.latest(fresh.profile)).toBe(fresh.profile);
  });

  it('닉네임을 정한 답 둘이 뒤바뀌어 와도 나중에 보낸 것이 남는다', () => {
    const guard = createNicknameGuard();
    const first = guard.send();
    const second = guard.send();
    guard.learn(guard.receive({ profile: profile('달빛', null) }, second).profile);
    const late = guard.receive({ profile: profile('별빛', null) }, first).profile;
    expect(guard.learn(late).name).toBe('달빛');
    expect(guard.latest(late).name).toBe('달빛');
  });

  it('다른 계정의 프로필과 서버에서 오지 않은 프로필은 건드리지 않는다', () => {
    const guard = createNicknameGuard();
    const slow = guard.send();
    guard.learn(profile('별빛', null));
    const other = guard.receive({ profile: profile('모험가000001', 'first', 'other') }, slow).profile;
    expect(guard.latest(other)).toBe(other);
    const local = profile('모험가', null);
    expect(guard.latest(local)).toBe(local);
    for (const response of [{ profile: null }, { items: [] }, null]) expect(guard.receive(response, slow)).toBe(response);
  });
});
