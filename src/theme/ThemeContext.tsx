import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useMemo } from 'react';
import type { ImageSourcePropType } from 'react-native';

import { isThemeId, type HeroMood, type ThemeId } from '../../packages/shared/src';
import { LAST_THEME_KEY } from './firstPaint';
import { getThemePack, type Outfit, type ThemePack } from './packs';
import { preloadScenes } from './sceneArt';
import { sceneTimeNow } from './sceneClock';
import { SurfaceProvider } from './surface';
import { sceneLightOf } from '../../packages/shared/src';

/**
 * 테마 — 저장은 키로, 이름·그림은 그릴 때 여기서 찾는다.
 *
 * - useTheme(): 그리는 자리의 테마. 보통은 지금 테마(프로필 themeId)이고, 기록 하나를 그리는
 *   RecordTheme 안에서는 그 기록을 쓴 때의 테마다 (전리품 이름·그림, 능력치 이름, 칭호).
 * - useAppTheme(): 언제나 지금 테마. 윤슬은 "지금의 나"라서 기록 결과 화면에서도 지금 테마로 그린다.
 *
 * 지금 테마는 프로필 하나가 정본이다. 마지막 테마 id를 기기에 적어 두고, 앱을 열 때 스플래시 동안 읽어
 * 서버 프로필이 오기 전의 프로필 테마로 쓴다 (readLastThemeId) — 첫 화면에 노말 윤슬이 비쳤다가 바뀌지 않게.
 *
 * 내 캐릭터(셀카·고르기, src/state/Avatar.tsx)가 있으면 그 테마의 윤슬 그림(look.hero)만 내 캐릭터로 바꿔 끼운다.
 * 발 자리·크기는 윤슬과 같게 그려 두어서 heroFootX·무대는 그대로다. 다른 테마로 갈아입으면 그 테마 윤슬이다.
 */

/** 기기 저장소가 응답하지 않아도 스플래시가 이보다 오래 붙잡지 않는다 */
const READ_LIMIT_MS = 800;

/** 기기에 적어 둔 마지막 테마. 없거나 읽지 못하면 null */
export async function readLastThemeId(): Promise<ThemeId | null> {
  const read = AsyncStorage.getItem(LAST_THEME_KEY).then(
    (value) => (isThemeId(value) ? value : null),
    () => null,
  );
  const limit = new Promise<null>((resolve) => setTimeout(() => resolve(null), READ_LIMIT_MS));
  return Promise.race([read, limit]);
}

const DEFAULT_PACK = getThemePack(null);
const AppThemeContext = createContext<ThemePack>(DEFAULT_PACK);
const ScopeThemeContext = createContext<ThemePack>(DEFAULT_PACK);

/** 내 캐릭터 그림 — 여섯 모습을 다 받아 둔 뒤에만 (하나라도 못 받으면 null, 윤슬 그대로) */
export interface AvatarHero {
  /** 그림 묶음 키 (바뀌면 새 그림) */
  key: string;
  /** 이 테마일 때만 끼운다 */
  themeId: ThemeId;
  images: Record<HeroMood, ImageSourcePropType>;
  /** 겨울 코트(첫 레벨업 선물)를 입은 같은 캐릭터 — 다 받아 둔 뒤에만. 없으면 코트를 입어도 images */
  coatImages: Record<HeroMood, ImageSourcePropType> | null;
}

const AvatarHeroContext = createContext<AvatarHero | null>(null);

/**
 * 테마 묶음에 내 캐릭터를 끼운다 (테마가 다르면 그대로). 코트를 입었으면 코트 입은 내 캐릭터 —
 * 아직 없으면(그리는 중·안 됨) 코트 없이 지금 내 캐릭터 그대로 (윤슬 코트 그림으로 돌아가지 않는다)
 */
function withAvatar(pack: ThemePack, hero: AvatarHero | null): ThemePack {
  if (!hero || hero.themeId !== pack.id) return pack;
  const images = pack.outfit === 'coat' && hero.coatImages ? hero.coatImages : hero.images;
  return { ...pack, look: { ...pack.look, hero: images } };
}

/**
 * 지금 테마(프로필 themeId) → 화면 전체 (그림·글·바탕). 바뀔 때마다 기기에 적고, 그 테마 장면을 풀어 둔다.
 * outfit은 윤슬이 입은 옷 (첫 레벨업 코트) — 윤슬 그림만 바뀌고, 바뀌면 Hero가 갈아입는 깜박임을 한다.
 * hero는 내 캐릭터 (없으면 테마 윤슬)
 */
export function ThemeProvider({
  themeId,
  outfit = null,
  hero = null,
  children,
}: {
  themeId: string | null | undefined;
  outfit?: Outfit | null;
  hero?: AvatarHero | null;
  children: React.ReactNode;
}) {
  const base = getThemePack(themeId, outfit);
  const pack = useMemo(() => withAvatar(base, hero), [base, hero]);
  // 옷·내 캐릭터만 바뀌면 다시 하지 않는다 — 장면은 테마의 것
  const themeOnly = pack.id;
  useEffect(() => {
    AsyncStorage.setItem(LAST_THEME_KEY, themeOnly).catch(() => {});
    void preloadScenes(getThemePack(themeOnly).look, sceneLightOf(sceneTimeNow()));
  }, [themeOnly]);
  return (
    <AvatarHeroContext.Provider value={hero}>
      <AppThemeContext.Provider value={pack}>
        <ScopeThemeContext.Provider value={pack}>
          <SurfaceProvider look={pack.look} root>
            {children}
          </SurfaceProvider>
        </ScopeThemeContext.Provider>
      </AppThemeContext.Provider>
    </AvatarHeroContext.Provider>
  );
}

/** 옷장 미리보기 — 이 안에서는 윤슬·바탕까지 그 테마로 그린다 (지금 테마는 바뀌지 않는다). 입은 옷·그 테마의 내 캐릭터는 그대로 */
export function ThemePreview({ themeId, children }: { themeId: ThemeId; children: React.ReactNode }) {
  const outfit = useContext(AppThemeContext).outfit;
  const pack = useAvatarPack(useMemo(() => getThemePack(themeId, outfit), [themeId, outfit]));
  return (
    <AppThemeContext.Provider value={pack}>
      <ScopeThemeContext.Provider value={pack}>
        <SurfaceProvider look={pack.look}>{children}</SurfaceProvider>
      </ScopeThemeContext.Provider>
    </AppThemeContext.Provider>
  );
}

/**
 * 이 안에서는 윤슬이 outfit 차림이다 (테마는 그대로) — 첫 레벨업 선물에서 코트를 줍기 전까지 옛 옷으로 그리려고.
 * 옷이 바뀌면 Hero가 갈아입는 깜박임을 한다
 */
export function OutfitScope({ outfit, children }: { outfit: Outfit | null; children: React.ReactNode }) {
  const app = useContext(AppThemeContext);
  const pack = useAvatarPack(useMemo(() => getThemePack(app.id, outfit), [app.id, outfit]));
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

/** 그 테마 묶음의 윤슬 그림 — 그 테마의 내 캐릭터가 있으면 그것 (옷장 카드) */
export function useAvatarPack(pack: ThemePack): ThemePack {
  const hero = useContext(AvatarHeroContext);
  return useMemo(() => withAvatar(pack, hero), [pack, hero]);
}

/** 내 캐릭터 그림 (없으면 null) */
export function useAvatarHero(): AvatarHero | null {
  return useContext(AvatarHeroContext);
}

/** 기록 하나의 테마 묶음 */
export function useRecordTheme(themeId: string | null | undefined): ThemePack {
  return useMemo(() => getThemePack(themeId), [themeId]);
}
