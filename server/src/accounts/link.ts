import { and, eq } from 'drizzle-orm';
import crypto from 'node:crypto';

import type { DB } from '../db/index.js';
import { authIdentities } from '../db/schema.js';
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

export function linkIdentity(db: DB, userId: string, provider: AuthProviderId, subject: string): LinkResult {
  return db.transaction((tx): LinkResult => {
    const owner = tx
      .select({ userId: authIdentities.userId })
      .from(authIdentities)
      .where(and(eq(authIdentities.provider, provider), eq(authIdentities.subject, subject)))
      .get();
    if (owner) return owner.userId === userId ? { ok: true, already: true } : { ok: false, code: 'identity_taken' };
    const same = tx
      .select({ id: authIdentities.id })
      .from(authIdentities)
      .where(and(eq(authIdentities.userId, userId), eq(authIdentities.provider, provider)))
      .get();
    if (same) return { ok: false, code: 'provider_taken' };
    tx.insert(authIdentities)
      .values({ id: crypto.randomUUID(), userId, provider, subject, createdAt: new Date().toISOString() })
      .run();
    return { ok: true, already: false };
  });
}

/** 이은 제공자 계정의 하루던전 계정 (없으면 null) */
export function identityOwner(db: DB, provider: AuthProviderId, subject: string): string | null {
  const row = db
    .select({ userId: authIdentities.userId })
    .from(authIdentities)
    .where(and(eq(authIdentities.provider, provider), eq(authIdentities.subject, subject)))
    .get();
  return row?.userId ?? null;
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
