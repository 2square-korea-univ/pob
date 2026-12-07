import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { isThemeId, type ThemeId } from '../../packages/shared/src';
import { getThemePack, type ThemePack } from './packs';

/**
 * 테마 — 저장은 키로, 이름·그림은 그릴 때 여기서 찾는다.
 *
 * - useTheme(): 그리는 자리의 테마. 보통은 지금 테마(프로필 themeId)이고, 기록 하나를 그리는
 *   RecordTheme 안에서는 그 기록을 쓴 때의 테마다 (전리품 이름·그림, 능력치 이름, 칭호).
 * - useAppTheme(): 언제나 지금 테마. 윤슬은 "지금의 나"라서 기록 결과 화면에서도 지금 테마로 그린다.
 *
 * 마지막 테마 id를 기기에 적어 두고 앱을 열 때 먼저 쓴다 — 서버 프로필이 오기 전 노말 윤슬이 잠깐 보였다가
 * 바뀌는 깜빡임을 막는다.
 */

const LAST_THEME_KEY = 'haru.theme.id';

const DEFAULT_PACK = getThemePack(null);
const AppThemeContext = createContext<ThemePack>(DEFAULT_PACK);
const ScopeThemeContext = createContext<ThemePack>(DEFAULT_PACK);

/**
 * @param themeId 서버 프로필의 테마 (confirmed가 false면 아직 서버에서 받지 못한 값)
 * @param confirmed 서버가 준 값이면 true — 그때만 기기에 적고, 아니면 기기에 적어 둔 마지막 테마를 먼저 쓴다
 */
export function ThemeProvider({
  themeId,
  confirmed,
  children,
}: {
  themeId: string | null | undefined;
  confirmed: boolean;
  children: React.ReactNode;
}) {
  const [saved, setSaved] = useState<ThemeId | null>(null);

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(LAST_THEME_KEY)
      .then((value) => {
        if (!cancelled && isThemeId(value)) setSaved(value);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // 서버가 준 테마를 기기에 적는다 (같은 값은 한 번만)
  const written = useRef<string | null>(null);
  useEffect(() => {
    if (!confirmed || !isThemeId(themeId) || written.current === themeId) return;
    written.current = themeId;
    AsyncStorage.setItem(LAST_THEME_KEY, themeId).catch(() => {});
  }, [confirmed, themeId]);

  const pack = getThemePack(confirmed ? themeId : (saved ?? themeId));
  return (
    <AppThemeContext.Provider value={pack}>
      <ScopeThemeContext.Provider value={pack}>{children}</ScopeThemeContext.Provider>
    </AppThemeContext.Provider>
  );
}

/** 이 안에서 useTheme()은 그 기록(광장 카드)을 쓴 때의 테마를 준다. 테마가 없는 옛 값이면 노말 */
export function RecordTheme({ themeId, children }: { themeId: string | null | undefined; children: React.ReactNode }) {
  const pack = useRecordTheme(themeId);
  return <ScopeThemeContext.Provider value={pack}>{children}</ScopeThemeContext.Provider>;
}

/** 그리는 자리의 테마 (기록 안이면 그 기록 테마, 아니면 지금 테마) */
export function useTheme(): ThemePack {
  return useContext(ScopeThemeContext);
}

/** 지금 테마 — 윤슬 그림·말 */
export function useAppTheme(): ThemePack {
  return useContext(AppThemeContext);
}

/** 기록 하나의 테마 묶음 */
export function useRecordTheme(themeId: string | null | undefined): ThemePack {
  return useMemo(() => getThemePack(themeId), [themeId]);
}
