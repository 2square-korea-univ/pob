import type { UserProfile } from '../../packages/shared/src';

/**
 * 늦게 온 옛 닉네임 막기. 닉네임을 정하기 전에 보낸 요청이 그 뒤에 화면에 올라가면(늦은 답, 다른 답과 함께 기다린 답)
 * 임시 닉네임과 고르기 카드로 돌아간다. 받은 프로필마다 보낸 차례를 적어 두고, 화면 상태에 올리기 직전에
 * 닉네임을 안 때보다 먼저 보낸 것이면 닉네임 칸만 새 값으로 바꾼다.
 */
export function createNicknameGuard() {
  let turn = 0;
  const sentAt = new WeakMap<UserProfile, number>();
  let known: { sent: number; upTo: number; id: string; fields: Pick<UserProfile, 'name' | 'nicknameState'> } | null = null;

  /** 화면 상태에 올릴 프로필 */
  const latest = (profile: UserProfile): UserProfile => {
    const sent = sentAt.get(profile);
    if (!known || sent === undefined || sent > known.upTo || profile.id !== known.id) return profile;
    return { ...profile, ...known.fields };
  };

  return {
    latest,
    /** 요청을 보내기 직전에 — 보낸 차례 */
    send: () => ++turn,
    /** 답에 실려 온 프로필에 보낸 차례를 적는다 */
    receive<T>(response: T, sent: number): T {
      const profile = (response as { profile?: UserProfile | null } | null)?.profile;
      if (profile) sentAt.set(profile, sent);
      return response;
    },
    /** 서버의 지금 닉네임을 알았다 — 여태 보낸 요청은 모두 옛 것으로 본다. 답이 뒤바뀌어 온 옛 것이면 아는 닉네임으로 바꿔 준다 */
    learn(profile: UserProfile): UserProfile {
      const { id, name, nicknameState } = profile;
      const sent = sentAt.get(profile) ?? turn;
      if (known?.id !== id || sent > known.sent) known = { sent, upTo: turn, id, fields: { name, nicknameState } };
      return latest(profile);
    },
  };
}
