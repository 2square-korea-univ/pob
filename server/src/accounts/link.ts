import { and, eq } from 'drizzle-orm';
import crypto from 'node:crypto';

import type { DB } from '../db/index.js';
import { authIdentities, users } from '../db/schema.js';
import type { Tx } from '../game/rewards.js';
import type { AuthProviderId } from './identity.js';

/**
 * 계정 지키기 — 확인한 제공자 계정(provider, subject)을 지금 계정에 잇는다 (POST /auth/link), 이은 계정으로 들어간다
 * (POST /auth/signin). 파티 기획 6.3 "로그인과 계정 복구"의 첫 조각이다. 이메일·이름은 저장하지 않는다.
 *
 * 한 제공자 계정은 하루던전 계정 하나에만 잇는다. 한 하루던전 계정에 같은 제공자는 하나만(Apple 둘은 안 된다).
 * 이미 다른 계정에 이은 제공자 계정이면 잇지 않는다 — 합치기는 나중이다 (파티 기획 6.3의 5).
 */

export type LinkResult =
  | { ok: true; already: boolean }
  | { ok: false; code: 'identity_taken' | 'provider_taken' };

/** seenAt은 이 로그인을 확인한 때 — null이면 적지 않는다 (바뀐 약관이 시행되기 전) */
export function linkIdentity(db: DB, userId: string, provider: AuthProviderId, subject: string, seenAt: string | null): LinkResult {
  return db.transaction((tx): LinkResult => {
    const owner = tx
      .select({ id: authIdentities.id, userId: authIdentities.userId })
      .from(authIdentities)
      .where(and(eq(authIdentities.provider, provider), eq(authIdentities.subject, subject)))
      .get();
    if (owner) {
      if (owner.userId !== userId) return { ok: false, code: 'identity_taken' };
      if (seenAt) tx.update(authIdentities).set({ verifiedAt: seenAt }).where(eq(authIdentities.id, owner.id)).run();
      return { ok: true, already: true };
    }
    const same = tx
      .select({ id: authIdentities.id })
      .from(authIdentities)
      .where(and(eq(authIdentities.userId, userId), eq(authIdentities.provider, provider)))
      .get();
    if (same) return { ok: false, code: 'provider_taken' };
    tx.insert(authIdentities)
      .values({ id: crypto.randomUUID(), userId, provider, subject, createdAt: new Date().toISOString(), verifiedAt: seenAt })
      .run();
    tx.update(users).set({ loginLostProvider: null }).where(eq(users.id, userId)).run();
    return { ok: true, already: false };
  });
}

/** 방금 로그인을 확인한 제공자 계정의 하루던전 계정 (없으면 null). 확인한 때(seenAt)를 적는다 — unlinkIdentity가 본다 */
export function enterIdentity(db: DB, provider: AuthProviderId, subject: string, seenAt: string | null): string | null {
  const row = db
    .select({ id: authIdentities.id, userId: authIdentities.userId })
    .from(authIdentities)
    .where(and(eq(authIdentities.provider, provider), eq(authIdentities.subject, subject)))
    .get();
  if (row && seenAt) db.update(authIdentities).set({ verifiedAt: seenAt }).where(eq(authIdentities.id, row.id)).run();
  return row?.userId ?? null;
}

/**
 * 제공자 쪽에서 끊긴 연결을 지운다. 계정·기록·기기 세션은 그대로다. 남은 로그인이 없으면 앱이 다음에 한 번 알린다(loginLost).
 * 끊긴 때보다 나중에 그 로그인을 확인했으면 지우지 않는다 — 카카오는 못 받은 알림을 두 시간 넘게 다시 보내므로,
 * 그 사이 다시 이은 연결을 늦은 알림이 끊을 수 있다.
 */
export function unlinkIdentity(db: DB, provider: AuthProviderId, subject: string, occurredAt: Date): 'removed' | 'unknown' | 'newer' {
  return db.transaction((tx) => {
    const row = tx
      .select()
      .from(authIdentities)
      .where(and(eq(authIdentities.provider, provider), eq(authIdentities.subject, subject)))
      .get();
    if (!row) return 'unknown';
    if (Date.parse(row.verifiedAt ?? row.createdAt) > occurredAt.getTime()) return 'newer';
    tx.delete(authIdentities).where(eq(authIdentities.id, row.id)).run();
    if (!isRecoverable(tx, row.userId)) tx.update(users).set({ loginLostProvider: provider }).where(eq(users.id, row.userId)).run();
    return 'removed';
  });
}

/** 이은 제공자 (만든 차례) — 프로필 linkedProviders */
export function linkedProviders(db: DB | Tx, userId: string): AuthProviderId[] {
  return db
    .select({ provider: authIdentities.provider })
    .from(authIdentities)
    .where(eq(authIdentities.userId, userId))
    .orderBy(authIdentities.createdAt)
    .all()
    .map((r) => r.provider as AuthProviderId);
}

/**
 * 기기를 잃어도 되찾을 수 있는 계정인지 — 제공자 계정을 하나 이상 이었다.
 * 경험치 버프권 받기(첫 레벨업 선물)가 이것을 본다. 닉네임 검색 신청·길드장도 같은 값을 쓸 자리다 (파티 기획 6.3의 4)
 */
export function isRecoverable(db: DB | Tx, userId: string): boolean {
  return linkedProviders(db, userId).length > 0;
}
