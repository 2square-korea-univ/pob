import { Redirect } from 'expo-router';
import React from 'react';

import { useAppState } from '@/state/AppState';
import { canReadPlaza } from '../../../packages/shared/src';

/** 광장 탭·글·단추를 보일지 */
export function usePlazaOpen(): boolean {
  return canReadPlaza(useAppState().profile.ageBand ?? null);
}

/** 광장 화면마다 맨 바깥 — 광장이 닫힌 나이면 주소로 들어와도 오늘 탭으로 */
export function PlazaDoor({ children }: { children: React.ReactNode }) {
  return usePlazaOpen() ? <>{children}</> : <Redirect href="/" />;
}
