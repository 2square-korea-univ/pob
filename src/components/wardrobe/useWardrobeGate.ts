import { useMemo } from 'react';

import { useAppState } from '@/state/AppState';
import { useTutorial } from '@/state/Tutorial';
import { ownedThemes, THEME_ACCESS, THEME_IDS, type ThemeId } from '../../../packages/shared/src';

const TUTORIAL_THEMES = THEME_IDS.filter((id) => THEME_ACCESS[id] === 'tutorial');

/**
 * 옷장이 열렸는지, 가진 테마, 해금 연출을 띄울지.
 * 가진 테마의 정본은 서버 권리 표(profile.ownedThemeIds)다. 다만 여섯째 단계를 끝낸 바로 그때는
 * 서버가 권리 표에 넣은 것이 아직 프로필에 오지 않았으니, 튜토리얼을 마쳤으면 튜토리얼 테마도 가진 것으로 본다.
 * 갈아입기는 서버가 다시 확인한다(PUT /me/theme).
 */
export function useWardrobeGate(): { open: boolean; owned: ThemeId[]; showUnlock: boolean; seeUnlock: () => void } {
  const { profile } = useAppState();
  const tutorial = useTutorial();
  const owned = useMemo(
    () => ownedThemes(tutorial.completed ? [...profile.ownedThemeIds, ...TUTORIAL_THEMES] : profile.ownedThemeIds),
    [profile.ownedThemeIds, tutorial.completed],
  );
  return {
    open: owned.some((id) => THEME_ACCESS[id] !== 'default'),
    owned,
    // 튜토리얼을 마치고 아직 연출을 보지 않았을 때 한 번 (봤다는 표시는 서버에 남아 다른 기기에서도 다시 안 뜬다)
    showUnlock: tutorial.ready && tutorial.completed && !tutorial.state.unlockSeenAt,
    seeUnlock: tutorial.seeUnlock,
  };
}
