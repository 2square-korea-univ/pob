import React, { createContext, useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { request } from '@/api/client';
import type { Feature } from '../../packages/shared/src/features';
import { FEATURES_LOADING, settleFeatures, type FeatureFlags } from './featureFlags';

/** 기능 스위치 (docs/FEATURES.md) — 시작할 때, 앱으로 돌아올 때, 쓰는 동안 1분마다 서버 값을 받는다 */
const FeatureContext = createContext<FeatureFlags>(FEATURES_LOADING);

export function FeatureProvider({ children }: React.PropsWithChildren) {
  const [flags, setFlags] = useState(FEATURES_LOADING);
  useEffect(() => {
    let revision = 0;
    const refresh = async () => {
      const current = ++revision;
      const answer = await request<unknown>('/features', { auth: false }).catch(() => null);
      if (revision === current) setFlags((prev) => settleFeatures(prev, answer));
    };
    void refresh();
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void refresh();
    }, 60_000);
    return () => {
      revision++;
      listener.remove();
      clearInterval(timer);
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
