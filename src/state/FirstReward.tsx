import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { api, ApiError, type AuthProvider } from '@/api/client';
import { identityAdapters, type IdentityAdapter } from '@/api/identity';
import { useAppState } from '@/state/AppState';
import {
  boostDaysLeft,
  type FirstReward,
  isBoostOn,
  isFirstRewardDue,
  parseFirstReward,
} from '../../packages/shared/src';

/**
 * 첫 레벨업 선물 (GAME_SYSTEM 24절) — 아공간 주머니·겨울 코트·일주일 경험치 버프권, 그리고 버프권을 받는 로그인.
 *
 * 정본은 서버 프로필(profile.firstReward·linkedProviders)이다. 열기·입기·받기·로그인 응답은 곧바로 화면에 쓰고
 * (서버가 돌려준 값), 프로필을 새로 받으면 그 값으로 돌아간다. 서버에 닿지 못하면 아무것도 바꾸지 않는다 —
 * 선물은 서버가 준다 (기기에서 먼저 열어 두지 않는다).
 */

export type SignInResult = 'ok' | 'cancel' | 'taken' | 'error';

interface FirstRewardState {
  reward: FirstReward;
  /** 첫 레벨업을 했고 아직 열지 않았다 */
  due: boolean;
  /** 코트를 입고 있다 (열었고 입음) */
  coatOn: boolean;
  /** 로그인(계정 지키기)을 이었다 */
  signedIn: boolean;
  /** 버프가 지금 켜져 있다 */
  boostOn: boolean;
  /** 버프 남은 날 (켜져 있지 않으면 0) */
  boostDaysLeft: number;
  /** 이 빌드에서 쓸 수 있는 로그인 (null = 아직 묻는 중) */
  providers: IdentityAdapter[] | null;
  /** 선물 열기. 열었으면(이미 열었어도) true */
  open: () => Promise<boolean>;
  /** 보관한 버프권 받기 (로그인한 뒤) */
  claimBoost: () => Promise<boolean>;
  wearCoat: (worn: boolean) => Promise<void>;
  /** 로그인 — 이으면 보관한 버프권도 바로 받는다 */
  signIn: (provider: AuthProvider) => Promise<SignInResult>;
}

const FirstRewardContext = createContext<FirstRewardState | null>(null);

/** 같은 선물 상태인지 견주는 열쇠 (키 차례와 상관없이) */
const rewardKey = (r: FirstReward) => {
  const b = r.boost;
  return [r.openedAt, r.coatWorn, b?.state ?? '', b?.state === 'held' ? b.heldAt : b ? `${b.startsAt}~${b.endsAt}` : ''].join('|');
};

export function FirstRewardProvider({ children }: { children: React.ReactNode }) {
  const { profile, mode, refreshCharacter, showToast } = useAppState();
  const server = useMemo(() => parseFirstReward(profile.firstReward), [profile.firstReward]);
  /** 응답으로 받은 값 — 그 계정의 프로필을 새로 받을 때까지 */
  const [local, setLocal] = useState<{ account: string; reward?: FirstReward; linked?: string[] } | null>(null);
  const mine = local?.account === profile.id ? local : null;
  const reward = mine?.reward ?? server;
  const linked = mine?.linked ?? profile.linkedProviders ?? [];

  /** 응답 값을 쓰고 프로필을 새로 받는다. 새 프로필이 같은 값이 되면 응답 값을 내린다 (받지 못하면 응답 값 그대로) */
  const settle = useCallback(
    async (patch: { reward?: FirstReward; linked?: string[] }) => {
      const account = profile.id;
      setLocal((prev) => ({ ...(prev?.account === account ? prev : {}), account, ...patch }));
      await refreshCharacter();
    },
    [profile.id, refreshCharacter],
  );
  useEffect(() => {
    if (!mine) return;
    const sameReward = !mine.reward || rewardKey(mine.reward) === rewardKey(server);
    const sameLinked = !mine.linked || mine.linked.join() === (profile.linkedProviders ?? []).join();
    if (sameReward && sameLinked) setLocal(null);
  }, [mine, server, profile.linkedProviders]);

  const [enabled, setEnabled] = useState<AuthProvider[] | null>(null);
  useEffect(() => {
    if (mode !== 'online' || enabled) return;
    let alive = true;
    api.authProviders().then(
      (res) => alive && setEnabled(res.providers),
      () => alive && setEnabled([]),
    );
    return () => {
      alive = false;
    };
  }, [mode, enabled]);
  const providers = useMemo(() => (enabled ? identityAdapters(enabled) : null), [enabled]);

  const open = useCallback(async () => {
    if (reward.openedAt) return true;
    try {
      const res = await api.openFirstReward();
      await settle({ reward: res.firstReward });
      return true;
    } catch {
      showToast('선물을 열지 못했어요. 잠시 뒤에 다시 열어 주세요');
      return false;
    }
  }, [reward.openedAt, settle, showToast]);

  const claimBoost = useCallback(async () => {
    try {
      const res = await api.claimXpBoost();
      await settle({ reward: res.firstReward });
      return true;
    } catch (error) {
      if (!(error instanceof ApiError && error.code === 'login_required')) {
        showToast('버프권을 받지 못했어요. 잠시 뒤에 다시 받아 주세요');
      }
      return false;
    }
  }, [settle, showToast]);

  const wearCoat = useCallback(
    async (worn: boolean) => {
      // 입기·벗기는 바로 보인다 — 서버에 닿지 못하면 되돌린다
      const before = reward;
      setLocal((prev) => ({ ...(prev?.account === profile.id ? prev : {}), account: profile.id, reward: { ...before, coatWorn: worn } }));
      try {
        const res = await api.wearCoat(worn);
        await settle({ reward: res.firstReward });
      } catch {
        setLocal((prev) => (prev?.account === profile.id ? { ...prev, reward: before } : prev));
        showToast('옷을 갈아입지 못했어요. 잠시 뒤에 다시 해 주세요');
      }
    },
    [reward, profile.id, settle, showToast],
  );

  const signIn = useCallback(
    async (provider: AuthProvider): Promise<SignInResult> => {
      const adapter = providers?.find((p) => p.provider === provider);
      if (!adapter) return 'error';
      let idToken: string | null;
      try {
        idToken = await adapter.signIn();
      } catch {
        return 'error';
      }
      if (!idToken) return 'cancel';
      try {
        const res = await api.linkIdentity(provider, idToken);
        let next = res.profile ? parseFirstReward(res.profile.firstReward) : reward;
        // 보관한 버프권은 로그인하자마자 받는다
        if (next.boost?.state === 'held') {
          next = (await api.claimXpBoost().catch(() => null))?.firstReward ?? next;
        }
        await settle({ reward: next, linked: res.linked });
        return 'ok';
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) return 'taken';
        return 'error';
      }
    },
    [providers, reward, settle],
  );

  const now = new Date().toISOString();
  const value = useMemo<FirstRewardState>(
    () => ({
      reward,
      due: mode === 'online' && isFirstRewardDue(profile, reward),
      coatOn: !!reward.openedAt && reward.coatWorn,
      signedIn: linked.length > 0,
      boostOn: isBoostOn(reward.boost, now),
      boostDaysLeft: boostDaysLeft(reward.boost, now),
      providers,
      open,
      claimBoost,
      wearCoat,
      signIn,
    }),
    // now는 분 단위로만 의미가 있다 — 다른 값이 바뀔 때 함께 다시 잰다
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [reward, mode, profile, linked, providers, open, claimBoost, wearCoat, signIn],
  );
  return <FirstRewardContext.Provider value={value}>{children}</FirstRewardContext.Provider>;
}

export function useFirstReward(): FirstRewardState {
  const value = useContext(FirstRewardContext);
  if (!value) throw new Error('useFirstReward는 FirstRewardProvider 안에서 써요');
  return value;
}
