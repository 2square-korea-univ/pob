import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Image, PixelRatio } from 'react-native';

import { avatarApi, avatarImageUrl } from '@/api/avatar';
import { ApiError, loadStoredAccount } from '@/api/client';
import { useAiConsent } from '@/state/AiConsent';
import { useAppState } from '@/state/AppState';
import { useFirstReward } from '@/state/FirstReward';
import type { AvatarHero } from '@/theme/ThemeContext';
import {
  AVATAR_SHEET_ORDER,
  EMPTY_AVATAR_VIEW,
  isThemeId,
  type AvatarPicks,
  type AvatarView,
  type HeroMood,
} from '../../packages/shared/src';

/**
 * 내 캐릭터 (셀카로 그린 것, 또는 머리·옷 색을 고른 것). 정본은 서버 GET /me/avatar (docs/GAME_SYSTEM.md 25절).
 *
 * - 그림은 여섯 모습을 다 받아 둔 뒤에만 윤슬 자리에 끼운다(ThemeProvider의 hero). 하나라도 못 받으면 윤슬 그대로.
 * - 셀카는 서버가 30초쯤 그린다. 그동안 2.5초마다 다시 묻는다 — 화면을 넘겨도 다 되면 바뀐다.
 * - 겨울 코트(첫 레벨업 선물)를 입은 모습은 따로 받는다(coatKey). 서버가 셀카 뒤에 이어 그리고, 코트를 입었는데
 *   아직 없으면 한 번 더 물어 그리게 한다. 받기 전에는 코트를 입어도 지금 모습.
 * - 마지막 캐릭터를 그 계정과 함께 기기에 적어 두어, 다음 실행에 서버를 기다리지 않고 그린다.
 */

const CACHE_KEY = 'haru.avatar.current';
const POLL_MS = 2500;

export type SelfieSend = 'making' | 'limit' | 'closed' | 'offline' | 'failed';

interface AvatarState {
  view: AvatarView;
  /** 서버에서 한 번이라도 받았는지 */
  loaded: boolean;
  /** 서버에 닿아 있는지 (셀카·고르기는 서버가 그린다) */
  online: boolean;
  /** 윤슬 자리에 끼울 그림 (다 받아 둔 뒤) */
  hero: AvatarHero | null;
  making: boolean;
  sendSelfie: (base64: string) => Promise<SelfieSend>;
  pick: (picks: AvatarPicks) => Promise<boolean>;
  reset: () => Promise<boolean>;
  /** 새로 받은 값을 준다. 닿지 못했으면 null */
  refresh: () => Promise<AvatarView | null>;
}

const AvatarContext = createContext<AvatarState | null>(null);

type Current = NonNullable<AvatarView['current']>;

interface Cached {
  account: string;
  current: Current;
}

function parseCached(raw: string | null): Cached | null {
  try {
    const value = raw ? (JSON.parse(raw) as Partial<Cached>) : null;
    const current = value?.current;
    if (!value?.account || !current || typeof current.key !== 'string' || !isThemeId(current.themeId)) return null;
    return { account: value.account, current };
  } catch {
    return null;
  }
}

/** Provider가 다시 올라와도 이번 실행에서 안 것을 잃지 않게 (Tutorial과 같은 까닭) */
let remembered: { account: string | null; view: AvatarView; loaded: boolean } = {
  account: null,
  view: EMPTY_AVATAR_VIEW,
  loaded: false,
};

/** 계정을 지운 뒤 — 지운 계정의 캐릭터를 새 계정이 이어받지 않게 */
export function forgetAvatarMemory() {
  remembered = { account: null, view: EMPTY_AVATAR_VIEW, loaded: false };
}

const imageScale = (): 2 | 3 => (PixelRatio.get() >= 2.5 ? 3 : 2);

type HeroImages = Record<HeroMood, { uri: string }>;

/** 그림 폴더 하나의 여섯 모습을 받아 둔다. 다 받으면 그 그림, 하나라도 못 받으면 null */
async function prefetchSet(key: string): Promise<{ key: string; images: HeroImages } | null> {
  const scale = imageScale();
  const urls = AVATAR_SHEET_ORDER.map((mood) => [mood, avatarImageUrl(key, mood, scale)] as const);
  try {
    // 네이티브는 true로, 웹(react-native-web)은 값 없이 끝난다 — false나 거절만 못 받은 것
    const done = await Promise.all(urls.map(([, url]) => Image.prefetch(url)));
    if (done.some((d) => d === false)) return null;
  } catch {
    return null;
  }
  return { key, images: Object.fromEntries(urls.map(([mood, uri]) => [mood, { uri }])) as HeroImages };
}

export function AvatarProvider({ children }: { children: React.ReactNode }) {
  const { profile, mode } = useAppState();
  const { coatOn } = useFirstReward();
  const { view: consent } = useAiConsent();
  const account = mode === 'online' ? profile.id : null;
  const [view, setView] = useState<AvatarView>(remembered.view);
  const [loaded, setLoaded] = useState(remembered.loaded);
  const owner = useRef<string | null>(remembered.account);
  const [fetched, setFetched] = useState<{ key: string; images: HeroImages } | null>(null);
  const [coatFetched, setCoatFetched] = useState<{ key: string; images: HeroImages } | null>(null);

  useEffect(() => {
    remembered = { account: owner.current, view, loaded };
  }, [view, loaded]);

  // 다음 실행: 기기에 적어 둔 캐릭터 (지금 토큰의 계정 것일 때만)
  useEffect(() => {
    if (remembered.loaded) return;
    let live = true;
    void (async () => {
      const [raw, signedIn] = await Promise.all([AsyncStorage.getItem(CACHE_KEY).catch(() => null), loadStoredAccount()]);
      const cached = parseCached(raw);
      if (!live || !cached || cached.account !== signedIn || owner.current !== null) return;
      owner.current = cached.account;
      setView((prev) => (prev.current ? prev : { ...prev, current: cached.current }));
    })();
    return () => {
      live = false;
    };
  }, []);

  const accept = useCallback(
    (next: AvatarView, forAccount: string | null) => {
      if (forAccount && owner.current !== null && owner.current !== forAccount) return;
      if (forAccount) owner.current = forAccount;
      setView(next);
      setLoaded(true);
      if (!forAccount) return;
      if (next.current) {
        AsyncStorage.setItem(CACHE_KEY, JSON.stringify({ account: forAccount, current: next.current })).catch(() => {});
      } else {
        AsyncStorage.removeItem(CACHE_KEY).catch(() => {});
      }
    },
    [],
  );

  const refresh = useCallback(async () => {
    if (!account) return null;
    try {
      const res = await avatarApi.get();
      accept(res.avatar, account);
      return res.avatar;
    } catch {
      return null; // 닿지 못하면 지금 그대로 (다음 기회에)
    }
  }, [account, accept]);

  // 계정이 바뀌면 앞 계정의 캐릭터를 내리고 새로 받는다
  useEffect(() => {
    if (!account) return;
    if (owner.current !== null && owner.current !== account) {
      owner.current = account;
      setView(EMPTY_AVATAR_VIEW);
      setLoaded(false);
      AsyncStorage.removeItem(CACHE_KEY).catch(() => {});
    }
    void refresh();
  }, [account, refresh]);

  // 셀카를 외부 AI로 보내는 동의가 바뀌면 찍을 수 있는지도 바뀐다. 켜면 서버가 미뤄 둔 코트 차림도 그리기 시작한다
  const selfieGranted = consent?.selfie.granted;
  const seenGranted = useRef(selfieGranted);
  useEffect(() => {
    if (selfieGranted === undefined || selfieGranted === seenGranted.current) return;
    const first = seenGranted.current === undefined;
    seenGranted.current = selfieGranted;
    if (!first) void refresh();
  }, [selfieGranted, refresh]);

  // 그리는 중이면 다시 묻는다 (셀카, 그 뒤 코트 차림)
  const making = view.job?.state === 'making';
  const polling = making || view.coatMaking === true;
  useEffect(() => {
    if (!polling || !account) return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [polling, account, refresh]);

  // 그림이 바뀌면 여섯 모습을 받아 둔 뒤에 끼운다 (받기 전·지금 그림과 다른 것은 끼우지 않는다)
  const current = view.current;
  const currentKey = current?.key ?? null;
  const currentTheme = current?.themeId ?? null;
  // 옛 서버·기기에 적어 둔 것에는 coatKey가 없다
  const coatKey = current?.coatKey ?? null;
  useEffect(() => {
    if (!currentKey) return;
    let live = true;
    void prefetchSet(currentKey).then((next) => {
      if (live) setFetched(next);
    });
    return () => {
      live = false;
    };
  }, [currentKey]);
  useEffect(() => {
    if (!coatKey) return;
    let live = true;
    void prefetchSet(coatKey).then((next) => {
      if (live) setCoatFetched(next);
    });
    return () => {
      live = false;
    };
  }, [coatKey]);
  const hero = useMemo<AvatarHero | null>(() => {
    if (!currentKey || !currentTheme || fetched?.key !== currentKey) return null;
    const coatImages = coatKey && coatFetched?.key === coatKey ? coatFetched.images : null;
    return { key: currentKey, themeId: currentTheme, images: fetched.images, coatImages };
  }, [currentKey, currentTheme, fetched, coatKey, coatFetched]);

  // 코트를 입었는데 코트 차림이 없으면 한 번 묻는다 — 서버가 그리기 시작하고(coatMaking) 위에서 기다린다
  const needCoat = coatOn && !!currentKey && !coatKey;
  useEffect(() => {
    if (needCoat) void refresh();
  }, [needCoat, refresh]);

  const sendSelfie = useCallback(
    async (base64: string): Promise<SelfieSend> => {
      if (!account) return 'offline';
      try {
        const res = await avatarApi.selfie(base64);
        accept(res.avatar, account);
        return 'making';
      } catch (error) {
        void refresh();
        if (!(error instanceof ApiError)) return 'offline';
        if (error.status === 409) return 'making';
        if (error.status === 403) return 'limit';
        if (error.status === 503) return 'closed';
        return 'failed';
      }
    },
    [account, accept, refresh],
  );

  const pick = useCallback(
    async (picks: AvatarPicks) => {
      if (!account) return false;
      try {
        const res = await avatarApi.picks(picks);
        accept(res.avatar, account);
        return true;
      } catch {
        return false;
      }
    },
    [account, accept],
  );

  const reset = useCallback(async () => {
    if (!account) return false;
    try {
      const res = await avatarApi.reset();
      accept(res.avatar, account);
      return true;
    } catch {
      return false;
    }
  }, [account, accept]);

  const value = useMemo<AvatarState>(
    () => ({ view, loaded, online: !!account, hero, making, sendSelfie, pick, reset, refresh }),
    [view, loaded, account, hero, making, sendSelfie, pick, reset, refresh],
  );
  return <AvatarContext.Provider value={value}>{children}</AvatarContext.Provider>;
}

export function useAvatar(): AvatarState {
  const value = useContext(AvatarContext);
  if (!value) throw new Error('useAvatar는 AvatarProvider 안에서만 쓴다');
  return value;
}
