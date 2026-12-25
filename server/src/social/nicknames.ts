import { and, desc, eq, gt, isNotNull, isNull, lte, notLike, or } from 'drizzle-orm';
import { createHmac, randomInt } from 'node:crypto';

import {
  NICKNAME_FALLBACK,
  NICKNAME_PERIOD_MS,
  type NicknamePick,
  type NicknameState,
  nextNicknameChange,
  nicknameKey,
  nicknameProblem,
  NPC_NAMES,
  RESERVED_NICKNAMES,
} from '../../../packages/shared/src/nickname.js';
import { STARTER_RECORD_TAG } from '../../../packages/shared/src/starterRecord.js';
import type { DB } from '../db/index.js';
import {
  authIdentities,
  comments,
  entries,
  feedPosts,
  friendships,
  invites,
  nicknameHolds,
  plazaPosts,
  users,
} from '../db/schema.js';
import type { Tx } from '../game/rewards.js';

/**
 * 겹치지 않는 닉네임 (docs/API_SPEC.md "닉네임") — 옮기기, 정하기·바꾸기, 묶어 두기.
 * 규칙과 금지어는 packages/shared/src/nickname.ts 한곳에 있다.
 *
 * 바뀐 약관이 시행된 뒤에만 켜진다. 켜졌는지는 부르는 쪽(app.ts termsOn)이 정하고, 그 전에는 shownName 말고 부르지 않는다 —
 * 새 이름을 만들거나 저장하거나 묶지 않는다. 기한이 지난 묶음 지우기(dropExpiredHolds)만 언제나 한다.
 *
 * 확인과 쓰기는 늘 한 immediate 트랜잭션 안에서 한다. 같은 닉네임을 동시에 골라도(마이그레이션 프로세스까지 포함해)
 * 먼저 잠근 쪽만 가져가고, users_nickname_key 유니크 인덱스가 한 번 더 막는다.
 */

const IMMEDIATE = { behavior: 'immediate' } as const;

type User = typeof users.$inferSelect;

/** 다른 사람에게 보이는 이름. 닉네임이 켜지기 전(on이 거짓)이면 이미 닉네임이 있어도 지금까지의 이름이다 */
export function shownName(user: Pick<User, 'nickname' | 'displayName'>, on: boolean): string {
  return on ? (user.nickname ?? NICKNAME_FALLBACK) : user.displayName;
}

/** 지운 계정의 닉네임은 글자 대신 이 비교값만 남긴다. 서버 비밀값 없이는 이름을 맞혀 볼 수 없다 */
function erasedKey(key: string, secret: string): string {
  return createHmac('sha256', secret).update(`nickname-hold:${key}`).digest('hex');
}

function activeHold(db: DB | Tx, key: string, at: string, secret: string) {
  return db
    .select()
    .from(nicknameHolds)
    .where(
      and(
        or(eq(nicknameHolds.nicknameKey, key), eq(nicknameHolds.nicknameKey, erasedKey(key, secret))),
        or(isNull(nicknameHolds.until), gt(nicknameHolds.until, at)),
      ),
    )
    .get();
}

function ownerOf(db: DB | Tx, key: string): string | undefined {
  return db.select({ id: users.id }).from(users).where(eq(users.nicknameKey, key)).get()?.id;
}

/** 기한이 지난 묶음을 지운다 — 한 시간마다 도는 청소(plaza/sweep.ts)와 새로 묶기 직전에 */
export function dropExpiredHolds(db: DB | Tx, now: number): number {
  return db.delete(nicknameHolds).where(lte(nicknameHolds.until, new Date(now).toISOString())).run().changes;
}

/** "모험가" 뒤에 숫자 여섯 자리. taken은 옮기는 중이라 아직 표에 없지만 비워 둘 이름이다 */
export function temporaryNickname(
  tx: Tx,
  pick: NicknamePick,
  now: number,
  secret: string,
  taken: ReadonlySet<string> = new Set(),
) {
  const at = new Date(now).toISOString();
  const start = randomInt(1_000_000);
  for (let i = 0; i < 1_000_000; i++) {
    const nickname = NICKNAME_FALLBACK + String((start + i) % 1_000_000).padStart(6, '0');
    if (!taken.has(nickname) && !ownerOf(tx, nickname) && !activeHold(tx, nickname, at, secret)) {
      return { nickname, nicknameKey: nicknameKey(nickname), nicknamePick: pick };
    }
  }
  throw new Error('남은 임시 닉네임이 없습니다.');
}

/** 닉네임이 생기기 전 이름을 닉네임으로 옮길 때의 모양 */
const fromDisplayName = (displayName: string) => displayName.replace(/\s/g, '').normalize('NFC');

export interface NicknameBackfill {
  /** 이번에 닉네임이 생긴 사용자 */
  users: number;
  /** 그중 쓸 수 있는 이름이지만 다른 사람과 겹친 사용자 — 모두 임시 닉네임 */
  shared: number;
  /** 임시 닉네임을 받은 사용자 (겹침 + "모험가" + 규칙에 안 맞는 이름) */
  temporary: number;
}

/**
 * 닉네임이 없는 사용자 모두에게 닉네임을 준다. 이미 있는 사용자는 건드리지 않아 몇 번 돌려도 같다.
 *
 * - 규칙에 맞고 혼자 쓰는 이름은 그대로. 띄어쓰기는 빼고 본다(이름이 바뀌었으니 고르기 카드를 띄운다).
 * - 겹치면 겹친 사람 모두 임시 닉네임을 받고, 겹치던 이름은 비워 두어 다시 고를 때 먼저 고른 사람이 쓴다.
 * - 그 밖("모험가", 이모지, 금지어, 빈 값)도 임시 닉네임.
 *
 * display_name은 읽기만 한다 — 앞 버전으로 되돌리면 그 칸으로 옛 이름이 그대로 보인다.
 */
export function backfillNicknames(db: DB, secret: string, now: number): NicknameBackfill {
  return db.transaction((tx) => {
    tx.insert(nicknameHolds)
      .values(RESERVED_NICKNAMES.map((name) => ({ nicknameKey: nicknameKey(name), name })))
      .onConflictDoNothing()
      .run();

    const at = new Date(now).toISOString();
    const pending = tx.select().from(users).where(isNull(users.nicknameKey)).all();
    const candidates = pending.map((user) => {
      const npc = user.authProvider === 'seed' ? NPC_NAMES[user.id as keyof typeof NPC_NAMES] : undefined;
      const name = npc ?? fromDisplayName(user.displayName);
      return { user, npc, name, key: nicknameKey(name), fits: npc !== undefined || nicknameProblem(name) === null };
    });

    const count = new Map<string, number>();
    for (const c of candidates) if (c.fits) count.set(c.key, (count.get(c.key) ?? 0) + 1);
    const wanted = new Set(count.keys());
    // 앞서 옮긴 사람이 아직 고르지 않았으면 그 옛 이름과 겹친 것도 센다 (앞 버전으로 되돌린 사이 생긴 사람이 가져가지 않게)
    const moved = tx.select({ displayName: users.displayName }).from(users).where(eq(users.nicknamePick, 'moved')).all();
    for (const { displayName } of moved) {
      const key = nicknameKey(fromDisplayName(displayName));
      if (wanted.has(key)) count.set(key, count.get(key)! + 1);
    }

    const result: NicknameBackfill = { users: pending.length, shared: 0, temporary: 0 };
    for (const { user, npc, name, key, fits } of candidates) {
      const shared = fits && count.get(key)! > 1;
      const free = fits && !shared && !ownerOf(tx, key) && (npc !== undefined || !activeHold(tx, key, at, secret));
      if (shared) result.shared += 1;
      if (!free) result.temporary += 1;
      tx.update(users)
        .set(
          free
            ? { nickname: name, nicknameKey: key, nicknamePick: npc || name === user.displayName.normalize('NFC') ? null : 'moved' }
            : temporaryNickname(tx, 'moved', now, secret, wanted),
        )
        .where(eq(users.id, user.id))
        .run();
    }
    return result;
  }, IMMEDIATE);
}

const someoneMissing = (db: DB | Tx) =>
  !!db.select({ id: users.id }).from(users).where(isNull(users.nicknameKey)).limit(1).get();

/**
 * 닉네임이 없는 사람이 한 명이라도 있으면 모두에게 준다. 시행 뒤 요청마다 부르고, 없으면 인덱스 한 번 보고 끝난다.
 * 마쳤다고 적어 두지 않는다 — 켜 둔 서버가 시행일을 넘겨도, 앞 버전으로 되돌리거나 백업을 푼 사이 생긴 사람이 있어도 맞는다.
 * 겹치는지는 모두를 함께 봐야 알 수 있어서 한 사람씩 만들지 않는다.
 */
export function ensureNicknames(db: DB, secret: string, now: number): NicknameBackfill | null {
  return someoneMissing(db) ? backfillNicknames(db, secret, now) : null;
}

/** 이 사람이 지금 이 닉네임을 쓸 수 있나 — 내 닉네임과 내가 되돌릴 수 있는 옛 닉네임도 "쓸 수 있음" */
export function canUseNickname(db: DB, userId: string, input: string, now: number, secret: string): boolean {
  if (nicknameProblem(input)) return false;
  const key = nicknameKey(input);
  const owner = ownerOf(db, key);
  const hold = activeHold(db, key, new Date(now).toISOString(), secret);
  return (!owner || owner === userId) && (!hold || hold.userId === userId);
}

type NicknameError = { status: 400 | 404 | 409 | 503; code: string; message: string };

/**
 * 정하기·바꾸기·되돌리기. 됐으면 null.
 *
 * from은 고르기 화면이 보여 주던 닉네임이다. 그 화면에서 왔는데 이미 고른 계정이면 답이 끊겨 다시 눌렀거나 다른 기기에서
 * 먼저 고른 것이다. 그때 "그대로 쓰기"는 고른 닉네임을 건드리지 않고, 다른 닉네임은 한 번만 바꾸기로 세지 않는다.
 */
export function changeNickname(
  db: DB,
  userId: string,
  input: string,
  now: number,
  secret: string,
  from?: string,
): NicknameError | null {
  const nickname = input.normalize('NFC');
  const problem = nicknameProblem(nickname);
  if (problem) return { status: 400, code: 'invalid_nickname', message: problem };
  const key = nicknameKey(nickname);
  const at = new Date(now).toISOString();

  return db.transaction((tx): NicknameError | null => {
    const user = tx.select().from(users).where(eq(users.id, userId)).get();
    if (!user) return { status: 404, code: 'not_found', message: '계정을 찾지 못했어요' };
    // 채우기가 실패해 닉네임이 없는 사람이 남아 있으면 아무도 정하지 않는다. 그 사람의 첫 고르기가 바꾸기로 세이고,
    // 다른 사람이 고르면 아직 못 옮긴 이름을 먼저 가져간다. 채우기는 앞 미들웨어가 다시 한다
    if (someoneMissing(tx)) {
      return { status: 503, code: 'nickname_not_ready', message: '닉네임을 준비하고 있어요. 잠시 뒤에 다시 해 주세요' };
    }
    const again = from !== undefined && !user.nicknamePick;
    if (!user.nicknamePick && (user.nickname === nickname || (again && nickname === from.normalize('NFC')))) return null;
    const uncounted = !!user.nicknamePick || (again && !!user.nicknameRepick);

    const hold = activeHold(tx, key, at, secret);
    const mine = hold?.userId === userId;
    // 되돌리기는 바꾼 것을 무르는 일이라 30일을 기다리지 않고, 다음에 바꿀 수 있는 때도 미루지 않는다
    const restoring = mine && hold.name !== null;
    if (!restoring && nextNicknameChange(nicknameStateOf(user), now) !== null) {
      return { status: 409, code: 'nickname_cooldown', message: '닉네임은 30일에 한 번 바꿀 수 있어요' };
    }
    const owner = ownerOf(tx, key);
    if ((owner && owner !== userId) || (hold && !mine)) {
      return { status: 409, code: 'nickname_taken', message: '지금은 쓸 수 없는 닉네임이에요' };
    }

    if (mine) tx.delete(nicknameHolds).where(eq(nicknameHolds.nicknameKey, hold.nicknameKey)).run();
    if (user.nickname && user.nicknameKey && user.nicknameKey !== key) {
      dropExpiredHolds(tx, now);
      const until = new Date(now + NICKNAME_PERIOD_MS).toISOString();
      // 이름을 남긴 묶음만 되돌릴 수 있다. 되돌리면서 놓은 닉네임까지 남기면 둘을 번갈아 끝없이 쥔다
      const row = { name: user.nicknamePick || restoring ? null : user.nickname, userId, until };
      tx.insert(nicknameHolds)
        .values({ nicknameKey: user.nicknameKey, ...row })
        // 나중에 운영 이름으로 묶인 닉네임을 쓰던 사람이 바꿔도 그 묶음은 계속이다
        .onConflictDoUpdate({ target: nicknameHolds.nicknameKey, set: row, setWhere: isNotNull(nicknameHolds.until) })
        .run();
    }
    tx.update(users)
      .set({
        nickname,
        nicknameKey: key,
        nicknamePick: null,
        nicknameRepick: user.nicknamePick ? true : null,
        displayName: nickname,
        nicknameChangedAt: uncounted || restoring ? user.nicknameChangedAt : at,
        updatedAt: at,
      })
      .where(eq(users.id, userId))
      .run();
    // 카드에 적어 둔 이름도 — 옛 닉네임이 기한 없이 남지 않고, 앞 버전으로 되돌려도 다시 보이지 않게
    tx.update(feedPosts).set({ authorName: nickname }).where(eq(feedPosts.userId, userId)).run();
    return null;
  }, IMMEDIATE);
}

/** 두고 간 빈 익명 계정인가 — 로그인도, 직접 쓴 기록도, 이름이 남에게 보인 자리도 없다 */
function isBlankAccount(tx: Tx, user: User): boolean {
  const { id } = user;
  if (user.authProvider !== 'anonymous') return false;
  return ![
    tx.select().from(authIdentities).where(eq(authIdentities.userId, id)).get(),
    tx
      .select()
      .from(entries)
      .where(and(eq(entries.userId, id), notLike(entries.activityTagsJson, `%"${STARTER_RECORD_TAG}"%`)))
      .get(),
    tx.select().from(feedPosts).where(eq(feedPosts.userId, id)).get(),
    tx.select().from(comments).where(eq(comments.userId, id)).get(),
    tx.select().from(plazaPosts).where(eq(plazaPosts.userId, id)).get(),
    tx.select().from(invites).where(eq(invites.inviterId, id)).get(),
    tx.select().from(friendships).where(or(eq(friendships.userA, id), eq(friendships.userB, id))).get(),
  ].some(Boolean);
}

/**
 * 새 기기에서 닉네임을 고른 뒤 로그인해 전 계정으로 돌아왔을 때 — 두고 온 계정이 비었으면 그 닉네임을 푼다.
 * 아니면 아무도 열지 않을 계정이 끝없이 쥔다. 남에게 보인 적이 없는 닉네임이라 묶어 둘 까닭이 없다. 풀었으면 true
 */
export function releaseNickname(db: DB, leftId: string, now: number, secret: string): boolean {
  return db.transaction((tx) => {
    const user = tx.select().from(users).where(eq(users.id, leftId)).get();
    if (!user?.nicknameKey || user.nicknamePick || !isBlankAccount(tx, user)) return false;
    tx.update(users)
      .set({
        ...temporaryNickname(tx, 'first', now, secret),
        nicknameRepick: null,
        nicknameChangedAt: null,
        displayName: NICKNAME_FALLBACK,
        updatedAt: new Date(now).toISOString(),
      })
      .where(eq(users.id, leftId))
      .run();
    return true;
  }, IMMEDIATE);
}

/** 지운 계정의 닉네임을 묶을 때와 비교값의 비밀값 */
export interface ErasedHold {
  now: number;
  secret: string;
}

/**
 * 계정을 지우기 직전에 — 지금 닉네임과 묶여 있던 옛 닉네임을 30일 묶되 비교값과 기한만 남긴다.
 * 사용자 id도 이름 글자도 남지 않아 지운 사람을 다시 알아볼 수 없다.
 */
export function holdErasedNicknames(tx: Tx, userId: string, { now, secret }: ErasedHold): void {
  dropExpiredHolds(tx, now);
  const current = tx.select({ key: users.nicknameKey }).from(users).where(eq(users.id, userId)).get();
  const old = tx.select().from(nicknameHolds).where(eq(nicknameHolds.userId, userId)).all();
  tx.delete(nicknameHolds).where(eq(nicknameHolds.userId, userId)).run();

  const until = new Date(now + NICKNAME_PERIOD_MS).toISOString();
  const erased = old.map((h) => ({ nicknameKey: erasedKey(h.nicknameKey, secret), until: h.until }));
  if (current?.key) erased.push({ nicknameKey: erasedKey(current.key, secret), until });
  for (const row of erased) {
    tx.insert(nicknameHolds)
      .values(row)
      .onConflictDoUpdate({ target: nicknameHolds.nicknameKey, set: { until: row.until } })
      .run();
  }
}

function nicknameStateOf(user: User): Pick<NicknameState, 'pick' | 'changedAt'> {
  return { pick: user.nicknamePick as NicknamePick | null, changedAt: user.nicknameChangedAt };
}

/** 프로필에 싣는 내 닉네임 상태 */
export function loadNicknameState(db: DB, user: User, now: number): NicknameState {
  const previous = db
    .select({ name: nicknameHolds.name, until: nicknameHolds.until })
    .from(nicknameHolds)
    .where(
      and(
        eq(nicknameHolds.userId, user.id),
        isNotNull(nicknameHolds.name),
        gt(nicknameHolds.until, new Date(now).toISOString()),
      ),
    )
    .orderBy(desc(nicknameHolds.until))
    .limit(1)
    .get();
  return {
    ...nicknameStateOf(user),
    previous: previous?.name && previous.until ? { name: previous.name, until: previous.until } : null,
  };
}
