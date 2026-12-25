import React, { createContext, useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { request } from '@/api/client';
import type { Feature } from '../../packages/shared/src/features';
import { FEATURE_POLL_MS, FEATURES_LOADING, settleFeatures, type FeatureFlags } from './featureFlags';

/** 기능 스위치 (docs/FEATURES.md) — 시작할 때, 앱으로 돌아올 때, 쓰는 동안 1분마다 서버 값을 받는다. 못 받는 동안에는 더 자주 묻는다 */
const FeatureContext = createContext<FeatureFlags>(FEATURES_LOADING);

export function FeatureProvider({ children }: React.PropsWithChildren) {
  const [flags, setFlags] = useState(FEATURES_LOADING);
  useEffect(() => {
    let revision = 0;
    let current = FEATURES_LOADING;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = async () => {
      const mine = ++revision;
      clearTimeout(timer);
      const answer = await request<unknown>('/features', { auth: false }).catch(() => null);
      if (revision !== mine) return;
      current = settleFeatures(current, answer, Date.now());
      setFlags(current);
      // 앱이 뒤에 있으면 쉬고, 돌아올 때 아래에서 다시 묻는다
      timer = setTimeout(() => {
        if (AppState.currentState === 'active') void refresh();
      }, FEATURE_POLL_MS[current.status]);
    };
    void refresh();
    const listener = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      current = { ...current, missedSince: null }; // 뒤에 있던 시간은 못 받은 시간이 아니다
      void refresh();
    });
    return () => {
      revision++;
      clearTimeout(timer);
      listener.remove();
    };
  }, []);
  return <FeatureContext.Provider value={flags}>{children}</FeatureContext.Provider>;
}

export function useFeature(key: Feature): boolean {
  return useContext(FeatureContext).features[key];
}

/** 첫 답을 기다리는 중인지, 서버에 닿지 못한 것인지, 서버 값을 아는지 — 링크로 바로 열리는 화면이 까닭을 말할 때 */
export function useFeaturesStatus(): FeatureFlags['status'] {
  return useContext(FeatureContext).status;
}

export function useFeaturesReady(): boolean {
  return useFeaturesStatus() !== 'loading';
}
