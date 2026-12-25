import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import type { WinterLook } from '@/components/wardrobe/winter';
import { callWinterSprite } from '@/components/wardrobe/WinterFigure';
import { useAppState } from './AppState';
import { useAvatar } from './Avatar';
import { adoptLooks, CLOSET_KEY, closetScope, readCloset, saveCloset, saveLook, type Closet } from './winterCloset';

interface WinterState {
  scope: string;
  worn: WinterLook | null;
  ready: boolean;
  saving: boolean;
  apply: (look: WinterLook | null) => Promise<boolean>;
}

const WinterContext = createContext<WinterState | null>(null);

export function WinterProvider({ children }: { children: React.ReactNode }) {
  const { profile, account, mode } = useAppState();
  const { view } = useAvatar();
  const key = view.current?.themeId === profile.themeId ? view.current.key : null;
  const scope = closetScope(mode === 'online' ? profile.id : account, profile.themeId, key);
  const [stored, setStored] = useState<Closet | null>(null);
  const [readFailed, setReadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);

  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(CLOSET_KEY).then(
      (raw) => {
        const saved = readCloset(raw);
        // 서버에 붙는 동안 미리 받아 둔다. 누구의 어느 옷인지는 붙은 뒤에 정해진다
        if (Object.keys(saved).length > 0) callWinterSprite();
        if (live) setStored(saved);
      },
      () => {
        if (live) {
          setReadFailed(true);
          setStored({});
        }
      },
    );
    return () => { live = false; };
  }, []);

  const closet = useMemo(
    () => (stored && mode === 'online' ? adoptLooks(stored, profile.id) : stored),
    [stored, mode, profile.id],
  );
  useEffect(() => {
    if (!closet || closet === stored) return;
    // 적지 못하면 다음에 켤 때 다시 옮긴다
    saveCloset(AsyncStorage, closet).then(() => setStored((now) => (now === stored ? closet : now)), () => undefined);
  }, [closet, stored]);

  const ready = mode !== 'connecting' && closet !== null;
  const worn = ready ? closet[scope] ?? null : null;
  const apply = useCallback(async (look: WinterLook | null) => {
    if (!ready || writing.current) return false;
    writing.current = true;
    setSaving(true);
    try {
      const current = readFailed ? readCloset(await AsyncStorage.getItem(CLOSET_KEY)) : closet;
      setStored(await saveLook(AsyncStorage, current, scope, look));
      setReadFailed(false);
      return true;
    } catch {
      return false;
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }, [ready, closet, scope, readFailed]);
  const value = useMemo(() => ({ scope, worn, ready, saving, apply }), [scope, worn, ready, saving, apply]);
  return <WinterContext.Provider value={value}>{children}</WinterContext.Provider>;
}

export function useWinter() {
  const state = useContext(WinterContext);
  if (!state) throw new Error('WinterProvider가 필요해요');
  return state;
}
