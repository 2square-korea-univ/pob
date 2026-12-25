import React, { createContext, useContext, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { request } from '@/api/client';
import { readFeatures, type Feature, type Features } from '../../packages/shared/src/features';

const FeatureContext = createContext<Features | null>(null);

export function FeatureProvider({ children }: React.PropsWithChildren) {
  const [features, setFeatures] = useState<Features | null>(null);
  useEffect(() => {
    let revision = 0;
    const refresh = async () => {
      const current = ++revision;
      const result = await request<unknown>('/features', { auth: false }).catch(() => null);
      if (revision === current) setFeatures(readFeatures(result));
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
  return <FeatureContext.Provider value={features}>{children}</FeatureContext.Provider>;
}

export function useFeature(key: Feature): boolean {
  return useContext(FeatureContext)?.[key] === true;
}

export function useFeaturesReady(): boolean {
  return useContext(FeatureContext) !== null;
}
