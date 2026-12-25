import { and, eq, gt, isNull, or } from 'drizzle-orm';
import crypto from 'node:crypto';

import type { DB } from '../db/index.js';
import type { AgeBand } from '../../../packages/shared/src/age.js';
import { NICKNAME_FALLBACK } from '../../../packages/shared/src/nickname.js';
import type { Tx } from '../game/rewards.js';
import { friendships, invites, users } from '../db/schema.js';
import { shownName } from './nicknames.js';

/**
 * 친구 초대 링크·코드 (파티 기획 6.1, 첫 출시는 링크·코드까지). 파티는 아직 없어 초대는 친구 맺기 하나다.
 *
 * - 코드 6자: 헷갈리는 0·O·1·I를 뺀 32글자. 7일, 20명까지. 사람마다 쓸 수 있는 초대는 하나 — 다시 부르면 그것을 준다.
 * - 받으면 서로 친구가 된다(정렬한 짝 하나). 친구만으로는 서로의 상태·기록이 보이지 않는다 (상태는 파티에서만, 나중).
 * - 초대·친구는 보상을 바꾸지 않는다 — 경험치·능력치·별가루·가방은 그대로다 (원칙 3).
 * - 미리보기에는 초대한 사람 이름만. 레벨·기록·상태는 싣지 않는다.
 * - 초대한 사람이 나이 구간을 고르지 않았거나 보호자 동의 전인 만 14세 미만이면 없는 코드와 같게 답한다.
 */

export const INVITE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_LENGTH = 6;
export const INVITE_DAYS = 7;
export const INVITE_MAX_USES = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 사람이 친 코드 → 저장 모양 (빈칸·붙임표를 빼고 대문자). 모양이 다르면 null */
export function normalizeInviteCode(input: string): string | null {
  const code = input.replace(/[\s-]/g, '').toUpperCase();
  if (code.length !== INVITE_CODE_LENGTH) return null;
  return [...code].every((ch) => INVITE_ALPHABET.includes(ch)) ? code : null;
}

function newCode(): string {
  const bytes = crypto.randomBytes(INVITE_CODE_LENGTH);
  return [...bytes].map((b) => INVITE_ALPHABET[b % INVITE_ALPHABET.length]).join('');
}

export interface InviteView {
  code: string;
  expiresAt: string;
}

/** 내 친구 초대 — 아직 쓸 수 있는 것이 있으면 그것, 없으면 새로 */
export function ensureInvite(db: DB, userId: string, now = new Date()): InviteView {
  const at = now.toISOString();
  const live = db
    .select()
    .from(invites)
    .where(and(eq(invites.inviterId, userId), eq(invites.kind, 'friend'), isNull(invites.revokedAt), gt(invites.expiresAt, at)))
    .all()
    .find((row) => row.uses < row.maxUses);
  if (live) return { code: live.code, expiresAt: live.expiresAt };
  const expiresAt = new Date(now.getTime() + INVITE_DAYS * DAY_MS).toISOString();
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newCode();
    if (db.select({ id: invites.id }).from(invites).where(eq(invites.code, code)).get()) continue;
    db.insert(invites)
      .values({ id: crypto.randomUUID(), kind: 'friend', inviterId: userId, code, expiresAt, maxUses: INVITE_MAX_USES, createdAt: at })
      .run();
    return { code, expiresAt };
  }
  throw new Error('초대 코드를 만들지 못했어요');
}

export type InviteError = 'not_found' | 'expired' | 'full' | 'own_invite';

const pairOf = (a: string, b: string) => (a < b ? { userA: a, userB: b } : { userA: b, userB: a });

export function areFriends(db: DB, a: string, b: string): boolean {
  const { userA, userB } = pairOf(a, b);
  return !!db
    .select({ a: friendships.userA })
    .from(friendships)
    .where(and(eq(friendships.userA, userA), eq(friendships.userB, userB)))
    .get();
}

export interface InvitePreview {
  /** 초대한 사람 이름 */
  inviterName: string;
  expiresAt: string;
  /** 이미 친구다 */
  already: boolean;
}

/** 초대한 사람과 친구를 맺을 수 있는지 — 나이 구간으로 본다 (middleware/ageGate.ts) */
export type InviterCheck = (inviterId: string, band: AgeBand | null) => boolean;

/** 쓸 수 있는 초대와 초대한 사람 이름(nicknames는 닉네임이 켜졌는지). 친구를 맺을 수 없는 나이의 초대는 기한과 상관없이 없는 코드로 답한다 */
function liveInvite(
  db: DB | Tx,
  code: string,
  at: string,
  joinable: InviterCheck,
  nicknames: boolean,
): (typeof invites.$inferSelect & { inviterName: string }) | InviteError {
  const row = db.select().from(invites).where(eq(invites.code, code)).get();
  const inviter = row && db.select().from(users).where(eq(users.id, row.inviterId)).get();
  if (!inviter || !joinable(row.inviterId, inviter.ageBand)) return 'not_found';
  if (row.revokedAt || row.expiresAt <= at) return 'expired';
  return { ...row, inviterName: shownName(inviter, nicknames) };
}

/** 초대 미리보기 (GET /invites/:code) */
export function previewInvite(
  db: DB,
  userId: string,
  code: string,
  joinable: InviterCheck,
  nicknames: boolean,
  now = new Date(),
): InvitePreview | InviteError {
  const row = liveInvite(db, code, now.toISOString(), joinable, nicknames);
  if (typeof row === 'string') return row;
  if (row.inviterId === userId) return 'own_invite';
  const already = areFriends(db, userId, row.inviterId);
  if (!already && row.uses >= row.maxUses) return 'full';
  return { inviterName: row.inviterName, expiresAt: row.expiresAt, already };
}

/** 초대 받기 (POST /invites/:code/accept) — 서로 친구. 이미 친구면 그대로 (쓴 횟수도 늘지 않는다) */
export function acceptInvite(
  db: DB,
  userId: string,
  code: string,
  joinable: InviterCheck,
  nicknames: boolean,
  now = new Date(),
): { inviterName: string; already: boolean } | InviteError {
  const at = now.toISOString();
  return db.transaction((tx) => {
    const row = liveInvite(tx, code, at, joinable, nicknames);
    if (typeof row === 'string') return row;
    if (row.inviterId === userId) return 'own_invite' as const;
    const pair = pairOf(userId, row.inviterId);
    const existing = tx
      .select({ a: friendships.userA })
      .from(friendships)
      .where(and(eq(friendships.userA, pair.userA), eq(friendships.userB, pair.userB)))
      .get();
    if (existing) return { inviterName: row.inviterName, already: true };
    if (row.uses >= row.maxUses) return 'full' as const;
    tx.insert(friendships).values({ ...pair, source: 'invite', inviteId: row.id, createdAt: at }).run();
    tx.update(invites).set({ uses: row.uses + 1 }).where(eq(invites.id, row.id)).run();
    return { inviterName: row.inviterName, already: false };
  });
}

/** 내 친구 (맺은 차례, 최근 먼저) — 이름만. 상태·기록은 싣지 않는다 */
export function listFriends(db: DB, userId: string, nicknames: boolean): { name: string; since: string }[] {
  const rows = db
    .select()
    .from(friendships)
    .where(or(eq(friendships.userA, userId), eq(friendships.userB, userId)))
    .all();
  return rows
    .map((row) => {
      const other = row.userA === userId ? row.userB : row.userA;
      const user = db.select().from(users).where(eq(users.id, other)).get();
      return { name: user ? shownName(user, nicknames) : NICKNAME_FALLBACK, since: row.createdAt };
    })
    .sort((a, b) => (a.since < b.since ? 1 : -1));
}
