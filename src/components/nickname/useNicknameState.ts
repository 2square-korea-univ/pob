import { useAppState } from '@/state/AppState';
import { useNewTerms } from '@/state/Features';
import type { NicknameState } from '../../../packages/shared/src';

/**
 * 내 닉네임 상태. 닉네임 화면은 모두 이것을 보고 그린다 — 바뀐 약관이 시행되기 전이거나 시행을 미룬 동안에는
 * 프로필에 지난 값이 남아 있어도 undefined라 아무것도 그리지 않는다.
 */
export function useNicknameState(): NicknameState | undefined {
  const { inForce } = useNewTerms();
  const { profile } = useAppState();
  return inForce ? profile.nicknameState : undefined;
}
